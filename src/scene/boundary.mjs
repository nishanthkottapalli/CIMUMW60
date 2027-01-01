import {parts} from "../geography.mjs";
import {clamp} from "../map-camera.mjs";
import {densify} from "../geometry/roads.mjs";

/** Preserve exact boundary vertices; densification only follows terrain. */
export function addWardBoundary(T,world,terrain,groupFor,extentDepth) {
    const projection=world.projection;
    // Static transparent holographic wall, without an additional animation loop.
    const wallHeight=clamp(extentDepth*.025,28,72);
    const wallMaterial=new T.ShaderMaterial({
        transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
        uniforms:{wallHeight:{value:wallHeight},glow:{value:new T.Color("#23f1df")}},
        vertexShader:`attribute float wallProgress; varying float vHeight;
            void main(){vHeight=wallProgress*${wallHeight.toFixed(6)};gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
        fragmentShader:`varying float vHeight;uniform float wallHeight;uniform vec3 glow;
            void main(){float y=clamp(vHeight/wallHeight,0.,1.);
                float wave=cos(y*56.55);
                float aa=max(fwidth(wave),.015);
                float scan=smoothstep(.82-aa,.98+aa,wave)*(1.-smoothstep(.22,1.,aa));
                float edge=pow(1.-y,6.)+pow(y,8.);
                gl_FragColor=vec4(glow,.12+.15*scan+.24*edge);}`
    });
    const railMaterial=new T.LineBasicMaterial({color:"#39ffea",transparent:true,opacity:.95,depthWrite:false});
    for(const polygon of parts(world.ward.geometry)){
        for(const ring of polygon){
            const path=densify(ring.map(projection.toWorld),terrain.active?terrain.spacing:Infinity),vertices=[],progress=[];
            for(let i=1;i<path.length;i++){
                const [a,b]=[path[i-1],path[i]];
                const ha=terrain.sample(...a),hb=terrain.sample(...b);
                vertices.push(a[0],ha+.35,a[1],b[0],hb+.35,b[1],b[0],hb+wallHeight,b[1],
                    a[0],ha+.35,a[1],b[0],hb+wallHeight,b[1],a[0],ha+wallHeight,a[1]);
                progress.push(0,0,1,0,1,1);
            }
            const geometry=new T.BufferGeometry();
            geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
            geometry.setAttribute("wallProgress",new T.Float32BufferAttribute(progress,1));
            const curtain=new T.Mesh(geometry,wallMaterial);
            curtain.renderOrder=20;groupFor("boundary").add(curtain);
            for(const y of [.36,wallHeight]){
                const rail=new T.Line(new T.BufferGeometry().setFromPoints(path.map(([x,z])=>new T.Vector3(x,terrain.sample(x,z)+y,z))),railMaterial);
                rail.renderOrder=21;groupFor("boundary").add(rail);
            }
        }
    }
}
