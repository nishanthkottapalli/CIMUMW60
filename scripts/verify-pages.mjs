import fs from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
import { createHash } from "node:crypto";
import { SOURCE_REVISION, publishedBoundary } from "../src/public-geography.mjs";
import { validatePublication } from "../src/publication.mjs";
import {FILES,readRelease,validateRelease} from "../src/geographic-release.mjs";
import {validateRegionalSnapshot} from "../src/mumbai-context.mjs";
import {validateTileManifest,assembleRegionTiles} from "../src/spatial/region-tiles.mjs";
import {SCENE_MODULES} from "./scene-files.mjs";
import {RELEASE_VERSION} from "./brand.mjs";
import {validateSceneAssets} from "../src/scene/assets.mjs";

const allowed = new Set([
    ...SCENE_MODULES, "data/scene-assets.json",
    ".nojekyll", "index.html", "report.html", "service-worker.js",
    "styles/public.css", "styles/map-controls.css", "styles/brand.css",
    "src/public-app.mjs", "src/intake-config.mjs", "src/maps.mjs", "src/report-picker.mjs", "src/leaflet-map.mjs",
    "src/ward-display.mjs", "src/three-map.mjs", "src/map-camera.mjs", "src/map-style.mjs",
    "src/map-navigation.mjs", "src/geography.mjs", "src/geographic-release.mjs", "src/public-geography.mjs", "src/mumbai-context.mjs",
    "src/taxonomy.mjs", "src/category-guide.mjs", "src/validation.mjs", "src/publication.mjs", "src/public-board.mjs",
    "manifest.webmanifest", "assets/icon.svg", "assets/category-icons.svg",
    "vendor/leaflet/leaflet.css", "vendor/leaflet/leaflet.esm.js",
    "vendor/leaflet/LICENSE", "vendor/leaflet/images/layers.png",
    "vendor/leaflet/images/layers-2x.png", "vendor/leaflet/images/marker-icon.png",
    "vendor/leaflet/images/marker-icon-2x.png", "vendor/leaflet/images/marker-shadow.png",
    "vendor/three/three.module.js", "vendor/three/three.core.js", "vendor/three/LICENSE",
    "vendor/polygon-clipping/polygon-clipping.umd.min.js", "vendor/polygon-clipping/LICENSE",
    "data/ward60-boundary.json", "data/publication.json", "data/mumbai-context.json", "data/public-geography/osm.json",
    "data/public-geography/manifest.json",
    ...["manifest.json",...Object.values(FILES)].map(f=>"data/geography/ward60/"+f)
]);

async function walk(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        assert.ok(!entry.isSymbolicLink(), "Symlinks prohibited");
        if (entry.isDirectory()) await walk(file);
        else assert.ok(allowed.has(path.relative("_site", file)), "Unexpected public file: " + file);
    }
}

const tileManifest=validateTileManifest(JSON.parse(await fs.readFile("_site/data/region-tiles/manifest.json","utf8")));
allowed.add("data/region-tiles/manifest.json");
for(const tile of tileManifest.tiles||[])allowed.add("data/region-tiles/"+tile.sha256+".json");
await walk("_site");
const reconstructed=await assembleRegionTiles(tileManifest,tile=>fs.readFile("_site/data/region-tiles/"+tile.sha256+".json","utf8"));
const originalRegion=JSON.parse(await fs.readFile("_site/data/mumbai-context.json","utf8"));
if(reconstructed){assert.deepEqual(reconstructed,originalRegion);await validateRegionalSnapshot(reconstructed);}
else assert.equal(originalRegion.state,"unavailable");
console.log("Verified complete regional shard reconstruction");
const sceneAssets=JSON.parse(await fs.readFile("_site/data/scene-assets.json","utf8"));
await validateSceneAssets(sceneAssets);
assert.deepEqual(sceneAssets,JSON.parse(await fs.readFile("scene-assets/current.json","utf8")));
console.log("Verified scene assets: "+sceneAssets.status);
const regional=await validateRegionalSnapshot(JSON.parse(await fs.readFile("_site/data/mumbai-context.json","utf8")));
console.log(regional?"Verified regional context: "+JSON.stringify(regional.count):"Regional context unavailable; local fallback only");
if(process.env.CIMUMW60_BOUNDARY_REDISTRIBUTION_CONFIRMED!=="1")await assert.rejects(fs.access("_site/data/ward60-boundary.json"),/ENOENT/);
const reviewed=await readRelease(async url=>new Response(await fs.readFile(url)),new URL("../_site/data/geography/ward60/",import.meta.url));
const sourceRelease=validateRelease(JSON.parse(await fs.readFile("geography/current.json","utf8")));
assert.deepEqual({...reviewed,assets:reviewed.assets.slice().sort((a,b)=>a.id.localeCompare(b.id))},{...sourceRelease,assets:sourceRelease.assets.slice().sort((a,b)=>a.id.localeCompare(b.id))});
const publication = JSON.parse(await fs.readFile("_site/data/publication.json", "utf8"));
validatePublication(publication);
assert.deepEqual(publication,JSON.parse(await fs.readFile("publication/current.json","utf8")));
const html = await fs.readFile("_site/index.html", "utf8");
const reportHTML=await fs.readFile("_site/report.html","utf8");
for(const page of [html,reportHTML]){
    assert.ok(page.includes('class="brand cw-brand"'));
    assert.ok(page.includes('class="brand-mark" aria-hidden="true">60<span>.</span>'));
    assert.ok(page.includes("Civic Intelligence · Mumbai Ward 60"));
    assert.ok(!page.includes("<!-- CW60_BRAND -->"));
    assert.ok(page.includes(`<footer class="cw-footer">CIMUMW60 · Public reporting · v${RELEASE_VERSION}</footer>`));
    assert.ok(!page.includes("<!-- CW60_FOOTER -->"));
}
assert.ok(!reportHTML.includes('aria-label="Main navigation"'),"Reporting must not restore old map/board tabs");
assert.ok(html.includes("./src/public-app.mjs"));
assert.ok(html.includes('name="cimumw60-revision" content="' + (process.env.GITHUB_SHA || "local") + '"'));
assert.ok(!html.includes("./src/app.mjs"));
for (const file of ["src/fixtures.mjs", "src/app.mjs", "src/files.mjs",
    "src/synthetic-evidence.mjs", "data/issues.json", "data/chronology.json",
    "data/issues.geojson", "data/issues.csv", "data/analytics.json"]) {
    await assert.rejects(fs.access("_site/" + file), /ENOENT/);
}
console.log("Public build contains no fabricated cases or private reporting source.");

try {
    const boundary=publishedBoundary(JSON.parse(await fs.readFile("build/verified-ward60.json","utf8")));
    assert.equal(boundary.features.length,1);
    if(process.env.CIMUMW60_BOUNDARY_REDISTRIBUTION_CONFIRMED==="1"){
        assert.deepEqual(publishedBoundary(JSON.parse(await fs.readFile("_site/data/ward60-boundary.json","utf8"))),boundary);
    }else await assert.rejects(fs.access("_site/data/ward60-boundary.json"),/ENOENT/);
    const manifest = JSON.parse(await fs.readFile("_site/data/public-geography/manifest.json", "utf8"));
    const raw = await fs.readFile("_site/data/public-geography/osm.json");
    assert.equal(manifest.schema, "cimumw60.public-osm.v1");
    assert.equal(manifest.licence, "ODbL-1.0");
    assert.equal(manifest.boundary_revision, SOURCE_REVISION);
    assert.equal(manifest.osm_sha256, createHash("sha256").update(raw).digest("hex"));
    assert.ok(manifest.roads >= 10 && manifest.buildings >= 10);
    console.log("Public OSM road/building snapshot and provenance verified.");
} catch (error) {
    if (error.code !== "ENOENT" || process.env.REQUIRE_PUBLIC_GEOGRAPHY === "1") throw error;
    console.log("No public vector snapshot bundled in non-deployment test.");
}
