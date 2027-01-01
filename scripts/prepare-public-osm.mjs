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
    BOUNDARY_URL, SOURCE_REVISION, OSM_ENDPOINT, CONTEXT_METRES, publishedBoundary
} from "../src/public-geography.mjs";
import { buffered, extractWard, worldFromExtent, world, lines, parts } from "../src/geography.mjs";
import { fetchTileSnapshot } from "./fetch-map-tiles.mjs";
import {metres} from "../src/geometry/building-spec.mjs";
import {roadSpec} from "../src/geometry/road-spec.mjs";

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

function measure(osm, boundary, extent=buffered(extractWard(boundary),CONTEXT_METRES)) {
    const parsed = world({ boundary, osm });
    const roads = parsed.vectors.features.filter(f => f.properties.layer === "road"&&lines(f.geometry).length).length;
    const buildings = parsed.vectors.features.filter(f =>
        f.properties.layer === "building" &&
        ["Polygon", "MultiPolygon"].includes(f.geometry.type)
    ).length;
    if (roads < 10 || buildings < 10) {
        throw Error("Missing or implausibly small road/building vector coverage");
    }
    const all=worldFromExtent(osm,extent).vectors.features;
    const coverage={
        road_vectors:all.filter(f=>f.properties.layer==="road"&&lines(f.geometry).length).length,
        measured_road_widths:all.filter(f=>["road","footpath"].includes(f.properties.layer)&&lines(f.geometry).length&&roadSpec(f.properties.tags,f.properties.layer).widthSource==="Mapped width").length,
        road_area_polygons:all.filter(f=>["road","footpath"].includes(f.properties.layer)&&parts(f.geometry).length).length,
        named_roads:all.filter(f=>f.properties.layer==="road"&&lines(f.geometry).length&&(f.properties.tags.name||f.properties.tags["name:en"])).length,
        tree_points:all.filter(f=>f.properties.layer==="tree"&&f.geometry.type==="Point").length,
        tree_rows:all.filter(f=>f.properties.layer==="tree"&&lines(f.geometry).length).length,
        vegetation_areas:all.filter(f=>f.properties.layer==="landuse"&&["wood","scrub","grassland","wetland","forest","grass","park","garden","village_green"].some(v=>Object.values(f.properties.tags).includes(v))).length,
        named_landmarks:all.filter(f=>["poi","landuse","building"].includes(f.properties.layer)&&(f.properties.tags.name||f.properties.tags["name:en"])).length,
        building_parts:all.filter(f=>f.properties.layer==="building"&&f.properties.tags["building:part"]&&f.properties.tags["building:part"]!=="no"&&parts(f.geometry).length).length,
        mapped_building_heights:all.filter(f=>f.properties.layer==="building"&&parts(f.geometry).length&&(metres(f.properties.tags.height)||metres(f.properties.tags["building:height"]))).length,
        mapped_roof_shapes:all.filter(f=>f.properties.layer==="building"&&parts(f.geometry).length&&f.properties.tags["roof:shape"]).length
    };
    const orientationNames=[...new Set(all.flatMap(f=>[f.properties.tags.name,f.properties.tags["name:en"],f.properties.tags.alt_name]).filter(n=>typeof n==="string"&&/back\s*road|lokhandwala|link road|janki\s*devi|bmc road|tandon|patwardhan|walawalkar|joggers|jogger.s|laxmi industrial|swami samarth/i.test(n)))].sort();
    return { parsed, roads, buildings, coverage, orientationNames };
}

function roadBuildingQuery(extent,mode="all") {
    const [west,south,east,north]=extent,box=[south,west,north,east].join(",");
    const core=["highway","area:highway","building","building:part","waterway","barrier"];
    const green=["landuse","leisure","natural","amenity","shop","tourism","historic","public_transport","railway","place"];
    const selectors=mode==="roads"?["highway","area:highway"]:mode==="core"?core:mode==="detail"?green:[...core,...green];
    const terms=selectors.flatMap(tag=>['way["'+tag+'"]('+box+');','relation["type"="multipolygon"]["'+tag+'"]('+box+');']);
    if(mode!=="core"&&mode!=="roads"){
        terms.push('node["natural"="tree"]('+box+');');
        for(const tag of ["amenity","shop","tourism","historic","public_transport","railway","place","leisure"]){
            terms.push('node["'+tag+'"]["name"]('+box+');');
        }
    }
    return "[out:json][timeout:45];("+terms.join("")+");(._;>;);out body;";
}
async function overpass(extent,mode="all") {
    const url=new URL(OSM_ENDPOINT);url.searchParams.set("data",roadBuildingQuery(extent,mode));
    const data=await readJSON(url,{headers:{"User-Agent":"CIMUMW60/0.5.7 (+https://github.com/nishanthkottapalli/CIMUMW60)"}});
    if(data.remark||!Array.isArray(data.elements))throw Error("Incomplete Overpass response");
    return data;
}
function mergeRaw(a,b){
    const elements=new Map();
    for(const item of [...a.elements,...b.elements]){
        const key=item.type+"/"+item.id,previous=elements.get(key);
        elements.set(key,previous?{...previous,...item,tags:{...previous.tags,...item.tags}}:item);
    }
    // Preserve the older source timestamp when combining two queries.
    const timestamps=[a.osm3s?.timestamp_osm_base,b.osm3s?.timestamp_osm_base].filter(Boolean).sort();
    return {version:.6,generator:"CIMUMW60 bounded OSM queries",osm3s:{timestamp_osm_base:timestamps[0]||null},elements:[...elements.values()]};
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
    measure(osm, boundary,manifest.bbox);
    return { osm, source: manifest.source, reused: true, extent:manifest.bbox, previousPreparedAt:manifest.prepared_at, acquisition:"reused" };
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
        return { osm: JSON.parse(raw), source: extractURL, reused: false, extent, acquisition:"regional-extract" };
    } finally {
        await fs.rm(temporary, { recursive: true, force: true });
    }
}

await fs.mkdir("build", { recursive: true });
const boundary = publishedBoundary(await readJSON(BOUNDARY_URL));
const extent = buffered(extractWard(boundary),CONTEXT_METRES);

// This file is for browser qualification only. It is not in the Pages allowlist.
await fs.writeFile(sourceFixture, JSON.stringify(boundary));
console.log("Verified published Ward 60, source revision " + SOURCE_REVISION);
console.log("Public extent: " + extent.join(", "));

let acquired=null,detail=null;
try{
    const osm=await overpass(extent);
    measure(osm,boundary,extent);
    acquired={osm,source:OSM_ENDPOINT,reused:false,extent,acquisition:"overpass"};
}catch(error){
    console.warn("Live Overpass unavailable: "+error.message);
    // Smaller independent requests avoid a building query starving tree/landmark data.
    const results=await Promise.allSettled([overpass(extent,"core"),overpass(extent,"detail")]);
    if(results[1].status==="fulfilled")detail=results[1].value;
    if(results[0].status==="fulfilled"&&detail){
        try{
            const osm=mergeRaw(results[0].value,detail);measure(osm,boundary,extent);
            acquired={osm,source:OSM_ENDPOINT,reused:false,extent,acquisition:"overpass-split"};
        }catch(error){console.warn("Split query incomplete: "+error.message);}
    }
}
// Prefer a real raw regional extract over vector tiles or stale releases.
if(!acquired){
    try{
        console.log("Preparing current raw regional OSM extract");
        const candidate=await fromExtract(extent);measure(candidate.osm,boundary,extent);acquired=candidate;
    }catch(error){console.warn("Regional extract unavailable: "+error.message.split("\n")[0]);}
}
if(!acquired){
    let previous=null,tile=null;
    try{previous=await reusePrevious(boundary);}catch(error){console.warn("No reusable snapshot: "+error.message);}
    try{tile=await fetchTileSnapshot(extent);measure(tile.osm,boundary,extent);tile.extent=extent;tile.acquisition="vector-tiles";}
    catch(error){tile=null;console.warn("Vector tile source unavailable: "+error.message);}
    // Keep raw OSM provenance if available; merge a fresh detail query into raw
    // fallback only, without claiming full context coverage or freshness.
    if(previous?.osm.elements){
        try{
            const fresh=await overpass(previous.extent,"roads");
            const roadCount=fresh.elements.filter(e=>e.type==="way"&&(e.tags?.highway||e.tags?.["area:highway"])).length;
            if(roadCount<10)throw Error("Road-only response too small");
            // Replace explicitly returned OSM IDs; retain unseen older records on this partial fallback.
            const incoming=new Map(fresh.elements.map(e=>[e.type+"/"+e.id,e]));
            const older=previous.osm.elements.filter(e=>!incoming.has(e.type+"/"+e.id));
            previous.osm=mergeRaw({...previous.osm,elements:older},fresh);
            previous.roadTimestamp=fresh.osm3s?.timestamp_osm_base||null;
            previous.acquisition="reused-with-roads";
        }catch(error){console.warn("Independent road refresh unavailable: "+error.message);}
    }
    if(previous?.osm.elements&&detail){
        previous.osm=mergeRaw(previous.osm,detail);
        previous.acquisition=previous.roadTimestamp?"reused-with-roads-and-detail":"reused-with-detail";
        previous.detailTimestamp=detail.osm3s?.timestamp_osm_base||null;
    }
    // Never replace a richer raw snapshot with a poorer tile-only one.
    acquired=previous?.osm.elements?previous:(tile||previous);
    if(acquired)console.warn("DEGRADED COVERAGE: "+acquired.acquisition+"; inspect source counts.");
}
if (!acquired) {
    await fs.rm(directory, { recursive: true, force: true });
    if (process.argv.includes("--require-vectors")) throw Error("No verified OSM vectors available");
    console.warn("DEGRADED GEOGRAPHY: verified boundary only; do not report full-vector qualification");
    process.exit(0);
}

const { osm, source, reused } = acquired;
const actualExtent=acquired.extent||extent;
const { parsed, roads, buildings, coverage, orientationNames } = measure(osm, boundary,actualExtent);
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
    bbox: actualExtent,
    requested_bbox:extent,
    acquisition:acquired.acquisition,
    previous_prepared_at:acquired.previousPreparedAt||null,
    detail_timestamp:acquired.detailTimestamp||null,
    road_timestamp:acquired.roadTimestamp||null,
    coverage,
    orientation_names:orientationNames,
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
console.log("GEOGRAPHIC COVERAGE: "+JSON.stringify({acquisition:acquired.acquisition,bbox:actualExtent,...coverage}));

console.log("MAPPED ORIENTATION NAMES: "+JSON.stringify(orientationNames));
if(!coverage.tree_points)console.warn("TREE COVERAGE: no individual trees available; do not infer a zero-tree ward.");
