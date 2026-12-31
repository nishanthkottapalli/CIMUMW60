import fs from "node:fs/promises";
import {
    createHash
} from "node:crypto";
import {
    extractWard,
    buffered,
    query,
    world
} from "../src/geography.mjs";
if (!process.argv.includes("--accept-boundary-terms")) throw Error("Review boundary data reuse rights first; pass --accept-boundary-terms");
const args = process.argv.slice(2), i = args.indexOf("--boundary-file"), j = args.indexOf("--osm-file");
const fetchJSON = async(url, opt = {}) => {
    const r = await fetch(url, {
        ...opt,
        signal: AbortSignal.timeout(120000)
    });
    if (!r.ok) throw Error("HTTP " + r.status);
    const s = await r.text();
    if (s.length > 60 * 1024 * 1024) throw Error("Dataset too large");
    return JSON.parse(s);
};
const source = "https://raw.githubusercontent.com/in-rolls/mumbai-ward-shp/e7867df1451d09351d4f2d870fe1603e17ca41d4/data/boundaries/mumbai_electoral_2025_pdf/wards.geojson";
const full = i >= 0 ? JSON.parse(await fs.readFile(args[i + 1], "utf8")): await fetchJSON(source);
const ward = extractWard(full), boundary = {
    type: "FeatureCollection",
    features: [ward]
};
const osm = j >= 0 ? JSON.parse(await fs.readFile(args[j + 1], "utf8")): await fetchJSON("https://overpass.private.coffee/api/interpreter", {
    method: "POST",
    body: new URLSearchParams({
        data: query(buffered(ward))
    })
});
const g = {
    boundary,
    osm
}, w = world(g);
if (!w.vectors.features.some(f => f.properties.layer === "road")) throw Error("No mapped road vectors");
await fs.mkdir("data/geography", {
    recursive: true
});
for (const [n, v] of [["ward60.geojson", boundary], ["osm.json", osm]]) await fs.writeFile("data/geography/" + n, JSON.stringify(v));
await fs.writeFile("data/geography/manifest.json", JSON.stringify({
    source: i >= 0 ? "operator-provided": source,
    boundary_sha256: createHash("sha256").update(JSON.stringify(boundary)).digest("hex"),
    osm_sha256: createHash("sha256").update(JSON.stringify(osm)).digest("hex"),
    osm_timestamp: w.vectors.timestamp,
    features: w.vectors.features.length,
    skipped: w.vectors.skipped,
    warnings: w.vectors.warnings,
    limitations: "Approximate PDF-derived ward; structural verification only; OSM ODbL."
}, null, 2));
console.log("Prepared local files. Import them through the private field workspace; inspect against the official ward map.");
