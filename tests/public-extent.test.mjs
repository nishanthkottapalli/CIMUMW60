import test from "node:test";
import assert from "node:assert/strict";
import { worldFromExtent, membership } from "../src/geography.mjs";

const extent = [72.819, 19.127, 72.833, 19.155];
const raw = {
    elements: [
        { type: "node", id: 1, lon: 72.824, lat: 19.142 },
        { type: "node", id: 2, lon: 72.825, lat: 19.142 },
        { type: "node", id: 3, lon: 72.825, lat: 19.143 },
        { type: "node", id: 4, lon: 72.824, lat: 19.143 },
        { type: "way", id: 10, nodes: [1, 2], tags: { highway: "residential" } },
        { type: "way", id: 11, nodes: [1, 2, 3, 4, 1], tags: { building: "yes" } }
    ]
};

test("raw OSM extract renders without an electoral polygon", () => {
    const map = worldFromExtent(raw, extent);
    assert.equal(map.ward, null);
    assert.equal(map.boundaryUnavailable, true);
    assert.equal(map.boundaryOnly, false);
    assert.deepEqual(map.bounds, extent);
    assert.equal(map.vectors.features.length, 2);
    assert.equal(map.vectors.skipped, 0);
    assert.equal(membership([72.824, 19.142], map.ward), "unknown");
});

test("tile-derived display geometry supports the same extent-only path", () => {
    const osm = {
        format: "cimumw60.osm-display-v1", licence: "ODbL-1.0",
        features: [{
            type: "Feature", id: "tile/test/1",
            geometry: { type: "LineString", coordinates: [[72.824, 19.142], [72.825, 19.143]] },
            properties: { layer: "road", tags: { highway: "residential" }, tile_derived: true }
        }]
    };
    assert.equal(worldFromExtent(osm, extent).vectors.features.length, 1);
});

test("an extent does not legitimise fabricated or out-of-area data", () => {
    assert.throws(() => worldFromExtent({ ...raw, synthetic: true }, extent));
    assert.throws(() => worldFromExtent(raw, [0, 0, 1, 1]));
    assert.throws(() => worldFromExtent({ elements: [] }, extent));
});
