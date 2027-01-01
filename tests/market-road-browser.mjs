/** Actual source-backed close-up, not a synthetic road or an official boundary. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {spawn} from "node:child_process";
import {chromium} from "playwright";
import * as T from "three";
import {worldFromExtent} from "../src/geography.mjs";
import {marketRoadProfiles} from "../src/geometry/road-corridor.mjs";
import {roadGeometry} from "../src/geometry/roads.mjs";
const out="build/market-road-preview",bbox=[72.822,19.139,72.827,19.148];
let osm;
try{osm=JSON.parse(await fs.readFile("_site/data/public-geography/osm.json","utf8"));}catch(error){if(error.code!=="ENOENT")throw error;}
if(!osm?.elements){console.log("Market road source-backed check not qualified: raw OSM snapshot unavailable");process.exit(0);}
const source=worldFromExtent(osm,bbox),profiles=marketRoadProfiles(source.vectors.features,source.projection.toWorld);
if(profiles.size<3){console.log("Market road source-backed check not qualified: pinned ways changed or unavailable");process.exit(0);}
const terrain={sample:()=>0,spacing:Infinity},counts=[];
for(const [f,profile] of profiles){
    const g=roadGeometry(T,f.geometry.coordinates,source.projection.toWorld,3,.4,terrain,{profile,roundCaps:true}),p=g.attributes.position;
    let wide=0;
    for(let i=0;i<p.count;i+=2)if(Math.hypot(p.getX(i)-p.getX(i+1),p.getZ(i)-p.getZ(i+1))>5)wide++;
    assert.ok(wide/(p.count/2)>.7,"Most actual market road cross-sections must exceed the old 3m lane ribbon: "+f.id);
    counts.push({id:f.id,sections:p.count/2,wide});g.dispose();
}
const base="http://127.0.0.1:8786/",server=spawn("python3",["-m","http.server","8786","--bind","127.0.0.1","--directory","_site"],{stdio:"ignore"});
let browser;
const html=`<!doctype html><html><head><meta charset=utf-8><style>body{margin:0}#map{position:relative;width:900px;height:750px;overflow:hidden}#map canvas{width:100%;height:100%;display:block}</style></head><body><div id="map"></div><script type="module">
import {threeMap} from "./src/three-map.mjs";
import {worldFromExtent,projection} from "./src/geography.mjs";
const bounds=${JSON.stringify(bbox)},osm=await(await fetch("./data/public-geography/osm.json")).json(),base=worldFromExtent(osm,bounds),project=projection();
const [w,s,e,n]=bounds,ward={type:"Feature",properties:{test:true},geometry:{type:"Polygon",coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]}};
const world={...base,projection:project,ward,wardClipped:true,boundaryOnly:false,bounds,contextGround:ward.geometry,contextBounds:bounds};
const map=await threeMap(document.getElementById("map"),world,()=>{},{sceneMode:"natural",sceneQuality:"balanced",onContextLost:()=>window.failure=true});
window.setMarket=(centre,bearing)=>map.setView({centre,metresPerPixel:.11,bearing,elevation:40,is3d:true});window.map=map;
window.setMarket([72.82348,19.14624],330);window.ready=true;
</script></body></html>`;
try{
    for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const page=await browser.newPage({viewport:{width:900,height:750},deviceScaleFactor:1});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error"&&/THREE\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text());});
    await page.route("**/market-road-fixture.html",route=>route.fulfill({contentType:"text/html",body:html}));
    await page.goto(base+"market-road-fixture.html");await page.waitForFunction(()=>window.ready===true);
    const map=page.locator("#map"),canvas=map.locator("canvas");
    assert.equal(Number(await map.getAttribute("data-market-road-profiles")),profiles.size);
    await fs.mkdir(out,{recursive:true});await canvas.screenshot({path:out+"/north.png"});
    const before=Number(await map.getAttribute("data-render-frames"));
    await page.evaluate(()=>window.setMarket([72.82595,19.14066],12));
    await page.waitForFunction(n=>Number(document.querySelector("#map").dataset.renderFrames)>n,before);
    await canvas.screenshot({path:out+"/south.png"});
    await fs.writeFile(out+"/metrics.json",JSON.stringify({scope:"actual deployed-source OSM geometry, rectangular test extent, illustrative carriageway widths",sourceWays:counts},null,2));
    assert.equal(await page.evaluate(()=>!!window.failure),false);await page.evaluate(()=>window.map.dispose());
    assert.deepEqual(errors,[]);console.log("Market road source qualification: "+JSON.stringify(counts));
}finally{await browser?.close();server.kill();}
