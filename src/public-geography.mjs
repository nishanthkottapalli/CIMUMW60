/**
 * Public geography is not civic evidence. Requests use a fixed published ward
 * extent only, never an observation, GPS fix, report, or image.
 *
 * The approximate boundary defaults to its pinned publisher/mirror. A local
 * copy is optional only with documented source redistribution permission.
 */
import { extractWard, bounds, points, buffered, query, world, worldFromExtent } from "./geography.mjs";
import { requireThat } from "./validation.mjs";

export const SOURCE_REVISION = "e7867df1451d09351d4f2d870fe1603e17ca41d4";
export const BOUNDARY_URL =
    "https://raw.githubusercontent.com/in-rolls/mumbai-ward-shp/" +
    SOURCE_REVISION + "/data/boundaries/mumbai_electoral_2025_pdf/wards.geojson";
export const BOUNDARY_MIRROR = "https://cdn.jsdelivr.net/gh/in-rolls/mumbai-ward-shp@" +
    SOURCE_REVISION + "/data/boundaries/mumbai_electoral_2025_pdf/wards.geojson";
export const PUBLISHED_SNAPSHOT = "https://nishanthkottapalli.github.io/CIMUMW60/data/public-geography/";
export const SOURCE_PAGE =
    "https://github.com/in-rolls/mumbai-ward-shp/tree/" + SOURCE_REVISION +
    "/data/boundaries/mumbai_electoral_2025_pdf";
export const OSM_ENDPOINT = "https://overpass.private.coffee/api/interpreter";
export const VINTAGE = "2025-10-03";
export const CONTEXT_METRES = 300;
export const GEOGRAPHY_CACHE = "cimumw60-public-geography-v1";
const MAX_BYTES = 30 * 1024 * 1024;
const VECTOR_TTL = 7 * 24 * 60 * 60 * 1000;
const SOURCE_TIMEOUT = 18000;
const BOUNDARY_KEY = "./.public-map/ward60-boundary";
const VECTOR_KEY = "./.public-map/ward60-osm";
const SNAPSHOT_KEY = "./.public-map/ward60-verified-snapshot-v1";

export function publishedBoundary(raw) {
    const ward = extractWard(raw);
    const p = ward.properties;
    requireThat(
        p.dataset_id === "mumbai_electoral_2025_pdf" &&
        p.boundary_vintage === VINTAGE &&
        p.geometry_valid === true && !p.synthetic,
        "Unexpected electoral dataset or vintage"
    );
    const [west, south, east, north] = bounds(points(ward.geometry));
    requireThat(
        west > 72.81 && east < 72.84 && south > 19.12 && north < 19.16 &&
        north - south > 0.01,
        "Published Ward 60 extent does not match the expected area"
    );
    return { type: "FeatureCollection", features: [ward] };
}

/**
 * Keep the abort timer alive for the body as well as the headers. Using
 * AbortController rather than AbortSignal.timeout also supports older browsers.
 */
async function fetchJSON(url, options = {}, maxBytes = MAX_BYTES) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SOURCE_TIMEOUT);
    let reader;
    try {
        const response = await fetch(url, {
            credentials: "omit",
            referrerPolicy: "no-referrer",
            cache: "no-cache",
            ...options,
            signal: controller.signal
        });
        requireThat(response.ok, "Geographic provider returned HTTP " + response.status);
        reader = response.body.getReader();
        const parts = [];
        let length = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            requireThat(length <= maxBytes, "Geographic response too large");
            parts.push(value);
        }
        return JSON.parse(await new Blob(parts).text());
    } finally {
        clearTimeout(timeout);
        if (reader) await reader.cancel().catch(() => {});
    }
}

async function cacheHandle() {
    try {
        return await caches.open(GEOGRAPHY_CACHE);
    } catch {
        return null;
    }
}

async function cached(key) {
    try {
        const cache = await cacheHandle();
        const response = await cache?.match(new URL(key, location.href));
        return response ? await response.json() : null;
    } catch {
        return null;
    }
}

async function save(key, value) {
    try {
        const cache = await cacheHandle();
        await cache?.put(
            new URL(key, location.href),
            new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } })
        );
    } catch {
        // Storage eviction or disabled CacheStorage must not block rendering.
    }
}

async function discard(key) {
    try {
        const cache = await cacheHandle();
        await cache?.delete(new URL(key, location.href));
    } catch {}
}

export async function loadPublishedBoundary({ offlineOnly = false } = {}) {
    const previous = await cached(BOUNDARY_KEY);
    if (previous?.revision === SOURCE_REVISION) {
        try {
            return publishedBoundary(previous.data);
        } catch {
            await discard(BOUNDARY_KEY);
        }
    }
    requireThat(!offlineOnly, "No valid cached electoral boundary");

    // Either mirror may be blocked by a network or browser. Do not wait for
    // the primary timeout before trying the second public source.
    const boundary = await Promise.any(
        [new URL("../data/ward60-boundary.json", import.meta.url).href, BOUNDARY_URL, BOUNDARY_MIRROR].map(async source =>
            publishedBoundary(await fetchJSON(source))
        )
    ).catch(() => { throw Error("Neither published boundary source was available"); });

    await save(BOUNDARY_KEY, { revision: SOURCE_REVISION, data: boundary });
    return boundary;
}

function requireCoverage(parsed) {
    requireThat(
        parsed.vectors.features.filter(feature => feature.properties.layer === "road").length >= 10 &&
        parsed.vectors.features.filter(feature => feature.properties.layer === "building" &&
            ["Polygon", "MultiPolygon"].includes(feature.geometry.type)).length >= 10,
        "OSM snapshot lacks adequate road and building geometry"
    );
    return parsed;
}

function validateVectors(osm, boundary) {
    const geography = { boundary, osm };
    requireCoverage(world(geography));
    return geography;
}

function validateManifest(manifest) {
    requireThat(manifest?.schema === "cimumw60.public-osm.v1" &&
        manifest.boundary_revision === SOURCE_REVISION &&
        manifest.licence === "ODbL-1.0" &&
        /^[0-9a-f]{64}$/.test(manifest.osm_sha256 || "") &&
        Array.isArray(manifest.bbox) && manifest.bbox.length === 4 &&
        manifest.bbox.every(Number.isFinite), "Unexpected geographic snapshot manifest");
}

async function verifySnapshot(snapshot) {
    validateManifest(snapshot?.manifest);
    const bytes = new TextEncoder().encode(JSON.stringify(snapshot.osm));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), byte =>
        byte.toString(16).padStart(2, "0")).join("");
    requireThat(hash === snapshot.manifest.osm_sha256, "OSM snapshot digest mismatch");
    requireCoverage(worldFromExtent(snapshot.osm, snapshot.manifest.bbox));
    return snapshot;
}

/**
 * Independently load the published ODbL vectors, without needing the
 * electoral polygon. Cached data is checksum-checked again before use.
 */
export async function loadPublishedSnapshot({ offlineOnly = false, refresh = false } = {}) {
    let previous = null;
    const candidate = await cached(SNAPSHOT_KEY);
    if (candidate) {
        try {
            previous = await verifySnapshot(candidate);
        } catch {
            await discard(SNAPSHOT_KEY);
        }
    }
    if (offlineOnly) {
        requireThat(previous, "No verified cached OSM snapshot");
        return previous;
    }

    // Prefer the current deployed snapshot, not a week-old browser cache.
    // The two URLs can be identical on Pages; deduplicate them.
    const sources = [...new Set([
        new URL("../data/public-geography/", import.meta.url).href,
        PUBLISHED_SNAPSHOT
    ])];
    if (!refresh && previous && Date.now() - previous.at < 5 * 60 * 1000) {
        return previous;
    }
    const errors = [];
    for (const source of sources) {
        try {
            const manifest = await fetchJSON(new URL("manifest.json", source), {}, 1024 * 1024);
            validateManifest(manifest);
            const osm = await fetchJSON(new URL("osm.json", source));
            const snapshot = await verifySnapshot({ manifest, osm, at: Date.now() });
            await save(SNAPSHOT_KEY, snapshot);
            return snapshot;
        } catch (error) {
            errors.push(error.message);
        }
    }
    if (previous) return previous;
    throw Error("No verified OSM snapshot available: " + errors.join("; "));
}

export function snapshotWorld(snapshot, boundary = null) {
    validateManifest(snapshot.manifest);
    const extract=requireCoverage(worldFromExtent(snapshot.osm,snapshot.manifest.bbox));
    if(!boundary)return extract;
    const wardWorld=world({boundary,osm:snapshot.osm});
    return {...wardWorld,vectors:extract.vectors,contextExtent:snapshot.manifest.bbox.slice(),
        geographyCoverage:snapshot.manifest.coverage||null,boundaryOnly:false};
}

/** Local field acquisition requires the actual electoral boundary. */
export async function loadPublishedVectors(boundary, { refresh = false, offlineOnly = false, snapshotOnly = false } = {}) {
    const previous = await cached(VECTOR_KEY);
    let fallback = null;
    if (previous?.revision === SOURCE_REVISION && previous.osm) {
        try {
            fallback = validateVectors(previous.osm, boundary);
        } catch {
            await discard(VECTOR_KEY);
        }
    }

    try {
        const snapshot = await loadPublishedSnapshot({ offlineOnly, refresh });
        return validateVectors(snapshot.osm, boundary);
    } catch {
        // A previously validated direct Overpass response may remain useful.
    }

    if (fallback && (offlineOnly || snapshotOnly ||
        (!refresh && Date.now() - previous.at < VECTOR_TTL))) return fallback;
    if (offlineOnly || snapshotOnly) throw Error("No verified OSM vector snapshot");

    try {
        const url = new URL(OSM_ENDPOINT);
        url.searchParams.set("data", query(buffered(extractWard(boundary))));
        const osm = await fetchJSON(url);
        const geography = validateVectors(osm, boundary);
        await save(VECTOR_KEY, { revision: SOURCE_REVISION, at: Date.now(), osm });
        return geography;
    } catch (error) {
        if (fallback) return fallback;
        throw error;
    }
}

export function boundaryWorld(boundary) {
    return world({ boundary, osm: { elements: [] } });
}
