/** Presentation geography: do not mutate the acquisition snapshot or report coordinates. */
import {bounds, points, parts, lines, membership, buffered} from "./geography.mjs";
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0], sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const equal=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<1e-10;
const overlaps=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const segmentBox=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
const admitted=(p,ward)=>["inside","boundary"].includes(membership(p,ward));
function edgesOf(ward){
    return parts(ward.geometry).flatMap(p=>p.flatMap(r=>r.slice(1).map((b,i)=>({a:r[i],b,box:segmentBox(r[i],b)}))));
}
function cuts(a,b,edges){
    const r=sub(b,a),rr=r[0]**2+r[1]**2,box=segmentBox(a,b),ts=[0,1];
    if(!rr)return ts;
    for(const e of edges){
        if(!overlaps(box,e.box))continue;
        const s=sub(e.b,e.a),q=sub(e.a,a),d=cross(r,s);
        if(Math.abs(d)>1e-12*Math.sqrt(rr*(s[0]**2+s[1]**2))){
            const t=cross(q,s)/d,u=cross(q,r)/d;
            if(t>0&&t<1&&u>=-1e-10&&u<=1+1e-10)ts.push(t);
        }else if(Math.abs(cross(q,r))<=1e-10*Math.sqrt(rr)){
            for(const p of [e.a,e.b]){
                const v=sub(p,a),t=(v[0]*r[0]+v[1]*r[1])/rr;
                if(t>0&&t<1)ts.push(t);
            }
        }
    }
    return ts.sort((a,b)=>a-b).filter((t,i,a)=>!i||t-a[i-1]>1e-10);
}
function clipLine(line,ward,edges){
    const output=[];let current=null;
    for(let i=1;i<line.length;i++){
        const a=line[i-1],b=line[i];if(equal(a,b))continue;
        const ts=cuts(a,b,edges);
        for(let j=1;j<ts.length;j++){
            const lo=ts[j-1],hi=ts[j];
            if(!admitted(lerp(a,b,(lo+hi)/2),ward)){current=null;continue;}
            const start=lerp(a,b,lo),end=lerp(a,b,hi);if(equal(start,end))continue;
            if(current&&equal(current.at(-1),start))current.push(end);
            else{current=[start,end];output.push(current);}
        }
    }
    return output;
}
/** Exact centreline and footprint clipping, including concavity, holes and islands. */
export function clipWardWorld(world, intersection){
    if(!world?.ward)return null;
    const ward=world.ward,extent=world.bounds,edges=edgesOf(ward),features=[],warnings=[];
    for(const feature of world.vectors.features){
        try{
            const g=feature.geometry,ps=points(g);if(!ps.length)continue;
            const box=bounds(ps);if(!overlaps(box,extent))continue;
            if(g.type==="Point"){if(admitted(g.coordinates,ward))features.push(feature);continue;}
            const candidates=edges.filter(e=>overlaps(box,e.box));
            if(!candidates.length){if(admitted(ps[0],ward))features.push(feature);continue;}
            let geometry;
            if(lines(g).length){
                const clipped=lines(g).flatMap(l=>clipLine(l,ward,candidates));if(!clipped.length)continue;
                geometry=clipped.length===1?{type:"LineString",coordinates:clipped[0]}:{type:"MultiLineString",coordinates:clipped};
            }else if(parts(g).length){
                const clipped=intersection(parts(g),parts(ward.geometry));if(!clipped.length)continue;
                geometry=clipped.length===1?{type:"Polygon",coordinates:clipped[0]}:{type:"MultiPolygon",coordinates:clipped};
            }else continue;
            features.push({...feature,geometry});
        }catch(error){if(warnings.length<30)warnings.push(String(feature.id)+": "+error.message);}
    }
    return {...world,wardClipped:true,boundaryOnly:features.length===0,
        vectors:{...world.vectors,features,warnings:[...(world.vectors.warnings||[]),...warnings]}};
}
/** Separate orientation-only context from jurisdiction. The acquisition bounds
 * are not a ward and the original electoral geometry is never expanded.
 */
export function contextualWardWorld(world,boolean){
    const interior=world?.ward?clipWardWorld({...world,vectors:{...world.vectors,features:world.vectors.features.filter(f=>f.properties.reviewedScope!=="context")}},boolean.intersection):null;
    if(!interior)return null;
    const requested=buffered(world.ward,300);
    const actual=world.contextExtent||buffered(world.ward,80);
    const extent=[Math.max(requested[0],actual[0]),Math.max(requested[1],actual[1]),
        Math.min(requested[2],actual[2]),Math.min(requested[3],actual[3])];
    if(extent[0]>=extent[2]||extent[1]>=extent[3])return {...interior,contextFeatures:[]};
    const [w,s,e,n]=extent;
    const rectangle=[[[w,s],[e,s],[e,n],[w,n],[w,s]]];
    const outside=boolean.difference([rectangle],parts(world.ward.geometry));
    if(!outside.length)return {...interior,contextFeatures:[]};
    const mask={type:"Feature",properties:{context:true},geometry:{type:"MultiPolygon",coordinates:outside}};
    const candidates=world.vectors.features.filter(f=>{
        const {layer,tags}=f.properties,kind=f.geometry.type;
        if(["road","footpath","water"].includes(layer))return lines(f.geometry).length||layer==="water"&&parts(f.geometry).length;
        if(layer==="tree")return kind==="Point"||lines(f.geometry).length;
        if(layer==="landuse")return ["park","garden","wood","forest","grass","grassland","scrub","wetland","village_green","recreation_ground"].some(v=>Object.values(tags||{}).includes(v));
        return layer==="poi"&&!!(tags?.name||tags?.["name:en"]);
    });
    const clipped=clipWardWorld({...world,ward:mask,bounds:extent,vectors:{...world.vectors,features:candidates}},boolean.intersection);
    const contextFeatures=clipped.vectors.features.filter(f=>f.geometry.type!=="Point"||membership(f.geometry.coordinates,world.ward)==="outside")
        .map(f=>({...f,properties:{...f.properties,context:true}}));
    return {...interior,contextFeatures,contextBounds:extent};
}
export async function wardDisplayWorld(world){
    if(!world?.ward)return null;
    if(world.wardClipped)return world;
    if(!world.vectors.features.length)return {...world,wardClipped:true};
    await import("../vendor/polygon-clipping/polygon-clipping.umd.min.js");
    const boolean=globalThis.polygonClipping;
    if(typeof boolean?.intersection!=="function"||typeof boolean?.difference!=="function")throw Error("Ward clipping engine unavailable");
    return contextualWardWorld(world,boolean);
}
export const insideDisplayWard=(world,point)=>!!world?.ward&&Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)&&admitted(point,world.ward);
