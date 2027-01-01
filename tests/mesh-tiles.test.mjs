import test from "node:test";
import assert from "node:assert/strict";
import {meshTileCatalogue,meshResidency} from "../src/spatial/mesh-tiles.mjs";
const f=(id,x,z)=>({id,properties:{layer:"building",tags:{height:"12"}},geometry:{type:"Polygon",coordinates:[[[x,z],[x+20,z],[x+20,z+20],[x,z+20],[x,z]]]}});
test("whole footprints are owned exactly once, including cross-cell buildings",()=>{
    const features=[f("west",390,0),f("east",420,0),f("distant",2000,2000)];
    const copy=JSON.stringify(features);
    const tiles=meshTileCatalogue(features,p=>p,{cellSize:400,maxFeatures:1,minY:-2,maxY:5});
    assert.deepEqual(tiles.flatMap(t=>t.entries).sort((a,b)=>a-b),[0,1,2]);
    assert.equal(tiles.length,3);
    for(const tile of tiles){
        const [x,y,z,X,Y,Z]=tile.bounds;
        assert.equal(y,-2);assert.equal(Y,17);
        for(const point of tile.features[0].geometry.coordinates[0])assert.ok(point[0]>=x&&point[0]<=X&&point[1]>=z&&point[1]<=Z);
    }
    assert.equal(JSON.stringify(features),copy);
});
test("progressive residency, cache eviction and cleanup preserve visible resources",()=>{
    const tiles=Array.from({length:30},(_,i)=>({id:String(i),i}));
    const live=new Set(),released=[];
    const stream=meshResidency(tiles,{maxInactive:2,build(t){const v={id:t.id};live.add(v);return v;},
        show(v,active){v.active=active;},release(v){assert.ok(live.delete(v));released.push(v.id);}});
    let state=stream.update(t=>t.i<10,t=>t.i,3);
    assert.equal(state.pending,7);assert.equal(state.active,3);
    state=stream.update(t=>t.i<10,t=>t.i,Infinity);
    assert.equal(state.pending,0);assert.equal(state.active,10);
    assert.equal(state.resident,10);
    state=stream.update(t=>t.i>=20,t=>t.i,Infinity);
    assert.equal(state.active,10);assert.equal(state.resident,12);assert.equal(state.evictions,8);
    assert.equal(stream.activeValues().length,10);
    assert.ok(stream.activeValues().every(v=>Number(v.id)>=20&&v.active));
    state=stream.update(t=>t.i===29,()=>0,0);
    assert.equal(state.active,1);assert.equal(state.resident,3);
    stream.dispose();stream.dispose();assert.equal(live.size,0);assert.equal(released.length,20);
});
