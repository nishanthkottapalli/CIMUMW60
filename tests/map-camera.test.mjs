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

import {mapPreset,fitWardCamera} from "../src/map-camera.mjs";
test("screenshot presets frame the actual ward on landscape and portrait screens",()=>{
    const vertices=[[-650,-1400],[400,-1100],[650,1200],[-200,1450],[-450,300]];
    assert.deepEqual(mapPreset(),{bearing:36,elevation:40});
    assert.deepEqual(mapPreset(true),{bearing:68,elevation:40});
    for(const preset of [mapPreset(),mapPreset(true)])for(const [w,h] of [[900,748],[390,500],[1100,650]]){
        const f=fitWardCamera(vertices,w,h,preset);
        const t=preset.bearing*Math.PI/180,a=preset.elevation*Math.PI/180;
        for(const [x,z] of vertices){
            const dx=x-f.target[0],dz=z-f.target[1];
            const u=dx*Math.cos(t)-dz*Math.sin(t),v=-(dx*Math.sin(t)+dz*Math.cos(t))*Math.sin(a);
            assert.ok(Math.abs(u)<=f.span*w/h/2);
            assert.ok(Math.abs(v)<=f.span/2);
        }
    }
});

import {anchorGesture} from "../src/map-camera.mjs";
test("pinch and rotate keep the geographic point below the midpoint fixed",()=>{
    const target=[200,100],before=[35,-20],after=[47,15];
    const next=anchorGesture(target,before,after,2,1.1,355,8,40);
    const oldOffset=panTarget([0,0],before[0],before[1],2,355,40);
    const newOffset=panTarget([0,0],after[0],after[1],1.1,8,40);
    assert.ok(Math.hypot(target[0]-oldOffset[0]-(next[0]-newOffset[0]),target[1]-oldOffset[1]-(next[1]-newOffset[1]))<1e-8);
});
