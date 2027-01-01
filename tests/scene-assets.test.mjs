import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {decodeRaster,emptySceneAssets,validateSceneAssets} from "../src/scene/assets.mjs";
import {sampleElevation,makeElevationSampler} from "../src/geometry/elevation.mjs";
import {projection} from "../src/geography.mjs";

function fixture(kind="terrain"){
    const bytes=Buffer.alloc(kind==="terrain"?16:12);
    if(kind==="terrain")[0,10,20,30].forEach((v,i)=>bytes.writeFloatLE(v,i*4));
    return {kind,bbox:[72.80,19.11,72.85,19.17],width:2,height:2,
        encoding:kind==="terrain"?"f32le-node-grid":"rgb8-pixel-grid",data:bytes.toString("base64"),
        sha256:createHash("sha256").update(bytes).digest("hex"),
        source:{provider:"Test only",product:"Synthetic fixture",licence:"CC0-1.0",attribution:"Test only",acquired:"2026-01-01",resolution_m:30,processing:"Synthetic fixture only",surface:kind==="terrain"?"DTM":"orthorectified-RGB",vertical_datum:kind==="terrain"?"EGM96":null}};
}

test("reviewed raster contract and checksum",async()=>{
    assert.deepEqual(await validateSceneAssets(emptySceneAssets()),{terrain:null,imagery:null});
    const value={...emptySceneAssets(),status:"approved",terrain:fixture(),imagery:fixture("imagery"),
        review:{approval_count:2,candidate_sha256:"a".repeat(64),approved_at:"2026-12-01T00:00:00Z"}};
    const result=await validateSceneAssets(value);
    assert.deepEqual([...result.terrain.heights],[0,10,20,30]);
    assert.equal(result.imagery.bytes.length,12);
    await assert.rejects(validateSceneAssets({...value,review:{...value.review,approval_count:1}}));
    await assert.rejects(decodeRaster({...fixture(),sha256:"a".repeat(64)},"terrain"));
    await assert.rejects(decodeRaster({...fixture(),source:{...fixture().source,surface:"DSM"}},"terrain"));
});

test("north-to-south bilinear sampling and fail-closed coverage",async()=>{
    const grid=await decodeRaster(fixture(),"terrain");
    assert.equal(sampleElevation(grid,72.80,19.17),0);
    assert.equal(sampleElevation(grid,72.85,19.11),30);
    assert.ok(Math.abs(sampleElevation(grid,72.825,19.14)-15)<1e-7);
    assert.equal(sampleElevation(grid,72.9,19.14),null);
    const world={bounds:grid.bbox,projection:projection([72.825,19.14])};
    assert.ok(Math.abs(makeElevationSampler(world,grid).sample(0,0)-15)<1e-7);
    assert.equal(makeElevationSampler({...world,contextBounds:[72.79,19.11,72.85,19.17]},grid).active,false);
});
