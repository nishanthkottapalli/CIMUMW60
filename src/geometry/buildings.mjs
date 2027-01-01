/** Source footprints and measured/estimated OSM heights; no invented architecture. */
import {shapeFor} from "./shapes.mjs";
import {height} from "../geography.mjs";
export function buildingGeometry(T,polygon,project,tags,terrain){
    const geometry=new T.ExtrudeGeometry(shapeFor(T,polygon,project),{
        depth:height(tags).value,bevelEnabled:false
    });
    geometry.rotateX(-Math.PI/2);
    const base=Math.min(...polygon[0].map(point=>terrain.sample(...project(point))));
    geometry.translate(0,base,0);
    return geometry;
}
