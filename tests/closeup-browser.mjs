/** Actual close-up WebGL comparison of competing source building envelopes.
 * Identical geometry and different source colours must never produce stripes.
 * Synthetic test only; does not invent geographic records.
 */
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import {chromium} from "playwright";
const base="http://127.0.0.1:8785/",server=spawn("python3",["-m","http.server","8785","--bind","127.0.0.1","--directory","_site"],{stdio:"ignore"});
let browser;
const html=`<!doctype html><html><head><style>body{margin:0}#map{position:relative;width:800px;height:560px;overflow:hidden}#map canvas{width:100%;height:100%;display:block}</style></head><body><div id="map"></div><script type="module">
import {threeMap} from "./src/three-map.mjs";
import {projection} from "./src/geography.mjs";
const project=projection([72.825,19.141]);
const rect=(a,b,c,d)=>({type:"Polygon",coordinates:[[[a,b],[c,b],[c,d],[a,d],[a,b]].map(project.toGeo)]});
const f=(id,layer,tags,g)=>({id,type:"Feature",geometry:g,properties:{layer,tags}});
const ward={type:"Feature",geometry:rect(-100,-100,100,100)},bounds=[...project.toGeo([-100,100]),...project.toGeo([100,-100])];
const original=f("a-building","building",{building:"apartments",height:"24","building:levels":"8","building:colour":"#d7c8b8"},rect(-12,-10,12,10));
const duplicate=f("z-duplicate","building",{building:"apartments",height:"24","building:levels":"8","building:material":"brick","building:colour":"#a24d45"},original.geometry);
const other=[
 f("shop","building",{building:"retail",height:"9"},rect(24,-10,39,10)),
 f("concrete","road",{highway:"residential",surface:"concrete",width:"6"}, {type:"LineString",coordinates:[[-65,17],[65,17]].map(project.toGeo)}),
 f("footway","footpath",{highway:"footway",width:"2"}, {type:"LineString",coordinates:[[-65,22],[65,22]].map(project.toGeo)})
];
window.createFixture=async overlap=>{
    window.fixture?.map.dispose();
    const world={ward,wardClipped:true,boundaryOnly:false,bounds,projection:project,contextGround:ward.geometry,contextBounds:bounds,vectors:{features:[original,...other,...(overlap?[duplicate]:[])]}};
    const map=await threeMap(document.getElementById("map"),world,()=>{},{sceneMode:"natural",sceneQuality:"balanced",onContextLost:()=>window.failure=true});
    window.fixture={map,project};
};
await window.createFixture(true);window.ready=true;
</script></body></html>`;
try{
    for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const page=await browser.newPage({viewport:{width:840,height:600},deviceScaleFactor:1});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error"&&/THREE\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text());});
    await page.route("**/closeup-fixture.html",route=>route.fulfill({contentType:"text/html",body:html}));
    await page.goto(base+"closeup-fixture.html");await page.waitForFunction(()=>window.ready===true);
    const map=page.locator("#map"),canvas=map.locator("canvas"),angles=[15,52,90,200,314,340],images=[];
    const out="build/closeup-preview";await fs.mkdir(out,{recursive:true});
    let maxDifferent=0;
    for(const overlap of [true,false]){
        if(!overlap)await page.evaluate(()=>window.createFixture(false));
        for(const [index,angle] of angles.entries()){
            const previous=Number(await map.getAttribute("data-render-frames"));
            await page.evaluate(a=>window.fixture.map.setView({centre:window.fixture.project.toGeo([4,0]),metresPerPixel:.095,bearing:a,elevation:40,is3d:true}),angle);
            await page.waitForFunction(n=>Number(document.querySelector("#map").dataset.renderFrames)>n,previous);
            assert.equal(await map.getAttribute("data-exposure-warnings"),"0");
            if(overlap)assert.ok(Number(await map.getAttribute("data-wall-clips"))>=4);
            const img=await canvas.screenshot(index===0?{path:out+(overlap?"/resolved.png":"/reference.png")}:{});
            if(overlap)images.push(img.toString("base64"));
            else{
                const delta=await page.evaluate(async ([a,b])=>{
                    async function decode(v){const i=new Image();i.src="data:image/png;base64,"+v;await i.decode();const c=document.createElement("canvas");c.width=i.width;c.height=i.height;const ctx=c.getContext("2d");ctx.drawImage(i,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}
                    const x=await decode(a),y=await decode(b);let different=0;
                    for(let i=0;i<x.length;i+=4)if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>12)different++;
                    return different/(x.length/4);
                },[images[index],img.toString("base64")]);
                maxDifferent=Math.max(maxDifferent,delta);
                assert.ok(delta<.002,"Coincident envelope changes reference frame at "+angle+": "+delta);
            }
        }
    }
    await fs.writeFile(out+"/metrics.json",JSON.stringify({headings:angles,maxDifferentPixelFraction:maxDifferent,scope:"synthetic duplicate-volume regression"},null,2));
    assert.equal(await page.evaluate(()=>!!window.failure),false);await page.evaluate(()=>window.fixture.map.dispose());
    assert.deepEqual(errors,[]);console.log("Close-up building regression: "+JSON.stringify({headings:angles,maxDifferentPixelFraction:maxDifferent}));
}finally{await browser?.close();server.kill();}
