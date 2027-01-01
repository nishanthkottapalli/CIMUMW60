/** Original, deterministic, tileable material maps in linear colour space.
 * No copied basemap images, photographs or remote textures. The RGB values
 * multiply mapped material colours; the height channel is illustrative bump.
 */
const SIZE=256;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const wrap=(x,n)=>((x%n)+n)%n;
const hash=(x,y,seed)=>{
    let h=Math.imul(x+seed,374761393)^Math.imul(y+seed,668265263);
    h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;
};
function noise(x,y,n,seed){
    const a=Math.floor(x*n),b=Math.floor(y*n),u=smooth(x*n-a),v=smooth(y*n-b);
    const at=(i,j)=>hash(wrap(i,n),wrap(j,n),seed);
    return mix(mix(at(a,b),at(a+1,b),u),mix(at(a,b+1),at(a+1,b+1),u),v);
}
const frac=v=>v-Math.floor(v);
const grey=v=>[v,v,v];
function tileEdge(x,y,cols,rows){
    const row=Math.floor(y*rows),u=frac(x*cols+(row%2)*.5),v=frac(y*rows);
    return Math.min(u,1-u,v,1-v);
}
function facade(kind,x,y,n){
    // Four bays and four levels per tile. UV.y is in floor units.
    const bx=frac(x*4),by=frac(y*4);
    const bay=Math.floor(x*4),floor=Math.floor(y*4);
    const age=noise(x,y,8,73),streak=noise(x,y,32,29)*.08+noise(x,y,4,31)*.05;
    let value=.93-.16*age-streak+(n-.5)*.12,bump=.65+(n-.5)*.1;
    if(kind==="brick"){
        const joint=tileEdge(x,y,32,48);
        value=joint<.065?.60:.86-.16*noise(x,y,32,84)+(n-.5)*.1;
        bump=joint<.065?.35:.70;
    }else if(kind==="stone"){
        const joint=tileEdge(x,y,12,16);value=joint<.04?.58:.88+(n-.5)*.17;bump=joint<.04?.40:.72;
    }else if(kind==="wood"||kind==="metal-wall"){
        const seam=frac(x*(kind==="wood"?40:20));value=.82+(n-.5)*.12-(seam<.08?.20:0);bump=seam<.08?.4:.72;
    }
    if(kind==="plain"||kind==="metal-wall")return {rgb:grey(value),height:bump};
    // Recessed representative glazing, frames, lintels and projecting
    // slab bands are material detail only, not actual apartment geometry.
    if(kind==="retail-front"){
        // A generic shop bay, no brand, sign text or asserted entrance.
        if(by>.78&&by<.94)return {rgb:grey(.66+.08*n),height:.70};
        if(by>.08&&by<.75&&bx>.10&&bx<.90){
            if(Math.abs(bx-.5)<.018||bx<.14||bx>.86)return {rgb:grey(.58),height:.72};
            return {rgb:[.17+.08*n,.24+.08*n,.28+.08*n],height:.25};
        }
        return {rgb:grey(.82+.08*n),height:.65};
    }
    const glass=kind==="glass";
    const wx=glass?.09:.17,ex=glass?.91:.82,wy=glass?.09:.29,ey=glass?.92:.82;
    const inWindow=bx>wx&&bx<ex&&by>wy&&by<ey;
    if(inWindow){
        const border=Math.min(bx-wx,ex-bx,by-wy,ey-by);
        if(border<.028||Math.abs(bx-.5)<.012)return {rgb:grey(.62),height:.72};
        const shade=.19+.16*hash(bay,floor,19)+.07*noise(x,y,8,7);
        return {rgb:[shade*.78,shade,shade*1.18],height:.21};
    }
    if(!glass&&by>.16&&by<.23&&bx>.09&&bx<.92)return {rgb:grey(.55+.17*n),height:.84};
    if(by<.055||by>.965)return {rgb:grey(.72+.13*n),height:.77};
    return {rgb:grey(value),height:bump};
}
function horizontal(kind,x,y,n){
    const coarse=noise(x,y,5,23),grain=noise(x,y,48,11);
    let v=.9,h=.55;
    switch(kind){
        case "asphalt":v=.80+.16*n+.07*grain-.065*coarse;h=.50+.17*n;break;
        case "neutral-surface":v=.91+.06*n-.035*coarse;h=.55+.04*n;break;
        case "road-concrete":{
            // Do not invent slab joints or concrete plate orientations.
            v=.84+.10*n+.07*grain-.07*coarse;h=.58+.10*n;break;
        }
        case "pavers":{
            const e=tileEdge(x,y,12,16);v=e<.045?.57:.80+.15*noise(x,y,16,31)+.06*n;h=e<.045?.28:.70;break;
        }
        case "gravel":v=.66+.29*n+.08*grain;h=.35+.45*n;break;
        case "roof-tile":{
            const edge=tileEdge(x,y,16,24);v=edge<.065?.57:.84+.12*n-.07*grain;h=edge<.065?.28:.60+.17*Math.sin(frac(x*16)*Math.PI);break;
        }
        case "roof-metal":{
            const rib=frac(x*18);v=.86+.10*n-(rib<.1?.20:0);h=rib<.1?.40:.70;break;
        }
        case "roof-membrane":v=.82+.10*n-.13*coarse;h=.45+.14*n;break;
        case "roof-concrete":{
            const seam=frac(x*3)<.018||frac(y*3)<.018;v=seam?.66:.91-.22*coarse+.11*grain;h=seam?.32:.55+.14*grain;break;
        }
        case "canopy":case "mangrove-canopy":{
            // Continuous canopy texture on mapped polygons only. This is
            // NOT a set of detected/estimated individual tree crowns.
            const mangrove=kind==="mangrove-canopy";
            const cluster=noise(x,y,mangrove?11:7,116)*.55+noise(x,y,mangrove?27:19,72)*.31+n*.14;
            v=(mangrove?.50:.57)+(mangrove?.50:.43)*cluster;h=.35+.50*cluster;
            return {rgb:[v*(mangrove?.85:.94),v,v*(mangrove?.79:.83)],height:h};
        }
        default:v=.9+.08*n;h=.5+.1*n;
    }
    return {rgb:grey(v),height:h};
}
const FACADE=new Set(["render","brick","stone","glass","wood","metal-wall","plain","retail-front"]);
const HORIZONTAL=new Set(["roof-tile","roof-metal","roof-membrane","roof-concrete","asphalt","road-concrete","neutral-surface","pavers","gravel","canopy","mangrove-canopy"]);
export const TEXTURE_KINDS=Object.freeze([...FACADE,...HORIZONTAL]);
export function textureScale(kind){
    if(FACADE.has(kind))return {repeat:[1/12,1/4],bump:kind==="glass"?.025:.055,roughness:kind==="glass"?.32:.84};
    const metres=kind==="pavers"?4:kind==="asphalt"?4:kind==="gravel"?8:kind==="canopy"||kind==="mangrove-canopy"?18:kind.startsWith("roof-")?9:8;
    return {repeat:[1/metres,1/metres],bump:kind==="asphalt"?.009:kind.includes("canopy")?.12:.025,roughness:kind==="roof-metal"?.48:.9};
}
export function generateSurfaceMaps(kind,size=SIZE){
    if(!TEXTURE_KINDS.includes(kind)||!Number.isInteger(size)||size<32||size>SIZE||(size&(size-1)))throw Error("Invalid material map");
    const colour=new Uint8Array(size*size*4),height=new Uint8Array(size*size*4);
    for(let j=0;j<size;j++)for(let i=0;i<size;i++){
        const x=(i+.5)/size,y=(j+.5)/size,n=hash(i,j,113),k=(j*size+i)*4;
        const sample=FACADE.has(kind)?facade(kind,x,y,n):horizontal(kind,x,y,n);
        for(let c=0;c<3;c++){colour[k+c]=Math.round(clamp(sample.rgb[c])*255);height[k+c]=Math.round(clamp(sample.height)*255);}
        colour[k+3]=height[k+3]=255;
    }
    return {colour,height,size,...textureScale(kind)};
}
export function createTextureLibrary(T){
    const maps=new Map();
    function texture(bytes,size,repeat){
        const t=new T.DataTexture(bytes,size,size,T.RGBAFormat);
        // These are linear multipliers, not encoded sRGB photos.
        t.colorSpace=T.NoColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;
        t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;
        t.repeat.set(...repeat);t.needsUpdate=true;return t;
    }
    return {
        get(kind){
            if(!kind)return null;
            if(!maps.has(kind)){
                const data=generateSurfaceMaps(kind);
                maps.set(kind,{map:texture(data.colour,data.size,data.repeat),bumpMap:texture(data.height,data.size,data.repeat),bump:data.bump,roughness:data.roughness});
            }
            return maps.get(kind);
        },
        get count(){return maps.size;},
        dispose(){for(const value of maps.values()){value.map.dispose();value.bumpMap.dispose();}maps.clear();}
    };
}
