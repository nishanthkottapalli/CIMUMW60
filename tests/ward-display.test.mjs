import test from "node:test";
import assert from "node:assert/strict";
import polygonClipping from "polygon-clipping";
import {clipWardWorld,contextualWardWorld,insideDisplayWard} from "../src/ward-display.mjs";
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


test("context keeps connecting roads outside the original ward without extending membership",()=>{
    const ward={type:"Feature",properties:{ward_no:"60"},geometry:{type:"Polygon",coordinates:[[
        [72.82,19.13],[72.83,19.13],[72.83,19.15],[72.82,19.15],[72.82,19.13]
    ]]}};
    const extent=[72.818,19.128,72.832,19.152];
    const road=make("crossing","LineString",[[72.8185,19.14],[72.8315,19.14]]);
    const extTree={...make("outside-tree","Point",[72.819,19.14]),properties:{layer:"tree",tags:{natural:"tree"}}};
    const intTree={...make("inside-tree","Point",[72.825,19.14]),properties:{layer:"tree",tags:{natural:"tree"}}};
    const extBuilding={...make("exterior-building","Polygon",[[[72.8185,19.141],[72.819,19.141],[72.819,19.142],[72.8185,19.142],[72.8185,19.141]]]),properties:{layer:"building",tags:{building:"yes"}}};
    const source={ward,bounds:bounds(points(ward.geometry)),contextExtent:extent,vectors:{features:[road,extTree,intTree,extBuilding]}};
    const result=contextualWardWorld(source,polygonClipping);
    assert.equal(result.ward,ward,"Original jurisdiction must not change");
    assert.deepEqual(result.vectors.features.map(f=>f.id),["crossing","inside-tree"]);
    assert.equal(result.contextFeatures.find(f=>f.id==="crossing").geometry.coordinates.length,2);
    assert.ok(result.contextFeatures.every(f=>f.properties.context));
    assert.ok(result.contextFeatures.some(f=>f.id==="outside-tree"));
    assert.ok(result.contextFeatures.some(f=>f.id==="exterior-building"));
    assert.equal(insideDisplayWard(result,extTree.geometry.coordinates),false);
    assert.equal(insideDisplayWard(result,intTree.geometry.coordinates),true);
});


test("regional context continues streets and buildings outside core without adding reportable territory",()=>{
    const ward={type:"Feature",properties:{ward_no:"60"},geometry:{type:"Polygon",coordinates:[[[72.82,19.13],[72.83,19.13],[72.83,19.15],[72.82,19.15],[72.82,19.13]]]}};
    const core=[72.818,19.128,72.832,19.152],wide=[72.803,19.113,72.847,19.167];
    const local=make("local-road","LineString",[[72.819,19.14],[72.831,19.14]]);
    const far=make("regional-road","LineString",[[72.808,19.14],[72.841,19.14]]);
    const building={...make("outer-building","Polygon",[[[72.809,19.141],[72.81,19.141],[72.81,19.142],[72.809,19.142],[72.809,19.141]]]),properties:{layer:"building",tags:{building:"yes"}}};
    const source={ward,bounds:bounds(points(ward.geometry)),contextExtent:core,vectors:{features:[local]},regionalContext:{bbox:wide,features:[far,building]}};
    const result=contextualWardWorld(source,polygonClipping);
    assert.equal(result.ward,ward);
    assert.equal(result.contextExtended,true);
    assert.equal(result.contextGround.type,"MultiPolygon");
    assert.ok(result.contextFeatures.some(f=>f.id==="outer-building"&&f.properties.regional));
    assert.ok(result.contextFeatures.some(f=>f.id==="regional-road"&&f.properties.regional));
    assert.ok(!result.vectors.features.some(f=>f.id==="regional-road"||f.id==="outer-building"));
    assert.equal(insideDisplayWard(result,[72.8095,19.1415]),false);
    const outsideRoad=result.contextFeatures.find(f=>f.id==="regional-road");
    assert.ok(points(outsideRoad.geometry).every(p=>p[0]<=core[0]+1e-10||p[0]>=core[2]-1e-10));
    assert.deepEqual(source.regionalContext.features,[far,building]);
});
