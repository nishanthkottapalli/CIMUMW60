/** Presentation geography: do not mutate the acquisition snapshot or report coordinates. */
import {bounds, points, parts, lines, membership, buffered} from "./geography.mjs";
import {regionExtent} from "./mumbai-context.mjs";
import {physicalBuildings} from "./geometry/building-parts.mjs";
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
/** Separate local detail and regional orientation geometry from jurisdiction.
 * Partition at the known core extent to avoid duplicate OSM/tile surfaces.
 * The outer extent is a coverage rectangle, never a new ward boundary.
 */
const rect=([w,s,e,n])=>[[[w,s],[e,s],[e,n],[w,n],[w,s]]];
const intersectionBox=(a,b)=>[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
const validBox=b=>b[0]<b[2]&&b[1]<b[3];
const containsBox=(a,b)=>a[0]<=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]>=b[3];
function contextCandidate(f){
    const {layer,tags}=f.properties,kind=f.geometry.type;
    if(["road","footpath"].includes(layer))return lines(f.geometry).length>0||parts(f.geometry).length>0;
    if(layer==="barrier")return lines(f.geometry).length>0;
    if(["building","landuse"].includes(layer))return parts(f.geometry).length>0;
    if(layer==="water")return !!(lines(f.geometry).length||parts(f.geometry).length);
    if(layer==="tree")return kind==="Point"||lines(f.geometry).length>0;
    return layer==="poi"&&kind==="Point"&&!!(tags?.name||tags?.["name:en"]);
}
function outsideFeatures(world,boolean,features,extent,polygons,regional=false){
    if(!polygons.length)return [];
    const mask={type:"Feature",properties:{context:true},geometry:{type:"MultiPolygon",coordinates:polygons}};
    const clipped=clipWardWorld({...world,ward:mask,bounds:extent,vectors:{...world.vectors,features:features.filter(contextCandidate)}},boolean.intersection);
    return clipped.vectors.features.filter(f=>f.geometry.type!=="Point"||membership(f.geometry.coordinates,world.ward)==="outside")
        .map(f=>({...f,properties:{...f.properties,context:true,regional}}));
}
export function contextualWardWorld(world,boolean){
    const interior=world?.ward?clipWardWorld({...world,vectors:{...world.vectors,features:world.vectors.features.filter(f=>f.properties.reviewedScope!=="context")}},boolean.intersection):null;
    if(!interior)return null;
    const requested=buffered(world.ward,300);
    const actual=world.contextExtent||buffered(world.ward,80);
    const local=intersectionBox(requested,actual);
    if(!validBox(local))return {...interior,contextFeatures:[],contextBounds:null,contextGround:null};
    const boundary=parts(world.ward.geometry);
    const localOutside=boolean.difference([rect(local)],boundary);
    const localFeatures=outsideFeatures(world,boolean,world.vectors.features,local,localOutside);
    let extent=local,contextFeatures=localFeatures,extended=false;
    const region=world.regionalContext;
    if(region){
        const wide=intersectionBox(regionExtent(world.ward),region.bbox);
        if(validBox(wide)&&containsBox(wide,local)){
            // Only use regional detail outside the local source coverage.
            const exterior=boolean.difference([rect(wide)],[rect(local)],boundary);
            const extra=outsideFeatures(world,boolean,region.features,wide,exterior,true)
                .filter(f=>f.geometry.type!=="Point"||!containsBox(local,[...f.geometry.coordinates,...f.geometry.coordinates]));
            contextFeatures=[...localFeatures,...extra];extent=wide;extended=extra.length>0;
        }
    }
    const ground=boolean.difference([rect(extent)],boundary);
    const architecture=physicalBuildings(world,boolean,local,localOutside,contextFeatures.filter(f=>f.properties.regional));
    return {...interior,architecture,contextFeatures,contextBounds:extent,contextExtended:extended,
        contextGround:ground.length?{type:"MultiPolygon",coordinates:ground}:null};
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
