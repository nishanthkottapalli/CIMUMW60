/** Content-addressed same-origin shard loader with a bounded offline cache.
 * No camera/selected point is sent to an imagery or tile provider.
 */
import {assembleRegionTiles,validateTileManifest,decodeRegionShard,MAX_TILE_BYTES} from "./region-tiles.mjs";
const DIRECTORY=new URL("../../data/region-tiles/",import.meta.url);
const CACHE="cimumw60-region-shards-v1";
async function boundedText(response,limit){
    if(!response?.ok)throw Error("Regional tile unavailable");
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error("Regional tile response exceeds budget");chunks.push(value);}}
    finally{await reader.cancel().catch(()=>{});}
    return new Blob(chunks).text();
}
async function network(url,limit,fetcher,deadline,signal){
    const remaining=deadline-Date.now();if(remaining<=0)throw Error("Regional transport deadline");
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),Math.min(12000,remaining));
    const abort=()=>controller.abort();
    if(signal.aborted)abort();else signal.addEventListener("abort",abort,{once:true});
    try{return await boundedText(await fetcher(url,{cache:"no-cache",credentials:"same-origin",signal:controller.signal}),limit);}
    finally{clearTimeout(timeout);signal.removeEventListener("abort",abort);}
}
export async function loadRegionTransport({offlineOnly=false,fetcher=fetch,cacheStorage=globalThis.caches,directory=DIRECTORY,validate=async()=>true}={}){
    let cache=null;try{cache=await cacheStorage?.open(CACHE);}catch{}
    const manifestURL=new URL("manifest.json",directory);
    const getCached=async(url,limit)=>boundedText(await cache?.match(url),limit);
    const controller=new AbortController(),deadline=Date.now()+22000;
    async function reconstruct(manifest,offline){
        validateTileManifest(manifest);
        if(manifest.state!=="available")return null;
        const staged=new Map();
        const result=await assembleRegionTiles(manifest,async tile=>{
            const url=new URL(tile.sha256+".json",directory);
            let data;
            try{data=await getCached(url,MAX_TILE_BYTES);await decodeRegionShard(tile,data);}
            catch{if(offline)throw Error("Offline shard missing");data=await network(url,MAX_TILE_BYTES,fetcher,deadline,controller.signal);await decodeRegionShard(tile,data);}
            staged.set(url.href,data);return data;
        });
        // Do not replace the known-complete cache with an unvalidated release.
        await validate(result);
        if(cache&&!offline){
            try{
                for(const [url,data] of staged)await cache.put(url,new Response(data));
                await cache.put(manifestURL,new Response(JSON.stringify(manifest)));
                for(const request of await cache.keys())if(request.url!==manifestURL.href&&!staged.has(request.url))await cache.delete(request);
            }catch(error){console.warn("Regional cache:",error.message);}
        }
        return offline?{...result,reused:true}:result;
    }
    if(!offlineOnly){
        try{
            const manifest=JSON.parse(await network(manifestURL,512*1024,fetcher,deadline,controller.signal));
            const result=await reconstruct(manifest,false);
            if(result)return result;
        }catch(error){console.warn("Regional network shards:",error.message);}
        finally{controller.abort();}
    }
    return reconstruct(JSON.parse(await getCached(manifestURL,512*1024)),true);
}
