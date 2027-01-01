/** Browser-to-real Apps Script source using synthetic in-memory Google adapters.
 * This does not deploy or invoke the actual Google platform. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import { chromium } from "playwright";
import { harness, testBoundary } from "./google-harness.mjs";

const app=await harness();
const pages=await Promise.all(["Index.html","Board.html"].map(file=>fs.readFile("build/google/"+file,"utf8")));
const {RELEASE_VERSION}=await import("../scripts/brand.mjs");
for(const html of pages)assert.ok(html.includes(`<footer class="cw-footer">CIMUMW60 · Public reporting · v${RELEASE_VERSION}</footer>`));
const server=http.createServer(async(req,res)=>{
    if(req.method==="POST"&&req.url==="/rpc"){
        try{
            let body="";
            for await(const chunk of req){body+=chunk; if(body.length>2000000)throw Error("Test payload too large");}
            const {method,value}=JSON.parse(body);
            res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(app.call(method,value)));
        }catch{res.writeHead(400);res.end();}
        return;
    }
    if(req.url==="/"||req.url==="/board"){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});res.end(pages[req.url==="/"?0:1]);return;}
    res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const base="http://127.0.0.1:"+server.address().port;
let browser;
let page;
try{
    browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await context.addInitScript(()=>{
        function runner(success,failure){
            return new Proxy({}, {get(_,key){
                if(key==="withSuccessHandler")return callback=>runner(callback,failure);
                if(key==="withFailureHandler")return callback=>runner(success,callback);
                return value=>fetch("/rpc",{method:"POST",headers:{"Content-Type":"application/json"},
                    body:JSON.stringify({method:key,value})}).then(r=>r.json()).then(success,failure);
            }});
        }
        window.google={script:{run:runner(()=>{},()=>{})}};
    });
    await context.route("https://raw.githubusercontent.com/**",route=>route.fulfill({contentType:"application/json",
        headers:{"access-control-allow-origin":"*"},body:JSON.stringify(testBoundary)}));
    await context.route("https://cdn.jsdelivr.net/**",route=>route.fulfill({contentType:"application/json",
        headers:{"access-control-allow-origin":"*"},body:JSON.stringify(testBoundary)}));
    // Exercise the self-contained fallback when the future Google host cannot load Pages modules.
    await context.route("https://nishanthkottapalli.github.io/**",route=>route.abort());
    page=await context.newPage();
    const errors=[];page.on("pageerror",error=>errors.push(error.message));
    await page.goto(base);
    await page.waitForFunction(()=>!document.querySelector("#send").disabled);
    assert.equal(await page.locator("[data-category]").count(),21);
    assert.equal(await page.locator(".category-buttons button svg use").count(),21);
    assert.equal(await page.locator('[data-photo-action="camera"] use').getAttribute("href"),"#CAMERA");
    assert.equal(await page.locator('[data-photo-action="upload"] use').getAttribute("href"),"#UPLOAD");
    await page.locator('[data-category="S01"]').click();
    assert.equal(await page.locator("#photo-controls").isVisible(),false);
    await page.locator('[data-category="R01"]').click();
    await page.locator('[data-field="Road segment"]').fill("Test road");
    await page.locator("#note").fill("Generated road observation");
    await page.locator("#lat").fill("19.141");
    await page.locator("#lon").fill("72.825");
    const image=await page.evaluate(()=>{
        const canvas=document.createElement("canvas");canvas.width=80;canvas.height=64;
        const ctx=canvas.getContext("2d");ctx.fillStyle="#456";ctx.fillRect(0,0,80,64);
        return canvas.toDataURL("image/png").split(",")[1];
    });
    await page.locator("#photo").setInputFiles({name:"test.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
    await page.locator("#image-editor").waitFor({state:"visible"});
    await page.locator("#preview").click();
    await page.locator("#final-preview").waitFor({state:"visible"});
    await page.locator("#image-approved").check();
    await page.locator("#privacy").check();
    // The first image write fails AFTER row reservation and report file storage.
    app.interruptImage();
    await page.locator("#send").click();
    await page.waitForFunction(()=>document.querySelector("#message").textContent.includes("Request could not be completed"));
    const code=await page.locator("#receipt-code").inputValue();
    assert.equal(app.tables.Reports[1][4],"pending");
    await page.locator("#send").click();
    await page.waitForFunction(()=>document.querySelector("#message").textContent.includes("Report received"));
    assert.equal(await page.locator("#receipt-code").inputValue(),code);
    assert.equal(app.tables.Reports.length,2);
    assert.equal(app.tables.Reports[1][4],"ready");
    await page.locator("#lookup-form button").click();
    await page.waitForFunction(()=>document.querySelector("#lookup-result").textContent.includes("awaiting human review"));
    await page.goto(base+"/board");
    await page.waitForFunction(()=>document.querySelector("#board-status").textContent.includes("No reviewed cases"));
    assert.equal(await page.locator(".case").count(),0);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log("Google RPC adapter: anonymous mobile image report, interrupted write recovery, receipt and empty approved board passed.");
}catch(error){
    if(page) console.log("Synthetic test state:",await page.locator("#message").textContent().catch(()=>""),app.tables.Reports.slice(1).map(row=>row[4]));
    throw error;
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
