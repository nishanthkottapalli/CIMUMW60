import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {roadGeometry} from "../src/geometry/roads.mjs";
import {roadSpec} from "../src/geometry/road-spec.mjs";
import {makeBatches} from "../src/geometry/batcher.mjs";
import {styleProperties} from "../scripts/fetch-map-tiles.mjs";
import {textureScale} from "../src/materials/surface-textures.mjs";
const project=p=>p,flat={sample:()=>0,spacing:Infinity};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+" != "+b);
test("tile street subclasses and available road surface groups survive ingestion",()=>{
    const street=styleProperties("transportation",{class:"path",subclass:"pedestrian",surface:"paved",name:"Fixture market"});
    assert.equal(street.layer,"footpath");assert.equal(street.tags.highway,"pedestrian");
    assert.equal(street.tags.surface,"paved");
    assert.equal(roadSpec(street.tags,street.layer).width,5);
    assert.equal(roadSpec(street.tags,street.layer).surface.evidence,"representative surface class");
    const track=styleProperties("transportation",{class:"track",surface:"unpaved"});
    assert.equal(roadSpec(track.tags,track.layer).surface.kind,"gravel");
    const minor=styleProperties("transportation",{class:"minor",oneway:1});
    assert.equal(roadSpec(minor.tags).width,3.5);
    const ramp=styleProperties("transportation",{class:"primary",ramp:1,brunnel:"bridge",oneway:1});
    assert.equal(ramp.tags.highway,"primary_link");assert.equal(roadSpec(ramp.tags).bridge,true);
    assert.equal(styleProperties("transportation",{class:"path",subclass:"platform"}),null);
    assert.equal(styleProperties("transportation",{class:"path",indoor:1}),null);
    assert.equal(roadSpec(styleProperties("transportation",{class:"primary_construction"}).tags).construction,true);
    assert.equal(roadSpec({highway:"pedestrian",width:"3.2"}).width,3.2);
    assert.equal(roadSpec({highway:"residential",width:"9","width:carriageway":"7"}).width,7);
});
test("round ends, correct winding and world metre UVs preserve continuous road surfaces",()=>{
    const g=roadGeometry(T,[[0,0],[0,0],[20,0]],project,6,.1,flat,{roundCaps:true});
    g.computeBoundingBox();
    close(g.boundingBox.min.x,-3);close(g.boundingBox.max.x,23);
    close(g.boundingBox.min.z,-3);close(g.boundingBox.max.z,3);
    const p=g.attributes.position,u=g.attributes.uv,n=g.attributes.normal;
    for(let i=0;i<p.count;i++){
        close(p.getY(i),.1);close(u.getX(i),p.getX(i));close(u.getY(i),p.getZ(i));close(n.getY(i),1);
    }
    const material=new T.MeshBasicMaterial(),mesh=new T.Mesh(g,material);
    const ray=new T.Raycaster(new T.Vector3(-2,10,0),new T.Vector3(0,-1,0));
    assert.ok(ray.intersectObject(mesh).length>0,"cap must be visible from above");
    ray.ray.origin.set(-3.1,10,0);assert.equal(ray.intersectObject(mesh).length,0);
    g.dispose();material.dispose();
});
test("closed roundabout uses a matching seam and retains its central island",()=>{
    const ring=[[0,0],[20,0],[20,20],[0,20],[0,0]];
    const g=roadGeometry(T,ring,project,4,.1,flat,{roundCaps:true}),p=g.attributes.position;
    assert.equal(p.count,10);
    for(let i=0;i<2;i++){close(p.getX(i),p.getX(8+i));close(p.getZ(i),p.getZ(8+i));}
    const material=new T.MeshBasicMaterial(),mesh=new T.Mesh(g,material);
    const ray=new T.Raycaster(new T.Vector3(10,10,10),new T.Vector3(0,-1,0));
    assert.equal(ray.intersectObject(mesh).length,0);
    g.dispose();material.dispose();
});
test("junction fill retains full width and casing is below all connected fills",()=>{
    const road=(id,line,width)=>({id,type:"Feature",geometry:{type:"LineString",coordinates:line},properties:{layer:"road",tags:{highway:"residential",surface:"asphalt",width:String(width)}}});
    const rows=[road("left",[[-20,0],[0,0]],6),road("right",[[0,0],[20,0]],6),road("branch",[[0,0],[0,20]],4)];
    const group=new T.Group(),material=new T.MeshBasicMaterial();
    const meshes=makeBatches(T,{vectors:{features:rows},projection:{toWorld:project}},()=>material,()=>group,false,flat);
    const fills=meshes.filter(m=>m.userData.materialClass==="road-local~asphalt"),edges=meshes.filter(m=>m.userData.materialClass==="road-edge");
    assert.ok(fills.length&&edges.length);
    for(const x of [-10,0,10]){
        const ray=new T.Raycaster(new T.Vector3(x,10,2.95),new T.Vector3(0,-1,0));
        const hit=ray.intersectObjects([...fills,...edges])[0];
        assert.equal(hit?.object.userData.materialClass,"road-local~asphalt");
    }
    assert.ok(edges.every(e=>fills.every(f=>e.renderOrder<f.renderOrder)));
    assert.deepEqual(textureScale("asphalt").repeat,[.25,.25]);
    meshes.forEach(m=>m.geometry.dispose());material.dispose();
});
