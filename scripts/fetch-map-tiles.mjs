/**
 * Alternative OSM-derived map geometry source. OpenFreeMap publishes
 * OpenMapTiles-format vector tiles; these are display geometries, not raw OSM
 * nodes/ways/relations. Tile-local IDs must never be treated as OSM asset IDs.
 */
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { bounds, points } from "../src/geography.mjs";

const TILEJSON = "https://tiles.openfreemap.org/planet/latest";
const MAX_TILES = 24;
const MAX_TILE_BYTES = 8 * 1024 * 1024;
const MAX_FEATURES = 30000;

function tileX(longitude, zoom) {
    return Math.floor((longitude + 180) / 360 * 2 ** zoom);
}

function tileY(latitude, zoom) {
    const radians = latitude * Math.PI / 180;
    return Math.floor((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2 * 2 ** zoom);
}

function intersects(a, b) {
    return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function styleProperties(layer, properties) {
    const name=properties.name_en||properties["name:en"]||properties.name;
    const names=typeof name==="string"&&name?{name}:{};
    if (layer === "building") {
        const height = Number(properties.render_height);
        const base=Number(properties.render_min_height);
        return {
            layer: "building",
            tags: {
                building: "yes", ...names,
                ...(height > 0 && height < 600 ? { height: String(height) } : {}),
                ...(base>0&&base<height?{min_height:String(base)}:{})
            }
        };
    }
    if (layer === "transportation") {
        const kind = String(properties.class || "");
        if (["rail", "transit", "aerialway", "ferry"].includes(kind)) return null;
        const foot = ["path", "footway", "pedestrian", "cycleway", "steps"].includes(kind);
        const structure=properties.brunnel==="bridge"?{bridge:"yes"}:properties.brunnel==="tunnel"?{tunnel:"yes"}:{};
        return {layer:foot?"footpath":"road",tags:{highway:kind||"road",...structure,...names}};
    }
    if (layer === "transportation_name" && names.name && !["rail","transit","aerialway","ferry"].includes(String(properties.class))) return {layer:"poi",tags:{...names,kind:"road_label"}};
    if (layer === "poi" && names.name) return {layer:"poi",tags:{...names,kind:String(properties.class||"place")}};
    if (layer === "water" || layer === "waterway") return { layer: "water", tags: { natural: "water", ...names } };
    if(layer==="place"&&names.name)return {layer:"poi",tags:{...names,kind:"neighbourhood"}};
    if (layer === "landuse" || layer === "landcover" || layer === "park") {
        return { layer: "landuse", tags: { landuse: String(properties.class || "mapped"), ...names } };
    }
    return null;
}

async function fetchBounded(url, limit) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error("OpenFreeMap HTTP " + response.status);
    const reader = response.body.getReader();
    let size = 0;
    const chunks = [];
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit) throw Error("Tile response exceeds limit");
            chunks.push(value);
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
    return Buffer.concat(chunks);
}

export async function fetchTileSnapshot(extent,{context=false}={}) {
    const metadata = JSON.parse((await fetchBounded(TILEJSON, 1024 * 1024)).toString("utf8"));
    const template = metadata.tiles?.[0];
    if (typeof template !== "string" || !template.startsWith("https://tiles.openfreemap.org/")) {
        throw Error("Unexpected public tile source");
    }
    const zoom = Math.min(14, Number(metadata.maxzoom ?? 14));
    if (zoom < 14) throw Error("Building-level map geometry unavailable");
    const [west, south, east, north] = extent;
    const coordinates = [];
    for (let x = tileX(west, zoom); x <= tileX(east, zoom); x++) {
        for (let y = tileY(north, zoom); y <= tileY(south, zoom); y++) {
            coordinates.push([x, y]);
        }
    }
    if (coordinates.length > MAX_TILES) throw Error("Tile budget exceeded");

    const features = [];
    const exactGeometry = new Set();
    for (const [x, y] of coordinates) {
        const url = template.replace("{z}", zoom).replace("{x}", x).replace("{y}", y);
        const tile = new VectorTile(new Pbf(await fetchBounded(url, MAX_TILE_BYTES)));
        for (const layerName of ["building", "transportation", "transportation_name", "poi", "water", "waterway", "landuse", "landcover", "park", "place"]) {
            const layer = tile.layers[layerName];
            if (!layer) continue;
            for (let index = 0; index < layer.length; index++) {
                const item = layer.feature(index);
                if(context&&layerName==="poi"&&!["school","hospital","railway","bus","college","town_hall","park","station","place_of_worship","university","police","library"].includes(String(item.properties.class)))continue;
                const properties = styleProperties(layerName, item.properties);
                if (!properties) continue;
                let geometry = item.toGeoJSON(x, y, zoom).geometry;
                // A tile road label is a name anchor, not an additional road.
                if(layerName==="transportation_name"){
                    const coordinates=points(geometry);if(!coordinates.length)continue;
                    geometry={type:"Point",coordinates:coordinates[Math.floor(coordinates.length/2)]};
                }
                if(properties.layer==="poi"&&geometry.type!=="Point")continue;
                if (properties.layer === "building" && !["Polygon", "MultiPolygon"].includes(geometry.type)) continue;
                const vertices = points(geometry);
                if (!vertices.length || !intersects(bounds(vertices), extent)) continue;
                const key = properties.layer + ":" + (properties.tags.name||"") + ":" + JSON.stringify(geometry);
                if (exactGeometry.has(key)) continue;
                exactGeometry.add(key);

                features.push({
                    type: "Feature",
                    id: "tile/" + zoom + "/" + x + "/" + y + "/" + layerName + "/" + index,
                    geometry,
                    properties: {
                        ...properties,
                        source: "OpenFreeMap / OpenMapTiles / OSM",
                        tile_derived: true
                    }
                });
                if (features.length > MAX_FEATURES) throw Error("Tile feature budget exceeded");
            }
        }
    }
    return {
        osm: {
            format: "cimumw60.osm-display-v1",
            source: TILEJSON,
            tile_template: template,
            licence: "ODbL-1.0",
            timestamp: null,
            features
        },
        source: TILEJSON,
        reused: false
    };
}
