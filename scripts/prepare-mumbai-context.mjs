/** Acquire a larger neighbourhood snapshot separately from the detailed ward data. */
import fs from "node:fs/promises";
import {extractWard} from "../src/geography.mjs";
import {OSM_ENDPOINT,SOURCE_REVISION,publishedBoundary} from "../src/public-geography.mjs";
import {REGION_SCHEMA,regionExtent,regionDigest,validateRegionalSnapshot,unavailableRegion,TILE_SOURCE} from "../src/mumbai-context.mjs";
import {fetchTileSnapshot} from "./fetch-map-tiles.mjs";
const OUT="build/mumbai-context.json",PREVIOUS="https://nishanthkottapalli.github.io/CIMUMW60/data/mumbai-context.json";
const ward=extractWard(publishedBoundary(JSON.parse(await fs.readFile("build/verified-ward60.json","utf8"))));
const bbox=regionExtent(ward);
const LIMIT=30*1024*1024;
async function json(url){
    const response=await fetch(url,{signal:AbortSignal.timeout(45000),headers:{"User-Agent":"CIMUMW60/0.6.2 (+https://github.com/nishanthkottapalli/CIMUMW60)"}});
    if(!response.ok)throw Error("Provider HTTP "+response.status);
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>LIMIT)throw Error("Regional response budget");chunks.push(value);}}
    finally{await reader.cancel().catch(()=>{});}
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
async function envelope(osm,source,extent=bbox){
    return {schema:REGION_SCHEMA,state:"available",boundary_revision:SOURCE_REVISION,bbox:extent,source,licence:"ODbL-1.0",prepared_at:new Date().toISOString(),reused:false,sha256:await regionDigest(osm),osm};
}
async function rawQuadrant(extent){
    const [w,s,e,n]=extent,b=[s,w,n,e].join(",");
    const selectors=["highway","building","building:part","landuse","leisure","natural","waterway"];
    const terms=selectors.flatMap(tag=>['way["'+tag+'"]('+b+');','relation["type"="multipolygon"]["'+tag+'"]('+b+');']);
    terms.push('node["natural"="tree"]('+b+');','node["amenity"]["name"]('+b+');','node["public_transport"]["name"]('+b+');');
    const url=new URL(OSM_ENDPOINT);url.searchParams.set("data","[out:json][timeout:35];("+terms.join("")+");(._;>;);out body;");
    const value=await json(url);if(value.remark||!Array.isArray(value.elements))throw Error("Incomplete regional quadrant");return value;
}
async function rawRegion(){
    const [w,s,e,n]=bbox,mx=(w+e)/2,my=(s+n)/2,regions=[[w,s,mx,my],[mx,s,e,my],[w,my,mx,n],[mx,my,e,n]];
    const results=[];
    // Limit provider concurrency and require all quadrants. No falsely complete partial snapshot.
    for(let i=0;i<regions.length;i+=2)results.push(...await Promise.all(regions.slice(i,i+2).map(rawQuadrant)));
    const entities=new Map();
    for(const row of results)for(const item of row.elements){
        const k=item.type+"/"+item.id,old=entities.get(k);
        const clean={type:item.type,id:item.id,...(item.type==="node"?{lon:item.lon,lat:item.lat}:item.type==="way"?{nodes:item.nodes}:{members:item.members}),tags:{...old?.tags,...item.tags}};
        entities.set(k,clean);
    }
    const stamps=results.map(x=>x.osm3s?.timestamp_osm_base).filter(Boolean).sort();
    return {version:.6,generator:"CIMUMW60 bounded regional queries",osm3s:{timestamp_osm_base:stamps[0]||null},elements:[...entities.values()]};
}
let value=null,region=null;
for(const acquire of [
    async()=>{const tile=await fetchTileSnapshot(bbox,{context:true});return envelope(tile.osm,TILE_SOURCE);},
    async()=>envelope(await rawRegion(),OSM_ENDPOINT),
    async()=>{const previous=await json(PREVIOUS);return {...previous,reused:true};}
]){
    try{const candidate=await acquire();const checked=await validateRegionalSnapshot(candidate);if(checked){value=candidate;region=checked;break;}}
    catch(error){console.warn("Regional acquisition fallback: "+error.message);}
}
if(!value)value=unavailableRegion();
await fs.mkdir("build",{recursive:true});
await fs.writeFile(OUT,JSON.stringify(value));
if(region)console.log("MUMBAI CONTEXT: "+JSON.stringify({bbox:region.bbox,source:region.source,reused:region.reused,...region.count}));
else console.warn("MUMBAI CONTEXT UNAVAILABLE: retain detailed local context, do not invent geography.");
