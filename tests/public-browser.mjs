import { chromium } from "playwright";
import { spawn } from "node:child_process";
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
    const boundary = {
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
    assert.equal(await page.locator("#new-report").isDisabled(), true);
    assert.equal(await page.locator("#field").isDisabled(), true);
    await page.locator("#demo-map").click();
    await page.waitForFunction(() => document.querySelector("#demo-map").classList.contains("active") &&
        document.querySelector("#engine").textContent.includes("Leaflet"));
    await page.locator("#new-report").click();
    assert.equal(await page.locator("#photos").isDisabled(), true);
    await page.locator('[data-close="report-dialog"]').click();
    assert.deepEqual(errors, []);
    console.log("Public Ward 60 view, synthetic isolation and public media restriction passed.");
} finally {
    await browser?.close();
    server.kill();
}
