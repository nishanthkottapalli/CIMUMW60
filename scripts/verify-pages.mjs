import fs from "node:fs/promises";
import assert from "node:assert/strict";
import path from "node:path";
import { createHash } from "node:crypto";
import { SOURCE_REVISION } from "../src/public-geography.mjs";
import {
    fixtures
} from "../src/fixtures.mjs";
import {
    replay
} from "../src/domain.mjs";
const allow = new Set([".nojekyll", "index.html", "styles/main.css", "src/app.mjs", "src/domain.mjs", "src/taxonomy.mjs", "src/validation.mjs", "src/lifecycle.mjs", "src/review-model.mjs", "src/review-controller.mjs", "src/analytics.mjs", "src/files.mjs", "src/geography.mjs", "src/public-geography.mjs", "src/maps.mjs", "src/privacy.mjs", "src/fixtures.mjs", "src/synthetic-evidence.mjs", "src/site-mode.mjs", "manifest.webmanifest", "service-worker.js", "assets/icon.svg", "vendor/leaflet/leaflet.css", "vendor/leaflet/leaflet.esm.js", "vendor/leaflet/LICENSE", "vendor/leaflet/images/layers.png", "vendor/leaflet/images/layers-2x.png", "vendor/leaflet/images/marker-icon.png", "vendor/leaflet/images/marker-icon-2x.png", "vendor/leaflet/images/marker-shadow.png", "vendor/three/three.module.js", "vendor/three/three.core.js", "vendor/three/LICENSE", "data/chronology.json", "data/issues.json", "data/issues.geojson", "data/issues.csv", "data/analytics.json", "data/public-geography/osm.json", "data/public-geography/manifest.json"]);
async function walk(dir) {
    for (const d of await fs.readdir(dir, {
        withFileTypes: true
    })) {
        const p = path.join(dir, d.name);
        assert.ok(!d.isSymbolicLink(), "Symlink prohibited");
        if (d.isDirectory()) await walk(p);
        else assert.ok(allow.has(path.relative("_site", p)), "Unexpected public file: " + p);
    }
}
await walk("_site");
assert.equal((await fs.readFile("_site/src/site-mode.mjs", "utf8")).trim(), "export const PUBLIC_SITE = true;");
const events = JSON.parse(await fs.readFile("_site/data/chronology.json", "utf8"));
assert.deepEqual(events, fixtures());
assert.deepEqual(JSON.parse(await fs.readFile("_site/data/issues.json", "utf8")), replay(events, "evaluation").records);
console.log("Synthetic-only Pages content allowlist and fixture consistency verified.");

try {
    const manifest = JSON.parse(await fs.readFile("_site/data/public-geography/manifest.json", "utf8"));
    const raw = await fs.readFile("_site/data/public-geography/osm.json");
    assert.equal(manifest.schema, "cimumw60.public-osm.v1");
    assert.equal(manifest.licence, "ODbL-1.0");
    assert.equal(manifest.boundary_revision, SOURCE_REVISION);
    assert.equal(manifest.osm_sha256, createHash("sha256").update(raw).digest("hex"));
    assert.ok(manifest.roads >= 10 && manifest.buildings >= 10);
    console.log("Public OSM snapshot provenance verified.");
} catch (error) {
    if (error.code !== "ENOENT" || process.env.REQUIRE_PUBLIC_GEOGRAPHY === "1") throw error;
    console.log("No public vector snapshot bundled in non-deployment test.");
}
