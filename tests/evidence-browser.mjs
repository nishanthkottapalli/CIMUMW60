/** Synthetic image -> privacy review -> request -> result import -> HITL -> training label. */
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const base = "http://127.0.0.1:8770/";
const server = spawn("python3", ["-m", "http.server", "8770", "--bind", "127.0.0.1"], { stdio: "ignore" });
let browser;
let page;
let integrationDirectory;
const workerRoot = process.env.CIMUMW60_MLOPS_ROOT;

function runWorker(args) {
    const execution = spawnSync("python", args, {
        cwd: workerRoot, encoding: "utf8", timeout: 120000
    });
    assert.equal(execution.status, 0, execution.error?.message || execution.stderr);
}

async function downloaded(page, selector) {
    const event = page.waitForEvent("download");
    await page.locator(selector).click();
    const download = await event;
    return JSON.parse(await fs.readFile(await download.path(), "utf8"));
}

async function drag(page, selector, first, second) {
    await page.locator(selector).scrollIntoViewIfNeeded();
    const box = await page.locator(selector).boundingBox();
    await page.mouse.move(box.x + box.width * first[0], box.y + box.height * first[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * second[0], box.y + box.height * second[1]);
    await page.mouse.up();
}

try {
    for (let attempt = 0; attempt < 50; attempt++) {
        try { if ((await fetch(base)).ok) break; } catch {}
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
    page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    page.on("console", message => { if (message.type() === "error") console.log("Browser:", message.text()); });
    await page.goto(base);
    await page.waitForFunction(() => document.querySelector("#workspace-badge").textContent.includes("SYNTHETIC"));
    await page.locator("#new-report").click();
    await page.locator("#category").selectOption("R01");
    await page.locator("#lat").fill("19.1431");
    await page.locator("#lon").fill("72.8246");
    await page.locator("#note").fill("Generated image roundtrip test");
    assert.equal(await page.locator("#photos").isDisabled(), true);
    await page.locator("#attach-demo-image").click();
    await page.waitForFunction(() => document.querySelector("#demo-image-status").textContent.includes("attached"));
    await page.locator("#report button[type=submit]").click();
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("saved"));
    await page.locator('nav [data-view="register"]').click();
    await page.locator("#search").fill("Generated image roundtrip test");
    await page.locator("#register .record button").click();
    await page.getByRole("button", { name: "Privacy edit", exact: true }).click();
    await page.locator("#mask-tool").click();
    await drag(page, "#edit-canvas", [.04, .02], [.9, .16]);
    await page.locator("#preview-derivative").click();
    await page.waitForFunction(() => !document.querySelector("#privacy-confirm").disabled);
    assert.equal(await page.locator("#approve-export").isDisabled(), true);
    await page.locator("#privacy-confirm").check();
    const request = await downloaded(page, "#approve-export");
    assert.equal(request.synthetic, true);
    assert.equal(request.privacy_approved, true);
    assert.equal(request.location, undefined);
    assert.equal(request.original_sha256, undefined);
    assert.equal(request.image_sha256, createHash("sha256").update(Buffer.from(request.image_base64, "base64")).digest("hex"));

    // App CI uses a deterministic synthetic result. Private cross-repository
    // CI runs the real Python exchange against the exact browser-exported PNG.
    let envelope;
    if (workerRoot) {
        integrationDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "cimumw60-contract-"));
        const input = path.join(integrationDirectory, "request.json");
        const output = path.join(integrationDirectory, "processed");
        await fs.writeFile(input, JSON.stringify(request));
        runWorker(["-m", "civicvision.exchange", "--package", input,
            "--out", output, "--synthetic-only"]);
        envelope = JSON.parse(await fs.readFile(path.join(output, "review.processing-batch.json"), "utf8"));
        assert.equal(envelope.results.length, 1);
        assert.equal(envelope.results[0].image_sha256, request.image_sha256);
        assert.equal(envelope.results[0].package_id, request.package_id);
        assert.equal(envelope.results[0].suggestions.length, 2);
    } else {
        const result = {
            schema: "cimumw60.result.v1", package_id: request.package_id,
            category: "R01", image_sha256: request.image_sha256,
            pipeline_version: "test-fixture", status: "partial",
            suggestions: [{ kind: "quality" }, { kind: "pothole_detection", status: "unavailable" }]
        };
        envelope = { schema: "cimumw60.result-batch.v1", results: [result] };
    }
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Approved derivative exported"));
    await page.locator("#privacy-dialog").waitFor({ state: "hidden" });
    const chooserPending = page.waitForEvent("filechooser");
    await page.locator("#import-result").click();
    const chooser = await chooserPending;
    await chooser.setFiles({
        name: "synthetic.processing-batch.json", mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(envelope))
    });
    await page.waitForFunction(() => document.querySelector("#review-queue").textContent.includes("1 result packages"));
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#workspace-badge").textContent.includes("SYNTHETIC"));
    await page.locator('nav [data-view="register"]').click();
    await page.locator("#review-queue button").click();
    assert.equal(await page.locator("#decision").inputValue(), "");
    assert.equal(await page.locator("#save-review").isDisabled(), true);
    await page.locator("#decision").selectOption("accepted");
    await page.locator("#review-reason").fill("Reviewed generated test quality");
    await page.locator("#save-suggestion").click();
    await page.waitForFunction(() => document.querySelector("#suggestion-index").value === "1");
    await page.locator("#decision").selectOption("inconclusive");
    await page.locator("#review-reason").fill("No qualified model; manual review");
    await page.locator("#save-suggestion").click();
    await page.waitForFunction(() => !document.querySelector("#save-review").disabled);
    await page.locator("#save-review").click();
    await page.waitForFunction(() => document.querySelector("#review-queue").textContent.includes("0 result packages"));

    await page.locator("#search").fill("Generated image roundtrip test");
    await page.locator("#register .record button").click();
    await page.getByRole("button", { name: /Label approved derivative for training/ }).click();
    await drag(page, "#training-canvas", [.25, .45], [.7, .75]);
    await page.locator("#training-label").selectOption("positive");
    await page.locator("#training-group").fill("synthetic-capture-1");
    await page.locator("#training-licence").fill("Generated test image");
    await page.locator("#training-consent").check();
    await page.locator("#save-training").click();
    await page.waitForFunction(() => !document.querySelector("#training-dialog").open);
    await page.locator('nav [data-view="tools"]').click();
    const training = await downloaded(page, "#export-training");
    assert.equal(training.schema, "cimumw60.training-exchange.v1");
    assert.equal(training.images.length, 1);
    assert.equal(training.images[0].training_approved, true);
    assert.equal(training.images[0].boxes.length, 1);
    assert.equal(training.images[0].request.image_sha256, request.image_sha256);
    if (workerRoot) {
        const input = path.join(integrationDirectory, "training.json");
        const dataset = path.join(integrationDirectory, "dataset");
        await fs.writeFile(input, JSON.stringify(training));
        runWorker(["-m", "training.import_reviewed", "--package", input, "--out", dataset]);
        const manifest = JSON.parse(await fs.readFile(path.join(dataset, "dataset.json"), "utf8"));
        assert.equal(manifest.synthetic, true);
        assert.equal(manifest.images[0].sha256, request.image_sha256);
        console.log("Actual JavaScript → Python → JavaScript evidence and training exchange passed.");
    }
    assert.deepEqual(errors, []);
    console.log("Evidence browser regression passed: generated image, opaque masking, explicit approval, durable batch import, individual review and training consent.");
} catch (error) {
    if (page) {
        console.log("Evidence test status:", await page.locator("#status").innerText().catch(() => "unavailable"));
        console.log("Review queue:", await page.locator("#review-queue").textContent().catch(() => "unavailable"));
    }
    throw error;
} finally {
    await browser?.close();
    server.kill();
    if (integrationDirectory) await fs.rm(integrationDirectory, { recursive: true, force: true });
}
