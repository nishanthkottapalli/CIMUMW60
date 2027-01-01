import test from "node:test";
import assert from "node:assert/strict";
import polygonClipping from "polygon-clipping";
import {clipWardWorld,insideDisplayWard} from "../src/ward-display.mjs";
import {bounds,points} from "../src/geography.mjs";
const outer=[[0,0],[10,0],[10,10],[6,10],[6,4],[4,4],[4,10],[0,10],[0,0]];
const hole=[[1,1],[3,1],[3,3],[1,3],[1,1]];
const island=[[12,0],[14,0],[14,3],[12,3],[12,0]];
const ward={type:"Feature",properties:{ward_no:"60"},geometry:{type:"MultiPolygon",coordinates:[[outer,hole],[island]]}};
const make=(id,type,coordinates)=>({type:"Feature",id,geometry:{type,coordinates},properties:{layer:"road",tags:{name:id}}});
const world={ward,bounds:bounds(points(ward.geometry)),vectors:{features:[
    make("road","LineString",[[-1,2],[15,2]]),make("concave","LineString",[[1,8],[9,8]]),
    make("building","Polygon",[[[-1,-1],[5,-1],[5,5],[-1,5],[-1,-1]]]),
    make("outside","Point",[11,5]),make("inside","Point",[13,1]),make("in-hole","Point",[2,2]),
    make("surround","Polygon",[[[-2,-2],[16,-2],[16,12],[-2,12],[-2,-2]]])
]}};
test("clips roads, concavities, holes and multipolygons without modifying the source",()=>{
    const snapshot=JSON.stringify(world),clipped=clipWardWorld(world,polygonClipping.intersection);
    assert.equal(clipped.wardClipped,true);assert.equal(JSON.stringify(world),snapshot);
    const byId=Object.fromEntries(clipped.vectors.features.map(f=>[f.id,f]));
    assert.equal(byId.outside,undefined);assert.equal(byId["in-hole"],undefined);assert.ok(byId.inside);
    assert.equal(byId.road.geometry.type,"MultiLineString");assert.equal(byId.road.geometry.coordinates.length,3);
    assert.equal(byId.concave.geometry.coordinates.length,2);
    for(const f of clipped.vectors.features)for(const point of points(f.geometry))
        assert.ok(insideDisplayWard(clipped,point),f.id+" outside ward: "+point);
    assert.equal(byId.surround.geometry.type,"MultiPolygon");
    assert.equal(byId.surround.geometry.coordinates.length,2);
    assert.equal(byId.surround.geometry.coordinates[0].length,2);
});
test("unavailable outline fails closed",()=>assert.equal(clipWardWorld({...world,ward:null},polygonClipping.intersection),null));
