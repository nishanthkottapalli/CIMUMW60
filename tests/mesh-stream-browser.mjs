/** Exercise actual Three.js mesh allocation and eviction with a synthetic,
 * geographically bounded exterior catalogue. No fixtures enter Pages.
 */
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {chromium} from "playwright";
const base="http://127.0.0.1:8782/";
const server=spawn("python3",["-m","http.server","8782","--bind","127.0.0.1","--directory","_site"],{stdio:"ignore"});
let browser;
const html=`<!doctype html><html><head><style>body{margin:0}#map{position:relative;width:640px;height:480px;overflow:hidden}#map canvas{width:100%;height:100%;display:block}</style></head><body><div id="map"></div><script type="module">
import {threeMap} from "./src/three-map.mjs";
import {projection} from "./src/geography.mjs";
const project=projection([72.825,19.141]);
const rect=(a,b,c,d)=>({type:"Polygon",coordinates:[[[a,b],[c,b],[c,d],[a,d],[a,b]].map(project.toGeo)]});
const f=(id,layer,tags,g)=>({id,type:"Feature",geometry:g,properties:{layer,tags}});
const ward={type:"Feature",geometry:rect(-200,-200,200,200)};
const bounds=[...project.toGeo([-200,200]),...project.toGeo([200,-200])];
const contextBounds=[...project.toGeo([-2400,2400]),...project.toGeo([2400,-2400])];
const exterior=[],targets=[];
for(let z=-2000;z<=2000;z+=400)for(let x=-2000;x<=2000;x+=400){
    if(Math.abs(x)<400&&Math.abs(z)<400)continue;
    const id=String(x)+":"+z;targets.push([x+40,z+40]);
    exterior.push(f("b"+id,"building",{height:"18"},rect(x+20,z+20,x+60,z+60)));
    exterior.push(f("t"+id,"tree",{height:"8"},{type:"Point",coordinates:project.toGeo([x+80,z+80])}));
}
const world={ward,wardClipped:true,boundaryOnly:false,bounds,projection:project,
    contextBounds,contextGround:rect(-2400,-2400,2400,2400),contextFeatures:exterior,
    vectors:{features:[f("core","building",{height:"12"},rect(-30,-30,30,30))]}};
let picked=0;
const map=await threeMap(document.getElementById("map"),world,()=>{picked++;},{onContextLost:()=>{window.failure=true;}});
window.fixture={map,project,targets,get picked(){return picked;}};window.ready=true;
</script></body></html>`;
try{
    for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const page=await browser.newPage({viewport:{width:680,height:520},deviceScaleFactor:1});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error"&&/THREE\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text());});
    await page.route("**/mesh-fixture.html",route=>route.fulfill({contentType:"text/html",body:html}));
    await page.goto(base+"mesh-fixture.html");
    await page.waitForFunction(()=>window.ready===true&&document.querySelector("#map").dataset.tilePending==="0");
    const map=page.locator("#map"),count=async k=>Number(await map.getAttribute("data-tile-"+k));
    assert.ok(await count("total")>=100);
    assert.ok(await count("active")<await count("total"));
    const targets=await page.evaluate(()=>window.fixture.targets);
    for(const point of targets.filter((_,i)=>i%5===0)){
        const previous=Number(await map.getAttribute("data-render-frames"));
        await page.evaluate(p=>window.fixture.map.setView({centre:window.fixture.project.toGeo(p),metresPerPixel:.12,bearing:47,elevation:40,is3d:true}),point);
        await page.waitForFunction(n=>Number(document.querySelector("#map").dataset.renderFrames)>n&&document.querySelector("#map").dataset.tilePending==="0",previous);
        assert.ok(await count("active")>0);
        assert.ok(await count("resident")<=await count("active")+16);
        assert.equal(await page.evaluate(()=>!!window.failure),false);
    }
    assert.ok(await count("evictions")>0);
    const previousPicked=await page.evaluate(()=>window.fixture.picked);
    await map.locator("canvas").click({position:{x:320,y:240}});
    assert.equal(await page.evaluate(()=>window.fixture.picked),previousPicked,"Exterior meshes must never be selected");
    await page.evaluate(()=>window.fixture.map.setLayers({context:false}));
    await page.waitForFunction(()=>document.querySelector("#map").dataset.tileActive==="0");
    assert.ok(await count("resident")<=16);
    await page.evaluate(()=>window.fixture.map.setLayers({context:true}));
    await page.waitForFunction(()=>Number(document.querySelector("#map").dataset.tileActive)>0&&document.querySelector("#map").dataset.tilePending==="0");
    await page.evaluate(()=>window.fixture.map.dispose());
    assert.equal(await map.locator("canvas").count(),0);assert.deepEqual(errors,[]);
    console.log("Mesh streaming: 100+ tiles; bounded cache, exterior selection, visibility, eviction and disposal passed.");
}finally{await browser?.close();server.kill();}
