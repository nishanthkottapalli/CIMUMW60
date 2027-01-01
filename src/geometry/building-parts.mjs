/** Resolve parent envelopes and building parts without changing report geography.
 *
 * Geometry operations work on source coordinates. Only nearly contained
 * parts replace an outline's projected footprint; ambiguous overlaps do not
 * silently delete an unrelated building. Uncovered parent footprint remains
 * as an explicitly estimated envelope. Stacked parts retain vertical offsets.
 */
import {bounds,parts,points} from "../geography.mjs";
import {isBuildingPart} from "./building-spec.mjs";
const boxOverlap=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
function ringArea(ring) {
    // Translate before summing to reduce cancellation in longitude/latitude.
    const [ox,oy]=ring[0];let area=0;
    for(let i=1;i<ring.length;i++){
        const a=ring[i-1],b=ring[i];
        area+=(a[0]-ox)*(b[1]-oy)-(b[0]-ox)*(a[1]-oy);
    }
    return Math.abs(area)/2;
}
const area=polys=>polys.reduce((sum,p)=>sum+Math.max(0,ringArea(p[0])-p.slice(1).reduce((a,r)=>a+ringArea(r),0)),0);
function withGeometry(feature,polygons,extra={}) {
    return {...feature,geometry:polygons.length===1?{type:"Polygon",coordinates:polygons[0]}:
        {type:"MultiPolygon",coordinates:polygons},properties:{...feature.properties,...extra}};
}
export function reconcileBuildingParts(features,boolean) {
    const buildings=features.filter(f=>f.properties.layer==="building"&&parts(f.geometry).length);
    const outlines=[],volumes=[];
    for(const feature of buildings){
        const polygons=parts(feature.geometry),record={feature,polygons,box:bounds(points(feature.geometry)),area:area(polygons)};
        if(record.area<=0)continue;
        (isBuildingPart(feature.properties.tags)?volumes:outlines).push(record);
    }
    const assigned=new Map(),warnings=[];
    for(const part of volumes){
        // Stable IDs and geometric containment, not a proximity heuristic.
        // A part in multiple envelopes uses the smallest containing outline.
        const candidates=[];
        for(const outline of outlines){
            if(!boxOverlap(part.box,outline.box))continue;
            try{
                if(area(boolean.intersection(part.polygons,outline.polygons))/part.area>=.995)candidates.push(outline);
            }catch(error){if(warnings.length<30)warnings.push("Part intersection: "+part.feature.id);}
        }
        candidates.sort((a,b)=>a.area-b.area||String(a.feature.id).localeCompare(String(b.feature.id)));
        if(candidates.length){
            const id=candidates[0].feature.id;
            if(!assigned.has(id))assigned.set(id,[]);
            assigned.get(id).push(part);
        }
    }
    const result=volumes.map(p=>p.feature);
    let replaced=0,partial=0;
    for(const outline of outlines){
        const children=assigned.get(outline.feature.id)||[];
        if(!children.length){result.push(outline.feature);continue;}
        try{
            const covered=boolean.union(...children.map(p=>p.polygons));
            const remainder=boolean.difference(outline.polygons,covered);
            replaced++;
            if(area(remainder)>outline.area*.005){
                partial++;
                // Remainder is a conservative display envelope; suppress its
                // complex roof because the original footprint was modified.
                result.push(withGeometry(outline.feature,remainder,{partRemainder:true,
                    tags:{...outline.feature.properties.tags,"roof:shape":"flat"}}));
            }
        }catch(error){
            if(warnings.length<30)warnings.push("Part reconciliation: "+outline.feature.id);
            // Retain the source outline on numerical failure. The exterior
            // face resolver hides overlaps; dropping the entire parent loses buildings.
            result.push(outline.feature);
        }
    }
    return {features:result,stats:{outlines:outlines.length,parts:volumes.length,replaced,partial,unassigned:volumes.length-[...assigned.values()].reduce((n,p)=>n+p.length,0),warnings}};
}

/** Prepare full building footprints within the available acquisition area.
 * Only the outer acquisition rectangle clips buildings, never the ward wall.
 * Reviewed context-only buildings (if any future schema allows them) are
 * clipped to the exterior. Region tile footprints stay outside core coverage.
 */
export function physicalBuildings(world,boolean,local,localOutside,regionalFeatures) {
    const [w,s,e,n]=local;
    const rectangle=[[[[w,s],[e,s],[e,n],[w,n],[w,s]]]];
    const ward=parts(world.ward.geometry);
    const core=world.vectors.features.filter(f=>f.properties.layer==="building"&&parts(f.geometry).length);
    const reconciled=reconcileBuildingParts(core,boolean);
    const interior=[],context=[];
    for(const feature of reconciled.features){
        try{
            const original=parts(feature.geometry);
            const mask=feature.properties.reviewedScope==="context"?localOutside:rectangle;
            const polygons=boolean.intersection(original,mask);
            if(!polygons.length)continue;
            const intersects=feature.properties.reviewedScope!=="context"&&area(boolean.intersection(polygons,ward))>0;
            const item=withGeometry(feature,polygons,{context:!intersects});
            (intersects?interior:context).push(item);
        }catch(error){if(reconciled.stats.warnings.length<30)reconciled.stats.warnings.push("Physical building: "+feature.id);}
    }
    // Regional tile parts are already partitioned away from the local extract.
    const regional=reconcileBuildingParts(regionalFeatures,boolean);
    context.push(...regional.features);
    return {interior,context,stats:{...reconciled.stats,regional:regional.features.length,
        rendered:interior.length+context.length}};
}
