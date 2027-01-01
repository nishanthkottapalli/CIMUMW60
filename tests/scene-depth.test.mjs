import test from "node:test";
import assert from "node:assert/strict";
import polygonClipping from "polygon-clipping";
import {projection,parts} from "../src/geography.mjs";
import {composeLandCover,cleanSurfacePolygons} from "../src/geometry/surface-stack.mjs";
import {cameraDepthRange,depthStyle,roadMaterial} from "../src/scene/depth-policy.mjs";
import {polygonArea} from "../src/spatial/view-statistics.mjs";
const project=projection([72.825,19.141]);
const rect=(a,b,c,d)=>({type:"Polygon",coordinates:[[[a,b],[c,b],[c,d],[a,d],[a,b]].map(project.toGeo)]});
const feature=(id,layer,tags,g)=>({id,type:"Feature",geometry:g,properties:{layer,tags}});
test("overlapping land cover is partitioned without changing original source geometry",()=>{
    const features=[
        feature("land","landuse",{landuse:"residential"},rect(0,0,100,100)),
        feature("park","landuse",{leisure:"park"},rect(20,20,80,80)),
        feature("mangrove","landuse",{wetland:"mangrove"},rect(40,40,90,90)),
        feature("river","water",{natural:"water"},rect(45,0,55,100)),
        feature("duplicate","water",{natural:"water"},rect(45,0,55,100))
    ];
    const before=JSON.stringify(features);
    const result=composeLandCover(features,project,polygonClipping);
    assert.equal(JSON.stringify(features),before);
    assert.equal(result.stats.removed,1);
    assert.ok(result.stats.trimmed>=2);
    assert.equal(result.stats.skipped,0);
    const rows=result.features;
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
        const overlap=polygonClipping.intersection(parts(rows[i].geometry),parts(rows[j].geometry));
        assert.ok(polygonArea(overlap,project.toWorld)<1e-6);
    }
    assert.ok(Math.abs(rows.reduce((sum,f)=>sum+polygonArea(parts(f.geometry),project.toWorld),0)-10000)<1e-4);
    assert.ok(Math.abs(polygonArea(parts(rows.find(f=>f.id==="duplicate"||f.id==="river").geometry),project.toWorld)-1000)<1e-4);
});
test("depth slab contains relevant elevations through tilt and zoom",()=>{
    for(const elevation of [35,40,55,85])for(const span of [20,1000,5000]){
        const result=cameraDepthRange({span,elevation,targetY:10,minY:-5,maxY:240});
        const a=elevation*Math.PI/180;
        for(const y of [-5,10,240])for(const offset of [-span/2,span/2]){
            const depth=result.distance+(10-y+offset*Math.cos(a))/Math.sin(a);
            assert.ok(depth>result.near&&depth<result.far);
        }
        assert.ok(result.far-result.near<20000);
    }
    const close=cameraDepthRange({span:20,elevation:40,targetY:0,minY:0,maxY:60});
    assert.ok(close.far-close.near<500);
});
test("road strata separate all casings and surfaces at intersections",()=>{
    assert.ok(depthStyle("ground").offset<depthStyle("vegetation").offset);
    assert.ok(depthStyle("water").offset<depthStyle("road-edge").offset);
    assert.ok(depthStyle("road-edge").offset<depthStyle("road-local").offset);
    assert.ok(depthStyle("road-local").offset<depthStyle("road-major").offset);
    assert.ok(depthStyle(roadMaterial("road-edge",true)).offset>depthStyle("road-major").offset);
    assert.equal(depthStyle("building-wall").polygonOffset,false);
});

test("sequential subtraction preserves coverage if union of adjacent masks fails",()=>{
    const rows=[feature("base","landuse",{landuse:"residential"},rect(0,0,100,100)),
        feature("river-a","water",{},rect(0,0,20,100)),feature("river-b","water",{},rect(20,0,40,100))];
    const engine={union(){throw Error("fixture union failure");},difference(a,...masks){
        if(masks.length>1)throw Error("fixture combined mask failure");
        return polygonClipping.difference(a,...masks);
    }};
    const result=composeLandCover(rows,project,engine);
    assert.equal(result.stats.skipped,0);
    assert.ok(Math.abs(result.features.reduce((sum,f)=>sum+polygonArea(parts(f.geometry),project.toWorld),0)-10000)<1e-4);
});

test("numerical slivers and collinear backtracking spikes do not invalidate surface rings",()=>{
    const rectangle=[[0,0],[10,0],[10,10],[0,10],[0,0]];
    // The hole has a spur along its first horizontal edge, as observed
    // in the real vector-tile subtraction output.
    const hole=[[2,2],[4,2],[6,2+1e-9],[3,2],[3,5],[2,5],[2,2]];
    const sliver=[[20,0],[20,1e-10],[20,10],[20,0]];
    const result=cleanSurfacePolygons([[rectangle,hole],[sliver]]);
    assert.equal(result.length,1);
    assert.equal(result[0].length,2);
    assert.ok(result[0][1].length< hole.length);
    const h=result[0][1];
    for(let i=1;i<h.length;i++)assert.notDeepEqual(h[i],h[i-1]);
    assert.deepEqual(h[0],h.at(-1));
});

test("mapped road area surfaces outrank estimated centreline ribbons, not bridges",()=>{
    assert.ok(depthStyle("road-area~road-concrete").offset>depthStyle("road-major~asphalt").offset);
    assert.ok(depthStyle("road-area-estimated~asphalt").offset<depthStyle("road-local~asphalt").offset);
    assert.ok(depthStyle("footpath-area~pavers").offset<depthStyle("road-local~asphalt").offset);
    assert.ok(depthStyle("bridge-road-edge").offset>depthStyle("road-area~pavers").offset);
    assert.notEqual(depthStyle("road-local~gravel").offset,depthStyle("road-local~neutral-surface").offset);
});
