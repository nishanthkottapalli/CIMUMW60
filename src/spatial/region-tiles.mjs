/** Immutable, independently hashed spatial transport shards for regional OSM.
 * Complete reconstruction is required before geometry clipping or analysis.
 * Raw OSM dependencies and original feature order are preserved.
 */
import {projection,points} from "../geography.mjs";
export const REGION_TILE_SCHEMA="cimumw60.region-tiles.v1";
export const MAX_TILE_BYTES=2*1024*1024,MAX_TILE_COUNT=512,MAX_REGION_BYTES=40*1024*1024;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const isHash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(" ")===keys.split(" ").sort().join(" ");
const bytes=s=>new TextEncoder().encode(s);
export async function hashText(s){
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes(s))),v=>v.toString(16).padStart(2,"0")).join("");
}
function recordLocation(row,nodes,ways){
    if(row.geometry){const p=points(row.geometry);if(p.length)return p[0];}
    if(row.type==="node")return [row.lon,row.lat];
    if(row.type==="way")return nodes.get(row.nodes?.[0]);
    if(row.type==="relation")for(const member of row.members||[]){
        const p=member.type==="node"?nodes.get(member.ref):member.type==="way"?nodes.get(ways.get(member.ref)?.nodes?.[0]):null;
        if(p)return p;
    }
    return null;
}
export async function makeRegionTiles(snapshot){
    if(snapshot.state!=="available")return {manifest:{schema:REGION_TILE_SCHEMA,state:"unavailable"},files:new Map()};
    const {osm,...metadata}=snapshot;
    const key=Array.isArray(osm.features)?"features":"elements",records=osm[key];
    check(Array.isArray(records)&&records.length>0&&records.length<=300000,"Invalid regional records");
    const rawKeys=Object.keys(osm),rawHeader=Object.fromEntries(Object.entries(osm).filter(([k])=>k!==key));
    const nodes=new Map(),ways=new Map();
    if(key==="elements")for(const row of records){
        if(row.type==="node")nodes.set(row.id,[row.lon,row.lat]);
        if(row.type==="way")ways.set(row.id,row);
    }
    const project=projection().toWorld,groups=new Map();
    for(const [i,row] of records.entries()){
        const p=recordLocation(row,nodes,ways);
        const local=p&&p.length===2&&p.every(Number.isFinite)?project(p):null;
        const cell=local&&local.every(v=>Math.abs(v)<100000)?local.map(v=>Math.floor(v/600)).join(":"):"misc";
        if(!groups.has(cell))groups.set(cell,[]);
        groups.get(cell).push([i,row]);
    }
    const files=new Map(),tiles=[];
    async function emit(cell,rows){
        const data=JSON.stringify(rows),size=bytes(data).length;
        if(size>MAX_TILE_BYTES){
            check(rows.length>1,"Single regional record exceeds shard budget");
            const mid=Math.floor(rows.length/2);
            await emit(cell,rows.slice(0,mid));await emit(cell,rows.slice(mid));return;
        }
        const sha256=await hashText(data);
        check(!files.has(sha256+".json"),"Duplicate shard");
        files.set(sha256+".json",data);tiles.push({cell,count:rows.length,bytes:size,sha256});
    }
    for(const [cell,rows] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
        for(let i=0;i<rows.length;i+=1500)await emit(cell,rows.slice(i,i+1500));
    }
    const manifest={schema:REGION_TILE_SCHEMA,state:"available",metadata,rawKeys,rawHeader,recordKey:key,recordCount:records.length,tiles};
    validateTileManifest(manifest);return {manifest,files};
}
export function validateTileManifest(m){
    check(m?.schema===REGION_TILE_SCHEMA,"Invalid regional tile schema");
    if(m.state==="unavailable"){check(exact(m,"schema state"),"Invalid unavailable tiles");return m;}
    check(exact(m,"schema state metadata rawKeys rawHeader recordKey recordCount tiles")&&m.state==="available","Invalid tile manifest");
    check(exact(m.metadata,"bbox boundary_revision licence prepared_at reused schema sha256 source state")&&isHash(m.metadata.sha256)&&m.metadata.state==="available","Invalid source metadata");
    check(["features","elements"].includes(m.recordKey)&&Array.isArray(m.rawKeys)&&m.rawKeys.length<=32&&
        m.rawKeys.every(k=>typeof k==="string"&&/^[a-zA-Z0-9_:-]{1,60}$/.test(k)&&!["__proto__","constructor","prototype"].includes(k))&&new Set(m.rawKeys).size===m.rawKeys.length&&m.rawKeys.includes(m.recordKey),"Invalid raw keys");
    check(exact(m.rawHeader,m.rawKeys.filter(k=>k!==m.recordKey).join(" ")),"Invalid raw header");
    check(Number.isInteger(m.recordCount)&&m.recordCount>0&&m.recordCount<=300000&&Array.isArray(m.tiles)&&m.tiles.length>0&&m.tiles.length<=MAX_TILE_COUNT,"Invalid shard count");
    let total=0,count=0;const hashes=new Set();
    for(const tile of m.tiles){
        check(exact(tile,"cell count bytes sha256")&&typeof tile.cell==="string"&&/^(misc|-?\d{1,4}:-?\d{1,4})$/.test(tile.cell)&&
            Number.isInteger(tile.count)&&tile.count>=1&&tile.count<=1500&&Number.isInteger(tile.bytes)&&tile.bytes>0&&tile.bytes<=MAX_TILE_BYTES&&isHash(tile.sha256)&&!hashes.has(tile.sha256),"Invalid shard metadata");
        hashes.add(tile.sha256);total+=tile.bytes;count+=tile.count;
    }
    check(total<=MAX_REGION_BYTES&&count===m.recordCount,"Regional tile budget/count mismatch");
    return m;
}
export async function decodeRegionShard(tile,data){
    check(typeof data==="string"&&bytes(data).length===tile.bytes&&await hashText(data)===tile.sha256,"Regional shard checksum mismatch");
    const rows=JSON.parse(data);
    check(Array.isArray(rows)&&rows.length===tile.count,"Regional shard count mismatch");
    return rows;
}
export async function assembleRegionTiles(m,readShard,{concurrency=4,centre=[72.8246,19.1431]}={}){
    validateTileManifest(m);
    if(m.state==="unavailable")return null;
    check(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=8,"Invalid shard concurrency");
    const [x,z]=projection().toWorld(centre).map(v=>Math.floor(v/600));
    const priority=t=>{if(t.cell==="misc")return Infinity;const [a,b]=t.cell.split(":").map(Number);return Math.hypot(a-x,b-z);};
    const queue=m.tiles.slice().sort((a,b)=>priority(a)-priority(b)||a.sha256.localeCompare(b.sha256));
    const records=new Array(m.recordCount),seen=new Uint8Array(m.recordCount);let cursor=0,failed=false;
    async function worker(){
        while(!failed&&cursor<queue.length){
            const tile=queue[cursor++];
            const rows=await decodeRegionShard(tile,await readShard(tile));
            for(const row of rows){
                check(Array.isArray(row)&&row.length===2&&Number.isInteger(row[0])&&row[0]>=0&&row[0]<records.length&&!seen[row[0]]&&row[1]&&typeof row[1]==="object","Invalid or duplicate source index");
                seen[row[0]]=1;records[row[0]]=row[1];
            }
        }
    }
    await Promise.all(Array.from({length:Math.min(concurrency,queue.length)},()=>worker().catch(error=>{failed=true;throw error;})));
    check(seen.every(Boolean),"Incomplete regional catalogue");
    const osm=Object.fromEntries(m.rawKeys.map(k=>[k,k===m.recordKey?records:m.rawHeader[k]]));
    check(await hashText(JSON.stringify(osm))===m.metadata.sha256,"Reconstructed source checksum mismatch");
    return {...m.metadata,osm};
}
