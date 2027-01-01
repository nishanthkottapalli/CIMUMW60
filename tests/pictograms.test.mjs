import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {TAXONOMY} from "../src/taxonomy.mjs";
import {CATEGORY_HELP} from "../src/category-guide.mjs";
import {reportGeometry} from "../src/report-picker.mjs";

test("every approved category has a unique descriptive pictogram and plain-language explanation",async()=>{
    const svg=await fs.readFile(new URL("../assets/category-icons.svg",import.meta.url),"utf8");
    const symbols=[...svg.matchAll(/<symbol id="([^"]+)"[^>]*viewBox="0 0 48 48"[^>]*>([\s\S]*?)<\/symbol>/g)];
    const ids=symbols.map(x=>x[1]);
    assert.equal(new Set(ids).size,24);
    assert.equal(new Set(symbols.map(x=>x[2])).size,24);
    for(const category of TAXONOMY){
        assert.ok(ids.includes(category.id));
        assert.ok(CATEGORY_HELP[category.id].length>10);
    }
    assert.ok(ids.includes("CAMERA")&&ids.includes("UPLOAD")&&ids.includes("PHOTO"));
    assert.ok(!/<(?:image|script|foreignObject)\b/i.test(svg),"Only self-contained vector pictograms");
});
test("report geometry excludes tagged nodes while keeping streets and footprints",()=>{
    const make=(layer,type,tags={})=>({properties:{layer,tags},geometry:{type}});
    const world={boundaryOnly:false,vectors:{features:[
        make("road","Point"),make("building","Point"),make("road","LineString"),
        make("building","Polygon"),make("footpath","LineString"),make("poi","Point"),
        make("tree","Point",{natural:"tree"}),make("tree","LineString",{natural:"tree_row"}),make("poi","Point",{name:"School",amenity:"school"})
    ]}};
    assert.equal(reportGeometry(world).vectors.features.length,6);
    assert.equal(world.vectors.features.length,9);
});
