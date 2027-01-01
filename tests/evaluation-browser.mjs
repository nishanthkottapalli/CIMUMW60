/** Actual static reporting page and populated board; generated fixtures only. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";
import {testBoundary} from "./google-harness.mjs";
import {BOUNDARY_URL,BOUNDARY_MIRROR} from "../src/public-geography.mjs";
const root=path.resolve("_site");
const mime={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".json":"application/json",".css":"text/css",".svg":"image/svg+xml"};
const row={case_id:"CW-000001",category:"R01",place:"Synthetic test landmark",office:"Not assigned",status:"reported",reported_on:"2027-01-01",updated_on:"2027-01-01",sent_on:null,verified_on:null,resolution_days:null,closure_reason:null};
const testPublication={schema:"cimumw60.evaluation-publication.v1",state:"published",scope:"evaluation",updated_at:"2027-01-01T00:00:00Z",
    observations:[row,{...row,case_id:"CW-000002"},{...row,case_id:"CW-000003"}],hotspots:[{id:"cell-0-0",location:[72.8254,19.1414],count:3}]};
const server=http.createServer(async(req,res)=>{
    try{
        const pathname=new URL(req.url,"http://127.0.0.1").pathname;
        if(pathname==="/data/publication.json"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(testPublication));return;}
        const filename=path.resolve(root,"."+ (pathname==="/"?"/index.html":pathname));
        if(!filename.startsWith(root+"/"))throw Error("Unsafe path");
        const data=await fs.readFile(filename);res.writeHead(200,{"Content-Type":mime[path.extname(filename)]||"application/octet-stream"});res.end(data);
    }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const base="http://127.0.0.1:"+server.address().port+"/";
let browser,page;
try{
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
    for(const url of [BOUNDARY_URL,BOUNDARY_MIRROR,"**/data/ward60-boundary.json"])await context.route(url,route=>route.fulfill({contentType:"application/json",
        headers:{"access-control-allow-origin":"*"},body:JSON.stringify(testBoundary)}));
    await context.route("https://nishanthkottapalli.github.io/**",route=>route.abort());
    await context.route("https://overpass.private.coffee/**",route=>route.abort());
    let rasterRequests=0,markerRequests=0;
    context.on("request",request=>{if(request.url().includes("tile.openstreetmap.org"))rasterRequests++;if(/marker-icon|marker-shadow/.test(request.url()))markerRequests++;});
    await context.route("https://tile.openstreetmap.org/**",route=>route.fulfill({status:403,body:"Blocked"}));
    page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"report.html?category=R01");
    await page.waitForFunction(()=>document.querySelector("#send")?.disabled===false&&document.querySelector('[data-category="R01"]')?.getAttribute("aria-pressed")==="true");
    await page.waitForFunction(()=>document.querySelector("#map-status")?.textContent.includes("outline") && document.querySelector("#retry-map")?.disabled===false);
    assert.equal(await page.locator("#map img.leaflet-marker-icon,#map img.leaflet-tile").count(),0);
    await page.locator("#note").fill("Generated browser condition, for test only");
    await page.locator("#lat").fill("19.141");
    await page.locator("#lon").fill("72.825");
    await page.locator('[data-field="Road segment"]').fill("Test road");
    assert.equal(await page.locator(".category-buttons button svg use").count(),21);
    const pictograms=await page.locator(".category-buttons button svg use").evaluateAll(nodes=>nodes.map(n=>({href:n.getAttribute("href"),width:n.getBBox().width,height:n.getBBox().height})));
    assert.equal(new Set(pictograms.map(x=>x.href)).size,21);
    assert.ok(pictograms.every(x=>x.width>0&&x.height>0),"All category pictograms must visibly render");
    assert.equal(await page.locator('[data-photo-action="camera"] use').getAttribute("href"),"#CAMERA");
    assert.equal(await page.locator('[data-photo-action="upload"] use').getAttribute("href"),"#UPLOAD");
    assert.equal(await page.locator("#camera-photo").getAttribute("capture"),"environment");
    assert.equal(await page.locator("#photo").getAttribute("capture"),null);
    const image=await page.evaluate(()=>{
        const canvas=document.createElement("canvas");canvas.width=80;canvas.height=64;
        const ctx=canvas.getContext("2d");ctx.fillStyle="#456";ctx.fillRect(0,0,80,64);
        return canvas.toDataURL("image/png").split(",")[1];
    });
    const sample={name:"test.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")};
    for(const [action,id] of [["camera","camera-photo"],["upload","photo"]]){
        const chooserEvent=page.waitForEvent("filechooser");
        await page.locator('[data-photo-action="'+action+'"]').click();
        const chooser=await chooserEvent;
        assert.equal(await chooser.element().getAttribute("id"),id);
        await chooser.setFiles(sample);
        await page.locator("#image-editor").waitFor({state:"visible"});
    }
    await page.locator("#image-editor").waitFor({state:"visible"});
    await page.locator("#preview").click();
    await page.locator("#final-preview").waitFor({state:"visible"});
    await page.locator("#image-approved").check();
    await page.locator("#privacy").check();
    await page.locator("#evaluation-consent").check();
    await page.locator("#training-permission").check();
    const pending=page.waitForEvent("download");
    await page.locator("#send").click();
    const downloaded=await pending;
    const value=JSON.parse(await fs.readFile(await downloaded.path(),"utf8"));
    assert.equal(value.schema,"cimumw60.evaluation-report.v1");
    assert.equal(value.report.category,"R01");
    assert.equal(value.training_permission,true);
    assert.equal(value.report.receipt_secret,undefined);
    assert.equal(value.report.image.approved,true);
    assert.equal(value.synthetic,false);
    assert.match(await page.locator("#message").textContent(),/Nothing was submitted online/);
    if(process.env.EVALUATION_TEST_PACKAGE){
        // Only the test harness uses this fixture; never publish it.
        await fs.writeFile(process.env.EVALUATION_TEST_PACKAGE,JSON.stringify({...value,synthetic:true}));
    }
    await page.goto(base+"#live");
    await page.waitForFunction(()=>document.querySelector("#board-heading").textContent.includes("Reviewed evaluation cases"));
    assert.equal(await page.locator(".board-table tbody tr").count(),3);
    await page.locator("#board-search").fill("CW-000002");
    assert.equal(await page.locator(".board-table tbody tr").count(),1);
    assert.equal(await page.locator("#page-map #page-board").isVisible(),true);
    assert.equal(await page.locator("#map").isVisible(),true);
    await page.locator("#map-layer-shortcut").click();
    await page.locator('[data-map-layer="issues"]').waitFor({state:"visible"});
    assert.equal(await page.locator("[data-hotspot],.hotspot-section").count(),0);
    assert.deepEqual(errors,[]);
    assert.equal(rasterRequests,0);
    assert.equal(markerRequests,0);
    await context.close();
    console.log("Static mobile report: 21 rendered pictograms, distinct camera/upload chooser actions, consented exact PNG export and board fixture verified.");
}finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
}
