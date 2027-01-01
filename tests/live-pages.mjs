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
    const regionalResponse=await context.request.get(url+"data/mumbai-context.json");
    assert.ok(regionalResponse.ok());
    const regional=await regionalResponse.json();
    if(regional.state==="available"){
        assert.equal(await page.locator("#map").getAttribute("data-regional-context"),"extended");
        assert.ok(Number(await page.locator("#map").getAttribute("data-context-building-count"))>=100);
    }else console.log("Live regional acquisition unavailable; local context only");
    assert.match(geography, /OSM vectors/);
    assert.equal(await page.locator("#map").getAttribute("data-ward-boundary"),"holographic-wall");
    assert.equal(await page.locator("#map").getAttribute("data-bearing"),"36");
    assert.equal(await page.locator("#map").getAttribute("data-elevation"),"40");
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
    assert.equal(await page.locator("#page-map #page-board").isVisible(),true);
    assert.equal(await page.locator("#private-report").isVisible(),true);
    assert.equal(await page.locator("#page-civic,.hotspot-section,[data-page=board]").count(),0);
    assert.match(await page.locator("#page-board").textContent(),/Live board/);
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
    assert.equal(await page.locator("#map").getAttribute("data-bearing"),"68");
    if(regional.state==="available")assert.equal(await page.locator("#map").getAttribute("data-regional-context"),"extended");
    assert.equal(await page.locator("#map").getAttribute("data-elevation"),"40");
    assert.match(await page.locator("#report-engine").textContent(),/Three.js/);
    assert.equal(await page.locator(".category-buttons button svg use").count(),21);
    assert.equal(await page.locator('[data-photo-action="camera"] use').getAttribute("href"),"#CAMERA");
    assert.equal(await page.locator('[data-photo-action="upload"] use').getAttribute("href"),"#UPLOAD");
    assert.equal(await page.locator("#map img.leaflet-marker-icon,#map img.leaflet-tile").count(),0);
    assert.equal(await page.locator("#tiles").count(),0);
    assert.equal(rasterRequests,0);
    assert.equal(markerRequests,0);
    // Verified ward geography is required. Locate a point inside the polygon.
    if((await page.locator("#map-status").textContent()).includes("October 2025 ward outline")){
        const point=await page.evaluate(async()=>{const g=await import("./src/public-geography.mjs"),m=await import("./src/geography.mjs");const w=m.extractWard(await g.loadPublishedBoundary()),[a,b,c,d]=m.bounds(m.points(w.geometry));for(let i=1;i<20;i++)for(let j=1;j<20;j++){const p=[a+(c-a)*i/20,b+(d-b)*j/20];if(m.membership(p,w)==="inside")return p;}return null;});
        assert.ok(point);
        await page.locator("#lat").fill(String(point[1]));await page.locator("#lon").fill(String(point[0]));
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
