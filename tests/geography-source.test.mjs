import test from "node:test";
import assert from "node:assert/strict";
import { extractWard, syntheticWorld } from "../src/geography.mjs";
import { publishedBoundary, boundaryWorld, VINTAGE } from "../src/public-geography.mjs";

function standardisedFeature() {
    // Synthetic test polygon, deliberately not the actual copyrighted boundary.
    return {
        type: "Feature",
        properties: {
            ward_no: "60", source_properties: { WARD_NO: 60 },
            dataset_id: "mumbai_electoral_2025_pdf", boundary_vintage: VINTAGE,
            geometry_valid: true
        },
        geometry: {
            type: "MultiPolygon",
            coordinates: [[[
                [72.82, 19.129], [72.83, 19.129],
                [72.83, 19.153], [72.82, 19.153], [72.82, 19.129]
            ]]]
        }
    };
}

test("published ward_no and nested source properties are supported", () => {
    const data = { type: "FeatureCollection", features: [standardisedFeature()] };
    assert.equal(extractWard(data).properties.ward_no, "60");
    assert.equal(publishedBoundary(data).features.length, 1);
    assert.equal(boundaryWorld(data).boundaryOnly, true);
});

test("conflicting ward identifiers and incorrect boundary vintages fail closed", () => {
    const feature = standardisedFeature();
    feature.properties.WARD_NO = 61;
    assert.throws(() => extractWard({ type: "FeatureCollection", features: [feature] }));
    delete feature.properties.WARD_NO;
    feature.properties.boundary_vintage = "2017";
    assert.throws(() => publishedBoundary({ type: "FeatureCollection", features: [feature] }));
    assert.throws(() => publishedBoundary(syntheticWorld().boundary));
});
