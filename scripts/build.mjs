import fs from "node:fs/promises";
import path from "node:path";
import {
    fixtures
} from "../src/fixtures.mjs";
import {
    replay,
    csv,
    geojson,
    analytics
} from "../src/domain.mjs";
const pub = process.argv.includes("--pages");
const root = pub ? "_site": "vendor";
if (pub) {
    await fs.rm(root, {
        recursive: true,
        force: true
    });
    await fs.mkdir(root);
    for (const f of ["index.html", "styles/main.css", "src/app.mjs", "src/domain.mjs", "src/taxonomy.mjs", "src/validation.mjs", "src/lifecycle.mjs", "src/review-model.mjs", "src/review-controller.mjs", "src/analytics.mjs", "src/files.mjs", "src/geography.mjs", "src/public-geography.mjs", "src/maps.mjs", "src/privacy.mjs", "src/fixtures.mjs", "src/synthetic-evidence.mjs", "src/site-mode.mjs", "manifest.webmanifest", "service-worker.js", "assets/icon.svg"]) {
        const dst = path.join(root, f);
        await fs.mkdir(path.dirname(dst), {
            recursive: true
        });
        await fs.copyFile(f, dst);
    } await fs.writeFile(path.join(root, "src/site-mode.mjs"), "export const PUBLIC_SITE = true;\n");
    await fs.writeFile(path.join(root, ".nojekyll"), "");
}
const vendor = pub ? path.join(root, "vendor"): "vendor";
await fs.mkdir(path.join(vendor, "leaflet"), {
    recursive: true
});
await fs.mkdir(path.join(vendor, "three"), {
    recursive: true
});
for (const file of ["leaflet.css", "images"]) await fs.cp(path.join("node_modules/leaflet/dist", file), path.join(vendor, "leaflet", file), {
    recursive: true
});
await fs.copyFile("node_modules/leaflet/dist/leaflet-src.esm.js", path.join(vendor, "leaflet/leaflet.esm.js"));
await fs.copyFile("node_modules/leaflet/LICENSE", path.join(vendor, "leaflet/LICENSE"));
for (const f of ["three.module.js", "three.core.js"]) await fs.copyFile(path.join("node_modules/three/build", f), path.join(vendor, "three", f));
await fs.copyFile("node_modules/three/LICENSE", path.join(vendor, "three/LICENSE"));
if (pub) {
    const s = replay(fixtures(), "evaluation");
    await fs.mkdir("_site/data");
    for (const [f, v] of [["chronology.json", fixtures()], ["issues.json", s.records], ["issues.geojson", geojson(s.records)], ["analytics.json", analytics(s.records)]]) await fs.writeFile("_site/data/" + f, JSON.stringify(v, null, 2));
    await fs.writeFile("_site/data/issues.csv", csv(s.records));
    // Only the two named, separately generated public ODbL files may enter Pages.
    try {
        await fs.access("build/public-geography/manifest.json");
        const folder = path.join(root, "data/public-geography");
        await fs.mkdir(folder, { recursive: true });
        for (const name of ["osm.json", "manifest.json"]) {
            const source = path.join("build/public-geography", name);
            const info = await fs.lstat(source);
            if (!info.isFile() || info.isSymbolicLink()) throw Error("Invalid public geography file");
            await fs.copyFile(source, path.join(folder, name));
        }
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
    const all = await fs.readdir(root);
    if (all.some(x => ![".nojekyll", "index.html", "styles", "src", "manifest.webmanifest", "service-worker.js", "assets", "vendor", "data"].includes(x))) throw Error("Unexpected Pages artifact");
}
console.log(pub ? "Synthetic-only Pages build generated": "Local runtime libraries installed");
