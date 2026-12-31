import {
    chromium
} from "playwright";
import {
    spawn
} from "node:child_process";
import assert from "node:assert/strict";
const port = 8768, server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], {
    stdio: "ignore"
}), base = "http://127.0.0.1:" + port + "/";
let browser;
try {
    for (let n = 0; n < 50; n++) {
        try {
            if ((await fetch(base)).ok) break;
        } catch {} await new Promise(r => setTimeout(r, 100));
    }
    browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    });
    const ctx = await browser.newContext({
        viewport: {
            width: 1280,
            height: 800
        },
        acceptDownloads: true
    });
    const page = await ctx.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.stack || error.message));
    await page.goto(base);
    await page.waitForFunction(() => document.querySelector("#engine")?.textContent.includes("Leaflet"));
    assert.match(await page.locator("#workspace-badge").innerText(), /SYNTHETIC/);
    await page.locator("#mode3d").click();
    await page.waitForFunction(() => document.querySelector("#engine")?.textContent.includes("Three.js"), {}, {
        timeout: 30000
    });
    await page.locator("#mode2d").click();
    await page.waitForFunction(() => document.querySelector("#engine")?.textContent.includes("Leaflet"));
    await page.locator("#new-report").click();
    await page.locator("#category").selectOption("R01");
    await page.locator("#lat").fill("19.1431");
    await page.locator("#lon").fill("72.8246");
    await page.locator("#note").fill("Synthetic browser regression");
    await page.locator("#report button[type=submit]").click();
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("saved"));
    await page.locator('nav [data-view=analytics]').click();
    assert.match(await page.locator("#metrics").innerText(), /64/);
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#engine")?.textContent.includes("Leaflet"));
    await page.locator('nav [data-view=analytics]').click();
    assert.match(await page.locator("#metrics").innerText(), /64/);
    await page.locator('nav [data-view=tools]').click();
    await page.locator("#field").click();
    await page.waitForFunction(() => document.querySelector("#workspace-badge").textContent.includes("PRIVATE FIELD"));
    await page.locator('nav [data-view=analytics]').click();
    assert.match(await page.locator("#metrics").innerText(), /Records\s*0/);
    await page.locator('nav [data-view=tools]').click();
    await page.locator("#evaluation").click();
    await page.waitForFunction(() => document.querySelector("#workspace-badge").textContent.includes("SYNTHETIC"));
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#engine")?.textContent.includes("Leaflet"));
    await ctx.setOffline(false);
    assert.deepEqual(errors, []);
    await ctx.close();
    const mobile = await browser.newContext({
        viewport: {
            width: 390,
            height: 844
        },
        isMobile: true,
        hasTouch: true
    });
    const m = await mobile.newPage();
    await m.goto(base);
    await m.waitForFunction(() => document.querySelector("#engine")?.textContent.includes("Leaflet"));
    assert.equal(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await m.locator("#new-report").click();
    assert.equal(await m.locator("#report-dialog").isVisible(), true);
    await mobile.close();
    console.log("Browser regression completed.");
} finally {
    await browser?.close();
    server.kill();
}
