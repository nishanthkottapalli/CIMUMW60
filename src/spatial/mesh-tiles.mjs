/** Camera-driven mesh residency for exterior buildings and individual trees.
 * Source vectors remain resident for search, 2D and analysis. Geometry is
 * owned by exactly one tile; whole footprints never get sliced at tile seams.
 */
import {metreBounds} from "./spatial-index.mjs";
import {buildingSpec} from "../geometry/building-spec.mjs";
import {treeDimensions} from "../map-style.mjs";

export function streamable(feature){
    return feature.properties.layer==="building"&&["Polygon","MultiPolygon"].includes(feature.geometry.type) ||
        feature.properties.layer==="tree"&&feature.geometry.type==="Point";
}
function envelope(feature,project,minY,maxY){
    const box=metreBounds(feature.geometry,project);
    if(!box)throw Error("Invalid mesh tile feature");
    const tree=feature.properties.layer==="tree",tags=feature.properties.tags||{};
    const dimensions=tree?treeDimensions(tags):null;
    const pad=tree?dimensions.crown*.7+1:1;
    const height=tree?dimensions.height+1:buildingSpec(tags).total;
    return [box[0]-pad,minY,box[1]-pad,box[2]+pad,maxY+height,box[3]+pad];
}
function unionBox(a,b){
    return a?[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.min(a[2],b[2]),Math.max(a[3],b[3]),Math.max(a[4],b[4]),Math.max(a[5],b[5])]:b.slice();
}
export function meshTileCatalogue(features,project,{cellSize=400,maxFeatures=96,minY=0,maxY=0}={}){
    if(!(cellSize>0)||!Number.isInteger(maxFeatures)||maxFeatures<1)throw Error("Invalid mesh tile sizing");
    const cells=new Map();
    for(const [index,feature] of features.entries()){
        if(!streamable(feature))throw Error("Unexpected streamed feature");
        const bounds=envelope(feature,project,minY,maxY);
        const x=Math.floor((bounds[0]+bounds[3])/2/cellSize),z=Math.floor((bounds[2]+bounds[5])/2/cellSize);
        const key=x+":"+z;
        if(!cells.has(key))cells.set(key,[]);
        cells.get(key).push({index,feature,bounds});
    }
    const tiles=[];
    for(const [key,rows] of [...cells].sort(([a],[b])=>a.localeCompare(b))){
        for(let i=0;i<rows.length;i+=maxFeatures){
            const batch=rows.slice(i,i+maxFeatures);
            tiles.push({id:key+":"+i/maxFeatures,bounds:batch.reduce((b,row)=>unionBox(b,row.bounds),null),
                entries:batch.map(row=>row.index),features:batch.map(row=>row.feature)});
        }
    }
    return tiles;
}
/** Bounded inactive cache; never evict a visible tile merely to meet a cap.
 * The caller controls the number of new mesh builds per frame.
 */
export function meshResidency(tiles,{build,show,release,maxInactive=16}){
    const resident=new Map();let sequence=0,disposed=false,evictions=0,builds=0,pending=0;
    function update(visible,priority=()=>0,budget=4){
        if(disposed)return {pending:0,active:0,resident:0,total:tiles.length,evictions,builds,changed:false};
        const required=tiles.filter(visible).sort((a,b)=>priority(a)-priority(b)||a.id.localeCompare(b.id));
        const ids=new Set(required.map(t=>t.id));let changed=false;
        for(const [id,row] of resident){
            const active=ids.has(id);
            if(active!==row.active){show(row.value,active);row.active=active;changed=true;}
            if(active)row.used=++sequence;
        }
        let remaining=Math.max(0,budget);
        for(const tile of required){
            if(resident.has(tile.id)||remaining<=0)continue;
            const value=build(tile);remaining--;
            resident.set(tile.id,{value,active:true,used:++sequence});
            show(value,true);builds++;changed=true;
        }
        const inactive=[...resident].filter(([,row])=>!row.active).sort((a,b)=>a[1].used-b[1].used||a[0].localeCompare(b[0]));
        while(inactive.length>maxInactive){
            const [id,row]=inactive.shift();release(row.value);resident.delete(id);evictions++;changed=true;
        }
        pending=required.reduce((n,t)=>n+(!resident.has(t.id)?1:0),0);
        return {pending,active:required.length-pending,resident:resident.size,total:tiles.length,evictions,builds,changed};
    }
    return {update,get pending(){return pending;},activeValues(){return [...resident.values()].filter(r=>r.active).map(r=>r.value);},
        dispose(){if(disposed)return;disposed=true;for(const row of resident.values())release(row.value);resident.clear();pending=0;}};
}
