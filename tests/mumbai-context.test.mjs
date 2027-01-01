import test from "node:test";
import assert from "node:assert/strict";
import {REGION_SCHEMA,TILE_SOURCE,regionDigest,validateRegionalSnapshot,unavailableRegion,attachMumbaiContext} from "../src/mumbai-context.mjs";
import {SOURCE_REVISION} from "../src/public-geography.mjs";
const bbox=[72.80,19.11,72.85,19.17];
function fixture(){
    const features=[];
    for(let i=0;i<100;i++){
        const x=72.803+(i%10)*.003,y=19.113+Math.floor(i/10)*.004;
        features.push({type:"Feature",id:"tile/test/b/"+i,properties:{layer:"building",tags:{building:"yes"},tile_derived:true},geometry:{type:"Polygon",coordinates:[[[x,y],[x+.0001,y],[x+.0001,y+.0001],[x,y+.0001],[x,y]]]}});
    }
    for(let i=0;i<50;i++){
        const y=19.112+i*.001;
        features.push({type:"Feature",id:"tile/test/r/"+i,properties:{layer:"road",tags:{highway:"residential"},tile_derived:true},geometry:{type:"LineString",coordinates:[[72.802,y],[72.847,y]]}});
    }
    return {format:"cimumw60.osm-display-v1",licence:"ODbL-1.0",features};
}
async function envelope(){const osm=fixture();return {schema:REGION_SCHEMA,state:"available",boundary_revision:SOURCE_REVISION,bbox,source:TILE_SOURCE,licence:"ODbL-1.0",prepared_at:"2027-01-01T00:00:00Z",reused:false,sha256:await regionDigest(osm),osm};}
test("regional data is bounded, checked and independently qualified",async()=>{
    const value=await envelope(),result=await validateRegionalSnapshot(value);
    assert.equal(result.count.buildings,100);assert.equal(result.count.roads,50);
    assert.equal(await validateRegionalSnapshot(unavailableRegion()),null);
    await assert.rejects(validateRegionalSnapshot({...value,sha256:"a".repeat(64)}));
    await assert.rejects(validateRegionalSnapshot({...value,bbox:[0,0,1,1]}));
    await assert.rejects(validateRegionalSnapshot({...value,source:"https://example.test"}));
    await assert.rejects(validateRegionalSnapshot({...value,osm:{...value.osm,synthetic:true}}));
});
test("regional context cannot replace an unavailable ward boundary or core",async()=>{
    const region=await validateRegionalSnapshot(await envelope());
    assert.equal(attachMumbaiContext(null,region),null);
    const core={ward:{},boundaryOnly:true};assert.equal(attachMumbaiContext(core,region),core);
    const available={ward:{},boundaryOnly:false};assert.equal(attachMumbaiContext(available,region).regionalContext,region);
});
