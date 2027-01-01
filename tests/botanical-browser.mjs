/** Render original model families through the real public scene.
 * This specimen plot is synthetic CI only and is never part of the map data.
 */
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const base="http://127.0.0.1:8783/",server=spawn("python3",["-m","http.server","8783","--bind","127.0.0.1","--directory","_site"],{stdio:"ignore"});
let browser;
const html=`<!doctype html><html><head><style>body{margin:0}#map{position:relative;width:900px;height:560px;overflow:hidden}#map canvas{width:100%;height:100%;display:block}</style></head><body><div id="map"></div><script type="module">
import {threeMap} from "./src/three-map.mjs";
import {projection} from "./src/geography.mjs";
const project=projection([72.825,19.141]);
const rect=(a,b,c,d)=>({type:"Polygon",coordinates:[[[a,b],[c,b],[c,d],[a,d],[a,b]].map(project.toGeo)]});
const f=(id,layer,tags,g)=>({id,type:"Feature",geometry:g,properties:{layer,tags}});
const ward={type:"Feature",geometry:rect(-100,-100,100,100)},bounds=[...project.toGeo([-100,100]),...project.toGeo([100,-100])];
const taxa=["Ficus benghalensis","Cocos nucifera","Washingtonia filifera","Lagerstroemia speciosa","Pinus"];
const rows=taxa.map((species,i)=>f("fixture-"+i,"tree",{species,height:i===1?"12":"9",diameter_crown:i===1?"5":"6"},{type:"Point",coordinates:project.toGeo([(i-2)*8,0])}));
rows.push(f("fixture-building","building",{height:"8"},rect(-24,-15,24,-10)));
const world={ward,wardClipped:true,boundaryOnly:false,bounds,projection:project,contextGround:ward.geometry,contextBounds:bounds,vectors:{features:rows}};
const map=await threeMap(document.getElementById("map"),world,()=>{},{sceneMode:"botanical",sceneQuality:"enhanced",onContextLost:()=>window.failure=true});
map.setView({centre:project.toGeo([0,-2]),metresPerPixel:.065,bearing:0,elevation:40,is3d:true});
window.fixture={map};window.ready=true;
</script></body></html>`;
try{
    for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const page=await browser.newPage({viewport:{width:940,height:600},deviceScaleFactor:1});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error"&&/THREE\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text());});
    await page.route("**/botanical-fixture.html",route=>route.fulfill({contentType:"text/html",body:html}));
    await page.goto(base+"botanical-fixture.html");
    await page.waitForFunction(()=>window.ready===true&&document.querySelector("#map").dataset.detailLevel==="detailed"&&document.querySelector("#map").dataset.shadows==="on");
    const map=page.locator("#map"),canvas=map.locator("canvas");
    assert.equal(await map.getAttribute("data-tree-count"),"5");
    assert.equal(await map.getAttribute("data-tree-instances"),"10");
    const detailed=Number(await map.getAttribute("data-triangles"));
    assert.ok(detailed>1000&&detailed<120000);
    await fs.mkdir("build/botanical-preview",{recursive:true});
    const near=await canvas.screenshot({path:"build/botanical-preview/detailed.png"});
    const before=Number(await map.getAttribute("data-render-frames"));
    await page.evaluate(()=>window.fixture.map.setLayers({tree:false}));
    await page.waitForFunction(n=>Number(document.querySelector("#map").dataset.renderFrames)>n,before);
    const without=await canvas.screenshot();
    const difference=await page.evaluate(async ([a,b])=>{
        async function decode(base64){const img=new Image();img.src="data:image/png;base64,"+base64;await img.decode();const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const ctx=c.getContext("2d");ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}
        const x=await decode(a),y=await decode(b);let changed=0,green=0;
        for(let i=0;i<x.length;i+=4){if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>35){changed++;if(x[i+1]>x[i]+7&&x[i+1]>x[i+2]+8)green++;}}
        return {changed,green};
    },[near.toString("base64"),without.toString("base64")]);
    assert.ok(difference.changed>800&&difference.green>150,"Trees must render visibly: "+JSON.stringify(difference));
    await page.evaluate(()=>{window.fixture.map.setLayers({tree:true});window.fixture.map.setSceneQuality("economy");});
    await page.waitForFunction(()=>document.querySelector("#map").dataset.detailLevel==="coarse"&&document.querySelector("#map").dataset.shadows==="off");
    const coarse=Number(await map.getAttribute("data-triangles"));
    assert.ok(coarse<detailed);
    await canvas.screenshot({path:"build/botanical-preview/economy.png"});
    const metrics={detailedTriangles:detailed,coarseTriangles:coarse,visiblePixels:difference.changed,greenPixels:difference.green,scope:"synthetic five-tree specimen; software WebGL; not device FPS"};
    await fs.writeFile("build/botanical-preview/metrics.json",JSON.stringify(metrics,null,2));
    assert.equal(await page.evaluate(()=>!!window.failure),false);await page.evaluate(()=>window.fixture.map.dispose());
    assert.deepEqual(errors,[]);console.log("Botanical scene qualification: "+JSON.stringify(metrics));
}finally{await browser?.close();server.kill();}
