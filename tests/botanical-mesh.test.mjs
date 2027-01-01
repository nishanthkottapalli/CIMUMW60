import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {makeBotanicalGeometry} from "../src/geometry/botanical-mesh.mjs";
import {treeClassification,TREE_GROUPS} from "../src/geometry/tree-taxonomy.mjs";
test("five original model families preserve dimensions and bounded mesh complexity",()=>{
    for(const family of TREE_GROUPS.filter(k=>k!=="unclassified")){
        const near=makeBotanicalGeometry(T,family,"detailed"),far=makeBotanicalGeometry(T,family,"coarse");
        let detailed=0,coarse=0;
        for(const key of ["bark","foliage"]){
            for(const g of [near[key],far[key]]){
                const p=g.attributes.position;
                assert.ok(p.count>0&&p.count%3===0);
                assert.equal(p.count,g.attributes.color.count);
                assert.equal(p.count,g.attributes.uv.count);
                assert.ok([...g.attributes.normal.array].every(Number.isFinite));
                assert.ok(g.boundingBox.min.y>=-1e-6&&g.boundingBox.max.y<=1+1e-6);
                for(let i=0;i<p.count;i++)assert.ok(Math.hypot(p.getX(i),p.getZ(i))<=.7,"Crown envelope exceeded "+family);
            }
            detailed+=near[key].attributes.position.count/3;coarse+=far[key].attributes.position.count/3;
            near[key].dispose();far[key].dispose();
        }
        assert.ok(detailed>coarse&&detailed<6000,"LOD budget "+family);
    }
});
test("unmapped taxa are not counted as identified species",()=>{
    assert.equal(treeClassification({}),"unclassified");
    assert.equal(treeClassification({species:"unknown"}),"unclassified");
    assert.equal(treeClassification({species:"Ficus benghalensis"}),"broadleaf");
    assert.equal(treeClassification({species:"Cocos nucifera"}),"palm");
});
