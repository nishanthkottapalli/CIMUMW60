/** Exercise public reporting, real HTTP intake and internal admin import.
 * All evidence and polygons here are test fixtures; nothing is published.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { BOUNDARY_URL, BOUNDARY_MIRROR } from "../src/public-geography.mjs";

const publicURL = "http://127.0.0.1:8771/";
const adminURL = "http://127.0.0.1:8772/";
const apiURL = "http://127.0.0.1:8093/";
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "civic-intake-test-"));
const privateDir = path.join(temporary, "private");
const boundaryFile = path.join(temporary, "boundary.json");
const exportFile = path.join(temporary, "admin-intake.json");
const boundary = {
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

await fs.writeFile(boundaryFile, JSON.stringify(boundary));
const environment = {
    ...process.env, CIMUMW60_DATA_DIR: privateDir,
    CIMUMW60_BOUNDARY_FILE: boundaryFile,
    CIMUMW60_PUBLIC_ORIGIN: publicURL.slice(0, -1)
};
const processes = [
    spawn("python3", ["-m", "http.server", "8771", "--bind", "127.0.0.1", "--directory", "_site"], { stdio: "ignore" }),
    spawn("python3", ["-m", "http.server", "8772", "--bind", "127.0.0.1"], { stdio: "ignore" }),
    spawn("python3", ["-m", "gunicorn", "--bind", "127.0.0.1:8093", "intake.gateway:create_app()"],
        { env: environment, stdio: "ignore" })
];
let browser;

async function waitHTTP(url) {
    for (let attempt = 0; attempt < 70; attempt++) {
        try { if ((await fetch(url)).ok) return; } catch {}
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw Error("Test service failed to start");
}

async function routeMap(context) {
    for (const source of [BOUNDARY_URL, BOUNDARY_MIRROR]) {
        await context.route(source, route => route.fulfill({
            contentType: "application/json", body: JSON.stringify(boundary),
            headers: { "access-control-allow-origin": "*" }
        }));
    }
    await context.route("https://tile.openstreetmap.org/**", route => route.abort());
    await context.route("https://overpass.private.coffee/**", route => route.abort());
    await context.route("https://nishanthkottapalli.github.io/**", route => route.abort());
}

try {
    await Promise.all([waitHTTP(publicURL), waitHTTP(adminURL), waitHTTP(apiURL + "v1/health")]);
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await routeMap(context);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(publicURL);
    await page.locator("#private-report").click();
    await page.waitForFunction(() => document.querySelector("#public-submit").disabled === false);
    assert.equal(await page.locator("#reporting-title").textContent(), "Report a civic issue");
    await page.locator("#public-category").selectOption("S01");
    assert.equal(await page.locator("#public-photo-label").isVisible(), false);
    await page.locator("#public-category").selectOption("R01");
    await page.locator("#public-lat").fill("19.141");
    await page.locator("#public-lon").fill("72.825");
    await page.locator("#public-note").fill("Test road condition from an anonymous browser");

    // Generate a non-identifying synthetic test image in the browser.
    const image = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 160; canvas.height = 120;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#789";
        ctx.fillRect(0, 0, 160, 120);
        ctx.fillStyle = "#345";
        ctx.fillRect(20, 30, 70, 40);
        return canvas.toDataURL("image/png").split(",")[1];
    });
    await page.locator("#public-photo").setInputFiles({
        name: "synthetic-test.png", mimeType: "image/png", buffer: Buffer.from(image, "base64")
    });
    await page.locator("#public-image-editor").waitFor({ state: "visible" });
    await page.locator("#public-prepare-image").click();
    await page.locator("#public-final-preview").waitFor({ state: "visible" });
    await page.locator("#public-image-approved").check();
    await page.locator("#public-privacy-confirm").check();

    const request = page.waitForRequest(req => req.url() === apiURL + "v1/reports" && req.method() === "POST");
    await page.locator("#public-submit").click();
    const body = (await request).postDataJSON();
    assert.equal(body.schema, "cimumw60.public-report.v1");
    assert.equal(body.image.approved, true);
    assert.equal(body.name, undefined);
    assert.equal(body.email, undefined);
    await page.waitForFunction(() => document.querySelector("#report-message").textContent.includes("Your report was received"));
    const code = await page.locator("#public-receipt-code").inputValue();
    assert.match(code, /^[a-f0-9-]{36}\.[a-f0-9]{64}$/);
    await page.locator("#public-status-form button").click();
    await page.waitForFunction(() => document.querySelector("#public-status-result").textContent.includes("awaiting human review"));
    assert.deepEqual(errors, []);
    await context.close();

    const exported = spawnSync("python3", ["-m", "intake.admin", "export", "--out", exportFile],
        { env: environment, encoding: "utf8" });
    assert.equal(exported.status, 0, exported.stderr);
    const bundle = JSON.parse(await fs.readFile(exportFile, "utf8"));
    assert.equal(bundle.reports.length, 1);
    assert.equal(bundle.reports[0].report.report_id, body.report_id);
    assert.equal(bundle.reports[0].report.receipt_secret, undefined);

    const team = await browser.newContext({ viewport: { width: 1280, height: 850 } });
    const admin = await team.newPage();
    const adminErrors = [];
    admin.on("pageerror", error => adminErrors.push(error.message));
    await admin.goto(adminURL);
    await admin.waitForFunction(() => document.querySelector("#workspace-badge").textContent.includes("SYNTHETIC"));
    await admin.locator('nav [data-view="tools"]').click();
    await admin.locator("#field").click();
    await admin.waitForFunction(() => document.querySelector("#workspace-badge").textContent.includes("PRIVATE FIELD"));
    await admin.locator('nav [data-view="tools"]').click();
    await admin.locator("#boundary").setInputFiles(boundaryFile);
    await admin.locator("#osm").setInputFiles({
        name: "fixture-osm.json", mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify({ elements: [] }))
    });
    await admin.locator("#geo-consent").check();
    await admin.locator("#load-geography").click();
    await admin.waitForFunction(() => document.querySelector("#geo-label").textContent.includes("Imported Ward 60"));
    await admin.locator('nav [data-view="tools"]').click();

    async function importBundle(expected) {
        const chooserEvent = admin.waitForEvent("filechooser");
        await admin.locator("#import-community").click();
        await (await chooserEvent).setFiles(exportFile);
        await admin.waitForFunction(count => document.querySelector("#status").textContent.includes(
            count + " anonymous reports imported"), expected);
    }
    await importBundle(1);
    assert.match(await admin.locator("#register").textContent(), /draft/);
    await admin.locator('nav [data-view="tools"]').click();
    await importBundle(0);
    assert.deepEqual(adminErrors, []);
    await team.close();
    console.log("Anonymous mobile submission, optional image, secret receipt, status lookup, SSH export and idempotent local admin draft import passed.");
} finally {
    await browser?.close();
    for (const process of processes) process.kill();
    await fs.rm(temporary, { recursive: true, force: true });
}
