/** Ward-only geographic inventory in a projected camera footprint.
 * Counts refer to mapped features, not a ground-verified inventory.
 * Civic data comes exclusively from already published aggregate cells.
 */
import {parts,lines,bounds,points,membership} from "../geography.mjs";
import {clipWardWorld} from "../ward-display.mjs";
import {isVegetation} from "../map-style.mjs";
import {spatialIndex} from "./spatial-index.mjs";
import {TREE_GROUPS,treeClassification} from "../geometry/tree-taxonomy.mjs";

function ringArea(ring,project){
    // Project before subtracting a local origin for numeric stability.
    const origin=project(ring[0]);let sum=0;
    for(let i=1;i<ring.length;i++){
        const a=project(ring[i-1]),b=project(ring[i]);
        sum+=(a[0]-origin[0])*(b[1]-origin[1])-(b[0]-origin[0])*(a[1]-origin[1]);
    }
    return Math.abs(sum)/2;
}
export function polygonArea(polygons,project){
    return polygons.reduce((n,p)=>n+Math.max(0,ringArea(p[0],project)-p.slice(1).reduce((s,r)=>s+ringArea(r,project),0)),0);
}
function lineLength(geometry,project){
    let length=0;
    for(const line of lines(geometry))for(let i=1;i<line.length;i++){
        const a=project(line[i-1]),b=project(line[i]);
        length+=Math.hypot(a[0]-b[0],a[1]-b[1]);
    }
    return length;
}
const admitted=(point,geometry)=>["inside","boundary"].includes(membership(point,{geometry}));
const unique=(rows)=>[...new Map(rows.map(f=>[String(f.id),f])).values()];
export function createViewStatistics(world,boolean){
    if(!world?.ward||!world.wardClipped||world.boundaryOnly||!boolean?.intersection||!boolean?.union)return null;
    const project=world.projection.toWorld;
    const inventory=world.vectors.features.filter(f=>!f.properties.context&&f.properties.reviewedScope!=="context");
    const index=spatialIndex(inventory,project);
    const wardPolygons=parts(world.ward.geometry);
    const wardArea=polygonArea(wardPolygons,project);
    return {size:index.size,query(footprint,{hotspots=[],publicationState="unavailable"}={}){
        if(!footprint||footprint.type!=="Polygon")return null;
        const viewPolygons=parts(footprint),interior=boolean.intersection(wardPolygons,viewPolygons);
        const area=polygonArea(interior,project);
        // The input features are already clipped to the electoral polygon;
        // clip again to the actual view (not just its bounding box).
        const candidates=index.query(footprint);
        const clipped=area>0?clipWardWorld({ward:{geometry:footprint},bounds:bounds(points(footprint)),
            vectors:{features:candidates}},boolean.intersection):null;
        const rows=unique(clipped?.vectors.features||[]);
        const roads=rows.filter(f=>f.properties.layer==="road"&&lines(f.geometry).length);
        const vegetation=rows.filter(f=>f.properties.layer==="landuse"&&parts(f.geometry).length&&isVegetation(f));
        let vegetationArea=0,vegetationKnown=true;
        try{
            // Union before summing so overlapping park/wood polygons do not inflate coverage.
            if(vegetation.length){
                const chunks=[];
                for(let i=0;i<vegetation.length;i+=64)chunks.push(boolean.union(...vegetation.slice(i,i+64).map(f=>parts(f.geometry))));
                vegetationArea=polygonArea(boolean.union(...chunks),project);
            }
        }catch{vegetationKnown=false;}
        const cells=publicationState==="published"?hotspots.filter(s=>
            Number.isInteger(s.count)&&s.count>=3&&Array.isArray(s.location)&&
            admitted(s.location,world.ward.geometry)&&admitted(s.location,footprint)):null;
        const trees=rows.filter(f=>f.properties.layer==="tree"&&f.geometry.type==="Point");
        const treeGroups=Object.fromEntries(TREE_GROUPS.map(group=>[group,0]));
        for(const tree of trees)treeGroups[treeClassification(tree.properties.tags||{})]++;
        return {treeGroups,areaM2:area,wardPercent:wardArea?Math.min(100,area/wardArea*100):null,
            buildingFeatures:rows.filter(f=>f.properties.layer==="building"&&parts(f.geometry).length).length,
            mappedTrees:trees.length,
            roadFeatures:roads.length,roadMetres:roads.reduce((n,f)=>n+lineLength(f.geometry,project),0),
            vegetationM2:vegetationKnown?Math.min(area,vegetationArea):null,
            vegetationPercent:vegetationKnown&&area>0?Math.min(100,vegetationArea/area*100):null,
            reviewedAssets:rows.filter(f=>f.properties.reviewed===true).length,
            publishedCells:cells?.length??null,
            candidateCount:candidates.length,geometryWarnings:clipped?.vectors.warnings?.length||0};
    }};
}
