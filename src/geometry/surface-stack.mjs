/** Stable display-only composition of overlapping polygonal land cover.
 * Keep source features intact for 2D, statistics and HITL. A water/vegetation
 * overlap must never become two different materials competing at one depth.
 */
import {parts} from "../geography.mjs";
import {isVegetation} from "../map-style.mjs";
import {spatialIndex} from "../spatial/spatial-index.mjs";

export function coverMaterial(feature) {
    if(feature.properties.layer==="water")return "water";
    const tags=feature.properties.tags||{};
    if(tags.wetland==="mangrove"||tags.natural==="mangrove")return "mangrove";
    return isVegetation(feature)?"vegetation":"landuse";
}
const priority={landuse:1,vegetation:2,mangrove:3,water:4};
const area=(polygons)=>polygons.reduce((total,poly)=>{
    const ringArea=ring=>{
        const origin=ring[0];let sum=0;
        for(let i=1;i<ring.length;i++){
            const a=ring[i-1],b=ring[i];
            sum+=(a[0]-origin[0])*(b[1]-origin[1])-(b[0]-origin[0])*(a[1]-origin[1]);
        }
        return Math.abs(sum)/2;
    };
    return total+Math.max(0,ringArea(poly[0])-poly.slice(1).reduce((n,r)=>n+ringArea(r),0));
},0);
const unionChunked=(boolean,polygons)=>{
    const chunks=[];
    for(let i=0;i<polygons.length;i+=32)chunks.push(boolean.union(...polygons.slice(i,i+32)));
    return chunks.length===1?chunks[0]:boolean.union(...chunks);
};
function mapPolygons(polygons,fn){return polygons.map(p=>p.map(r=>r.map(fn)));}

// Floating-point boolean operations can leave zero-area slivers and
// nanometre-scale collinear backtracking spikes. Clean only these numerical
// artefacts in metre space; this is NOT geographic generalisation.
const RING_EPSILON_M=1e-6;
const MIN_RING_AREA_M2=1e-7;
function cleanRing(ring){
    const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    const rows=[];
    for(const p of ring.slice(0,-1)){
        if(!rows.length||distance(rows.at(-1),p)>RING_EPSILON_M)rows.push(p);
    }
    if(rows.length>1&&distance(rows[0],rows.at(-1))<=RING_EPSILON_M)rows.pop();
    let changed=true;
    while(changed&&rows.length>=3){
        changed=false;
        for(let i=0;i<rows.length;i++){
            const a=rows[(i+rows.length-1)%rows.length],b=rows[i],c=rows[(i+1)%rows.length];
            const dx=c[0]-a[0],dy=c[1]-a[1],length=Math.hypot(dx,dy);
            // Collinear backtracks may extend beyond the segment. Removing
            // the middle vertex cancels the zero-area spike.
            if(length<=RING_EPSILON_M||
                Math.abs(dx*(b[1]-a[1])-dy*(b[0]-a[0]))/length<=RING_EPSILON_M){
                rows.splice(i,1);changed=true;break;
            }
        }
    }
    if(rows.length<3)return null;
    rows.push(rows[0].slice());
    return area([[rows]])>MIN_RING_AREA_M2?rows:null;
}
export function cleanSurfacePolygons(polygons){
    const result=[];
    for(const polygon of polygons){
        const outer=cleanRing(polygon[0]);if(!outer)continue;
        result.push([outer,...polygon.slice(1).map(cleanRing).filter(Boolean)]);
    }
    return result;
}

function subtractCover(boolean,original,blockers){
    if(!blockers.length)return original;
    // Union of adjacent clipped tiles can be numerically ill-conditioned.
    // Retry directly with the individual masks, then sequentially. All
    // attempts use local metre coordinates, not large longitude offsets.
    try{return boolean.difference(original,unionChunked(boolean,blockers));}
    catch{
        try{return boolean.difference(original,...blockers);}
        catch{
            let remaining=original;
            for(const blocker of blockers){if(!remaining.length)break;remaining=boolean.difference(remaining,blocker);}
            return remaining;
        }
    }
}
export function composeLandCover(features,projection,boolean){
    const isCover=f=>["landuse","water"].includes(f.properties.layer)&&parts(f.geometry).length>0;
    const candidates=features.filter(isCover).map((feature,index)=>{
        const projected=mapPolygons(parts(feature.geometry),projection.toWorld);
        return {feature,index,projected,area:area(projected),material:coverMaterial(feature)};
    });
    candidates.sort((a,b)=>priority[b.material]-priority[a.material]||a.area-b.area||
        String(a.feature.id).localeCompare(String(b.feature.id))||a.index-b.index);
    const records=new Map(candidates.map((row,rank)=>[row.feature,{...row,rank}]));
    const index=spatialIndex(candidates.map(r=>r.feature),projection.toWorld,{cellSize:300});
    const composed=[],warnings=[];let trimmed=0,removed=0;
    // Only subtract successfully composed, higher-priority display features.
    const accepted=new Map();
    for(const row of candidates){
        const original=row.projected;
        if(!original.length||row.area<=0)continue;
        let polygons=original;
        try{
            const blockers=index.query(row.feature.geometry)
                .filter(other=>records.get(other).rank<records.get(row.feature).rank&&accepted.has(other))
                .map(other=>accepted.get(other));
            if(blockers.length)polygons=cleanSurfacePolygons(subtractCover(boolean,original,blockers));
            const remaining=area(polygons);
            if(!polygons.length||remaining<=1e-8){removed++;continue;}
            if(remaining<row.area-1e-6)trimmed++;
            accepted.set(row.feature,polygons);
            const geo=mapPolygons(polygons,projection.toGeo);
            composed.push({...row.feature,geometry:geo.length===1?{type:"Polygon",coordinates:geo[0]}:
                {type:"MultiPolygon",coordinates:geo},properties:{...row.feature.properties,displayCover:row.material}});
        }catch(error){
            // An invalid lower-priority surface cannot be allowed to reintroduce
            // overlapping geometry. The source remains in the analytical inventory.
            if(warnings.length<20)warnings.push(String(row.feature.id)+": "+error.message);
        }
    }
    return {features:[...features.filter(f=>!isCover(f)),...composed],
        stats:{input:candidates.length,output:composed.length,trimmed,removed,skipped:candidates.length-composed.length-removed,warnings}};
}
