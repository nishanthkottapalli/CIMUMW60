import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { BOUNDARY_URL } from "../src/public-geography.mjs";

const base = "http://127.0.0.1:8769/";
const server = spawn("python3", ["-m", "http.server", "8769", "--bind", "127.0.0.1", "--directory", "_site"], { stdio: "ignore" });
let browser;
try {
    for (let attempt = 0; attempt < 50; attempt++) {
        try { if ((await fetch(base)).ok) break; } catch {}
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    // External geography is exercised in the separate source-verification
    // step. Here use a deterministic response in the publisher's schema.
    // Do not request OSM tiles from an automated test.
    let boundary = {
        type: "FeatureCollection",
        features: [{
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
    await context.route(BOUNDARY_URL, route => route.fulfill({
        status: 200, contentType: "application/json",
        headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(boundary)
    }));
    await context.route("https://tile.openstreetmap.org/**", route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base);
    await page.waitForFunction(() => document.querySelector("#ward-map").classList.contains("active") &&
        document.querySelector("#geo-label").textContent.includes("Ward 60") &&
        document.querySelector("#engine").textContent.includes("Leaflet"));
    if (verifiedSnapshot) {
        await page.waitForFunction(() => document.querySelector("#status").textContent.includes("2D and 3D are available"), {}, { timeout: 60000 });
        assert.equal(await page.locator("#mode3d").isEnabled(), true);
        await page.locator("#mode3d").click();
        await page.waitForFunction(() => document.querySelector("#engine").textContent.includes("Three.js"), { timeout: 60000 });
        assert.equal(await page.locator("#map canvas").count() > 0, true);
        await page.locator("#mode2d").click();
        await page.waitForFunction(() => document.querySelector("#engine").textContent.includes("Leaflet"));
        console.log("Verified real-source boundary and bundled road/building snapshot rendered in both engines.");
    }
    assert.equal(await page.locator("#new-report").isDisabled(), true);
    assert.equal(await page.locator("#field").isDisabled(), true);
    await page.locator("#demo-map").click();
    await page.waitForFunction(() => document.querySelector("#demo-map").classList.contains("active") &&
        document.querySelector("#engine").textContent.includes("Leaflet"));
    await page.locator("#new-report").click();
    assert.equal(await page.locator("#photos").isDisabled(), true);
    assert.equal(await page.locator("#note").getAttribute("readonly"), "");
    assert.equal(await page.locator("#attach-demo-image").isVisible(), false);
    await page.locator('[data-close="report-dialog"]').click();
    assert.deepEqual(errors, []);
    console.log("Public Ward 60 view, synthetic isolation and public media restriction passed.");
} finally {
    await browser?.close();
    server.kill();
}
