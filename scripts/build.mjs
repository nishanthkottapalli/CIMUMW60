/** Publish an explicitly read-only public map, not the private application. */
import fs from "node:fs/promises";
import path from "node:path";
import { buildEvaluation } from "./build-evaluation.mjs";
import {applyBrand} from "./brand.mjs";
import { buildGeography } from "./build-geography.mjs";
import { SCENE_MODULES } from "./scene-files.mjs";
import { validateSceneAssets, MAX_ASSET_BYTES } from "../src/scene/assets.mjs";
import { validatePublication } from "../src/publication.mjs";
import { publishedBoundary } from "../src/public-geography.mjs";
import {validateRegionalSnapshot,unavailableRegion} from "../src/mumbai-context.mjs";
import {makeRegionTiles} from "../src/spatial/region-tiles.mjs";

const publicBuild = true;
const output = publicBuild ? "_site" : ".";
const vendor = path.join(output, "vendor");

async function copy(source, destination) {
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(source, destination);
}

if (publicBuild) {
    await fs.rm(output, { recursive: true, force: true });
    await fs.mkdir(output);
    const revision = process.env.GITHUB_SHA || "local";
    if (!/^(local|[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) throw Error("Invalid release revision");
    const configured = process.env.CIMUMW60_GOOGLE_WEBAPP_URL || "";
    let webapp = "";
    if (configured) {
        const url = new URL(configured);
        if (url.protocol !== "https:" || url.hostname !== "script.google.com" ||
            url.port || url.username || url.password || url.search || url.hash ||
            !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname)) {
            throw Error("Use a deployed Google Apps Script /exec URL");
        }
        webapp = url.href;
    }
    let html = (await fs.readFile("public/index.html", "utf8")).replace(
        'name="cimumw60-revision" content="local"',
        'name="cimumw60-revision" content="' + revision + '"'
    );
    html=applyBrand(html,"#map-view");
    await fs.writeFile(path.join(output, "index.html"), html);
    await copy("public/service-worker.js", path.join(output, "service-worker.js"));
    for (const file of [
        ...SCENE_MODULES,
        "styles/public.css", "styles/map-controls.css", "styles/brand.css", "src/public-app.mjs",
        "src/maps.mjs", "src/ward-display.mjs", "src/report-picker.mjs", "src/leaflet-map.mjs", "src/three-map.mjs",
        "src/map-camera.mjs", "src/map-style.mjs", "src/map-navigation.mjs",
        "src/geography.mjs", "src/geographic-release.mjs", "src/public-geography.mjs", "src/mumbai-context.mjs", "src/taxonomy.mjs", "src/category-guide.mjs",
        "src/validation.mjs", "src/publication.mjs", "src/public-board.mjs", "manifest.webmanifest", "assets/icon.svg", "assets/category-icons.svg"
    ]) {
        await copy(file, path.join(output, file));
    }
    await fs.writeFile(path.join(output, "src/intake-config.mjs"), "export const GOOGLE_WEBAPP_URL = " + JSON.stringify(webapp) + ";\n");
    await fs.writeFile(path.join(output, ".nojekyll"), "");
    await fs.mkdir(path.join(output, "data"));

    // Accept only the explicitly reviewed, sanitised publication file.
    const sourcePublication = "publication/current.json";
    const info = await fs.lstat(sourcePublication);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 1024 * 1024) throw Error("Unsafe publication file");
    const publication = validatePublication(JSON.parse(await fs.readFile(sourcePublication,"utf8")));
    await fs.writeFile(path.join(output,"data/publication.json"),JSON.stringify(publication,null,2)+"\n");
    await buildEvaluation(output);
    await buildGeography(output);
    const sceneFile="scene-assets/current.json";
    const sceneStat=await fs.lstat(sceneFile);
    if(!sceneStat.isFile()||sceneStat.isSymbolicLink()||sceneStat.size>MAX_ASSET_BYTES)throw Error("Invalid scene asset release file");
    const sceneAssets=JSON.parse(await fs.readFile(sceneFile,"utf8"));
    await validateSceneAssets(sceneAssets);
    await fs.writeFile(path.join(output,"data/scene-assets.json"),JSON.stringify(sceneAssets));
    let regional=unavailableRegion();
    try{regional=JSON.parse(await fs.readFile("build/mumbai-context.json","utf8"));await validateRegionalSnapshot(regional);}catch(error){if(error.code!=="ENOENT")throw error;}
    await fs.writeFile(path.join(output,"data/mumbai-context.json"),JSON.stringify(regional));
    const shards=await makeRegionTiles(regional),directory=path.join(output,"data/region-tiles");
    await fs.mkdir(directory,{recursive:true});
    await fs.writeFile(path.join(directory,"manifest.json"),JSON.stringify(shards.manifest));
    for(const [name,data] of shards.files)await fs.writeFile(path.join(directory,name),data);
    console.log("Regional transport shards: "+shards.files.size);

    // Verification is not a redistribution licence. Keep the source fixture
    // outside Pages unless the operator has documented applicable permission.
    if(process.env.CIMUMW60_BOUNDARY_REDISTRIBUTION_CONFIRMED==="1"){
        const boundary=publishedBoundary(JSON.parse(await fs.readFile("build/verified-ward60.json","utf8")));
        await fs.writeFile(path.join(output,"data/ward60-boundary.json"),JSON.stringify(boundary));
    }else console.log("Boundary redistribution not confirmed; use pinned publisher at runtime.");

    // Only the two named public ODbL geography files may enter Pages.
    try {
        const source = "build/public-geography";
        await fs.access(path.join(source, "manifest.json"));
        for (const name of ["osm.json", "manifest.json"]) {
            const input = path.join(source, name);
            const info = await fs.lstat(input);
            if (!info.isFile() || info.isSymbolicLink()) throw Error("Invalid public geography file");
            await copy(input, path.join(output, "data/public-geography", name));
        }
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
}

await fs.mkdir(path.join(vendor, "leaflet"), { recursive: true });
await fs.mkdir(path.join(vendor, "three"), { recursive: true });
await copy("node_modules/leaflet/dist/leaflet-src.esm.js", path.join(vendor, "leaflet/leaflet.esm.js"));
await copy("node_modules/leaflet/dist/leaflet.css", path.join(vendor, "leaflet/leaflet.css"));
await copy("node_modules/leaflet/LICENSE", path.join(vendor, "leaflet/LICENSE"));
await fs.cp("node_modules/leaflet/dist/images", path.join(vendor, "leaflet/images"), { recursive: true });

for (const file of ["three.module.js", "three.core.js"]) {
    await copy(path.join("node_modules/three/build", file), path.join(vendor, "three", file));
}
await copy("node_modules/three/LICENSE", path.join(vendor, "three/LICENSE"));
await copy("node_modules/polygon-clipping/dist/polygon-clipping.umd.min.js",path.join(vendor,"polygon-clipping/polygon-clipping.umd.min.js"));
const clipLicense=(await fs.readdir("node_modules/polygon-clipping")).find(name=>/^license(?:\.|$)/i.test(name));
if(!clipLicense)throw Error("Missing polygon-clipping licence");
await copy(path.join("node_modules/polygon-clipping",clipLicense),path.join(vendor,"polygon-clipping/LICENSE"));

console.log(publicBuild
    ? "Public Ward 60 map, evaluation report form and reviewed publication built"
    : "Local runtime libraries installed");
