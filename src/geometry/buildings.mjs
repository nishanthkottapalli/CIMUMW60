/** Source-derived building envelopes, roof caps and metre-space facade UVs. */
import {buildingSpec} from "./building-spec.mjs";
import {roofPlan,wallRing} from "./building-roofs.mjs";
import {buildingAppearance} from "../materials/building-palette.mjs";

function meshGeometry(T,positions,uvs,colour) {
    const geometry=new T.BufferGeometry();
    geometry.setAttribute("position",new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute("uv",new T.Float32BufferAttribute(uvs,2));
    const c=new T.Color(colour),colors=new Float32Array(positions.length);
    for(let i=0;i<colors.length;i+=3){colors[i]=c.r;colors[i+1]=c.g;colors[i+2]=c.b;}
    geometry.setAttribute("color",new T.BufferAttribute(colors,3));
    geometry.computeVertexNormals();
    return geometry;
}
function appendTriangle(positions,uvs,a,b,c,ua,ub,uc) {
    positions.push(...a,...b,...c);uvs.push(...ua,...ub,...uc);
}
function cap(T,patch,base,heightAt,positions,uvs,up=true) {
    const contour=patch[0].map(([x,z])=>new T.Vector2(x,z));
    const holes=patch.slice(1).map(r=>r.map(([x,z])=>new T.Vector2(x,z)));
    const points=patch.flat();
    for(const face of T.ShapeUtils.triangulateShape(contour,holes)){
        const vertices=face.map(i=>points[i]);
        const cross=(vertices[1][0]-vertices[0][0])*(vertices[2][1]-vertices[0][1])-
            (vertices[1][1]-vertices[0][1])*(vertices[2][0]-vertices[0][0]);
        if((up&&cross>0)||(!up&&cross<0))[vertices[1],vertices[2]]=[vertices[2],vertices[1]];
        appendTriangle(positions,uvs,...vertices.map(p=>[p[0],base+heightAt(p),p[1]]),...vertices);
    }
}
export function buildingMeshes(T,polygon,project,tags,terrain,identity="",exposure=null) {
    // Deterministic representative texture phase; floor and bay alignment stay intact.
    let hash=0;for(const ch of String(identity))hash=(Math.imul(hash,31)+ch.charCodeAt(0))>>>0;
    const facadePhase=(hash%4)*3;
    const footprint=polygon.map(r=>r.map(project));
    const spec=buildingSpec(tags),plan=roofPlan(footprint,spec,tags),appearance=buildingAppearance(tags);
    const ground=Math.min(...footprint[0].map(p=>terrain.sample(...p)));
    const base=ground+spec.base;
    const walls=[],wallUV=[],roofs=[],roofUV=[],front=[],frontUV=[];
    const retail=spec.base===0&&(tags.building==="retail"||!!tags.shop||tags["building:use"]==="retail");
    const frontTop=base+Math.min(spec.floorPitch,Math.max(0,spec.eave-spec.base));
    for(const [ri,ring0] of plan.rings.entries()){
        const ring=wallRing(ring0,plan);
        // For X/Z geometry, a counter-clockwise exterior makes these
        // triangles face outward. Holes use the opposite winding.
        let signed=0;
        for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length];signed+=a[0]*b[1]-b[0]*a[1];}
        const path=((ri===0&&signed<0)||(ri>0&&signed>0))?ring.slice().reverse():ring;
        let distance=0;
        for(let i=0;i<path.length;i++){
            const a=path[i],b=path[(i+1)%path.length],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
            if(length<1e-7)continue;
            const ah=ground+plan.heightAt(a),bh=ground+plan.heightAt(b);
            const p=[a[0],base,a[1]],q=[b[0],base,b[1]],r=[b[0],bh,b[1]],s=[a[0],ah,a[1]];
            // UV.x is metres; UV.y is floor units, so windows align with levels.
            // Fit an integral number of representative bays to each wall;
            // no partial window from the adjacent wall wraps around a corner.
            const u=facadePhase,v=facadePhase+Math.max(1,Math.round(length/3))*3,va=(ah-base)/spec.floorPitch,vb=(bh-base)/spec.floorPitch;
            const clipped=exposure?.wall(a,b,base,ah,bh);
            if(clipped===null||clipped===undefined){
                // Use the same triangulation path for retail and plain walls.
                emitWall([[[0,base],[length,base],[length,bh],[0,ah],[0,base]]]);
            }else for(const patch of clipped)emitWall(patch);
            function emitWall(patch){
                // Tessellate in the original wall plane. Preserve UV phase
                // and height from the original source wall, not the cut face.
                const rings=patch.map(ring=>ring.slice(0,-1));
                if(!rings[0]||rings[0].length<3)return;
                const vertices=rings.flat(),faces=T.ShapeUtils.triangulateShape(rings[0].map(p=>new T.Vector2(...p)),rings.slice(1).map(r=>r.map(p=>new T.Vector2(...p))));
                const lerp=(a,b,t)=>a+(b-a)*t;
                function emit(poly,lower){
                    if(poly.length<3)return;
                    for(let j=1;j<poly.length-1;j++){
                        let triangle=[poly[0],poly[j],poly[j+1]];
                        const [A,B,C]=triangle,sign=(B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0]);
                        if(Math.abs(sign)<1e-9)continue;
                        if(sign>0)triangle=[A,C,B];
                        const positions=triangle.map(([x,y])=>[lerp(a[0],b[0],x/length),y,lerp(a[1],b[1],x/length)]);
                        const tex=triangle.map(([x,y])=>[lerp(u,v,x/length),(y-base)/spec.floorPitch]);
                        appendTriangle(lower?front:walls,lower?frontUV:wallUV,...positions,...tex);
                    }
                }
                function clipHeight(poly,below){
                    const result=[];
                    for(let i=0;i<poly.length;i++){
                        const p=poly[i],q=poly[(i+1)%poly.length],pin=below?p[1]<=frontTop:p[1]>=frontTop,qin=below?q[1]<=frontTop:q[1]>=frontTop;
                        if(pin)result.push(p);
                        if(pin!==qin)result.push([lerp(p[0],q[0],(frontTop-p[1])/(q[1]-p[1])),frontTop]);
                    }
                    return result;
                }
                for(const face of faces){
                    const tri=face.map(i=>vertices[i]);
                    if(retail&&frontTop>base){emit(clipHeight(tri,true),true);emit(clipHeight(tri,false),false);}
                    else emit(tri,false);
                }
            }
            distance+=length;
        }
    }
    for(const patch of plan.patches){
        const visible=plan.kind==="flat"?exposure?.cap(patch,ground+spec.total,true):null;
        for(const region of visible??[patch])cap(T,region,ground,plan.heightAt,roofs,roofUV);
    }
    // Raised underside: only the exposed part remains.
    if(spec.base>0){
        const visible=exposure?.cap(plan.rings,base,false);
        for(const region of visible??[plan.rings])cap(T,region,ground,()=>spec.base,roofs,roofUV,false);
    }
    const items=[];
    if(walls.length)items.push({geometry:meshGeometry(T,walls,wallUV,appearance.wallColour),material:appearance.material,texture:appearance.textures.wall});
    if(front.length)items.push({geometry:meshGeometry(T,front,frontUV,appearance.wallColour),material:"building-wall",texture:"retail-front"});
    if(roofs.length)items.push({geometry:meshGeometry(T,roofs,roofUV,appearance.roofColour),material:"building-roof",texture:appearance.textures.roof});
    return {items,spec,roof:plan.kind,roofFallback:plan.fallback,appearance};
}
