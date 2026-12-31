/**
 * Download an ODbL vector snapshot for the public map. No civic records,
 * observation coordinates or downloaded electoral boundary are published.
 */
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { BOUNDARY_URL, SOURCE_REVISION, OSM_ENDPOINT, publishedBoundary } from "../src/public-geography.mjs";
import { buffered, extractWard, query, world } from "../src/geography.mjs";

const directory = "build/public-geography";
const digest = value => createHash("sha256").update(value).digest("hex");

async function readJSON(url, options = {}, maxBytes = 30 * 1024 * 1024) {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(65000),
        ...options
    });
    if (!response.ok) throw Error("Provider HTTP " + response.status);
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > maxBytes) throw Error("Geographic response exceeds size limit");
            chunks.push(value);
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

await fs.rm(directory, { recursive: true, force: true });

// Fail closed on a mismatched boundary; the snapshot itself is optional if
// the public Overpass service is temporarily unavailable.
const boundary = publishedBoundary(await readJSON(BOUNDARY_URL));
const extent = buffered(extractWard(boundary));
console.log("Verified published electoral ward 60, source revision " + SOURCE_REVISION);
console.log("Public geographic query extent: " + extent.join(", "));
try {
    const osm = await readJSON(OSM_ENDPOINT, {
        method: "POST",
        headers: { "User-Agent": "CIMUMW60/0.4.0 (+https://github.com/nishanthkottapalli/CIMUMW60)" },
        body: new URLSearchParams({ data: query(extent) })
    });
    const parsed = world({ boundary, osm });
    const roads = parsed.vectors.features.filter(feature => feature.properties.layer === "road").length;
    const buildings = parsed.vectors.features.filter(feature => feature.properties.layer === "building").length;
    if (!roads || !buildings) throw Error("OSM roads or buildings missing");
    const content = JSON.stringify(osm);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(directory + "/osm.json", content);
    await fs.writeFile(directory + "/manifest.json", JSON.stringify({
        schema: "cimumw60.public-osm.v1",
        source: OSM_ENDPOINT,
        licence: "ODbL-1.0",
        attribution: "© OpenStreetMap contributors",
        copyright: "https://www.openstreetmap.org/copyright",
        boundary_revision: SOURCE_REVISION,
        bbox: extent,
        osm_timestamp: parsed.vectors.timestamp,
        osm_sha256: digest(content),
        elements: osm.elements.length,
        roads,
        buildings,
        parser_skips: parsed.vectors.skipped
    }, null, 2) + "\n");
    console.log("OSM snapshot verified: " + roads + " road vectors, " + buildings + " building vectors");
} catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    console.warn("OSM snapshot unavailable: " + error.message);
    console.warn("Public map retains the publisher boundary and online basemap; retry vectors in the UI.");
}
