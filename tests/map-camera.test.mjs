import test from "node:test";
import assert from "node:assert/strict";
import { bearing, zoomSpan, panTarget, fitSpan, leafletResolution, leafletZoom, scaleBar } from "../src/map-camera.mjs";

test("map zoom changes span reversibly within bounds", () => {
    const zoomed = zoomSpan(1000, 1);
    assert.ok(zoomed < 1000);
    assert.ok(Math.abs(zoomSpan(zoomed, -1) - 1000) < 1e-8);
    assert.equal(zoomSpan(12, 20), 12);
    assert.equal(zoomSpan(12000, -20), 12000);
});

test("north-up camera drag and rotation use metre coordinates", () => {
    assert.equal(bearing(-30), 330);
    assert.deepEqual(panTarget([0, 0], 10, 5, 2, 0, 90), [-20, -10]);
    assert.ok(Math.abs(panTarget([0, 0], 10, 0, 2, 90, 90)[1] - 20) < 1e-8);
});

test("fit adapts to a portrait viewport and scale has consistent units", () => {
    assert.ok(fitSpan(1400, 2600, 390, 750) > fitSpan(1400, 2600, 1200, 750));
    const resolution = leafletResolution(19.14, 17);
    assert.ok(Math.abs(leafletZoom(19.14, resolution) - 17) < 1e-8);
    assert.equal(scaleBar(1).label, "50 m");
    assert.equal(scaleBar(20).label, "1 km");
    assert.equal(scaleBar(0), null);
});
