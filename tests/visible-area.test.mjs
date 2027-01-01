import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import polygonClipping from "polygon-clipping";
import {referencePlaneFootprint,rectangleFootprint} from "../src/spatial/visible-area.mjs";
import {spatialIndex} from "../src/spatial/spatial-index.mjs";
import {createViewStatistics} from "../src/spatial/view-statistics.mjs";
import {projection} from "../src/geography.mjs";
const project=projection([72.825,19.141]);
const rect=(w,s,e,n)=>rectangleFootprint(w,s,e,n);
const geo=ring=>ring.map(project.toGeo);
const square=(w,s,e,n)=>({type:"Polygon",coordinates:[geo([[w,s],[e,s],[e,n],[w,n],[w,s]])]});
const feature=(id,layer,geometry,tags={},extra={})=>({id,type:"Feature",geometry,properties:{layer,tags,...extra}});
test("actual orthographic frustum projection and rotation",()=>{
    const camera=new T.OrthographicCamera(-100,100,50,-50,.1,1000);
    camera.position.set(0,300,0);camera.up.set(0,0,-1);camera.lookAt(0,0,0);
    camera.updateProjectionMatrix();
    const footprint=referencePlaneFootprint(T,camera,project);
    const rows=footprint.coordinates[0].slice(0,4).map(project.toWorld);
    assert.ok(Math.abs(Math.max(...rows.map(p=>p[0]))-100)<1e-6);
    assert.ok(Math.abs(Math.max(...rows.map(p=>p[1]))-50)<1e-6);
    camera.position.set(200,200,0);camera.up.set(0,1,0);camera.lookAt(0,0,0);
    const tilted=referencePlaneFootprint(T,camera,project).coordinates[0].slice(0,4).map(project.toWorld);
    assert.ok(Math.abs(Math.max(...tilted.map(p=>p[0]))-Math.sqrt(2)*50)<1e-6);
    assert.ok(Math.abs(Math.max(...tilted.map(p=>p[1]))-100)<1e-6);
});
test("index deduplicates cell candidates and handles large geometry",()=>{
    const big=feature("big","landuse",square(-1000,-1000,1000,1000));
    const small=feature("small","tree",{type:"Point",coordinates:project.toGeo([0,0])});
    const far=feature("far","tree",{type:"Point",coordinates:project.toGeo([200,200])});
    const index=spatialIndex([big,small,far],project.toWorld,{cellSize:10,maxCells:4});
    assert.deepEqual(index.query(square(-20,-20,20,20)).map(f=>f.id).sort(),["big","small"]);
    assert.equal(index.query(square(-2000,-2000,2000,2000)).length,3);
});
test("ward-clipped geometry, holes, overlapping vegetation and whole published cells",()=>{
    const outer=square(-100,-100,100,100);
    outer.coordinates.push(square(-10,-10,10,10).coordinates[0]);
    const ward={type:"Feature",geometry:outer};
    // These are already clipped inventory features, not untrusted candidates.
    const rows=[
        feature("tree-a","tree",{type:"Point",coordinates:project.toGeo([30,20])}),
        feature("tree-b","tree",{type:"Point",coordinates:project.toGeo([-80,-80])}),
        feature("building","building",square(20,20,40,40),{}, {reviewed:true}),
        feature("road","road",{type:"LineString",coordinates:geo([[0,30],[100,30]])}),
        feature("park","landuse",square(20,20,40,40),{leisure:"park"}),
        feature("wood","landuse",square(30,20,50,40),{natural:"wood"}),
        feature("context","tree",{type:"Point",coordinates:project.toGeo([40,40])},{},{context:true})
    ];
    const world={ward,wardClipped:true,boundaryOnly:false,projection:project,vectors:{features:rows}};
    const index=createViewStatistics(world,polygonClipping),view=square(-50,-50,50,50);
    const hotspots=[{location:project.toGeo([25,25]),count:3},{location:project.toGeo([0,0]),count:5},{location:project.toGeo([25,30]),count:1}];
    const result=index.query(view,{hotspots,publicationState:"published"});
    assert.ok(Math.abs(result.areaM2-9600)<1e-4);
    assert.equal(result.mappedTrees,1);assert.equal(result.treeGroups.unclassified,1);assert.equal(result.buildingFeatures,1);assert.equal(result.reviewedAssets,1);
    assert.ok(Math.abs(result.roadMetres-50)<1e-4);
    assert.ok(Math.abs(result.vegetationM2-600)<1e-4);
    assert.equal(result.publishedCells,1);
    assert.equal(index.query(view).publishedCells,null);
    assert.equal(index.query(square(200,200,300,300)).areaM2,0);
    assert.equal(createViewStatistics({...world,boundaryOnly:true},polygonClipping),null);
});
