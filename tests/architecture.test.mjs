import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import polygonClipping from "polygon-clipping";
import {buildingSpec,metres} from "../src/geometry/building-spec.mjs";
import {roofPlan} from "../src/geometry/building-roofs.mjs";
import {buildingMeshes} from "../src/geometry/buildings.mjs";
import {buildingAppearance,mappedColour} from "../src/materials/building-palette.mjs";
import {reconcileBuildingParts} from "../src/geometry/building-parts.mjs";
import {contextualWardWorld,insideDisplayWard} from "../src/ward-display.mjs";
const square=[[0,0],[20,0],[20,10],[0,10],[0,0]],flat={sample:()=>5};
const box=(w,s,e,n)=>[[w,s],[e,s],[e,n],[w,n],[w,s]];
const feature=(id,ring,tags)=>({id,type:"Feature",geometry:{type:"Polygon",coordinates:[ring]},properties:{layer:"building",tags}});

test("total height includes roof and raised part base",()=>{
    const spec=buildingSpec({height:"24 m",min_height:"6", "building:levels":"8","building:min_level":"2","roof:shape":"gabled","roof:height":"3"});
    assert.equal(spec.total,24);assert.equal(spec.base,6);assert.equal(spec.eave,21);
    assert.equal(spec.roofHeight,3);assert.equal(spec.floorPitch,2.5);
    assert.equal(metres("10 ft"),3.048);
    assert.equal(metres("12;15"),null);
    assert.equal(buildingSpec({"building:levels":"3","roof:shape":"flat"}).total,9);
    assert.equal(buildingSpec({height:"5",min_height:"8"}).conflict,true);
});
test("mapped roof profiles and safe fallback for complex footprints",()=>{
    const gabled=roofPlan([square],buildingSpec({height:"15","roof:shape":"gabled","roof:height":"3"}));
    assert.equal(gabled.kind,"gabled");assert.equal(gabled.patches.length,2);
    assert.equal(gabled.heightAt([10,5]),15);assert.equal(gabled.heightAt([0,0]),12);
    const skillion=roofPlan([square],buildingSpec({height:"12","roof:shape":"skillion","roof:height":"2"}),{"roof:direction":"N"});
    assert.equal(skillion.kind,"skillion");assert.equal(skillion.heightAt([0,0]),10);assert.equal(skillion.heightAt([0,10]),12);
    const pyramid=roofPlan([square],buildingSpec({height:"15","roof:shape":"pyramidal","roof:height":"3"}));
    assert.equal(pyramid.patches.length,4);assert.equal(pyramid.heightAt([10,5]),15);
    const hole=box(2,2,4,4),fallback=roofPlan([square,hole],buildingSpec({height:"15","roof:shape":"gabled","roof:height":"3"}));
    assert.equal(fallback.kind,"flat");assert.equal(fallback.fallback,true);assert.equal(fallback.heightAt([0,0]),15);
});
test("roof mesh preserves holes, wall UVs and source heights",()=>{
    const model=buildingMeshes(T,[square,box(2,2,4,4)],p=>p,{height:"15",min_height:"3","roof:shape":"flat","building:colour":"#abc"},flat);
    assert.equal(model.items.length,2);assert.equal(model.appearance.wallColour,"#aabbcc");
    const wall=model.items[0].geometry,roof=model.items[1].geometry;wall.computeBoundingBox();roof.computeBoundingBox();
    assert.equal(wall.boundingBox.min.y,8);assert.equal(wall.boundingBox.max.y,20);assert.equal(roof.boundingBox.min.y,8);
    for(const g of [wall,roof]){
        assert.equal(g.attributes.position.count,g.attributes.uv.count);
        assert.equal(g.attributes.color.count,g.attributes.position.count);
        assert.ok([...g.attributes.normal.array].every(Number.isFinite));
    }
    const p=roof.attributes.position;let topArea=0;
    for(let i=0;i<p.count;i+=3)if(p.getY(i)===20){
        topArea+=Math.abs((p.getX(i+1)-p.getX(i))*(p.getZ(i+2)-p.getZ(i))-(p.getZ(i+1)-p.getZ(i))*(p.getX(i+2)-p.getX(i)))/2;
    }
    assert.equal(topArea,196);
    model.items.forEach(i=>i.geometry.dispose());
    assert.equal(mappedColour("url(unsafe)"),null);
    assert.equal(buildingAppearance({"building:material":"glass"}).material,"building-glass");
});
test("fully covered outline suppressed; partial remainder and stacked parts retained",()=>{
    const outline=feature("parent",square,{building:"yes"});
    const left=feature("left",box(0,0,10,10),{"building:part":"yes",height:"12"});
    const right=feature("right",box(10,0,20,10),{"building:part":"yes",height:"18"});
    const stack=feature("stack",box(0,0,10,10),{"building:part":"yes",height:"20",min_height:"12"});
    const full=reconcileBuildingParts([outline,left,right,stack],polygonClipping);
    assert.deepEqual(full.features.map(f=>f.id),["left","right","stack"]);
    assert.equal(full.stats.replaced,1);
    const partial=reconcileBuildingParts([outline,left],polygonClipping);
    assert.equal(partial.features.length,2);
    assert.equal(partial.features.find(f=>f.id==="parent").properties.partRemainder,true);
});
test("complete source building crosses wall without making exterior reportable",()=>{
    const ward={type:"Feature",geometry:{type:"Polygon",coordinates:[box(72.82,19.13,72.83,19.15)]}};
    const building=feature("crossing",box(72.8195,19.139,72.8205,19.140),{building:"yes",height:"20"});
    const world={ward,bounds:[72.82,19.13,72.83,19.15],contextExtent:[72.818,19.128,72.832,19.152],vectors:{features:[building]}};
    const clipped=contextualWardWorld(world,polygonClipping);
    assert.equal(clipped.architecture.interior.length,1);assert.equal(clipped.architecture.context.length,0);
    assert.ok(clipped.architecture.interior[0].geometry.coordinates[0].some(p=>p[0]<72.82));
    assert.ok(clipped.vectors.features[0].geometry.coordinates[0].every(p=>p[0]>=72.82-1e-10));
    assert.equal(insideDisplayWard(clipped,[72.8197,19.1395]),false);
    assert.equal(insideDisplayWard(clipped,[72.8203,19.1395]),true);
});
