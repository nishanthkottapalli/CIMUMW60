/** Content-addressed same-origin shard loader with a bounded offline cache.
 * No camera/selected point is sent to an imagery or tile provider.
 */
import {assembleRegionTiles,validateTileManifest,decodeRegionShard,MAX_TILE_BYTES,MAX_REGION_BYTES} from "./region-tiles.mjs";
const DIRECTORY=new URL("../../data/region-tiles/",import.meta.url);
const CACHE="cimumw60-region-shards-v1";
async function boundedText(response,limit){
    if(!response?.ok)throw Error("Regional tile unavailable");
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error("Regional tile response exceeds budget");chunks.push(value);}}
    finally{await reader.cancel().catch(()=>{});}
    return new Blob(chunks).text();
}
async function network(url,limit,fetcher){
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
    try{return await boundedText(await fetcher(url,{cache:"no-cache",credentials:"same-origin",signal:controller.signal}),limit);}
    finally{clearTimeout(timeout);}
}
export async function loadRegionTransport({offlineOnly=false,fetcher=fetch,cacheStorage=globalThis.caches,directory=DIRECTORY,validate=async()=>true}={}){
    let cache=null;try{cache=await cacheStorage?.open(CACHE);}catch{}
    const manifestURL=new URL("manifest.json",directory);
    const getCached=async(url,limit)=>boundedText(await cache?.match(url),limit);
    let manifest;
    try{
        const raw=offlineOnly?await getCached(manifestURL,512*1024):await network(manifestURL,512*1024,fetcher);
        manifest=validateTileManifest(JSON.parse(raw));
    }catch{
        manifest=validateTileManifest(JSON.parse(await getCached(manifestURL,512*1024)));
    }
    if(manifest.state!=="available")return null;
    // Stage verified shard text in memory; commit cache only after every
    // record and the original OSM checksum match. Failed downloads cannot
    // replace an older complete offline release.
    const staged=new Map();
    const result=await assembleRegionTiles(manifest,async tile=>{
        const url=new URL(tile.sha256+".json",directory);
        let data;
        try{data=await getCached(url,MAX_TILE_BYTES);await decodeRegionShard(tile,data);}
        catch{if(offlineOnly)throw Error("Offline shard missing");data=await network(url,MAX_TILE_BYTES,fetcher);await decodeRegionShard(tile,data);}
        staged.set(url.href,data);return data;
    });
    // Full geographic validation is supplied by the regional loader before committing.
    await validate(result);
    if(cache){
        try{
            for(const [url,data] of staged)await cache.put(url,new Response(data));
            await cache.put(manifestURL,new Response(JSON.stringify(manifest)));
            for(const request of await cache.keys())if(request.url!==manifestURL.href&&!staged.has(request.url))await cache.delete(request);
        }catch(error){console.warn("Regional cache:",error.message);}
    }
    return result;
}
