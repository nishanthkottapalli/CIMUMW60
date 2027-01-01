/** Audit the real build's entire road catalogue, not just a named sample. */
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import {worldFromExtent} from "../src/geography.mjs";
import {roadNetworkInventory} from "../src/geometry/road-corridor.mjs";
let manifest,osm;
try{manifest=JSON.parse(await fs.readFile("_site/data/public-geography/manifest.json","utf8"));osm=JSON.parse(await fs.readFile("_site/data/public-geography/osm.json","utf8"));}
catch(e){if(e.code!=="ENOENT")throw e;console.log("No source snapshot: road-network source audit not qualified");process.exit(0);}
const world=worldFromExtent(osm,manifest.bbox),rows=roadNetworkInventory(world.vectors.features,world.projection.toWorld);
assert.ok(rows.length>100);
assert.equal(rows.length,world.vectors.features.filter(f=>["road","footpath"].includes(f.properties.layer)&&f.geometry.type!=="Point").length);
assert.ok(rows.every(r=>Number.isFinite(r.width_m)&&r.width_m>0&&r.training_eligible===false));
const count=(key)=>Object.fromEntries([...new Set(rows.map(r=>r[key]))].sort().map(k=>[k,rows.filter(r=>r[key]===k).length]));
console.log("Road-network source coverage "+JSON.stringify({total:rows.length,vehicle:count("vehicle"),width:count("width_evidence"),surface:count("surface_evidence"),presentation:count("presentation")}));
await fs.mkdir("build/road-network-review",{recursive:true});
await fs.writeFile("build/road-network-review/inventory.json",JSON.stringify({schema:"cimumw60.road-network-review.v1",source:{osm_sha256:manifest.osm_sha256,prepared_at:manifest.prepared_at,licence:"ODbL-1.0"},roads:rows}));
