import test from "node:test";
import assert from "node:assert/strict";
import {worldFromExtent,width} from "../src/geography.mjs";
import {treeDimensions,mapLabelCandidates,featureSearchText} from "../src/map-style.mjs";
import {styleProperties} from "../scripts/fetch-map-tiles.mjs";
const extent=[72.818,19.128,72.832,19.152];
test("mapped trees, rows, vegetation and public landmarks survive raw OSM parsing",()=>{
    const osm={elements:[
        {type:"node",id:1,lon:72.824,lat:19.14,tags:{natural:"tree",height:"8",diameter_crown:"5"}},
        {type:"node",id:2,lon:72.825,lat:19.14},
        {type:"node",id:3,lon:72.825,lat:19.141,tags:{amenity:"school",name:"Fixture school"}},
        {type:"node",id:4,lon:72.824,lat:19.141},
        {type:"node",id:5,lon:72.824,lat:19.142,tags:{highway:"traffic_signals"}},
        {type:"way",id:10,nodes:[1,2],tags:{natural:"tree_row"}},
        {type:"way",id:11,nodes:[1,2,3,4,1],tags:{natural:"wood"}},
        {type:"way",id:12,nodes:[2,3],tags:{highway:"primary",name:"Fixture arterial",alt_name:"Fixture back road"}}
    ]};
    const features=worldFromExtent(osm,extent).vectors.features;
    assert.equal(features.filter(f=>f.properties.layer==="tree").length,2);
    assert.equal(features.filter(f=>f.properties.layer==="landuse").length,1);
    assert.equal(features.filter(f=>f.properties.layer==="poi").length,1);
    const road=features.find(f=>f.properties.layer==="road");
    assert.ok(featureSearchText(road).includes("fixture back road"));
    assert.ok(width({highway:"primary"})>width({highway:"service"}));
    assert.deepEqual(treeDimensions({height:"8 m",diameter_crown:"5",leaf_type:"needleleaved"}),{height:8,crown:5,conifer:true,source:"Mapped dimensions"});
    assert.equal(treeDimensions({}).source,"Estimated dimensions");
    const names=mapLabelCandidates({ward:{},vectors:{features},contextFeatures:[]});
    assert.ok(names.some(x=>x.name==="Fixture arterial"));assert.ok(names.some(x=>x.name==="Fixture school"));
});
test("tile fallback retains names and separates name anchors from road geometry",()=>{
    assert.deepEqual(styleProperties("transportation",{class:"primary",name:"Fixture arterial"}).tags,{highway:"primary",name:"Fixture arterial"});
    assert.equal(styleProperties("transportation",{class:"track"}).layer,"road");
    assert.equal(styleProperties("transportation",{class:"primary",brunnel:"bridge"}).tags.bridge,"yes");
    assert.equal(styleProperties("transportation_name",{class:"primary",name:"Fixture arterial"}).tags.kind,"road_label");
    assert.equal(styleProperties("poi",{class:"school",name:"Fixture school"}).layer,"poi");
    assert.equal(styleProperties("park",{class:"park",name:"Fixture park"}).tags.name,"Fixture park");
});
