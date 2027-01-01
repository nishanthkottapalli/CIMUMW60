import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {treeFamily,treeParts,treeInstances} from "../src/geometry/vegetation.mjs";
test("mapped taxonomy selects a representative model without new tree locations",()=>{
    assert.equal(treeFamily({species:"Cocos nucifera"}),"palm");
    assert.equal(treeFamily({leaf_type:"needleleaved"}),"conifer");
    assert.equal(treeFamily({}),"broadleaf");
    assert.equal(treeFamily({species:"Washingtonia filifera"}),"fan-palm");
    assert.equal(treeFamily({genus:"Lagerstroemia"}),"flowering");
    assert.equal(treeParts({height:"10",diameter_crown:"6"}).dimensions.height,10);
    const features=[
        {id:"node/1",properties:{layer:"tree",tags:{genus:"Cocos"}},geometry:{type:"Point",coordinates:[20,30]}},
        {id:"node/2",properties:{layer:"tree",tags:{}},geometry:{type:"Point",coordinates:[40,30]}},
        {id:"way/3",properties:{layer:"tree",tags:{natural:"tree_row"}},geometry:{type:"LineString",coordinates:[[0,0],[10,10]]}}
    ];
    const group=new T.Group(),material=new T.MeshBasicMaterial();
    const meshes=treeInstances(T,features,p=>p,{sample:()=>2},()=>material,()=>group,false);
    assert.ok(meshes.every(m=>m.isInstancedMesh));
    assert.equal(meshes.reduce((n,m)=>n+m.count,0),4);
    const ids=new Set(meshes.flatMap(m=>m.userData.instances.map(f=>f.id)));
    assert.deepEqual([...ids].sort(),["node/1","node/2"]);
    const context=treeInstances(T,features,p=>p,{sample:()=>0},()=>material,()=>group,true);
    assert.ok(context.every(m=>m.userData.instances.every(f=>f===null)));
    for(const m of [...meshes,...context]){m.dispose();m.geometry.dispose();}
    material.dispose();
});
