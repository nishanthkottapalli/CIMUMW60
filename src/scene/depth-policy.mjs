import {splitMaterial,ROAD_TEXTURE_PRIORITY} from "../materials/surface-classes.mjs";
/** Orthographic depth interval for the actual projected height slab.
 * Unlike a fixed 50 km far plane, this remains tight as the map zooms.
 */
export function cameraDepthRange({span,elevation,targetY,minY,maxY}){
    const angle=elevation*Math.PI/180,sin=Math.max(.25,Math.sin(angle)),cos=Math.abs(Math.cos(angle));
    // Include the target reference plane even when panned off the terrain.
    const low=Math.min(minY,targetY)-80,high=Math.max(maxY,targetY)+80;
    const half=span*cos/2;
    const distance=Math.max(1200,span*1.6,(high-targetY+half+20)/sin);
    const near=Math.max(.1,distance+(targetY-high-half)/sin-10);
    const far=Math.max(near+1,distance+(targetY-low+half)/sin+10);
    return {distance,near,far};
}
export function sceneHeightRange(meshes){
    let minY=0,maxY=0;
    for(const mesh of meshes){
        if(mesh.isInstancedMesh){
            if(!mesh.boundingBox)mesh.computeBoundingBox();
        }else if(mesh.geometry&&!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
        const box=mesh.isInstancedMesh?mesh.boundingBox:mesh.geometry?.boundingBox;
        if(!box||!Number.isFinite(box.min.y)||!Number.isFinite(box.max.y))continue;
        minY=Math.min(minY,box.min.y);maxY=Math.max(maxY,box.max.y);
    }
    return {minY,maxY};
}
/** Distinct, deterministic render strata. Elevation here is cartographic,
 * not a road, bridge or terrain measurement.
 */
const strata={ground:0,landuse:1,vegetation:2,mangrove:3,water:4,footpath:6,
    "footpath-area":6.2,"road-edge":7,"road-unpaved":8,"road-construction":8,"road-area-estimated":8.5,"road-local":9,"road-major":11,"road-area":12};
export function depthStyle(material){
    // Bridge-specific materials share their base colour but render above
    // ordinary road surfaces. A tunnel is never rendered as surface asphalt.
    const {base,texture}=splitMaterial(material);
    const bridge=base.startsWith("bridge-"),key=bridge?base.slice(7):base;
    const extra=ROAD_TEXTURE_PRIORITY[texture]??0;
    const tier=strata[key];
    if(tier===undefined)return {order:30,offset:0,polygonOffset:false,units:0};
    const rank=tier+(bridge?12:0);
    return {order:rank,offset:key==="ground"?-.08:.025+rank*.035+extra*.004,
        polygonOffset:key!=="ground",units:-rank*2-extra*.25};
}
export function roadMaterial(material,bridge=false){return bridge?"bridge-"+material:material;}
