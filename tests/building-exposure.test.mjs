import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import polygonClipping from "polygon-clipping";
import {buildExposureCatalogue} from "../src/geometry/building-exposure.mjs";
import {buildingMeshes} from "../src/geometry/buildings.mjs";
const ring=(a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d],[a,b]];
const feature=(id,r,tags={})=>({id,type:"Feature",geometry:{type:"Polygon",coordinates:[r]},properties:{layer:"building",tags:{height:"10",...tags}}});
const terrain={sample:()=>0};
function totalArea(items,kind){
    let area=0;
    for(const item of items.filter(i=>i.material===kind)){
        const p=item.geometry.attributes.position;
        for(let i=0;i<p.count;i+=3){
            const a=new T.Vector3().fromBufferAttribute(p,i),b=new T.Vector3().fromBufferAttribute(p,i+1),c=new T.Vector3().fromBufferAttribute(p,i+2);
            area+=b.sub(a).cross(c.sub(a)).length()/2;
        }
    }
    return area;
}
function build(features){
    const original=JSON.stringify(features),exposure=buildExposureCatalogue(features,p=>p,terrain,polygonClipping);
    const items=features.flatMap(f=>buildingMeshes(T,f.geometry.coordinates,p=>p,f.properties.tags,terrain,f.id,exposure.get(f,0)).items);
    assert.equal(JSON.stringify(features),original);assert.equal(exposure.stats.warnings,0);
    const result={walls:totalArea(items,"building-wall"),roofs:totalArea(items,"building-roof")};
    for(const i of items)i.geometry.dispose();
    return result;
}
test("duplicate envelopes emit one exterior surface, not two fighting textures",()=>{
    const a=feature("a",ring(0,0,10,10)),b=feature("b",ring(0,0,10,10),{"building:material":"brick"});
    assert.deepEqual(build([a,b]),{walls:400,roofs:100});
});
test("adjacent and partly overlapping buildings keep only exterior walls and roof union",()=>{
    const a=feature("a",ring(0,0,10,10)),b=feature("b",ring(10,0,20,10));
    assert.deepEqual(build([a,b]),{walls:600,roofs:200});
    const c=feature("c",ring(5,0,15,10));
    assert.deepEqual(build([a,c]),{walls:500,roofs:150});
});
test("raised parts and different heights preserve exposed height bands",()=>{
    const base=feature("a",ring(0,0,10,10)),tower=feature("b",ring(0,0,10,10),{height:"20",min_height:"10"});
    assert.deepEqual(build([base,tower]),{walls:800,roofs:100});
    const higher=feature("b",ring(5,0,15,10),{height:"20"});
    assert.deepEqual(build([base,higher]),{walls:900,roofs:150});
});
test("only explicit retail source tags produce illustrative ground-floor frontage",()=>{
    const model=buildingMeshes(T,[ring(0,0,10,10)],p=>p,{building:"retail",height:"12"},terrain);
    const shop=model.items.find(i=>i.texture==="retail-front");
    assert.ok(shop);shop.geometry.computeBoundingBox();assert.equal(shop.geometry.boundingBox.max.y,3);
    const plain=buildingMeshes(T,[ring(0,0,10,10)],p=>p,{building:"yes",height:"12"},terrain);
    assert.ok(!plain.items.some(i=>i.texture==="retail-front"));
    for(const i of [...model.items,...plain.items])i.geometry.dispose();
});
