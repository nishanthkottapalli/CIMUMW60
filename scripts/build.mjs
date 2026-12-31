/** Publish an explicitly read-only public map, not the private application. */
import fs from "node:fs/promises";
import path from "node:path";

const publicBuild = process.argv.includes("--pages");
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
    const configured = process.env.CIMUMW60_INTAKE_URL || "";
    let intakeURL = "";
    let intakeOrigin = "";
    if (configured) {
        const url = new URL(configured);
        const testLocal = process.env.CIMUMW60_INTAKE_TEST === "1" &&
            url.protocol === "http:" && url.hostname === "127.0.0.1";
        if ((!testLocal && url.protocol !== "https:") ||
            url.username || url.password || url.search || url.hash ||
            !/^[a-zA-Z0-9.:-]+$/.test(url.host)) {
            throw Error("Provide a trusted HTTPS intake base URL");
        }
        intakeURL = url.href.replace(/\/?$/, "/");
        intakeOrigin = url.origin;
    }
    let html = (await fs.readFile("public/index.html", "utf8")).replace(
        'name="cimumw60-revision" content="local"',
        'name="cimumw60-revision" content="' + revision + '"'
    );
    if (intakeOrigin) html = html.replace("connect-src 'self' ", "connect-src 'self' " + intakeOrigin + " ");
    await fs.writeFile(path.join(output, "index.html"), html);
    await copy("public/service-worker.js", path.join(output, "service-worker.js"));
    for (const file of [
        "styles/public.css", "styles/map-controls.css", "src/public-app.mjs",
        "src/maps.mjs", "src/leaflet-map.mjs", "src/three-map.mjs",
        "src/map-camera.mjs", "src/map-style.mjs", "src/map-navigation.mjs",
        "src/geography.mjs", "src/public-geography.mjs", "src/taxonomy.mjs", "src/public-report.mjs", "src/image-editor.mjs",
        "src/validation.mjs", "manifest.webmanifest", "assets/icon.svg"
    ]) {
        await copy(file, path.join(output, file));
    }
    await fs.writeFile(path.join(output, "src/intake-config.mjs"), "export const INTAKE_URL = " + JSON.stringify(intakeURL) + ";\n");
    await fs.writeFile(path.join(output, ".nojekyll"), "");
    await fs.mkdir(path.join(output, "data"));

    // There are no consented, reviewed public civic records in this release.
    // Synthetic fixtures, private workspace controllers and sample case files
    // must never be published as real civic information.
    await fs.writeFile(path.join(output, "data/publication.json"), JSON.stringify({
        schema: "cimumw60.publication.v1",
        state: "not_published",
        observations: [],
        note: "No field observations have been approved for publication."
    }, null, 2) + "\n");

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

console.log(publicBuild
    ? "Public Ward 60 map built; no civic observations or synthetic records published"
    : "Local runtime libraries installed");
