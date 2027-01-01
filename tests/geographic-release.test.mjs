import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {validateRelease,toLayerFiles,readRelease,mergeApprovedGeography,FILES,SCHEMA,BOUNDARY_REVISION} from "../src/geographic-release.mjs";
import {contextualWardWorld} from "../src/ward-display.mjs";
import polygonClipping from "polygon-clipping";
const asset={id:"W60-T-0001",layer:"tree",scope:"ward",geometry:{type:"Point",coordinates:[72.825,19.141]},attributes:{species:"Fixture species",height:7,diameter_crown:4,osm_ref:"node/123"},source:{id:"fixture-survey",kind:"survey",licence:"CC0-1.0",observed_on:"2026-12-01",accuracy_m:3,attribution:"Synthetic test fixture",reference:"Fixture register"},verification:"human-reviewed"};
const release={schema:SCHEMA,state:"published",ward:"60",boundary_revision:BOUNDARY_REVISION,revision:4,generated_at:"2027-01-01T00:00:00Z",assets:[asset],retirements:[]};
test("strict geographic allowlist excludes private and model material",()=>{
    assert.equal(validateRelease(release),release);
    for(const change of [
        {...asset,evidence_sha256:"a".repeat(64)}, {...asset,source:{...asset.source,kind:"model"}},
        {...asset,attributes:{...asset.attributes,private_note:"do not publish"}}, {...asset,geometry:{type:"Point",coordinates:[0,0]}},
        {...asset,scope:"context",layer:"building"}, {...asset,source:{...asset.source,licence:"unknown"}},
        {...asset,source:{...asset.source,reference:"person@example.com"}}
    ])assert.throws(()=>validateRelease({...release,assets:[change]}));
    assert.throws(()=>validateRelease({...release,assets:[asset,{...asset,id:"W60-T-0002"}]}));
    assert.throws(()=>validateRelease({...release,boundary_revision:"other"}));
});
test("independent layer bytes are checked and decoded before use",async()=>{
    const data=toLayerFiles(release),files=new Map(),layers={};
    for(const [name,fc] of Object.entries(data)){const bytes=JSON.stringify(fc);files.set(name,bytes);layers[name]={sha256:createHash("sha256").update(bytes).digest("hex"),count:fc.features.length};}
    const {assets,...header}=release;files.set("manifest.json",JSON.stringify({...header,layers}));
    const fetcher=async url=>new Response(files.get(url.pathname.split("/").at(-1)));
    assert.deepEqual(await readRelease(fetcher,new URL("https://example.test/")),release);
    files.set(FILES.tree,JSON.stringify({type:"FeatureCollection",features:[]}));
    await assert.rejects(readRelease(fetcher,new URL("https://example.test/")));
});
test("explicit OSM replacement and context-only assets preserve jurisdiction",()=>{
    const ward={type:"Feature",geometry:{type:"Polygon",coordinates:[[[72.82,19.13],[72.83,19.13],[72.83,19.15],[72.82,19.15],[72.82,19.13]]]}};
    const world={ward,bounds:[72.82,19.13,72.83,19.15],vectors:{features:[{id:"node/123",geometry:asset.geometry,properties:{layer:"tree",tags:{natural:"tree"}}}]}};
    const context={...asset,id:"W60-R-0002",layer:"road",scope:"context",attributes:{name:"Fixture connector"},geometry:{type:"LineString",coordinates:[[72.819,19.14],[72.821,19.14]]}};
    const merged=mergeApprovedGeography(world,{...release,assets:[asset,context]});
    assert.equal(merged.vectors.features.length,2);
    const clipped=contextualWardWorld(merged,polygonClipping);
    assert.equal(clipped.ward,ward);assert.equal(clipped.vectors.features.length,1);
    assert.equal(clipped.vectors.features[0].id,asset.id);
    assert.ok(clipped.contextFeatures.some(f=>f.id===context.id));
});

test("only explicit reviewed retirement suppresses linked OSM geometry",()=>{
    const ward={type:"Feature",geometry:{type:"Polygon",coordinates:[[[72.82,19.13],[72.83,19.13],[72.83,19.15],[72.82,19.15],[72.82,19.13]]]}};
    const world={ward,bounds:[72.82,19.13,72.83,19.15],vectors:{features:[{id:"node/123",geometry:asset.geometry,properties:{layer:"tree",tags:{natural:"tree"}}}]}};
    assert.equal(mergeApprovedGeography(world,{...release,assets:[]}).vectors.features.length,1);
    const retirement={id:asset.id,layer:"tree",osm_ref:"node/123",source:asset.source,verification:"human-reviewed"};
    assert.equal(mergeApprovedGeography(world,{...release,assets:[],retirements:[retirement]}).vectors.features.length,0);
    assert.throws(()=>validateRelease({...release,assets:[],retirements:[{...retirement,source:{...retirement.source,kind:"model"}}]}));
});

test("reviewed architectural attributes are scoped to buildings",()=>{
    const building={...asset,id:"W60-B-0001",layer:"building",
        geometry:{type:"Polygon",coordinates:[[[72.824,19.14],[72.825,19.14],[72.825,19.141],[72.824,19.14]]]},
        attributes:{"building:part":"yes","roof:shape":"gabled","roof:height":3,min_height:6,height:15,"building:colour":"#aabbcc","roof:direction":90}};
    assert.equal(validateRelease({...release,assets:[building]}).assets[0],building);
    assert.throws(()=>validateRelease({...release,assets:[{...asset,attributes:{"roof:shape":"gabled"}}]}));
    assert.throws(()=>validateRelease({...release,assets:[{...building,attributes:{"roof:direction":361}}]}));
});

test("reviewed road polygons and carriageway width share a bounded road-only contract",()=>{
    const road={...asset,id:"W60-R-AREA",layer:"road",geometry:{type:"Polygon",coordinates:[[[72.824,19.14],[72.825,19.14],[72.825,19.141],[72.824,19.14]]]},attributes:{highway:"secondary",surface:"concrete","width:carriageway":8,access:"destination",motor_vehicle:"yes",ref:"Fixture"}};
    assert.equal(validateRelease({...release,assets:[road]}).assets[0],road);
    assert.throws(()=>validateRelease({...release,assets:[{...road,attributes:{"width:carriageway":80}}]}));
    assert.throws(()=>validateRelease({...release,assets:[{...asset,attributes:{"width:carriageway":8}}]}));
    assert.throws(()=>validateRelease({...release,assets:[{...road,attributes:{estimated_width_m:8}}]}));
});
