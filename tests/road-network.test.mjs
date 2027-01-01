import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {roadNetworkProfiles,roadNetworkInventory} from "../src/geometry/road-corridor.mjs";
import {roadSpec,vehicleClass} from "../src/geometry/road-spec.mjs";
import {roadGeometry} from "../src/geometry/roads.mjs";
const id=p=>p,flat={spacing:Infinity,sample:()=>0};
const road=(id,coords,t={},layer="road")=>({id,type:"Feature",geometry:{type:"LineString",coordinates:coords},properties:{layer,tags:{highway:"secondary",name:"Fixture Avenue",oneway:"yes",lanes:"1",surface:"concrete",...t}}});
const walk=(id,coords)=>road(id,coords,{highway:"footway",footway:"sidewalk",oneway:"no",width:"2"},"footpath");
test("any named arterial, not just Market Road, can infer a divided corridor",()=>{
    const a=road("way/1",[[0,0],[60,0]]),b=road("way/2",[[60,8],[0,8]]),rows=[a,b,walk("walk-a",[[0,-6],[60,-6]]),walk("walk-b",[[60,14],[0,14]])];
    const before=JSON.stringify(rows),profiles=roadNetworkProfiles(rows,id);
    assert.equal(profiles.size,2);assert.equal(JSON.stringify(rows),before);
    const x=profiles.get(a).section([25,0],[0,1],[1,0]),y=profiles.get(b).section([25,8],[0,-1],[-1,0]);
    assert.deepEqual(x,[3.625,5]);assert.deepEqual(y,[3.625,5]);
    assert.equal(8-x[0]-y[0],.75);
    const g=roadGeometry(T,a.geometry.coordinates,id,roadSpec(a.properties.tags).width,.4,flat,{profile:profiles.get(a)});
    assert.ok(g.attributes.position.count>20);assert.ok([...g.attributes.normal.array].every(Number.isFinite));g.dispose();
});
test("non-divided vehicle roads with both mapped sidewalks get asymmetric envelopes",()=>{
    const a=road("way/3",[[0,0],[60,0]],{highway:"residential",oneway:"no",lanes:"2",name:"Other Street"});
    const rows=[a,walk("s1",[[0,-5],[60,-5]]),walk("s2",[[0,6],[60,6]])];
    assert.deepEqual(roadNetworkProfiles(rows,id).get(a).section([25,0],[0,1],[1,0]),[5,4]);
    assert.equal(roadNetworkProfiles(rows.slice(0,2),id).size,0);
});
test("do not infer parallel streets, bridges, ramps, measured widths, or crossings as divided roads",()=>{
    const a=road("a",[[0,0],[60,0]]);
    for(const t of [{name:"Different Road"},{oneway:"no"},{bridge:"yes"},{layer:"1"},{highway:"secondary_link"},{width:"6"}]){
        const b=road("b",[[60,8],[0,8]],t);assert.equal(roadNetworkProfiles([a,b],id).size,0,JSON.stringify(t));
    }
    const b=road("b",[[30,-25],[30,25]]);assert.equal(roadNetworkProfiles([a,b],id).size,0);
    assert.equal(roadNetworkProfiles([road("m",[[0,0],[60,0]],{width:"5"}),walk("s1",[[0,-5],[60,-5]]),walk("s2",[[0,5],[60,5]])],id).size,0);
});
test("complete inventory includes restricted/unnamed/footway/bridge; no training labels",()=>{
    const rows=[road("a",[[0,0],[60,0]],{name:"",access:"private",highway:"service"}),road("b",[[0,20],[60,20]],{bridge:"yes"}),walk("c",[[0,30],[60,30]])];
    const inventory=roadNetworkInventory(rows,id);
    assert.equal(inventory.length,3);assert.equal(inventory[0].vehicle,"restricted");assert.equal(inventory[1].structure,"bridge");
    assert.equal(inventory[2].vehicle,"non-vehicle");assert.ok(inventory.every(r=>r.training_eligible===false));
    assert.equal(vehicleClass({highway:"residential",access:"no",motorcar:"yes"}),"mapped-permitted");
    assert.equal(roadSpec({highway:"secondary",lanes:"1",oneway:"yes"}).width,4.5);
    assert.equal(roadSpec({highway:"secondary","width:carriageway":"7",lanes:"1"}).width,7);
});
