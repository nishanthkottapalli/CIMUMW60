/** PBR materials with uniform-driven ArcGIS-inspired colour mixing.
 * Procedural patterns are illustrative, never claims about actual façades.
 */
import {COLOURS} from "../map-style.mjs";
import {makeWardMask} from "./ward-mask.mjs";
import {depthStyle} from "../scene/depth-policy.mjs";

export const SCENE_MODES=Object.freeze({focus:0,natural:1,tint:2,multiply:3,replace:4,mono:5,botanical:6});
const PALETTE={building:"#c8bdb0",road:"#a3a8a6",footpath:"#b9b6ab",landuse:"#a4ad96",
    vegetation:"#6b9567",mangrove:"#426f48",water:"#508398",tree:"#517e46","tree-conifer":"#3f6842","tree-palm":"#618d46","tree-trunk":"#826a49",ground:"#bdc4b0",
    "road-major":"#bfc1b9","road-local":"#a5aaa7","road-edge":"#777f7c","road-unpaved":"#b2a58f","road-construction":"#ad957c","road-area":"#a3a8a6"};
const vertexCommon=`
varying vec3 vUrbanPosition;
varying vec3 vUrbanNormal;
varying vec2 vUrbanUv;
`;
const fragmentCommon=`
varying vec3 vUrbanPosition;
varying vec3 vUrbanNormal;
varying vec2 vUrbanUv;
uniform sampler2D uWardMask;
uniform sampler2D uSatellite;
uniform vec4 uMapExtent;
uniform vec4 uImageExtent;
uniform float uHasImagery;
uniform float uContextVisible;
uniform float uExterior;
uniform float uGround;
uniform float uBuilding;
uniform float uFacades;
uniform float uContact;
uniform float uArchitecture;
uniform float uSurface;
uniform float uBotanical;
uniform int uSceneMode;
uniform vec3 uTint;
float grey(vec3 c) { return dot(c,vec3(.2126,.7152,.0722)); }
vec2 geoUv(vec2 p,vec4 b) { return (p-b.xy)/(b.zw-b.xy); }
bool withinUv(vec2 uv) { return all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.))); }
`;
const colourFragment=`
vec2 maskUV=geoUv(vUrbanPosition.xz,uMapExtent);
float ward=withinUv(maskUV)?step(.5,texture2D(uWardMask,maskUV).r):0.;
if((uGround>.5 || uArchitecture>.5) && uContextVisible<.5 && ward<.5)discard;
vec3 c=diffuseColor.rgb;
vec2 imageUV=geoUv(vUrbanPosition.xz,uImageExtent);
// Satellite RGB is only broad horizontal land/water context. Never a facade texture.
if(uSurface>.5 && uHasImagery>.5 && withinUv(imageUV)) {
    c=mix(c,texture2D(uSatellite,imageUV).rgb,.65);
}
if(uBuilding>.5 && abs(vUrbanNormal.y)<.45 && uFacades>.5) {
    vec2 facadeGrid=vUrbanUv/vec2(3.,1.);
    vec2 cell=fract(facadeGrid);
    vec2 aa=max(fwidth(facadeGrid),vec2(.003));
    float windowMask=smoothstep(.19-aa.x,.19+aa.x,cell.x)*(1.-smoothstep(.78-aa.x,.78+aa.x,cell.x))
        *smoothstep(.28-aa.y,.28+aa.y,cell.y)*(1.-smoothstep(.79-aa.y,.79+aa.y,cell.y));
    float detail=1.-smoothstep(.08,.45,max(aa.x,aa.y));
    c=mix(c,vec3(.12,.19,.23),windowMask*detail*.78);
}
// Analytic base shading, not screen-space ambient occlusion or measured shadow.
if(uContact>.5 && uBuilding>.5 && abs(vUrbanNormal.y)<.45){
    float baseFade=1.-smoothstep(0.,.65,vUrbanUv.y);
    c*=1.-.17*baseFade;
}
if(uSceneMode==0) {
    float focus=(uGround>.5||uArchitecture>.5)?ward:1.-uExterior;
    vec3 context=mix(vec3(grey(c)),vec3(.48,.55,.58),.40);
    // Vegetation remains recognisable across the ward boundary, but is muted outside it.
    if(uBotanical>.5)context=mix(context,c,.65);
    c=mix(context,c,focus);
}else if(uSceneMode==2)c=grey(c)*uTint;
else if(uSceneMode==3)c*=uTint;
else if(uSceneMode==4)c=uTint;
else if(uSceneMode==5)c=vec3(grey(c));
else if(uSceneMode==6 && uBotanical<.5){
    // A neutral architectural study like the reference scene; trees retain colour.
    c=uArchitecture>.5?mix(vec3(.82),vec3(grey(c)),.18):mix(vec3(grey(c)),vec3(.64),.40);
    if(uExterior>.5)c=mix(c,vec3(.69),.25);
}
diffuseColor.rgb=c;
`;

function satelliteTexture(T,world,imagery){
    if(!imagery)return null;
    const rgba=new Uint8Array(imagery.width*imagery.height*4);
    for(let i=0,j=0;i<imagery.bytes.length;i+=3,j+=4){
        rgba[j]=imagery.bytes[i];rgba[j+1]=imagery.bytes[i+1];rgba[j+2]=imagery.bytes[i+2];rgba[j+3]=255;
    }
    const texture=new T.DataTexture(rgba,imagery.width,imagery.height,T.RGBAFormat);
    texture.colorSpace=T.SRGBColorSpace;texture.minFilter=T.LinearFilter;texture.magFilter=T.LinearFilter;
    texture.needsUpdate=true;
    const [w,s,e,n]=imagery.bbox,[minX,minZ]=world.projection.toWorld([w,n]),[maxX,maxZ]=world.projection.toWorld([e,s]);
    return {texture,extent:[minX,minZ,maxX,maxZ]};
}
export function createMaterials(T,world,terrain,imagery,initialMode="focus"){
    const mask=makeWardMask(T,world,terrain.extent);
    const satellite=satelliteTexture(T,world,imagery);
    const mode={value:SCENE_MODES[initialMode]??0};
    const contextVisible={value:world.contextGround?1:0};
    const facades={value:1},contact={value:1};
    const materials=new Map();
    function get(layer,exterior=false){
        const key=layer+":"+exterior;
        if(materials.has(key))return materials.get(key);
        const architecture=layer.startsWith("building-");
        const botanical=["tree-bark","tree-foliage"].includes(layer);
        const keyColour=layer.startsWith("bridge-")?layer.slice(7):layer;
        const depth=depthStyle(layer);
        const material=new T.MeshStandardMaterial({color:architecture||botanical?"#ffffff":PALETTE[keyColour]||COLOURS[keyColour]||"#aeb8b7",
            vertexColors:architecture||botanical,side:T.DoubleSide,
            roughness:layer==="water"?.38:layer==="building-glass"?.32:.86,metalness:0,
            polygonOffset:depth.polygonOffset,polygonOffsetFactor:depth.polygonOffset?-1:0,polygonOffsetUnits:depth.units});
        const uniforms={
            uWardMask:{value:mask},uSatellite:{value:satellite?.texture||mask},
            uMapExtent:{value:new T.Vector4(...terrain.extent)},uImageExtent:{value:new T.Vector4(...(satellite?.extent||terrain.extent))},
            uHasImagery:{value:satellite?1:0},uContextVisible:contextVisible,uExterior:{value:exterior?1:0},
            uGround:{value:layer==="ground"?1:0},uBuilding:{value:["building-wall","building-glass"].includes(layer)?1:0},
            uArchitecture:{value:architecture?1:0},uBotanical:{value:botanical?1:0},uFacades:facades,uContact:contact,
            uSurface:{value:["ground","landuse","vegetation","mangrove","water"].includes(layer)?1:0},
            uSceneMode:mode,uTint:{value:new T.Color("#8eb5c5")}
        };
        material.onBeforeCompile=shader=>{
            Object.assign(shader.uniforms,uniforms);
            shader.vertexShader=shader.vertexShader.replace("#include <common>","#include <common>\n"+vertexCommon)
                .replace("#include <begin_vertex>","#include <begin_vertex>\nvec4 urbanLocal=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nurbanLocal=instanceMatrix*urbanLocal;\n#endif\nvUrbanPosition=(modelMatrix*urbanLocal).xyz;\nvUrbanUv=uv;\nvUrbanNormal=normal;");
            shader.fragmentShader=shader.fragmentShader.replace("#include <common>","#include <common>\n"+fragmentCommon)
                .replace("#include <color_fragment>","#include <color_fragment>\n"+colourFragment);
        };
        material.customProgramCacheKey=()=>"cw60-urban-material-v5";
        materials.set(key,material);return material;
    }
    return {get,setDetail(settings){facades.value=settings.facades?1:0;contact.value=settings.contact?1:0;},setMode(name){if(Object.hasOwn(SCENE_MODES,name))mode.value=SCENE_MODES[name];},
        setContextVisible(visible){contextVisible.value=visible&&world.contextGround?1:0;},
        dispose(){for(const material of materials.values())material.dispose();mask.dispose();satellite?.texture.dispose();}};
}
