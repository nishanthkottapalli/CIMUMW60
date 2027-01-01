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
    await page.locator('[data-page="board"]').click();
    assert.match(await page.locator("#page-board").textContent(), /Live board/);
    assert.equal(await page.locator("#photos, #demo-map, #new-report").count(), 0);
    const publication = await context.request.get(url + "data/publication.json");
    assert.ok(publication.ok());
    const snapshot = await publication.json();
    assert.equal(snapshot.schema,"cimumw60.evaluation-publication.v1");
    assert.equal((await context.request.get(url+"report.html")).status(),200);
    assert.deepEqual(errors, []);
    console.log("Live Pages revision, real geometry, 3D zoom and empty civic publication verified.");
    await context.close();
} finally {
    await browser?.close();
}
