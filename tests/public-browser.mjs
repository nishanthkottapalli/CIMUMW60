/** Exercise the actual public build, including mobile map navigation. */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { BOUNDARY_URL, BOUNDARY_MIRROR, GEOGRAPHY_CACHE, SOURCE_REVISION } from "../src/public-geography.mjs";

const base = "http://127.0.0.1:8769/";
const server = spawn("python3", ["-m", "http.server", "8769",
    "--bind", "127.0.0.1", "--directory", "_site"], { stdio: "ignore" });
let browser;

let boundary = {
    type: "FeatureCollection", features: [{
        type: "Feature",
        properties: {
            ward_no: "60", source_properties: { WARD_NO: 60 },
            dataset_id: "mumbai_electoral_2025_pdf",
            boundary_vintage: "2025-10-03", geometry_valid: true
        },
        geometry: { type: "Polygon", coordinates: [[
            [72.82, 19.129], [72.83, 19.129], [72.83, 19.153],
            [72.82, 19.153], [72.82, 19.129]
        ]] }
    }]
};
let verifiedSnapshot = false;

try {
    boundary = JSON.parse(await fs.readFile("build/verified-ward60.json", "utf8"));
    await fs.access("_site/data/public-geography/osm.json");
    verifiedSnapshot = true;
} catch (error) {
    if (error.code !== "ENOENT") throw error;
}

async function openContext(options, { blockBoundary = false, corruptCache = false, blockWebGL = false, blockVectors = false } = {}) {
    const context = await browser.newContext(options);
    if (blockWebGL) await context.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            if (["webgl", "webgl2", "experimental-webgl"].includes(type)) return null;
            return original.call(this, type, ...args);
        };
    });
    if (blockVectors) await context.route("**/data/public-geography/**", route => route.abort());
    for (const source of [BOUNDARY_URL, BOUNDARY_MIRROR, "**/data/ward60-boundary.json"]) {
        await context.route(source, route => blockBoundary ? route.abort() : route.fulfill({
            status: 200, contentType: "application/json",
            headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(boundary)
        }));
    }
    if (corruptCache) {
        // Seed corrupted old geography without importing the app itself.
        await context.route(base + "cache-seed", route => route.fulfill({
            contentType: "text/html", body: "<!doctype html><title>cache test</title>"
        }));
        const setup = await context.newPage();
        await setup.goto(base + "cache-seed");
        await setup.evaluate(async ({ cacheName, revision }) => {
            const cache = await caches.open(cacheName);
            const entries = {
                "ward60-boundary": { revision, data: { invalid: true } },
                "ward60-verified-snapshot-v1": { manifest: { invalid: true }, osm: {} }
            };
            for (const [key, value] of Object.entries(entries)) {
                await cache.put(new URL("./.public-map/" + key, location.href),
                    new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } }));
            }
        }, { cacheName: GEOGRAPHY_CACHE, revision: SOURCE_REVISION });
        await setup.close();
    }
    const blockedRaster = [];
    context.on("request",request=>{if(request.url().includes("tile.openstreetmap.org"))blockedRaster.push(request.url());});
    await context.route("https://tile.openstreetmap.org/**", route => route.fulfill({status:403,body:"Blocked"}));
    context.on("close",()=>assert.deepEqual(blockedRaster,[],"Public map must never request raster tiles"));
    // No external OSM vector requests from the UI test. Actual acquisition
    // and checksum validation were performed in the build step.
    await context.route("https://overpass.private.coffee/**", route => route.abort());
    await context.route("https://nishanthkottapalli.github.io/**", route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console",message=>{if(message.type()==="error"&&/THREE\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(message.text()))errors.push(message.text());});
    page.on("console", entry => {
        if (entry.type() === "warning" || entry.type() === "error") console.log("Public browser:", entry.text());
    });
    await page.goto(base);
    await page.waitForFunction(() =>
        /Leaflet|Three.js/.test(document.querySelector("#engine").textContent) &&
        document.querySelector("#map-loading").hidden &&
        document.querySelector("#page-map").getAttribute("aria-busy") === "false"
    );
    if(await page.locator("#map").getAttribute("data-mode")==="3d")await page.waitForFunction(()=>document.querySelector("#map").dataset.tilePending==="0");
    return { context, page, errors };
}

const resolution = page => page.locator("#map-scale").getAttribute("data-resolution").then(Number);

try {
    for (let attempt = 0; attempt < 50; attempt++) {
        try { if ((await fetch(base)).ok) break; } catch {}
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    });
    const { context, page, errors } = await openContext({ viewport: { width: 1280, height: 820 } });
    assert.equal(await page.locator("#page-map").isVisible(), true);
    assert.match(await page.locator("#engine").textContent(), verifiedSnapshot ? /Three.js/ : /Leaflet/);
    if (verifiedSnapshot) {
        assert.equal(await page.locator("#mode3d").getAttribute("aria-pressed"), "true");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"focus");
        assert.ok(Number(await page.locator("#map").getAttribute("data-architecture-count"))>0);
        await page.locator("#map-layers").evaluate(node=>node.open=true);
        await page.locator("#scene-style").selectOption("natural");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"natural");
        await page.locator("#scene-style").selectOption("untextured");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"untextured");
        await page.locator("#scene-style").selectOption("botanical");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"botanical");
        await page.locator("#scene-style").selectOption("focus");
        await page.locator("#map-layers").evaluate(node=>node.open=false);
        assert.equal(await page.locator("#map").getAttribute("data-ward-boundary"),"holographic-wall");
        assert.equal(await page.locator("#map").getAttribute("data-bearing"),"36");
        assert.equal(await page.locator("#map").getAttribute("data-elevation"),"40");
        await page.locator("#map-layers").evaluate(n=>n.open=true);
        await page.locator("#scene-quality").selectOption("economy");
        await page.waitForFunction(()=>document.querySelector("#map").dataset.quality==="economy");
        assert.equal(await page.locator("#map").getAttribute("data-detail-level"),"coarse");
        await page.locator("#scene-quality").selectOption("balanced");
        await page.waitForFunction(()=>document.querySelector("#map").dataset.quality==="balanced");
        await page.locator("#map-layers").evaluate(n=>n.open=false);
        for(let i=1;i<=12;i++){
            await page.locator("#map-rotate-right").click();
            await page.waitForFunction(b=>Number(document.querySelector("#map").dataset.bearing)===b,(36+i*30)%360);
            assert.ok(Number(await page.locator("#map").getAttribute("data-depth-range"))<50000);
        }
        await page.locator("#map-view-intelligence").click();
        await page.waitForFunction(()=>document.querySelector("#view-intelligence").dataset.state==="ready");
        assert.ok(Number(await page.locator("#view-intelligence").getAttribute("data-buildings"))>0);
        assert.equal(await page.locator("#view-overview path").count(),3);
        const originalArea=Number(await page.locator("#view-intelligence").getAttribute("data-area-m2"));
        // Zoom until the view covers measurably less of the ward.
        for(let i=0;i<4;i++)await page.locator("#map-zoom-in").click();
        await page.waitForFunction(area=>Number(document.querySelector("#view-intelligence").dataset.areaM2)<area*.9,originalArea);
        await page.locator("#mode2d").click();
        await page.waitForFunction(() => document.querySelector("#engine").textContent.includes("Leaflet") && document.querySelector("#page-map").getAttribute("aria-busy") === "false");
        await page.locator("#map-view-intelligence").click();
        await page.waitForFunction(()=>document.querySelector("#view-intelligence").dataset.state==="ready"&&document.querySelector("#view-intelligence").dataset.mode==="2d");
        await page.locator("#map-view-intelligence").click();
        assert.equal(await page.locator("#view-intelligence").isVisible(),false);
    }
    assert.equal(await page.locator("#page-civic,.hotspot-section,[data-page=board]").count(),0);
    assert.equal(await page.locator("#page-map #page-board").isVisible(),true);
    assert.equal(await page.locator("#private-report").isVisible(),true);
    assert.match(await page.locator("#geo-label").textContent(), /Ward|ward/);
    const before = await resolution(page);
    await page.locator("#map-zoom-in").click();
    await page.waitForFunction(previous => Number(document.querySelector("#map-scale").dataset.resolution) < previous, before);
    await page.locator("#map-fit").click();
    const stage = await page.locator("#map").boundingBox();
    // A concave ward need not contain the centre of its bounding rectangle.
    for(const [x,y] of [[.5,.5],[.4,.5],[.6,.5],[.5,.4],[.5,.6],[.4,.4],[.6,.6]]){
        await page.mouse.click(stage.x+stage.width*x,stage.y+stage.height*y);
        if(await page.locator("#map-selection-summary").isVisible())break;
    }
    await page.locator("#map-selection-summary").waitFor({ state: "visible" });
    assert.match(await page.locator("#map-selection-location").textContent(), /\d+\.\d+/);
    await page.locator("#map-inspect-selection").click();
    await page.locator("#clear-selection").click();
    assert.equal(await page.locator("#map-selection-summary").isVisible(), false);

    if (verifiedSnapshot) {
        assert.equal(await page.locator("#mode3d").isEnabled(), true, await page.locator("#geo-label").textContent());
        await page.locator("#mode3d").click();
        await page.waitForFunction(() =>
            document.querySelector("#engine").textContent.includes("Three.js") &&
            document.querySelector("#map-loading").hidden, {}, { timeout: 60000 });
        assert.equal(await page.locator("#map canvas").count() > 0, true);
        const initial = await resolution(page);
        await page.locator("#map-zoom-in").click();
        await page.waitForFunction(previous => Number(document.querySelector("#map-scale").dataset.resolution) < previous, initial);
        const zoomed = await resolution(page);
        await page.locator("#map-zoom-out").click();
        await page.waitForFunction(previous => Number(document.querySelector("#map-scale").dataset.resolution) > previous, zoomed);
        const heading=Number(await page.locator("#map").getAttribute("data-bearing"));
        await page.locator("#map-rotate-right").click();
        await page.waitForFunction(v=>Number(document.querySelector("#map").dataset.bearing)===(v+30)%360,heading);
        await page.locator("#map-north").click();
        await page.waitForFunction(() => document.querySelector("#map-bearing").textContent === "0° N");
        const tilt = await page.locator("#map-tilt").textContent();
        await page.locator("#map-tilt").click();
        await page.waitForFunction(previous => document.querySelector("#map-tilt").textContent !== previous, tilt);
        await page.locator("#map-layer-shortcut").click();
        const building = page.locator('[data-map-layer="building"]');
        await building.uncheck();
        assert.equal(await building.isChecked(), false);
        await page.locator("#restore-layers").click();
        assert.equal(await building.isChecked(), true);
        await page.locator("#map-layer-shortcut").click();
        await page.locator("#map-fit").click();
        await page.locator("#mode2d").click();
        await page.waitForFunction(() =>
            document.querySelector("#engine").textContent.includes("Leaflet") &&
            document.querySelector("#map-loading").hidden);
        console.log("Actual Ward 60 geometry rendered in both engines; zoom, rotate, north, tilt and layer controls passed.");
    }

    assert.match(await page.locator("#page-board").textContent(), /Live board/);
    assert.equal(await page.locator(".board-metrics > div").count(),4);
    assert.equal(await page.locator("#map").isVisible(),true);
    // CTA must open the actual form without the old category page or dialog.
    if((await page.locator("#private-report").getAttribute("href")).startsWith(base)){
        await page.locator("#map-fit").click();
        const box=await page.locator("#map").boundingBox();
        for(const [x,y] of [[.5,.5],[.4,.5],[.6,.5],[.5,.4],[.5,.6],[.4,.4],[.6,.6]]){
            await page.mouse.click(box.x+box.width*x,box.y+box.height*y);
            if(await page.locator("#map-selection-summary").isVisible())break;
        }
        await page.locator("#private-report").click();
        await page.waitForURL("**/report.html");
        await page.waitForFunction(()=>document.querySelectorAll(".category-buttons button").length===21);
        assert.equal(await page.locator(".category-buttons button").count(),21);
        assert.notEqual(await page.locator("#lat").inputValue(),"");
        assert.equal(await page.evaluate(()=>sessionStorage.getItem("cw60-selected-public-point")),null);
        assert.equal(new URL(page.url()).search,"");
        await page.goto(base);
        await page.waitForFunction(()=>document.querySelector("#page-map").getAttribute("aria-busy")==="false"&&document.querySelector("#map-loading").hidden);
    }
    assert.equal(await page.locator("footer.cw-footer").count(),1);
    assert.equal(await page.locator("footer.cw-footer").evaluate(n=>getComputedStyle(n).textAlign),"center");
    assert.match(await page.locator("footer.cw-footer").textContent(),/^CIMUMW60 · Public reporting · v\d+\.\d+\.\d+/);
    await page.locator('[data-page="data"]').click();
    assert.match(await page.locator("#page-data").textContent(), /No reports published yet/);
    assert.equal(await page.locator("#geo-stats .geo-stat").count(),3);
    assert.equal(await page.locator(".privacy-details[open]").count(),0);
    assert.match(await page.locator("#page-data").textContent(),/does not automatically upload/);
    assert.equal(await page.locator("#photos, #new-report, #demo-map, #field").count(), 0);
    for (const forbidden of ["data/issues.json", "data/chronology.json", "src/fixtures.mjs", "src/app.mjs"]) {
        assert.equal((await context.request.get(base + forbidden)).status(), 404);
    }
    if (verifiedSnapshot) {
        await page.locator('[data-page="map"]').click();
        await page.evaluate(() => navigator.serviceWorker.ready);
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await context.setOffline(true);
        await page.reload();
        await page.waitForFunction(() =>
            document.querySelector("#map-toolbar-status").textContent === "Map ready" &&
            document.querySelector("#mode3d").disabled === false, {}, { timeout: 60000 });
        await context.setOffline(false);
        console.log("Public map reopens with cached real boundary and vector data offline.");
    }
    assert.deepEqual(errors, []);
    await context.close();

    if (verifiedSnapshot) {
        const noGPU = await openContext({viewport:{width:1280,height:820}}, {blockWebGL:true});
        assert.match(await noGPU.page.locator("#engine").textContent(), /Leaflet/);
        assert.match(await noGPU.page.locator("#map-fallback").textContent(), /3D could not start/);
        const beforeFallback = await resolution(noGPU.page);
        await noGPU.page.locator("#map-zoom-in").click();
        await noGPU.page.waitForFunction(before => Number(document.querySelector("#map-scale").dataset.resolution) < before, beforeFallback);
        await noGPU.context.close();
        const noVectors = await openContext({viewport:{width:1280,height:820}}, {blockVectors:true});
        assert.match(await noVectors.page.locator("#engine").textContent(), /Leaflet/);
        assert.equal(await noVectors.page.locator("#mode3d").isDisabled(),true);
        assert.match(await noVectors.page.locator("#map-fallback").textContent(), /requires road and building data/);
        await noVectors.context.close();
        console.log("Default 3D, unavailable WebGL and missing-vector 2D fallback verified.");
        const recovery = await openContext({ viewport: { width: 1280, height: 820 } },
            { corruptCache: true });
        assert.match(await recovery.page.locator("#geo-label").textContent(), /electoral boundary/);
        assert.equal(await recovery.page.locator("#mode3d").isEnabled(), true);
        await recovery.context.close();

        const missing = await openContext({ viewport: { width: 1280, height: 820 } },
            { blockBoundary: true });
        assert.match(await missing.page.locator("#geo-label").textContent(), /Ward outline unavailable/);
        assert.equal(await missing.page.locator('[data-map-layer="boundary"]').count(), 0);
        assert.equal(await missing.page.locator("#load-vectors").isVisible(), true);
        assert.equal(await missing.page.locator("#mode3d").isEnabled(), false);
        assert.match(await missing.page.locator("#engine").textContent(), /Leaflet/);
        assert.equal(await missing.page.locator("#map").getAttribute("data-ward-boundary"),"unavailable");
        assert.deepEqual(missing.errors,[]);
        await missing.context.close();
        const loss=await openContext({viewport:{width:1280,height:820}});
        assert.equal(await loss.page.locator("#map").getAttribute("data-ward-boundary"),"holographic-wall");
        // Trigger the actual browser context-loss event on the renderer.
        const lost = await loss.page.locator("#map canvas").evaluate(canvas => {
            const gl = canvas.getContext("webgl2");
            const extension = gl?.getExtension("WEBGL_lose_context");
            if (!extension) return false;
            extension.loseContext();
            return true;
        });
        if (lost) {
            await loss.page.waitForFunction(() =>
                document.querySelector("#engine").textContent.includes("Leaflet") &&
                document.querySelector("#map-loading").hidden);
        } else {
            throw Error("WebGL context loss could not be exercised");
        }
        assert.deepEqual(loss.errors, []);
        await loss.context.close();
        console.log("Corrupt cache recovery, strict missing-boundary display and WebGL context-loss recovery passed.");
    }

    const mobile = await openContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    assert.equal(await mobile.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await mobile.page.locator("#map-zoom-in").isVisible(), true);
    if (verifiedSnapshot) {
        assert.match(await mobile.page.locator("#engine").textContent(), /Three.js/);
        await mobile.page.waitForFunction(() =>
            document.querySelector("#engine").textContent.includes("Three.js") &&
            document.querySelector("#map-loading").hidden, {}, { timeout: 60000 });
        const initial = await resolution(mobile.page);
        await mobile.page.locator("#map-zoom-in").tap();
        await mobile.page.waitForFunction(previous =>
            Number(document.querySelector("#map-scale").dataset.resolution) < previous, initial);

        // Use Chromium touch emulation for a true two-pointer pinch.
        const cdp = await mobile.context.newCDPSession(mobile.page);
        const box = await mobile.page.locator("#map canvas").boundingBox();
        const centreX = Math.round(box.x + box.width / 2);
        const centreY = Math.round(box.y + box.height / 2);
        const pinchStart = await resolution(mobile.page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [
            { x: centreX - 25, y: centreY, id: 1 }, { x: centreX + 25, y: centreY, id: 2 }
        ] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [
            { x: centreX - 60, y: centreY, id: 1 }, { x: centreX + 60, y: centreY, id: 2 }
        ] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await mobile.page.waitForFunction(previous =>
            Number(document.querySelector("#map-scale").dataset.resolution) < previous, pinchStart);
        console.log("Mobile 3D zoom buttons and two-finger pinch passed.");
    }
    assert.deepEqual(mobile.errors, []);
    await mobile.context.close();
    console.log("Public map-first UX, empty civic publication, 21-category guide and mobile layout passed.");
} finally {
    await browser?.close();
    server.kill();
}
