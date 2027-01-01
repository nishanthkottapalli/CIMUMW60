/** Reproduce the exact v0.5.3 reporting-map defects, without public data writes. */
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import fs from "node:fs/promises";
import {chromium} from "playwright";
import {BOUNDARY_URL,BOUNDARY_MIRROR,SOURCE_REVISION} from "../src/public-geography.mjs";
import {testBoundary} from "./google-harness.mjs";
const base="http://127.0.0.1:8775/";
const server=spawn("python3",["-m","http.server","8775","--bind","127.0.0.1","--directory","_site"],{stdio:"ignore"});
const features=[];
function feature(id,layer,geometry,tags){
    return {type:"Feature",id:"tile/test/"+id,geometry,properties:{layer,tags,tile_derived:true}};
}
for(let i=0;i<12;i++){
    const x=72.823+i*.0002,y=19.137+i*.0003;
    features.push(feature("road-"+i,"road",{type:"LineString",coordinates:[[i===0?72.8195:72.821,y],[72.829,y]]},{highway:"residential",name:"Fixture street "+i}));
    features.push(feature("building-"+i,"building",{type:"Polygon",coordinates:[[[x,y],[x+.0001,y],[x+.0001,y+.0001],[x,y+.0001],[x,y]]]},{building:"yes",...(i===0?{height:"15","roof:shape":"gabled","roof:height":"3","building:colour":"#c0c0bd"}:{})}));
    features.push(feature("point-"+i,i%2?"road":"building",{type:"Point",coordinates:[x,y]},{name:"Tag node "+i}));
}
features.push(feature("exterior","road",{type:"LineString",coordinates:[[72.8195,19.14],[72.8196,19.141]]},{highway:"residential",name:"Exterior fixture road"}));
features.push(feature("exterior-building","building",{type:"Polygon",coordinates:[[[72.8193,19.139],[72.8196,19.139],[72.8196,19.1393],[72.8193,19.1393],[72.8193,19.139]]]},{building:"yes"}));
features.push(feature("tree","tree",{type:"Point",coordinates:[72.825,19.141]},{natural:"tree",height:"8",diameter_crown:"5"}));
features.push(feature("row","tree",{type:"LineString",coordinates:[[72.824,19.141],[72.825,19.142]]},{natural:"tree_row"}));
features.push(feature("school","poi",{type:"Point",coordinates:[72.8253,19.1413]},{amenity:"school",name:"Fixture school"}));
features.push(feature("exterior-tree","tree",{type:"Point",coordinates:[72.8195,19.14]},{natural:"tree"}));
const osm={format:"cimumw60.osm-display-v1",licence:"ODbL-1.0",features};
const manifest={schema:"cimumw60.public-osm.v1",licence:"ODbL-1.0",boundary_revision:SOURCE_REVISION,
    bbox:[72.819,19.128,72.831,19.154],osm_sha256:createHash("sha256").update(JSON.stringify(osm)).digest("hex")};

// Test-only intercepted raster release: never copied to the public build.
function sceneRasterFixture(kind){
    const terrain=kind==="terrain",width=8,height=8;
    const data=Buffer.alloc(width*height*(terrain?4:3));
    for(let i=0;i<width*height;i++){
        if(terrain)data.writeFloatLE(5+i/64,i*4);
        else {data[i*3]=80;data[i*3+1]=120;data[i*3+2]=90;}
    }
    return {kind,bbox:[72.799,19.109,72.853,19.173],width,height,
        encoding:terrain?"f32le-node-grid":"rgb8-pixel-grid",data:data.toString("base64"),
        sha256:createHash("sha256").update(data).digest("hex"),
        source:{provider:"Synthetic browser test",product:"Test grid",licence:"CC0-1.0",attribution:"Fixture only",
            acquired:"2026-01-01",resolution_m:1000,processing:"Test only",
            surface:terrain?"DTM":"orthorectified-RGB",vertical_datum:terrain?"EGM96":null}};
}
const rasterFixture={schema:"cimumw60.scene-assets.v1",ward:"60",boundary_revision:SOURCE_REVISION,status:"approved",
    terrain:sceneRasterFixture("terrain"),imagery:sceneRasterFixture("imagery"),
    review:{approval_count:2,candidate_sha256:"a".repeat(64),approved_at:"2026-12-01T00:00:00Z"}};
let browser;
async function ready(){
    for(let attempt=0;attempt<60;attempt++){
        try{if((await fetch(base)).ok)return;}catch{}
        await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw Error("Report-map test server unavailable");
}
async function contextFor(viewport,mode="full"){
    const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,serviceWorkers:"block"});
    if(mode==="no-webgl")await context.addInitScript(()=>{
        const original=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(type,...args){
            if(["webgl","webgl2","experimental-webgl"].includes(type))return null;
            return original.call(this,type,...args);
        };
    });
    let tileRequests=0,markerRequests=0;
    context.on("request",request=>{
        if(request.url().includes("tile.openstreetmap.org"))tileRequests++;
        if(/marker-icon|marker-shadow/.test(request.url()))markerRequests++;
    });
    for(const url of [BOUNDARY_URL,BOUNDARY_MIRROR,"**/data/ward60-boundary.json"]){
        await context.route(url,route=>mode==="no-boundary"?route.abort():route.fulfill({
            contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify(testBoundary)
        }));
    }
    await context.route("**/data/mumbai-context.json",route=>route.fulfill({status:404,body:"Local fixture only"}));
    await context.route("**/data/region-tiles/**",route=>route.fulfill({status:404,body:"Local fixture only"}));
    if(mode==="reviewed-raster")await context.route("**/data/scene-assets.json",route=>route.fulfill({contentType:"application/json",body:JSON.stringify(rasterFixture)}));
    await context.route("**/data/public-geography/**",route=>{
        if(mode==="no-vectors")return route.abort();
        const url=new URL(route.request().url());
        if(url.pathname.endsWith("manifest.json"))return route.fulfill({contentType:"application/json",body:JSON.stringify(manifest)});
        if(url.pathname.endsWith("osm.json"))return route.fulfill({contentType:"application/json",body:JSON.stringify(osm)});
        return route.abort();
    });
    // A deliberate 403, not an assertion that the raster service works.
    await context.route("https://tile.openstreetmap.org/**",route=>route.fulfill({status:403,body:"Blocked"}));
    const page=await context.newPage(),errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.on("console",message=>{if(message.type()==="error"&&/THREE\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(message.text()))errors.push(message.text());});
    await page.goto(base+"report.html?category=R01");
    await page.waitForFunction(()=>document.querySelector("#retry-map")?.disabled===false&&
        !document.querySelector("#map-status")?.textContent.startsWith("Loading"));
    if(await page.locator("#map").getAttribute("data-mode")==="3d")await page.waitForFunction(()=>document.querySelector("#map").dataset.tilePending==="0");
    assert.equal(await page.locator("footer.cw-footer").count(),1);
    assert.match(await page.locator("footer.cw-footer").textContent(),/^CIMUMW60 · Public reporting · v\d+\.\d+\.\d+/);
    assert.equal(await page.locator("footer.cw-footer").evaluate(n=>getComputedStyle(n).textAlign),"center");
    return {context,page,errors,verify:async()=>{
        assert.equal(tileRequests,0,"No public raster requests");
        assert.equal(markerRequests,0,"No marker image asset requests");
        assert.equal(await page.locator("#map img.leaflet-marker-icon,#map img.leaflet-tile").count(),0);
        assert.deepEqual(errors,[]);
        await context.close();
    }};
}

try{
    await ready();
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    for(const viewport of [{width:800,height:1280},{width:390,height:844}]){
        const test=await contextFor(viewport),page=test.page;
        assert.match(await page.locator("#map-status").textContent(),/Verified OSM vector snapshot/);
        assert.equal(await page.locator("#map").getAttribute("data-mode"),"3d");
        assert.equal(await page.locator("#report-mode3d").getAttribute("aria-pressed"),"true");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"focus");
        assert.ok(Number(await page.locator("#map").getAttribute("data-architecture-count"))>0);
        await page.locator("#report-scene-style").selectOption("untextured");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"untextured");
        await page.locator("#report-scene-style").selectOption("botanical");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"botanical");
        await page.locator("#report-scene-style").selectOption("mono");
        assert.equal(await page.locator("#map").getAttribute("data-scene-mode"),"mono");
        await page.locator("#report-scene-style").selectOption("focus");
        assert.equal(await page.locator("#map > canvas").count(),1);
        assert.equal(await page.locator("#map").getAttribute("data-ward-boundary"),"holographic-wall");
        assert.equal(await page.locator("#map").getAttribute("data-bearing"),"68");
        assert.equal(await page.locator("#map").getAttribute("data-elevation"),"40");
        await page.locator("#report-scene-quality").selectOption("economy");
        await page.waitForFunction(()=>document.querySelector("#map").dataset.quality==="economy");
        await page.locator("#report-scene-quality").selectOption("balanced");
        await page.waitForFunction(()=>document.querySelector("#map").dataset.quality==="balanced");
        for(let i=1;i<=12;i++){
            await page.locator("#map-rotate-right").click();
            await page.waitForFunction(b=>Number(document.querySelector("#map").dataset.bearing)===b,(68+i*30)%360);
            assert.ok(Number(await page.locator("#map").getAttribute("data-depth-range"))<50000);
        }
        assert.match(await page.locator("#report-engine").textContent(),/Three.js/);
        const scale=Number(await page.locator("#map-scale").getAttribute("data-resolution"));
        await page.locator("#map-zoom-in").click();
        await page.waitForFunction(value=>Number(document.querySelector("#map-scale").dataset.resolution)<value,scale);
        await page.locator("#map-rotate-right").click();
        await page.waitForFunction(()=>document.querySelector("#map-bearing").textContent.startsWith("98"));
        await page.locator("#map-north").click();
        await page.waitForFunction(()=>document.querySelector("#map-bearing").textContent.startsWith("0"));
        assert.equal(await page.locator("#map").getAttribute("data-vector-count"),"27");
        assert.equal(await page.locator("#map").getAttribute("data-point-count"),"14");
        assert.equal(await page.locator("#tiles").count(),0);
        assert.equal(await page.locator("#map .leaflet-marker-pane").locator("img").count(),0);
        assert.ok((await page.locator("#map").boundingBox()).height>=340);
        await page.locator("#place-search").fill("Exterior fixture road");
        assert.equal(await page.locator("#place-results button").count(),1);
        assert.match(await page.locator("#place-results button").textContent(),/outside ward/);
        await page.locator("#place-results button").click();
        assert.equal(await page.locator("#lat").inputValue(),"","Nearby orientation must not create a pin");
        await page.locator("#place-search").fill("Fixture school");
        assert.equal(await page.locator("#place-results button").count(),1);
        assert.equal(await page.locator("#map").getAttribute("data-tree-count"),"1");
        assert.ok(Number(await page.locator("#map").getAttribute("data-tree-instances"))>=2);
        assert.ok(Number(await page.locator("#map").getAttribute("data-context-count"))>=3);
        assert.equal(await page.locator("#map").getAttribute("data-context-building-count"),"1");
        assert.equal(await page.locator("#map").getAttribute("data-regional-context"),"local");
        await page.locator("#place-search").fill("Fixture street 5");
        await page.locator("#place-results button").first().click();
        assert.match(await page.locator("#pin-status").textContent(),/Centred on Fixture street 5/);
        assert.equal(await page.locator("#lat").inputValue(),"","Search must not automatically pin a street");
        // Tap after search, then test manual coordinates and fit without losing the pin.
        await page.locator("#map").click({position:{x:Math.floor((await page.locator("#map").boundingBox()).width*.52),y:120}});
        assert.notEqual(await page.locator("#lat").inputValue(),"");
        await page.locator("#lat").fill("19.141");await page.locator("#lon").fill("72.825");
        await page.locator("#centre-pin").click();
        assert.match(await page.locator("#pin-status").textContent(),/Inside approximate Ward 60/);
        const lat=await page.locator("#lat").inputValue(),lon=await page.locator("#lon").inputValue();
        await page.locator("#note").fill("Synthetic draft retained across map modes");
        await page.locator("#report-mode2d").click();
        await page.waitForFunction(()=>document.querySelector("#map").dataset.mode==="2d"&&!document.querySelector("#retry-map").disabled);
        assert.equal(await page.locator("#lat").inputValue(),lat);
        assert.equal(await page.locator("#lon").inputValue(),lon);
        assert.equal(await page.locator("#note").inputValue(),"Synthetic draft retained across map modes");
        assert.equal(await page.locator("#map .leaflet-overlay-pane img").count(),0);
        assert.equal(await page.locator("#map").getAttribute("data-ward-boundary"),"outline");
        assert.equal(await page.locator("#map").getAttribute("data-tree-count"),"1");
        assert.ok(await page.locator("#map .leaflet-ward-context-pane svg path").count()>0);
        assert.equal(await page.locator("#map .leaflet-ward-context-pane canvas").count(),0);
        // Exercise SVG redraw and disposal before switching renderer.
        await page.locator("#map-zoom-in").click();
        await page.locator("#fit").click();
        await page.locator("#map").click({position:{x:10,y:Math.floor((await page.locator("#map").boundingBox()).height/2)}});
        assert.equal(await page.locator("#lat").inputValue(),lat,"Exterior clicks must not move an existing pin");
        assert.equal(await page.locator("#lon").inputValue(),lon);
        await page.locator("#report-mode3d").click();
        await page.waitForFunction(()=>document.querySelector("#map").dataset.mode==="3d"&&!document.querySelector("#retry-map").disabled);
        assert.equal(await page.locator("#lat").inputValue(),lat);
        assert.equal(await page.locator("#lon").inputValue(),lon);
        await page.locator("#fit").click();
        assert.equal(await page.locator("#lat").inputValue(),lat);
        assert.equal(await page.locator("#lon").inputValue(),lon);
        await page.locator("#retry-map").click();
        await page.waitForFunction(()=>document.querySelector("#retry-map")?.disabled===false&&document.querySelector("#map").dataset.vectorCount==="27");
        assert.equal(await page.locator("#lat").inputValue(),lat);
        assert.equal(await page.locator("#lon").inputValue(),lon);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        const lost=await page.evaluate(()=>{
            const canvas=document.querySelector("#map > canvas");
            const gl=canvas.getContext("webgl2")||canvas.getContext("webgl");
            const extension=gl?.getExtension("WEBGL_lose_context");
            if(!extension)return false;
            extension.loseContext();return true;
        });
        assert.equal(lost,true,"Test runner must exercise real WebGL context loss");
        await page.waitForFunction(()=>document.querySelector("#map").dataset.mode==="2d"&&!document.querySelector("#retry-map").disabled);
        assert.match(await page.locator("#report-map-fallback").textContent(),/interrupted/);
        assert.equal(await page.locator("#lat").inputValue(),lat);
        assert.equal(await page.locator("#lon").inputValue(),lon);
        assert.equal(await page.locator("#note").inputValue(),"Synthetic draft retained across map modes");
        await test.verify();
    }
    const rasterTest=await contextFor({width:800,height:1100},"reviewed-raster");
    assert.equal(await rasterTest.page.locator("#map").getAttribute("data-mode"),"3d");
    assert.equal(await rasterTest.page.locator("#map").getAttribute("data-terrain"),"reviewed-ground");
    assert.equal(await rasterTest.page.locator("#map").getAttribute("data-imagery"),"reviewed");
    assert.match(await rasterTest.page.locator("#report-scene-attribution").textContent(),/Fixture only/);
    await rasterTest.page.locator("#report-scene-style").selectOption("natural");
    await rasterTest.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await rasterTest.verify();
    const blocked=await contextFor({width:390,height:844},"no-webgl");
    assert.equal(await blocked.page.locator("#map").getAttribute("data-mode"),"2d");
    assert.match(await blocked.page.locator("#report-map-fallback").textContent(),/unavailable/);
    assert.equal(await blocked.page.locator("#map").getAttribute("data-vector-count"),"27");
    await blocked.verify();
    const missing=await contextFor({width:390,height:844},"no-boundary");
    assert.match(await missing.page.locator("#map-status").textContent(),/outline unavailable/);
    assert.equal(await missing.page.locator("#map").getAttribute("data-vector-count"),"0");
    assert.equal(await missing.page.locator("#map").getAttribute("data-mode"),"2d");
    assert.equal(await missing.page.locator("#send").isDisabled(),true);
    await missing.verify();
    const outline=await contextFor({width:390,height:844},"no-vectors");
    assert.match(await outline.page.locator("#map-status").textContent(),/street vectors unavailable/);
    assert.equal(await outline.page.locator("#map").getAttribute("data-vector-count"),"0");
    assert.equal(await outline.page.locator("#map").getAttribute("data-mode"),"2d");
    assert.equal(await outline.page.locator("#report-mode3d").isDisabled(),true);
    await outline.verify();
    console.log("Report picker: default 3D, rotation/zoom, manual 2D, context-loss and startup fallback, coordinate/draft preservation, tagged points suppressed, no raster/marker requests.");
}finally{await browser?.close();server.kill();}
