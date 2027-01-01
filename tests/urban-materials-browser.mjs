/** Compare actual textured/plain WebGL frames with identical scene geometry.
 * Synthetic specimens only: these are not Ward 60 buildings or surveys.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {spawn} from "node:child_process";
import {chromium} from "playwright";
const base="http://127.0.0.1:8784/",server=spawn("python3",["-m","http.server","8784","--bind","127.0.0.1","--directory","_site"],{stdio:"ignore"});
let browser;
const html=`<!doctype html><html><head><style>body{margin:0}#map{position:relative;width:1040px;height:680px;overflow:hidden}#map canvas{width:100%;height:100%;display:block}</style></head><body><div id="map"></div><script type="module">
import {threeMap} from "./src/three-map.mjs";
import {projection} from "./src/geography.mjs";
const project=projection([72.825,19.141]);
const rect=(a,b,c,d)=>({type:"Polygon",coordinates:[[[a,b],[c,b],[c,d],[a,d],[a,b]].map(project.toGeo)]});
const line=coords=>({type:"LineString",coordinates:coords.map(project.toGeo)});
const f=(id,layer,tags,g)=>({id,type:"Feature",geometry:g,properties:{layer,tags}});
const ward={type:"Feature",geometry:rect(-150,-150,150,150)},bounds=[...project.toGeo([-150,150]),...project.toGeo([150,-150])];
const rows=[
 f("cover","landuse",{landuse:"residential"},rect(-90,-90,90,90)),
 f("park","landuse",{leisure:"park"},rect(-66,15,-26,57)),
 f("mangrove","landuse",{wetland:"mangrove",natural:"wetland"},rect(36,24,75,65)),
 f("apartments","building",{building:"apartments",height:"24","building:levels":"8","building:colour":"#d7c8b8","roof:material":"concrete"},rect(-44,-38,-21,-16)),
 f("brick","building",{building:"yes",height:"16","building:material":"brick","roof:shape":"gabled","roof:height":"3","roof:material":"tiles"},rect(-14,-39,7,-18)),
 f("glass","building",{building:"commercial",height:"28","building:material":"glass","roof:material":"metal"},rect(16,-41,38,-17)),
 f("house","building",{building:"yes",height:"9","building:material":"plaster","roof:colour":"#b5775f"},rect(-19,17,0,36)),
 f("store","building",{building:"industrial",height:"10","building:material":"metal","roof:material":"metal"},rect(11,16,32,39)),
 f("road-a","road",{highway:"primary",width:"10",surface:"asphalt"},line([[-90,0],[0,0],[90,0]])),
 f("road-b","road",{highway:"residential",width:"7",surface:"concrete"},line([[6,-90],[6,90]])),
 f("walk","footpath",{highway:"footway",width:"3",surface:"paving_stones"},line([[-90,8],[90,8]]))
];
for(let i=0;i<5;i++)rows.push(f("tree"+i,"tree",{height:"8",diameter_crown:"5",genus:i%2?"Cocos":"Ficus"},{type:"Point",coordinates:project.toGeo([-42+i*8,11])}));
const world={ward,wardClipped:true,boundaryOnly:false,bounds,projection:project,contextGround:ward.geometry,contextBounds:bounds,vectors:{features:rows}};
const map=await threeMap(document.getElementById("map"),world,()=>{},{sceneMode:"natural",sceneQuality:"enhanced",onContextLost:()=>window.failure=true});
map.setView({centre:project.toGeo([0,0]),metresPerPixel:.15,bearing:20,elevation:48,is3d:true});
window.fixture={map};window.ready=true;
</script></body></html>`;
try{
    for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const page=await browser.newPage({viewport:{width:1080,height:720},deviceScaleFactor:1});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error"&&/THREE\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text());});
    await page.route("**/urban-materials-fixture.html",route=>route.fulfill({contentType:"text/html",body:html}));
    await page.goto(base+"urban-materials-fixture.html");
    await page.waitForFunction(()=>window.ready&&document.querySelector("#map").dataset.detailLevel==="detailed"&&Number(document.querySelector("#map").dataset.materialTextures)>=8);
    const map=page.locator("#map"),canvas=map.locator("canvas"),out="build/urban-materials-preview";
    await fs.mkdir(out,{recursive:true});
    const textured=await canvas.screenshot({path:out+"/textured.png"}),triangles=Number(await map.getAttribute("data-triangles"));
    const changeMode=async mode=>{
        const before=Number(await map.getAttribute("data-render-frames"));
        await page.evaluate(m=>window.fixture.map.setSceneMode(m),mode);
        await page.waitForFunction(n=>Number(document.querySelector("#map").dataset.renderFrames)>n,before);
        assert.equal(await map.getAttribute("data-scene-mode"),mode);
        assert.equal(Number(await map.getAttribute("data-triangles")),triangles,"Material change must not change geometry");
    };
    await changeMode("untextured");
    const plain=await canvas.screenshot({path:out+"/plain.png"});
    const metrics=await page.evaluate(async ([a,b])=>{
        async function decode(base64){const i=new Image();i.src="data:image/png;base64,"+base64;await i.decode();const c=document.createElement("canvas");c.width=i.width;c.height=i.height;const ctx=c.getContext("2d");ctx.drawImage(i,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}
        const x=await decode(a),y=await decode(b);let changed=0,total=0;
        for(let i=0;i<x.length;i+=4){const delta=Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2]);if(delta>18)changed++;total+=delta;}
        return {changedPixels:changed,meanRGBDelta:total/(x.length/4*3)};
    },[textured.toString("base64"),plain.toString("base64")]);
    assert.ok(metrics.changedPixels>5000&&metrics.meanRGBDelta>.5,"Textures must be visibly applied: "+JSON.stringify(metrics));
    for(const mode of ["focus","tint","multiply","replace","mono","botanical","natural"])await changeMode(mode);
    await canvas.screenshot({path:out+"/final.png"});
    metrics.triangles=triangles;metrics.textureClasses=Number(await map.getAttribute("data-material-textures"));
    metrics.scope="Synthetic urban specimen, actual WebGL render, not a geographic survey or physical-device benchmark";
    await fs.writeFile(out+"/metrics.json",JSON.stringify(metrics,null,2));
    assert.equal(await page.evaluate(()=>!!window.failure),false);await page.evaluate(()=>window.fixture.map.dispose());
    assert.deepEqual(errors,[]);console.log("Urban material qualification: "+JSON.stringify(metrics));
}finally{await browser?.close();server.kill();}
