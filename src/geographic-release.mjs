/** Public geographic asset allowlist, independent of private civic evidence. */
import {buffered} from "./geography.mjs";
export const SCHEMA="cimumw60.geography-release.v1";
export const BOUNDARY_REVISION="e7867df1451d09351d4f2d870fe1603e17ca41d4";
export const FILES=Object.freeze({road:"roads.geojson",footpath:"footpaths.geojson",building:"buildings.geojson",poi:"landmarks.geojson",tree:"trees.geojson",landuse:"vegetation.geojson",infrastructure:"infrastructure.geojson",water:"water.geojson"});
const TYPES={road:["LineString","MultiLineString","Polygon","MultiPolygon"],footpath:["LineString","MultiLineString","Polygon","MultiPolygon"],building:["Polygon","MultiPolygon"],poi:["Point"],tree:["Point","LineString","MultiLineString"],landuse:["Polygon","MultiPolygon"],infrastructure:["Point"],water:["LineString","MultiLineString","Polygon","MultiPolygon"]};
const LICENSES=new Set(["ODbL-1.0","CC0-1.0","CC-BY-4.0","CC-BY-SA-4.0","PDDL-1.0","GODL-1.0"]);
const ROAD_TEXT=new Set(["area:highway","oneway","junction","bridge","tunnel","covered","construction","access","vehicle","motor_vehicle","motorcar","service","footway","sidewalk","ref"]);
const ROAD_NUM=new Set(["width:carriageway"]);
const TREE_TEXT=new Set(["genus","species:en","leaf_type","leaf_cycle"]);
const TEXT=new Set(["name","species","condition","highway","kind","natural","landuse","leisure","surface","building","wetland",...ROAD_TEXT,...TREE_TEXT,
    "building:part","building:material","building:colour","roof:shape","roof:orientation","roof:material","roof:colour"]);
const NUM=new Set(["height","diameter_crown","circumference","width","lanes","building:levels",...ROAD_NUM,
    "min_height","building:min_level","roof:height","roof:levels","roof:direction"]);
const ensure=(v)=>{if(!v)throw Error("Invalid reviewed geographic release");};
const exact=(v,keys)=>ensure(v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(" ")===keys.split(" ").sort().join(" "));
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const number=(v,a,b)=>typeof v==="number"&&Number.isFinite(v)&&v>=a&&v<=b;
const safeText=v=>typeof v==="string"&&v.trim().length>0&&v.length<=100&&!/[\u0000-\u001f]|https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+91[\s-]*)?[6-9]\d{9}/i.test(v);
function geometry(g,layer){
    exact(g,"type coordinates");ensure(TYPES[layer]?.includes(g.type));
    let count=0;
    const point=p=>{ensure(Array.isArray(p)&&p.length===2&&number(p[0],72.80,72.85)&&number(p[1],19.11,19.17));ensure(++count<=10000);};
    const line=(l,closed=false)=>{ensure(Array.isArray(l)&&l.length>=(closed?4:2));l.forEach(point);if(closed)ensure(l[0][0]===l.at(-1)[0]&&l[0][1]===l.at(-1)[1]);};
    const many=(a,fn)=>{ensure(Array.isArray(a)&&a.length>0);a.forEach(fn);};
    if(g.type==="Point")point(g.coordinates);
    else if(g.type==="LineString")line(g.coordinates);
    else if(g.type==="MultiLineString")many(g.coordinates,l=>line(l));
    else if(g.type==="Polygon")many(g.coordinates,l=>line(l,true));
    else many(g.coordinates,p=>many(p,l=>line(l,true)));
}
function sourceRecord(source){
    exact(source,"id kind licence observed_on accuracy_m attribution reference");
    ensure(safeText(source.attribution)&&safeText(source.reference));
    ensure(typeof source.id==="string"&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(source.id)&&["official","osm","survey"].includes(source.kind)&&LICENSES.has(source.licence)&&date(source.observed_on)&&(source.accuracy_m===null||number(source.accuracy_m,0,1000)));
}
export function validateRelease(value){
    exact(value,"schema state ward boundary_revision revision generated_at assets retirements");
    ensure(value.schema===SCHEMA&&value.ward==="60"&&value.boundary_revision===BOUNDARY_REVISION&&["not_published","published"].includes(value.state)&&Number.isSafeInteger(value.revision)&&value.revision>=0&&Array.isArray(value.assets)&&Array.isArray(value.retirements)&&value.assets.length+value.retirements.length<=3000);
    ensure(value.state==="not_published"?value.revision===0&&value.generated_at===""&&!value.assets.length&&!value.retirements.length:typeof value.generated_at==="string"&&Number.isFinite(Date.parse(value.generated_at)));
    const ids=new Set(),refs=new Set();
    for(const a of value.assets){
        exact(a,"id layer scope geometry attributes source verification");
        ensure(typeof a.id==="string"&&/^W60-[A-Z0-9-]{1,45}$/.test(a.id)&&!ids.has(a.id)&&Object.hasOwn(FILES,a.layer)&&["ward","context"].includes(a.scope)&&a.verification==="human-reviewed");
        ids.add(a.id);
        if(a.scope==="context")ensure(["road","footpath","poi","tree","landuse","water"].includes(a.layer));
        geometry(a.geometry,a.layer);
        sourceRecord(a.source);
        ensure(a.attributes&&typeof a.attributes==="object"&&!Array.isArray(a.attributes));
        const architecture=new Set(["building:part","building:material","building:colour","roof:shape","roof:orientation","roof:material","roof:colour","min_height","building:min_level","roof:height","roof:levels","roof:direction"]);
        for(const [k,v] of Object.entries(a.attributes)){
            if(architecture.has(k))ensure(a.layer==="building");
            if(ROAD_TEXT.has(k)||ROAD_NUM.has(k))ensure(["road","footpath"].includes(a.layer));
            if(ROAD_NUM.has(k))ensure(number(v,.1,60));
            if(TREE_TEXT.has(k))ensure(a.layer==="tree");
            if(k==="wetland")ensure(a.layer==="landuse");
            if(TEXT.has(k))ensure(safeText(v));
            else if(NUM.has(k))ensure(number(v,0,k==="roof:direction"?360:k==="roof:height"?150:k==="building:min_level"||k==="roof:levels"?100:600));
            else if(k==="osm_ref"){ensure(typeof v==="string"&&/^(node|way|relation)\/[1-9][0-9]{0,17}$/.test(v)&&!refs.has(v));refs.add(v);}
            else ensure(false);
        }
    }
    for(const a of value.retirements){
        exact(a,"id layer osm_ref source verification");ensure(typeof a.id==="string"&&/^W60-[A-Z0-9-]{1,45}$/.test(a.id)&&!ids.has(a.id)&&Object.hasOwn(FILES,a.layer)&&a.verification==="human-reviewed");ids.add(a.id);
        sourceRecord(a.source);ensure(["official","survey"].includes(a.source.kind));
        if(a.osm_ref!==null){ensure(typeof a.osm_ref==="string"&&/^(node|way|relation)\/[1-9][0-9]{0,17}$/.test(a.osm_ref)&&!refs.has(a.osm_ref));refs.add(a.osm_ref);}
    }
    return value;
}
export function toLayerFiles(value){
    validateRelease(value);
    return Object.fromEntries(Object.entries(FILES).map(([layer,file])=>[file,{type:"FeatureCollection",features:value.assets.filter(a=>a.layer===layer).map(({geometry,...properties})=>({type:"Feature",geometry,properties}))}]));
}
export async function readRelease(fetcher=fetch,base=new URL("../data/geography/ward60/",import.meta.url)){
    const read=async file=>{const response=await fetcher(new URL(file,base),{credentials:"omit",cache:"no-cache",referrerPolicy:"no-referrer"});ensure(response.ok);const bytes=new Uint8Array(await response.arrayBuffer());ensure(bytes.length<=8*1024*1024);return bytes;};
    const parse=b=>JSON.parse(new TextDecoder().decode(b));
    const m=parse(await read("manifest.json"));exact(m,"schema state ward boundary_revision revision generated_at retirements layers");
    exact(m.layers,Object.values(FILES).join(" "));
    const arrays=await Promise.all(Object.values(FILES).map(async file=>{
        const meta=m.layers[file];exact(meta,"sha256 count");ensure(typeof meta.sha256==="string"&&/^[a-f0-9]{64}$/.test(meta.sha256)&&Number.isSafeInteger(meta.count)&&meta.count>=0&&meta.count<=3000);
        const bytes=await read(file);const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
        ensure(digest===meta.sha256);
        const fc=parse(bytes);exact(fc,"type features");ensure(fc.type==="FeatureCollection"&&Array.isArray(fc.features)&&fc.features.length===meta.count);
        return fc.features.map(f=>{exact(f,"type geometry properties");ensure(f.type==="Feature"&&f.properties&&typeof f.properties==="object"&&!Object.hasOwn(f.properties,"geometry")&&FILES[f.properties.layer]===file);return {...f.properties,geometry:f.geometry};});
    }));
    const {layers,...header}=m;return validateRelease({...header,assets:arrays.flat()});
}
export function mergeApprovedGeography(world,release){
    if(!world?.ward||!release||release.state!=="published")return world;
    validateRelease(release);
    // Only an explicit stable source ID replaces the OSM object. No proximity
    // heuristic silently merges distinct assets. Scope is retained for clipping.
    const refs=new Set([...release.assets.map(a=>a.attributes.osm_ref),...release.retirements.map(a=>a.osm_ref)].filter(Boolean));
    const existing=world.vectors.features.filter(f=>!refs.has(f.id));
    const features=release.assets.map(a=>({type:"Feature",id:a.id,geometry:a.geometry,
        properties:{layer:a.layer,tags:Object.fromEntries(Object.entries(a.attributes).map(([k,v])=>[k,String(v)])),reviewed:true,reviewedScope:a.scope,source:a.source}}));
    return {...world,geographicRelease:release,boundaryOnly:existing.length+features.length===0,
        contextExtent:world.contextExtent|| (features.some(f=>f.properties.reviewedScope==="context")?buffered(world.ward,300):undefined),
        vectors:{...world.vectors,features:[...existing,...features]}};
}
