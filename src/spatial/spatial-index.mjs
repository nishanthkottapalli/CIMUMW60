/** A bounded uniform grid over metre-space feature envelopes.
 * A feature spanning many cells is kept in an overflow list, not replicated
 * unboundedly. Queries return candidates only; callers must clip geometry.
 */
import {points} from "../geography.mjs";
export const overlap=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
export function metreBounds(geometry,project){
    const ps=points(geometry);
    if(!ps.length)return null;
    const box=[Infinity,Infinity,-Infinity,-Infinity];
    for(const point of ps){
        const [x,y]=project(point);
        if(!Number.isFinite(x)||!Number.isFinite(y))return null;
        box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
        box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
    }
    return box;
}
export function spatialIndex(features,project,{cellSize=180,maxCells=256}={}){
    if(!Number.isFinite(cellSize)||cellSize<=0||!Number.isInteger(maxCells)||maxCells<1)throw Error("Invalid spatial grid");
    const cells=new Map(),overflow=[],entries=[];
    function range(box){return box.map(v=>Math.floor(v/cellSize));}
    function cellCount([a,b,c,d]){return (c-a+1)*(d-b+1);}
    function eachCell([a,b,c,d],fn){for(let x=a;x<=c;x++)for(let y=b;y<=d;y++)fn(x+":"+y);}
    for(const feature of features){
        const box=metreBounds(feature.geometry,project);if(!box)continue;
        const entry={feature,box};entries.push(entry);
        const grid=range(box);
        if(cellCount(grid)>maxCells){overflow.push(entry);continue;}
        eachCell(grid,key=>{if(!cells.has(key))cells.set(key,[]);cells.get(key).push(entry);});
    }
    return {
        size:entries.length,
        query(geometry){
            const box=metreBounds(geometry,project);if(!box)return [];
            const grid=range(box);
            // Extremely wide or out-of-range views do a bounded linear scan.
            if(cellCount(grid)>Math.max(maxCells*16,cells.size*4))return entries.filter(e=>overlap(e.box,box)).map(e=>e.feature);
            const seen=new Set(overflow);
            eachCell(grid,key=>{for(const entry of cells.get(key)||[])seen.add(entry);});
            return [...seen].filter(e=>overlap(e.box,box)).map(e=>e.feature);
        }
    };
}
