import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {detailLevel} from "../src/scene/quality.mjs";
import {treeInstances} from "../src/geometry/vegetation.mjs";
test("screen-space detail hysteresis and economy profile",()=>{
    assert.equal(detailLevel("detailed",2,"balanced"),"coarse");
    assert.equal(detailLevel("coarse",1.15,"balanced"),"coarse");
    assert.equal(detailLevel("coarse",.8,"balanced"),"detailed");
    assert.equal(detailLevel("detailed",.1,"economy"),"coarse");
});
test("coarse tree geometries reduce triangles without altering source instance identities",()=>{
    const row={id:"node/1",properties:{layer:"tree",tags:{}},geometry:{type:"Point",coordinates:[20,30]}};
    const group=new T.Group(),mat=new T.MeshBasicMaterial();
    const meshes=treeInstances(T,[row],p=>p,{sample:()=>0},()=>mat,()=>group);
    let near=0,far=0;
    const triangles=g=>(g.index?.count||g.attributes.position.count)/3;
    for(const m of meshes){
        near+=triangles(m.userData.lodGeometries.detailed)*m.count;
        far+=triangles(m.userData.lodGeometries.coarse)*m.count;
        const identities=m.userData.instances.slice();
        m.geometry=m.userData.lodGeometries.coarse;
        assert.deepEqual(m.userData.instances,identities);
        assert.ok(m.userData.instances.every(f=>f.id===row.id));
        m.dispose();for(const g of Object.values(m.userData.lodGeometries))g.dispose();
    }
    assert.ok(far<near);mat.dispose();
});
