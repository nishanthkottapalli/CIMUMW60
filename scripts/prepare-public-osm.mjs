/**
 * Build a self-contained ODbL vector snapshot, with the electoral boundary
 * independently fetched from its pinned publisher. Do not publish the
 * downloaded electoral polygon without a confirmed redistribution licence.
 *
 * A deployment must contain roads AND building footprints. Overpass outages
 * cannot silently downgrade a release into a blank map.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
    BOUNDARY_URL, SOURCE_REVISION, OSM_ENDPOINT, publishedBoundary
} from "../src/public-geography.mjs";
import { buffered, extractWard, world } from "../src/geography.mjs";
import { fetchTileSnapshot } from "./fetch-map-tiles.mjs";

const directory = "build/public-geography";
const sourceFixture = "build/verified-ward60.json";
const previousSite = "https://nishanthkottapalli.github.io/CIMUMW60/data/public-geography/";
const extractURL = "https://download.geofabrik.de/asia/india/western-zone-latest.osm.pbf";
const execute = promisify(execFile);
const digest = value => createHash("sha256").update(value).digest("hex");
const MAX_BYTES = 30 * 1024 * 1024;

async function readJSON(url, options = {}, maxBytes = MAX_BYTES) {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(65000),
        ...options
    });
    if (!response.ok) throw Error("Provider HTTP " + response.status);

    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) throw Error("Geographic response exceeds size limit");
            chunks.push(value);
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function measure(osm, boundary) {
    const parsed = world({ boundary, osm });
    const roads = parsed.vectors.features.filter(f => f.properties.layer === "road").length;
    const buildings = parsed.vectors.features.filter(f =>
        f.properties.layer === "building" &&
        ["Polygon", "MultiPolygon"].includes(f.geometry.type)
    ).length;
    if (roads < 10 || buildings < 10) {
        throw Error("Missing or implausibly small road/building vector coverage");
    }
    return { parsed, roads, buildings };
}

function roadBuildingQuery(extent) {
    const [west, south, east, north] = extent;
    const box = [south, west, north, east].join(",");
    const selectors = ["highway", "building", "building:part", "landuse", "leisure", "natural", "waterway", "barrier"];
    const terms = selectors.flatMap(tag => [
        'way["' + tag + '"](' + box + ");",
        'relation["type"="multipolygon"]["' + tag + '"](' + box + ");"
    ]);
    terms.push('node["natural"="tree"](' + box + ");");
    return "[out:json][timeout:45];(" + terms.join("") + ");(._;>;);out body;";
}

async function overpass(extent) {
    const url = new URL(OSM_ENDPOINT);
    url.searchParams.set("data", roadBuildingQuery(extent));
    return readJSON(url, {
        headers: { "User-Agent": "CIMUMW60/0.4.0 (+https://github.com/nishanthkottapalli/CIMUMW60)" }
    });
}

async function reusePrevious(boundary) {
    const manifest = await readJSON(previousSite + "manifest.json");
    if (
        manifest.schema !== "cimumw60.public-osm.v1" ||
        manifest.boundary_revision !== SOURCE_REVISION ||
        manifest.licence !== "ODbL-1.0"
    ) throw Error("Previous snapshot has wrong provenance");
    const osm = await readJSON(previousSite + "osm.json");
    if (digest(JSON.stringify(osm)) !== manifest.osm_sha256) {
        throw Error("Previous snapshot checksum mismatch");
    }
    measure(osm, boundary);
    return { osm, source: manifest.source, reused: true };
}

async function fromExtract(extent) {
    // The regional extract is a build-time fallback, not a public-client
    // request. Only the small ward bounding box is published.
    const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "cimumw60-osm-"));
    try {
        try {
            await execute("osmium", ["--version"]);
        } catch {
            if (!process.env.CI) {
                throw Error("Install osmium-tool for the regional-extract fallback");
            }
            await execute("sudo", ["apt-get", "update", "-qq"], { timeout: 180000 });
            await execute("sudo", ["apt-get", "install", "-y", "-qq", "osmium-tool"], { timeout: 180000 });
        }
        const pbf = path.join(temporary, "western-zone.osm.pbf");
        const ward = path.join(temporary, "ward.osm.pbf");
        const xml = path.join(temporary, "ward.osm");
        const json = path.join(temporary, "ward.json");

        await execute("curl", [
            "--fail", "--location", "--retry", "2", "--max-time", "240",
            "--max-filesize", "400000000", "--output", pbf, extractURL
        ], { timeout: 300000 });

        await execute("osmium", [
            "extract", "--bbox", extent.join(","), "--strategy", "complete_ways",
            "--output", ward, pbf
        ], { timeout: 180000 });
        await execute("osmium", ["cat", ward, "-o", xml], { timeout: 60000 });

        let timestamp = "";
        try {
            timestamp = (await execute("osmium", [
                "fileinfo", "-g", "header.option.osmosis_replication_timestamp", pbf
            ])).stdout.trim();
        } catch {}
        await execute("python3", [
            "scripts/osm-xml-to-json.py", xml, json, "--timestamp", timestamp
        ], { timeout: 60000 });

        const raw = await fs.readFile(json);
        if (raw.length > MAX_BYTES) throw Error("Ward extract exceeds JSON size limit");
        return { osm: JSON.parse(raw), source: extractURL, reused: false };
    } finally {
        await fs.rm(temporary, { recursive: true, force: true });
    }
}

await fs.mkdir("build", { recursive: true });
const boundary = publishedBoundary(await readJSON(BOUNDARY_URL));
const extent = buffered(extractWard(boundary));

// This file is for browser qualification only. It is not in the Pages allowlist.
await fs.writeFile(sourceFixture, JSON.stringify(boundary));
console.log("Verified published Ward 60, source revision " + SOURCE_REVISION);
console.log("Public extent: " + extent.join(", "));

let acquired = null;
try {
    const osm = await overpass(extent);
    measure(osm, boundary);
    acquired = { osm, source: OSM_ENDPOINT, reused: false };
} catch (error) {
    console.warn("Live Overpass unavailable: " + error.message);
}

if (!acquired) {
    try {
        acquired = await reusePrevious(boundary);
        console.log("Reusing the last verified public ODbL snapshot");
    } catch (error) {
        console.warn("No reusable snapshot: " + error.message);
    }
}
if (!acquired) {
    try {
        acquired = await fetchTileSnapshot(extent);
        measure(acquired.osm, boundary);
        console.log("Acquired real OSM-derived OpenFreeMap display vectors");
    } catch (error) {
        acquired = null;
        console.warn("Vector tile source unavailable: " + error.message);
    }
}
if (!acquired) {
    try {
        console.log("Preparing the ward from the Geofabrik Western Zone extract");
        acquired = await fromExtract(extent);
    } catch (error) {
        console.warn("Regional extract unavailable: " + error.message.split("\n")[0]);
    }
}
if (!acquired) {
    await fs.rm(directory, { recursive: true, force: true });
    if (process.argv.includes("--require-vectors")) throw Error("No verified OSM vectors available");
    console.warn("DEGRADED GEOGRAPHY: verified boundary only; do not report full-vector qualification");
    process.exit(0);
}

const { osm, source, reused } = acquired;
const { parsed, roads, buildings } = measure(osm, boundary);
const content = JSON.stringify(osm);
if (Buffer.byteLength(content) > MAX_BYTES) throw Error("Public snapshot too large");

await fs.rm(directory, { recursive: true, force: true });
await fs.mkdir(directory, { recursive: true });
await fs.writeFile(directory + "/osm.json", content);
await fs.writeFile(directory + "/manifest.json", JSON.stringify({
    schema: "cimumw60.public-osm.v1",
    source,
    licence: "ODbL-1.0",
    attribution: "© OpenStreetMap contributors",
    copyright: "https://www.openstreetmap.org/copyright",
    boundary_revision: SOURCE_REVISION,
    bbox: extent,
    osm_timestamp: parsed.vectors.timestamp,
    prepared_at: new Date().toISOString(),
    reused,
    osm_sha256: digest(content),
    elements: osm.elements?.length ?? osm.features.length,
    geometry_format: osm.format || "raw-osm",
    roads,
    buildings,
    parser_skips: parsed.vectors.skipped
}, null, 2) + "\n");
console.log("REQUIRED WARD SNAPSHOT: " + roads + " road vectors, " +
    buildings + " building footprints, " + parsed.vectors.skipped + " parser skips");
