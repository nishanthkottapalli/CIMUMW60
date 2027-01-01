import test from "node:test";
import assert from "node:assert/strict";
import {roadSpec,mappedWidth,roadPixelStyle} from "../src/geometry/road-spec.mjs";
import {worldFromExtent} from "../src/geography.mjs";
test("road width metadata, hierarchy and structures",()=>{
    assert.equal(mappedWidth("6.5 m"),6.5);
    assert.ok(Math.abs(mappedWidth("30 ft")-9.144)<1e-9);
    assert.equal(mappedWidth("6;8"),null);
    assert.equal(roadSpec({highway:"residential",width:"7 m"}).widthSource,"Mapped width");
    assert.equal(roadSpec({highway:"residential",lanes:"2"}).width,6);
    assert.equal(roadSpec({highway:"track"}).foot,false);
    assert.equal(roadSpec({highway:"primary_link"}).major,true);
    assert.equal(roadSpec({highway:"service",tunnel:"yes"}).underground,true);
    assert.equal(roadPixelStyle({highway:"service",width:"6"},"road",2).weight,3);
    assert.equal(roadPixelStyle({highway:"service",tunnel:"yes"},"road",2).dashArray,"5 4");
});
test("road area polygons and mangrove tags retain source geometry",()=>{
    const nodes=[[72.824,19.140],[72.825,19.140],[72.825,19.141],[72.824,19.141]].map(([lon,lat],i)=>({type:"node",id:i+1,lon,lat}));
    const raw={elements:[...nodes,{type:"way",id:50,nodes:[1,2,3,4,1],tags:{"area:highway":"residential"}},
        {type:"way",id:51,nodes:[1,2,3,4,1],tags:{natural:"wetland",wetland:"mangrove"}}]};
    const world=worldFromExtent(raw,[72.82,19.13,72.83,19.15]);
    assert.equal(world.vectors.features.find(f=>f.id==="way/50").geometry.type,"Polygon");
    assert.equal(world.vectors.features.find(f=>f.id==="way/51").properties.layer,"landuse");
});
