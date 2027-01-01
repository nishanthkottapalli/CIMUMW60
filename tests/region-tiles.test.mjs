import test from "node:test";
import assert from "node:assert/strict";
import {makeRegionTiles,assembleRegionTiles,validateTileManifest,hashText} from "../src/spatial/region-tiles.mjs";
import {loadRegionTransport} from "../src/spatial/region-transport.mjs";
const bbox=[72.80,19.11,72.85,19.17];
async function snapshot(osm){
    return {schema:"cimumw60.mumbai-context.v1",state:"available",boundary_revision:"test",bbox,source:"fixture",licence:"ODbL-1.0",prepared_at:"2026-12-01",reused:false,sha256:await hashText(JSON.stringify(osm)),osm};
}
const raw={version:.6,osm3s:{timestamp_osm_base:"2026-12-01"},elements:[
    {type:"node",id:1,lat:19.13,lon:72.82},{type:"node",id:2,lat:19.15,lon:72.84},
    {type:"way",id:3,nodes:[1,2],tags:{highway:"primary"}},{type:"relation",id:4,members:[{type:"way",ref:3,role:"outer"}],tags:{type:"multipolygon"}}]};
test("raw OSM dependencies and exact ordered checksum survive spatial shards",async()=>{
    const original=await snapshot(raw),{manifest,files}=await makeRegionTiles(original);
    assert.ok(files.size>=2);
    assert.deepEqual(await assembleRegionTiles(manifest,tile=>files.get(tile.sha256+".json")),original);
    const wrong=structuredClone(manifest);wrong.tiles[0].sha256="a".repeat(64);
    await assert.rejects(assembleRegionTiles(wrong,tile=>files.get(tile.sha256+".json")));
    await assert.rejects(assembleRegionTiles(manifest,tile=>files.get(tile.sha256+".json")+" "));
    assert.throws(()=>validateTileManifest({...manifest,recordCount:99}));
});
test("complete cache supports offline reconstruction without network access",async()=>{
    const original=await snapshot(raw),{manifest,files}=await makeRegionTiles(original);
    const directory=new URL("https://example.test/data/region-tiles/");
    const saved=new Map(),cache={match:async u=>saved.get(String(u))?.clone(),put:async(u,v)=>saved.set(String(u),v.clone()),keys:async()=>[...saved.keys()].map(url=>({url})),delete:async r=>saved.delete(r.url)};
    const cacheStorage={open:async()=>cache};
    const fetcher=async url=>new Response(url.pathname.endsWith("manifest.json")?JSON.stringify(manifest):files.get(url.pathname.split("/").at(-1)));
    assert.deepEqual(await loadRegionTransport({directory,fetcher,cacheStorage}),original);
    assert.deepEqual(await loadRegionTransport({directory,offlineOnly:true,fetcher:()=>{throw Error("offline");},cacheStorage}),{...original,reused:true});
    const next=await snapshot({...raw,elements:raw.elements.map(row=>({...row,id:row.id+100}))});
    const newer=await makeRegionTiles(next);
    const partial=async url=>url.pathname.endsWith("manifest.json")?new Response(JSON.stringify(newer.manifest)):new Response("missing",{status:404});
    assert.deepEqual(await loadRegionTransport({directory,fetcher:partial,cacheStorage}),{...original,reused:true});
});
