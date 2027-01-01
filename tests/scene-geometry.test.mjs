import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {groundTiles,surfaceGeometry} from "../src/geometry/terrain.mjs";
import {roadGeometry} from "../src/geometry/roads.mjs";
import {buildingMeshes} from "../src/geometry/buildings.mjs";
import {makeBatches} from "../src/geometry/batcher.mjs";
import {addWardBoundary} from "../src/scene/boundary.mjs";
const terrain={active:true,spacing:10,extent:[0,0,640,640],sample:(x,z)=>5+x*.01+z*.02};
const project=p=>p;
const ring=[[0,0],[30,0],[30,30],[0,30],[0,0]];

test("terrain tile shared vertices and actual elevation",()=>{
    const tiles=groundTiles(T,terrain);
    assert.equal(tiles.length,4);
    const a=tiles[0].attributes.position,b=tiles[1].attributes.position;
    assert.equal(a.getX(32),b.getX(0));
    assert.ok(Math.abs(a.getY(32)-b.getY(0))<1e-6);
    assert.ok(Math.abs(a.getY(32)-(terrain.sample(320,0)-.08))<1e-5);
    for(const tile of tiles)tile.dispose();
});

test("roads, surfaces, buildings and boundary use common terrain",()=>{
    const road=roadGeometry(T,[[0,0],[60,0]],project,6,.09,terrain);
    assert.ok(road.attributes.position.count>4);
    assert.ok(road.attributes.uv.count===road.attributes.position.count);
    for(let i=0;i<road.attributes.position.count;i++){
        const p=road.attributes.position;
        assert.ok(Math.abs(p.getY(i)-terrain.sample(p.getX(i),p.getZ(i))-.09)<1e-5);
    }
    const building=buildingMeshes(T,[ring],project,{height:"12"},terrain);
    const facade=building.items.find(item=>item.material==="building-wall").geometry;
    facade.computeBoundingBox();
    assert.ok(Math.abs(facade.boundingBox.min.y-5)<1e-6);
    assert.ok(Math.abs(facade.boundingBox.max.y-17)<1e-6);
    const surface=surfaceGeometry(T,[ring],project,terrain,.03);
    assert.ok(surface.attributes.position.count>6);
    const ward={geometry:{type:"Polygon",coordinates:[ring]}},group=new T.Group();
    addWardBoundary(T,{ward,projection:{toWorld:project}},terrain,()=>group,2000);
    const wall=group.children[0].geometry;
    assert.equal(wall.attributes.wallProgress.getX(0),0);
    assert.ok(Math.abs(wall.attributes.position.getY(0)-5.35)<1e-5);
    road.dispose();building.items.forEach(i=>i.geometry.dispose());surface.dispose();
    group.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
});

test("merged meshes retain UVs and picking face identity",()=>{
    const feature={id:"building",geometry:{type:"Polygon",coordinates:[ring]},properties:{layer:"building",tags:{height:"10"}}};
    const group=new T.Group(),material=new T.MeshBasicMaterial();
    const meshes=makeBatches(T,{vectors:{features:[feature]},projection:{toWorld:project}},()=>material,()=>group,false,terrain);
    assert.equal(meshes.length,2);
    const g=meshes[0].geometry;
    assert.equal(g.attributes.uv.count,g.attributes.position.count);
    assert.equal(meshes[0].userData.faces[0].feature.id,feature.id);
    meshes.forEach(m=>m.geometry.dispose());material.dispose();
});

test("road texture coordinates are continuous in metre-space across source segments",()=>{
    const road=(id,line,surface)=>({id,type:"Feature",geometry:{type:"LineString",coordinates:line},properties:{layer:"road",tags:{highway:"residential",surface,width:"6"}}});
    const group=new T.Group(),material=new T.MeshBasicMaterial();
    const meshes=makeBatches(T,{vectors:{features:[road("a",[[0,0],[30,0]],"asphalt"),road("b",[[30,0],[60,0]],"asphalt")]},projection:{toWorld:project}},()=>material,()=>group,false,terrain);
    const fills=meshes.filter(m=>m.userData.materialClass==="road-local~asphalt");
    assert.ok(fills.length>0);
    for(const m of fills){const p=m.geometry.attributes.position,u=m.geometry.attributes.uv;
        for(let i=0;i<p.count;i++){assert.equal(u.getX(i),p.getX(i));assert.equal(u.getY(i),p.getZ(i));}
    }
    meshes.forEach(m=>m.geometry.dispose());material.dispose();
});
