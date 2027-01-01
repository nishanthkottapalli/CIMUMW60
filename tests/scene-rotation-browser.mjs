/** Pixel-level regression for coplanar cover and rotation. No real source data
 * or private information is generated or published by this fixture.
 */
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {chromium} from "playwright";
const base="http://127.0.0.1:8779/";
const server=spawn("python3",["-m","http.server","8779","--bind","127.0.0.1","--directory","_site"],{stdio:"ignore"});
let browser;
const html=`<!doctype html><html><head><style>body{margin:0}#map{width:512px;height:400px;position:relative;overflow:hidden}#map canvas{width:100%;height:100%;display:block}</style></head><body><div id="map"></div><script type="module">
import {threeMap} from "./src/three-map.mjs";
import {projection} from "./src/geography.mjs";
const project=projection([72.825,19.141]);
const rect=(a,b,c,d)=>({type:"Polygon",coordinates:[[[a,b],[c,b],[c,d],[a,d],[a,b]].map(project.toGeo)]});
const f=(id,layer,tags,g)=>({id,type:"Feature",geometry:g,properties:{layer,tags}});
const ward={type:"Feature",geometry:rect(-350,-350,350,350)};
const bbox=[...project.toGeo([-350,350]),...project.toGeo([350,-350])];
const world={ward,wardClipped:true,boundaryOnly:false,bounds:bbox,projection:project,
    contextBounds:bbox,contextGround:ward.geometry,vectors:{features:[
    f("land","landuse",{landuse:"residential"},rect(-300,-300,300,300)),
    f("park","landuse",{leisure:"park"},rect(-200,-200,200,200)),
    f("mangrove","landuse",{wetland:"mangrove"},rect(-100,-100,100,100)),
    f("water","water",{natural:"water"},rect(-50,-50,50,50)),
    f("building","building",{height:"24"},rect(80,80,100,100)),
    f("tree","tree",{height:"8"},{type:"Point",coordinates:project.toGeo([85,-85])})
]}};
window.createFixture=async overlap=>{
    window.fixture?.map.dispose();
    const rows=overlap?world.vectors.features:world.vectors.features.filter(f=>!["land","park","mangrove"].includes(f.id));
    const map=await threeMap(document.getElementById("map"),{...world,vectors:{features:rows}},()=>{},{sceneQuality:"balanced",onContextLost:()=>{window.failure=true;}});
    window.fixture={map,project};
};
await window.createFixture(true);window.ready=true;
</script></body></html>`;
try{
    for(let i=0;i<60;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
    browser=await chromium.launch({headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
    const page=await browser.newPage({viewport:{width:600,height:480},deviceScaleFactor:1});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error"&&/THREE\\.WebGLProgram|Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text());});
    await page.route("**/rotation-fixture.html",route=>route.fulfill({contentType:"text/html",body:html}));
    await page.goto(base+"rotation-fixture.html");await page.waitForFunction(()=>window.ready===true);
    const map=page.locator("#map");
    assert.ok(Number(await map.getAttribute("data-cover-trimmed"))>=2);
    const angles=[0,30,47,52,59,90,120,150,180,210,240,270,300,330,359,0];
    const observations=[];
    for(const overlap of [true,false]){
        if(!overlap)await page.evaluate(()=>window.createFixture(false));
        for(const [index,angle] of angles.entries()){
        const prev=Number(await map.getAttribute("data-render-frames"));
        await page.evaluate(a=>window.fixture.map.setView({centre:window.fixture.project.toGeo([0,0]),metresPerPixel:.25,bearing:a,elevation:40,is3d:true}),angle);
        await page.waitForFunction(v=>Number(document.querySelector("#map").dataset.renderFrames)>v,prev);
        const image=await map.locator("canvas").screenshot();
        const sample=await page.evaluate(async base64=>{
            const img=new Image();img.src="data:image/png;base64,"+base64;await img.decode();
            const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
            const ctx=c.getContext("2d");ctx.drawImage(img,0,0);
            const data=ctx.getImageData(Math.floor(c.width/2)-4,Math.floor(c.height/2)-4,9,9).data;
            const channels=[[],[],[]];for(let i=0;i<data.length;i+=4)for(let k=0;k<3;k++)channels[k].push(data[i+k]);
            return {median:channels.map(v=>v.sort((a,b)=>a-b)[40]),spread:channels.map(v=>Math.max(...v)-Math.min(...v))};
        },image.toString("base64"));
        assert.ok(sample.median[2]>sample.median[0]+5,"Water must not be covered by competing land polygons");
        assert.ok(sample.spread.every(v=>v<=5),"Pixel patch has rotation-dependent stripes: "+JSON.stringify(sample));
        if(overlap)observations.push(sample.median);
        else assert.ok(sample.median.every((v,i)=>Math.abs(v-observations[index][i])<=3),
            "Competing cover changed reference water colour at "+angle+": "+JSON.stringify({sample:sample.median,reference:observations[index]}));
        assert.ok(Number(await map.getAttribute("data-depth-range"))<2500);
        assert.equal(await page.evaluate(()=>!!window.failure),false);
        }
    }
    assert.ok(observations[0].every((v,i)=>Math.abs(v-observations.at(-1)[i])<=3),"Full rotation did not return to original image");
    await page.evaluate(()=>window.fixture.map.setSceneQuality("enhanced"));
    await page.waitForFunction(()=>document.querySelector("#map").dataset.quality==="enhanced");
    assert.equal(await map.getAttribute("data-shadows"),"on");
    await page.evaluate(()=>window.fixture.map.setSceneQuality("economy"));
    await page.waitForFunction(()=>document.querySelector("#map").dataset.quality==="economy");
    assert.equal(await map.getAttribute("data-shadows"),"off");
    assert.equal(await map.getAttribute("data-detail-level"),"coarse");
    await page.evaluate(()=>window.fixture.map.dispose());
    assert.deepEqual(errors,[]);
    console.log("Rotation pixel regression: 16 headings (including 47, 52, 59), overlapping cover matches isolated water at every angle; adaptive depth and quality switching passed.");
}finally{await browser?.close();server.kill();}
