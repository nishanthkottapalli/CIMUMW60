import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {createHash} from "node:crypto";
import {generateSurfaceMaps,createTextureLibrary,TEXTURE_KINDS} from "../src/materials/surface-textures.mjs";
import {buildingSurfaceClasses,roadSurfaceClass,materialKey} from "../src/materials/surface-classes.mjs";
import {depthStyle} from "../src/scene/depth-policy.mjs";
test("original material maps are deterministic, distinct, bounded and opaque",()=>{
    const hashes=new Set();
    for(const kind of TEXTURE_KINDS){
        const a=generateSurfaceMaps(kind,64),b=generateSurfaceMaps(kind,64);
        assert.deepEqual(a.colour,b.colour);assert.deepEqual(a.height,b.height);
        assert.equal(a.colour.length,64*64*4);
        assert.ok(a.colour.every((v,i)=>i%4!==3||v===255));
        assert.ok(new Set(a.colour).size>8);
        hashes.add(createHash("sha256").update(a.colour).digest("hex"));
    }
    assert.equal(hashes.size,TEXTURE_KINDS.length);
});
test("source material class and representative fallbacks stay distinct",()=>{
    assert.equal(buildingSurfaceClasses({"building:material":"brick","roof:material":"metal"}).wall,"brick");
    assert.equal(buildingSurfaceClasses({"roof:material":"metal"}).roof,"roof-metal");
    assert.equal(buildingSurfaceClasses({}).roofEvidence,"representative material class");
    assert.equal(roadSurfaceClass({surface:"paving_stones"}).kind,"pavers");
    assert.equal(roadSurfaceClass({surface:"concrete"}).evidence,"mapped surface class");
    assert.equal(roadSurfaceClass({}).evidence,"representative surface class");
    assert.ok(depthStyle(materialKey("road-major","pavers")).offset>depthStyle(materialKey("road-major","asphalt")).offset);
    assert.ok(depthStyle(materialKey("road-major","pavers")).offset<depthStyle("bridge-road-edge").offset);
});
test("shared GPU texture resources have repeat/mipmaps and dispose once",()=>{
    const lib=createTextureLibrary(T),a=lib.get("asphalt");
    assert.equal(lib.get("asphalt"),a);assert.equal(a.map.wrapS,T.RepeatWrapping);
    assert.equal(a.map.generateMipmaps,true);assert.equal(a.map.colorSpace,T.NoColorSpace);
    let disposed=0;a.map.addEventListener("dispose",()=>disposed++);a.bumpMap.addEventListener("dispose",()=>disposed++);
    lib.dispose();lib.dispose();assert.equal(disposed,2);
});
