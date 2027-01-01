/** Determine which building surfaces are exposed, without changing the
 * source footprints, heights, picking identities or jurisdiction.
 *
 * Walls are clipped in (edge metres, height metres) coordinates. Neighbours
 * are conservatively treated as solid only up to their eave. Flat caps are
 * clipped against covering volumes. The same catalogue is used across
 * interior/context and streamed tiles. No arbitrary polygon depth offset.
 */
import {parts} from "../geography.mjs";
import {spatialIndex} from "../spatial/spatial-index.mjs";
import {buildingSpec} from "./building-spec.mjs";
import {roofPlan,openRing} from "./building-roofs.mjs";
const EPS=1e-6,PROBE=.001;
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
function insideRing(p,ring){
    let hit=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const a=ring[i],b=ring[j];
        if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;
    }
    return hit;
}
const inside=(p,polygon)=>insideRing(p,polygon[0])&&!polygon.slice(1).some(r=>insideRing(p,r));
const closed=ring=>[...openRing(ring),openRing(ring)[0]];
function subtract(boolean,subject,masks){
    if(!masks.length)return subject;
    // Sequential fallback avoids a failing union taking out entire surfaces.
    try{return boolean.difference(subject,...masks);}
    catch{let result=subject;for(const mask of masks){if(!result.length)break;result=boolean.difference(result,mask);}return result;}
}
function edgeCuts(a,b,polygon){
    const d=sub(b,a),dd=dot(d,d),cuts=[0,1];
    for(const raw of polygon){
        const ring=openRing(raw);
        for(let i=0;i<ring.length;i++){
            const c=ring[i],e=ring[(i+1)%ring.length],v=sub(e,c),ac=sub(c,a),den=cross(d,v);
            if(Math.abs(den)<EPS){
                if(Math.abs(cross(ac,d))/Math.sqrt(dd)<PROBE){
                    cuts.push(dot(ac,d)/dd,dot(sub(e,a),d)/dd);
                }
            }else{
                const t=cross(ac,v)/den,u=cross(ac,d)/den;
                if(u>=-EPS&&u<=1+EPS)cuts.push(t);
            }
        }
    }
    return cuts.filter(t=>t>=0&&t<=1).sort((a,b)=>a-b).filter((t,i,arr)=>!i||t-arr[i-1]>EPS);
}
const rect=(a,b,c,d)=>[[[a,b],[c,b],[c,d],[a,d],[a,b]]];
function boundarySegments(record,a,b){
    const delta=sub(b,a),len=Math.hypot(...delta),normal=[delta[1]/len,-delta[0]/len];
    const masks=[];
    for(const other of record.neighbours){
        if(other.solidTop<=record.base+EPS||other.base>=record.top-EPS)continue;
        const cuts=edgeCuts(a,b,other.polygon);
        for(let i=1;i<cuts.length;i++){
            const lo=cuts[i-1],hi=cuts[i],p=mix(a,b,(lo+hi)/2);
            const outward=[p[0]+normal[0]*PROBE,p[1]+normal[1]*PROBE];
            const inward=[p[0]-normal[0]*PROBE,p[1]-normal[1]*PROBE];
            // Shared opposing walls and internal walls are hidden. Identical
            // outward faces use one deterministic owner at the same height.
            if(inside(outward,other.polygon)||(other.rank<record.rank&&inside(inward,other.polygon))){
                const low=Math.max(record.base,other.base),high=Math.min(record.top,other.solidTop);
                if(high>low+EPS)masks.push(rect(lo*len,low,hi*len,high));
            }
        }
    }
    return masks;
}
export function buildExposureCatalogue(features,project,terrain,boolean){
    const records=[],byFeature=new Map(),stats={volumes:0,neighbourPairs:0,wallClips:0,capClips:0,warnings:0};
    for(const f of features){
        if(f.properties.layer!=="building")continue;
        const rows=[];
        for(const [index,geo] of parts(f.geometry).entries()){
            const polygon=geo.map(r=>r.map(project)),tags=f.properties.tags||{},spec=buildingSpec(tags);
            const plan=roofPlan(polygon,spec,tags),ground=Math.min(...polygon[0].map(p=>terrain.sample(...p)));
            const record={feature:f,index,polygon:polygon.map(closed),plan,base:ground+spec.base,top:ground+spec.total,
                solidTop:ground+(plan.kind==="flat"?spec.total:spec.eave),
                geometry:{type:"Polygon",coordinates:polygon.map(closed)},neighbours:[]};
            if(!Number.isFinite(record.base)||record.top-record.base<=EPS){rows.push(null);continue;}
            rows.push(record);records.push(record);
        }
        byFeature.set(f,rows);
    }
    records.sort((a,b)=>String(a.feature.id).localeCompare(String(b.feature.id))||a.index-b.index);
    records.forEach((record,rank)=>record.rank=rank);
    stats.volumes=records.length;
    const index=spatialIndex(records,p=>p,{cellSize:100});
    // Query a very small guard band for exact shared edges at tile seams.
    for(const record of records){
        const ps=record.polygon.flat(),xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);
        const bounds=[Math.min(...xs)-PROBE,Math.min(...ys)-PROBE,Math.max(...xs)+PROBE,Math.max(...ys)+PROBE];
        record.neighbours=index.query({type:"Polygon",coordinates:rect(...bounds)}).filter(row=>row!==record&&row.top>=record.base-EPS&&row.base<=record.top+EPS);
        stats.neighbourPairs+=record.neighbours.length;
    }
    return {stats,get(feature,i){const record=byFeature.get(feature)?.[i];if(!record||!record.neighbours.length)return null;
        return {
            wall(a,b,low,highA,highB){
                const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
                const subject=[[[0,low],[len,low],[len,highB],[0,highA],[0,low]]];
                try{
                    const masks=boundarySegments(record,a,b);
                    if(!masks.length)return null;
                    const result=subtract(boolean,[subject],masks);stats.wallClips++;return result;
                }catch{stats.warnings++;return null;}
            },
            cap(patch,height,up){
                const subject=[patch.map(closed)],masks=[];
                for(const other of record.neighbours){
                    // Only subtract conservative occupied solid volume. Equal
                    // caps get one owner. A raised volume starting at the cap
                    // hides it from above; its underside is hidden from below.
                    const covers=up?
                        other.base<=height+EPS&&(other.solidTop>height+EPS||
                        other.solidTop>=height-EPS&&other.rank<record.rank):
                        other.solidTop>=height-EPS&&(other.base<height-EPS||
                        other.base<=height+EPS&&other.rank<record.rank);
                    if(covers)masks.push([other.polygon]);
                }
                if(!masks.length)return null;
                try{const result=subtract(boolean,subject,masks);stats.capClips++;return result.map(poly=>poly.map(openRing));}
                catch{stats.warnings++;return null;}
            }
        };
    }};
}
