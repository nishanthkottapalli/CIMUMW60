/**
 * Public geography is not civic evidence. Requests use a fixed published ward
 * extent only, never an observation, GPS fix, report, or image.
 *
 * The boundary is fetched from its publisher instead of republished here:
 * its README identifies no explicit reuse licence. It is approximate.
 */
import { extractWard, bounds, points, buffered, query, world } from "./geography.mjs";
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
export const GEOGRAPHY_CACHE = "cimumw60-public-geography-v1";
const MAX_BYTES = 30 * 1024 * 1024;
const VECTOR_TTL = 7 * 24 * 60 * 60 * 1000;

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

async function fetchJSON(url, options = {}, maxBytes = MAX_BYTES) {
    const response = await fetch(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(45000),
        ...options
    });
    requireThat(response.ok, "Geographic provider returned HTTP " + response.status);

    // Enforce a byte limit even when the server omits Content-Length.
    const reader = response.body.getReader();
    const parts = [];
    let length = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            requireThat(length <= maxBytes, "Geographic response too large");
            parts.push(value);
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
    return JSON.parse(await new Blob(parts).text());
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

export async function loadPublishedBoundary({ offlineOnly = false } = {}) {
    const key = "./.public-map/ward60-boundary";
    const previous = await cached(key);
    if (previous?.revision === SOURCE_REVISION) {
        return publishedBoundary(previous.data);
    }
    requireThat(!offlineOnly, "No locally cached published boundary");
    let boundary;
    try {
        boundary = publishedBoundary(await fetchJSON(BOUNDARY_URL));
    } catch (primaryError) {
        try {
            boundary = publishedBoundary(await fetchJSON(BOUNDARY_MIRROR));
        } catch {
            throw primaryError;
        }
    }
    await save(key, { revision: SOURCE_REVISION, data: boundary });
    return boundary;
}

function validateVectors(osm, boundary) {
    const geography = { boundary, osm };
    const parsed = world(geography);
    requireThat(
        parsed.vectors.features.filter(feature => feature.properties.layer === "road").length >= 10 &&
        parsed.vectors.features.filter(feature => feature.properties.layer === "building" && ["Polygon", "MultiPolygon"].includes(feature.geometry.type)).length >= 10,
        "OSM snapshot lacks adequate road and building geometry"
    );
    return geography;
}

export async function loadPublishedVectors(boundary, { refresh = false, offlineOnly = false, snapshotOnly = false } = {}) {
    const key = "./.public-map/ward60-osm";
    const previous = await cached(key);
    const validPrevious = previous?.revision === SOURCE_REVISION && previous?.osm;

    if (validPrevious && (offlineOnly || (!refresh && Date.now() - previous.at < VECTOR_TTL))) {
        return validateVectors(previous.osm, boundary);
    }

    // The private local app may retrieve only the fixed public snapshot.
    // No observation, private file, GPS fix or viewport is sent to this URL.
    if (!refresh && !offlineOnly) {
        const sources = [
            new URL("../data/public-geography/", import.meta.url),
            new URL(PUBLISHED_SNAPSHOT)
        ];
        for (const source of sources) {
            try {
                const manifest = await fetchJSON(new URL("manifest.json", source));
                requireThat(
                    manifest.schema === "cimumw60.public-osm.v1" &&
                    manifest.boundary_revision === SOURCE_REVISION &&
                    manifest.licence === "ODbL-1.0",
                    "Unexpected geographic snapshot manifest"
                );
                const snapshot = await fetchJSON(new URL("osm.json", source));
                const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
                const digest = await crypto.subtle.digest("SHA-256", bytes);
                const hash = Array.from(new Uint8Array(digest), byte =>
                    byte.toString(16).padStart(2, "0")
                ).join("");
                requireThat(hash === manifest.osm_sha256, "OSM snapshot digest mismatch");
                const geography = validateVectors(snapshot, boundary);
                await save(key, { revision: SOURCE_REVISION, at: Date.now(), osm: snapshot });
                return geography;
            } catch {
                // Try the next authorised public source.
            }
        }
    }
    if (offlineOnly || snapshotOnly) throw Error("No locally available OSM vector snapshot");

    try {
        const url = new URL(OSM_ENDPOINT);
        url.searchParams.set("data", query(buffered(extractWard(boundary))));
        const osm = await fetchJSON(url);
        const geography = validateVectors(osm, boundary);
        await save(key, { revision: SOURCE_REVISION, at: Date.now(), osm });
        return geography;
    } catch (error) {
        if (validPrevious) return validateVectors(previous.osm, boundary);
        throw error;
    }
}

export function boundaryWorld(boundary) {
    return world({ boundary, osm: { elements: [] } });
}
