/** Independent, bounded regional OSM display data. Never changes ward membership. */
import {parseOSM,buffered,parts,lines} from "./geography.mjs";
import {SOURCE_REVISION,OSM_ENDPOINT} from "./public-geography.mjs";
import {loadRegionTransport} from "./spatial/region-transport.mjs";
export const REGION_PADDING=2000;
export const REGION_SCHEMA="cimumw60.mumbai-context.v1";
export const TILE_SOURCE="https://tiles.openfreemap.org/planet/latest";
const LIMIT=30*1024*1024;
const URL_PATH=new URL("../data/mumbai-context.json",import.meta.url);
const CACHE="cimumw60-mumbai-context-v1";
const require=(v,msg)=>{if(!v)throw Error(msg);};
export const regionExtent=ward=>buffered(ward,REGION_PADDING);
export function unavailableRegion(){return {schema:REGION_SCHEMA,state:"unavailable",boundary_revision:SOURCE_REVISION,bbox:null,source:null,licence:"ODbL-1.0",prepared_at:null,reused:false,sha256:null,osm:null};}
export async function regionDigest(osm){
    const bytes=new TextEncoder().encode(JSON.stringify(osm));
    require(bytes.length<=LIMIT,"Regional OSM size limit");
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
}
export async function validateRegionalSnapshot(value){
    require(value&&Object.keys(value).sort().join(" ")==="bbox boundary_revision licence osm prepared_at reused schema sha256 source state","Invalid regional envelope");
    require(value.schema===REGION_SCHEMA&&value.boundary_revision===SOURCE_REVISION&&value.licence==="ODbL-1.0"&&typeof value.reused==="boolean","Unexpected regional provenance");
    if(value.state==="unavailable"){require(JSON.stringify(Object.fromEntries(Object.keys(unavailableRegion()).map(k=>[k,value[k]])))===JSON.stringify(unavailableRegion()),"Invalid unavailable context");return null;}
    require(value.state==="available"&&[TILE_SOURCE,OSM_ENDPOINT].includes(value.source)&&typeof value.prepared_at==="string"&&Number.isFinite(Date.parse(value.prepared_at)),"Invalid regional source");
    const bbox=value.bbox;
    require(Array.isArray(bbox)&&bbox.length===4&&bbox.every(Number.isFinite)&&bbox[0]>72.78&&bbox[2]<72.88&&bbox[1]>19.09&&bbox[3]<19.19&&bbox[2]-bbox[0]>.025&&bbox[3]-bbox[1]>.035&&bbox[2]-bbox[0]<.075&&bbox[3]-bbox[1]<.08,"Invalid bounded regional extent");
    require(value.osm&&!value.osm.synthetic&&typeof value.sha256==="string"&&await regionDigest(value.osm)===value.sha256,"Regional checksum mismatch");
    require((value.source===TILE_SOURCE)===(value.osm.format==="cimumw60.osm-display-v1"),"Mismatched regional geometry source");
    const vectors=parseOSM(value.osm,bbox);
    const count={buildings:0,roads:0,water:0,landuse:0,trees:0,places:0};
    for(const f of vectors.features){
        if(f.properties.layer==="building"&&parts(f.geometry).length)count.buildings++;
        if(f.properties.layer==="road"&&lines(f.geometry).length)count.roads++;
        if(f.properties.layer==="water")count.water++;
        if(f.properties.layer==="landuse")count.landuse++;
        if(f.properties.layer==="tree")count.trees++;
        if(f.properties.layer==="poi")count.places++;
    }
    require(count.buildings>=100&&count.roads>=50&&vectors.features.length<=45000,"Regional snapshot lacks usable road/building coverage");
    return {bbox:bbox.slice(),features:vectors.features,source:value.source,tileDerived:!!vectors.tileDerived,preparedAt:value.prepared_at,reused:value.reused,count};
}
async function fetchBounded(fetcher,url){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
    try{
        const response=await fetcher(url,{cache:"no-cache",credentials:"omit",referrerPolicy:"no-referrer",signal:controller.signal});
        require(response.ok,"Regional context unavailable");
        const reader=response.body.getReader(),chunks=[];let size=0;
        try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;require(size<=LIMIT+65536,"Regional response too large");chunks.push(value);}}
        finally{await reader.cancel().catch(()=>{});}
        return JSON.parse(await new Blob(chunks).text());
    }finally{clearTimeout(timer);}
}
export async function loadMumbaiContext({offlineOnly=false}={}){
    let cache=null;try{cache=await caches.open(CACHE);}catch{}
    try{
        const raw=await loadRegionTransport({offlineOnly,validate:validateRegionalSnapshot});
        if(raw){const region=await validateRegionalSnapshot(raw);if(region)return {...region,reused:offlineOnly||region.reused,transport:"shards"};}
    }catch(error){console.warn("Regional shard transport:",error.message);}
    if(!offlineOnly){
        try{
            const raw=await fetchBounded(fetch,URL_PATH);
            const region=await validateRegionalSnapshot(raw);
            if(region){try{await cache?.put(URL_PATH,new Response(JSON.stringify(raw)));}catch{}return region;}
        }catch{}
    }
    try{const old=await cache?.match(URL_PATH);if(old){const region=await validateRegionalSnapshot(await old.json());if(region)return {...region,reused:true};}}catch{}
    return null;
}
export function attachMumbaiContext(world,region){
    // A regional snapshot cannot replace the core ward dataset or boundary.
    if(!world?.ward||world.boundaryOnly||!region)return world;
    return {...world,regionalContext:region};
}
