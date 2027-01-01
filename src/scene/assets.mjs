/** Optional, reviewed raster release. No remote imagery is fetched by clients. */
import { SOURCE_REVISION } from "../public-geography.mjs";

export const SCENE_ASSET_SCHEMA = "cimumw60.scene-assets.v1";
export const MAX_ASSET_BYTES = 2 * 1024 * 1024;
const LICENSES = new Set(["Copernicus-Sentinel", "Copernicus-DEM", "CC0-1.0", "CC-BY-4.0",
    "USGS-Public-Domain", "licensed-redistribution"]);
const fail = (condition, message) => { if (!condition) throw Error(message); };
const exact = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join(" ") === keys.split(" ").sort().join(" ");
const finite = value => typeof value === "number" && Number.isFinite(value);
const text = value => typeof value === "string" && value.trim().length > 0 &&
    value.length <= 600 && !/[\u0000-\u001f]/.test(value);
const digest = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

export function emptySceneAssets() {
    return {schema:SCENE_ASSET_SCHEMA,ward:"60",boundary_revision:SOURCE_REVISION,
        status:"unavailable",terrain:null,imagery:null,review:null};
}

export function validBounds(bbox) {
    return Array.isArray(bbox) && bbox.length === 4 && bbox.every(finite) &&
        bbox[0] > 72.78 && bbox[2] < 72.88 && bbox[1] > 19.09 && bbox[3] < 19.19 &&
        bbox[0] < bbox[2] && bbox[1] < bbox[3];
}

export async function decodeRaster(raster, kind) {
    fail(exact(raster,"kind bbox width height encoding data sha256 source"),"Invalid scene raster fields");
    const elevation = kind === "terrain";
    fail(raster.kind === kind && validBounds(raster.bbox),"Invalid scene raster bounds");
    const limit = elevation ? 257 : 512;
    fail([raster.width,raster.height].every(n=>Number.isInteger(n)&&n>=2&&n<=limit),"Raster dimensions exceed budget");
    fail(raster.encoding === (elevation ? "f32le-node-grid" : "rgb8-pixel-grid"),"Invalid raster encoding");
    const source = raster.source;
    fail(exact(source,"provider product licence attribution acquired resolution_m processing surface vertical_datum"),"Invalid raster provenance");
    fail([source.provider,source.product,source.attribution,source.processing].every(text) &&
        LICENSES.has(source.licence) && typeof source.acquired === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(source.acquired) && Number.isFinite(Date.parse(source.acquired)) &&
        finite(source.resolution_m) && source.resolution_m >= .05 && source.resolution_m <= 1000,"Invalid raster source");
    fail(elevation ? ["DTM","derived-DTM"].includes(source.surface) && text(source.vertical_datum) :
        source.surface === "orthorectified-RGB" && source.vertical_datum === null,"DSM is not bare-earth terrain");
    fail(digest(raster.sha256)&&typeof raster.data === "string"&&raster.data.length<=MAX_ASSET_BYTES &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(raster.data),"Invalid raster payload");
    const bytes = Uint8Array.from(atob(raster.data), c=>c.charCodeAt(0));
    fail(bytes.length === raster.width*raster.height*(elevation?4:3),"Invalid raster byte count");
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    fail(hash === raster.sha256,"Raster checksum mismatch");
    if (!elevation) return {...raster,bytes};
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const heights = new Float32Array(raster.width*raster.height);
    for (let i=0;i<heights.length;i++) {
        const value=view.getFloat32(i*4,true);
        fail(finite(value)&&value>=-100&&value<=1000,"Invalid terrain sample");
        heights[i]=value;
    }
    return {...raster,heights};
}

export async function validateSceneAssets(value) {
    fail(exact(value,"schema ward boundary_revision status terrain imagery review") &&
        value.schema===SCENE_ASSET_SCHEMA && value.ward==="60" && value.boundary_revision===SOURCE_REVISION,"Unexpected scene asset release");
    if (value.status==="unavailable") {
        fail(value.terrain===null&&value.imagery===null&&value.review===null,"Invalid unavailable scene");
        return {terrain:null,imagery:null};
    }
    fail(value.status==="approved"&&(value.terrain||value.imagery),"Unreviewed scene assets");
    fail(exact(value.review,"approval_count candidate_sha256 approved_at") &&
        Number.isInteger(value.review.approval_count)&&value.review.approval_count>=2 &&
        digest(value.review.candidate_sha256)&&typeof value.review.approved_at==="string"&&Number.isFinite(Date.parse(value.review.approved_at)),"Two independent approvals required");
    return {
        terrain:value.terrain ? await decodeRaster(value.terrain,"terrain") : null,
        imagery:value.imagery ? await decodeRaster(value.imagery,"imagery") : null
    };
}

export async function loadSceneAssets() {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),10000);
    try {
        const response=await fetch(new URL("../../data/scene-assets.json",import.meta.url),{cache:"no-cache",credentials:"same-origin",signal:controller.signal});
        if(!response.ok)throw Error("Scene assets unavailable");
        const reader=response.body.getReader();const chunks=[];let size=0;
        try {
            while(true) {
                const {done,value}=await reader.read();
                if(done)break;
                size+=value.byteLength;
                fail(size<=MAX_ASSET_BYTES,"Scene asset release exceeds budget");
                chunks.push(value);
            }
        } finally { await reader.cancel().catch(()=>{}); }
        return await validateSceneAssets(JSON.parse(await new Blob(chunks).text()));
    } catch(error) {
        console.warn("Scene assets: "+error.message+"; using procedural materials and flat ground.");
        return {terrain:null,imagery:null};
    } finally { clearTimeout(timer); }
}
