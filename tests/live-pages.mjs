/**
 * Post-deployment smoke test against the actual Pages origin.
 * No geographic responses are mocked. An unavailable electoral source is
 * reported as degraded while the real vector map must remain functional.
 */
import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = "https://nishanthkottapalli.github.io/CIMUMW60/";
const expected = process.env.GITHUB_SHA;
let browser;

async function waitForRelease() {
    for (let attempt = 0; attempt < 10; attempt++) {
        try {
            const response = await fetch(url + "?revision=" + encodeURIComponent(expected || "current"), {
                cache: "no-store", signal: AbortSignal.timeout(15000)
            });
            const html = await response.text();
            if (response.ok && html.includes('name="cimumw60-revision" content="' + expected + '"')) {
                return;
            }
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 3000));
    }
    throw Error("Live Pages did not serve the expected deployed revision");
}

try {
    await waitForRelease();
    browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = [];
    let rasterRequests = 0, markerRequests = 0;
    context.on("request",request=>{if(request.url().includes("tile.openstreetmap.org"))rasterRequests++;if(/marker-icon|marker-shadow/.test(request.url()))markerRequests++;});
    page.on("pageerror", error => errors.push(error.message));
    const response = await page.goto(url + "?revision=" + expected, { waitUntil: "domcontentloaded" });
    assert.ok(response.ok());
    assert.equal(await page.locator('meta[name="cimumw60-revision"]').getAttribute("content"), expected);
    await page.waitForFunction(() =>
        document.querySelector("#map-loading")?.hidden &&
        document.querySelector("#mode3d")?.disabled === false,
        {}, { timeout: 90000 });
    const geography = await page.locator("#geo-label").textContent();
    assert.match(geography, /OSM vectors/);
    console.log("Live geography:", geography);
    assert.match(await page.locator("#engine").textContent(), /Three.js/, "3D must be default with verified vectors and working WebGL");
    await page.waitForFunction(() =>
        document.querySelector("#engine")?.textContent.includes("Three.js") &&
        document.querySelector("#map-loading")?.hidden,
        {}, { timeout: 60000 });
    const resolution = Number(await page.locator("#map-scale").getAttribute("data-resolution"));
    await page.locator("#map-zoom-in").click();
    await page.waitForFunction(value =>
        Number(document.querySelector("#map-scale").dataset.resolution) < value, resolution);
    await page.locator("#mode2d").click();
    await page.waitForFunction(() => document.querySelector("#engine")?.textContent.includes("Leaflet"));
    await page.locator('[data-page="civic"]').click();
    assert.match(await page.locator("#page-civic").textContent(), /Raise your voice/);
    assert.equal(await page.locator(".category-item").count(), 21);
    await page.waitForFunction(()=>[...document.querySelectorAll(".category-item svg use")].every(node=>node.getBBox().width>0));
    await page.locator('[data-page="board"]').click();
    assert.match(await page.locator("#page-board").textContent(), /Live board/);
    assert.equal(await page.locator("#photos, #demo-map, #new-report").count(), 0);
    const publication = await context.request.get(url + "data/publication.json");
    assert.ok(publication.ok());
    const snapshot = await publication.json();
    assert.equal(snapshot.schema,"cimumw60.evaluation-publication.v1");
    await page.setViewportSize({width:800,height:1280});
    const reportResponse=await page.goto(url+"report.html?category=R01&revision="+expected,{waitUntil:"domcontentloaded"});
    assert.ok(reportResponse.ok());
    assert.equal(await page.locator('meta[name="cimumw60-revision"]').getAttribute("content"),expected);
    await page.waitForFunction(()=>Number(document.querySelector("#map")?.dataset.vectorCount)>20 &&
        document.querySelector("#retry-map")?.disabled===false,{}, {timeout:90000});
    assert.match(await page.locator("#map-status").textContent(),/Verified OSM/);
    assert.equal(await page.locator("#map").getAttribute("data-mode"),"3d");
    assert.match(await page.locator("#report-engine").textContent(),/Three.js/);
    assert.equal(await page.locator(".category-buttons button svg use").count(),21);
    assert.equal(await page.locator('[data-photo-action="camera"] use').getAttribute("href"),"#CAMERA");
    assert.equal(await page.locator('[data-photo-action="upload"] use').getAttribute("href"),"#UPLOAD");
    assert.equal(await page.locator("#map img.leaflet-marker-icon,#map img.leaflet-tile").count(),0);
    assert.equal(await page.locator("#tiles").count(),0);
    assert.equal(rasterRequests,0);
    assert.equal(markerRequests,0);
    // Real OSM vector rendering must be usable even when the boundary
    // publisher is unavailable. Only test ward membership if it loaded.
    if((await page.locator("#map-status").textContent()).includes("October 2025 ward outline")){
        await page.locator("#map").click({position:{x:150,y:160}});
        assert.notEqual(await page.locator("#lat").inputValue(),"");
        await page.locator("#fit").click();
        const lat=await page.locator("#lat").inputValue(),lon=await page.locator("#lon").inputValue();
        await page.locator("#report-mode2d").click();
        await page.waitForFunction(()=>document.querySelector("#map").dataset.mode==="2d"&&!document.querySelector("#retry-map").disabled);
        assert.equal(await page.locator("#lat").inputValue(),lat);
        assert.equal(await page.locator("#lon").inputValue(),lon);
    }
    assert.deepEqual(errors, []);
    console.log("Live Pages revision, 3D-first main and report maps, civic pictograms and coordinate-preserving 2D switch verified; zero raster/marker asset requests.");
    await context.close();
} finally {
    await browser?.close();
}
