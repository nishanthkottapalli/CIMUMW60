import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {marketRoadProfiles,MARKET_CORRIDOR} from "../src/geometry/road-corridor.mjs";
import {roadGeometry} from "../src/geometry/roads.mjs";
import {makeBatches} from "../src/geometry/batcher.mjs";
const project=p=>p,terrain={spacing:Infinity,sample:()=>0};
const tags={highway:"secondary",name:"Purshottam Tondan Marg",surface:"concrete",lanes:"1",oneway:"yes"};
const f=(id,coordinates,layer="road",attrs=tags)=>({id,type:"Feature",geometry:{type:"LineString",coordinates},properties:{layer,tags:attrs}});
const fixture=()=>[
    f("way/74866626",[[0,0],[40,0]]),
    f("way/1144606142",[[40,7],[20,7]]),
    f("way/1518009779",[[20,7],[0,7]]),
    f("way/1340592813",[[0,-5],[40,-5]],"footpath",{highway:"footway"}),
    f("way/1340592806",[[40,12],[0,12]],"footpath",{highway:"footway"})
];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+" != "+b);
test("source cross-sections fill the paved envelope but retain the narrow divider",()=>{
    const features=fixture(),before=JSON.stringify(features),profiles=marketRoadProfiles(features,project);
    assert.equal(profiles.size,3);assert.equal(JSON.stringify(features),before);
    const [a,b]=features;
    const x=profiles.get(a).section([10,0],[0,1],[1,0]);
    const y=profiles.get(b).section([30,7],[0,-1],[-1,0]);
    near(x[0],3.125);near(x[1],4.1);near(y[0],3.125);near(y[1],4.1);
    near(7-x[0]-y[0],MARKET_CORRIDOR.dividerWidth);
    const g=roadGeometry(T,a.geometry.coordinates,project,3,.4,terrain,{profile:profiles.get(a),roundCaps:true});
    const p=g.attributes.position,uv=g.attributes.uv;
    assert.ok(p.count>30);
    for(let i=0;i<p.count;i++){near(uv.getX(i),p.getX(i));near(uv.getY(i),p.getZ(i));near(g.attributes.normal.getY(i),1);}
    const material=new T.MeshBasicMaterial(),mesh=new T.Mesh(g,material);
    const ray=new T.Raycaster(new T.Vector3(10,10,2.9),new T.Vector3(0,-1,0));
    assert.ok(ray.intersectObject(mesh).length);ray.ray.origin.z=3.5;assert.equal(ray.intersectObject(mesh).length,0);
    ray.ray.origin.z=-3.9;assert.ok(ray.intersectObject(mesh).length);
    g.dispose();material.dispose();
});
test("missing, changed or measured source evidence does not widen ordinary roads",()=>{
    const rows=fixture();
    assert.equal(marketRoadProfiles(rows.slice(0,3),project).size,0);
    assert.equal(marketRoadProfiles(rows.filter(f=>f.id!=="way/74866626"),project).size,0);
    rows[0].properties.tags={...tags,width:"4.5"};
    assert.equal(marketRoadProfiles(rows,project).size,0);
    rows[0].properties.tags={...tags,oneway:"no"};assert.equal(marketRoadProfiles(rows,project).size,0);
    rows[0].properties.tags=tags;
    rows[1].geometry.coordinates=[[20,7],[40,7]];
    assert.equal(marketRoadProfiles(rows,project).get(rows[0]).section([30,0],[0,1],[1,0]),null);
});
test("the shared batcher actually draws both wide concrete surfaces and retains picking identity",()=>{
    const features=fixture(),group=new T.Group(),material=new T.MeshBasicMaterial();
    const meshes=makeBatches(T,{vectors:{features},projection:{toWorld:project}},()=>material,()=>group,false,terrain);
    const fills=meshes.filter(m=>m.userData.materialClass==="road-major~road-concrete");
    const ray=new T.Raycaster(new T.Vector3(10,10,2.9),new T.Vector3(0,-1,0));
    const hit=ray.intersectObjects(fills)[0];assert.ok(hit);
    assert.equal(hit.object.userData.faces.find(f=>hit.faceIndex<f.end).feature.id,features[0].id);
    ray.ray.origin.z=3.5;assert.equal(ray.intersectObjects(fills).length,0);
    ray.ray.origin.z=4.1;assert.ok(ray.intersectObjects(fills).length);
    meshes.forEach(m=>m.geometry.dispose());material.dispose();
});
