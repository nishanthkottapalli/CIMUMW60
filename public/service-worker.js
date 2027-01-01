/** Versioned public shell only; do not read or delete private workspace files. */
const CACHE = "cimumw60-pages-v070-rc7-1";
const SHELL = [
    "./src/scene/assets.mjs",
    "./src/spatial/visible-area.mjs",
    "./src/spatial/spatial-index.mjs",
    "./src/spatial/view-statistics.mjs",
    "./src/spatial/overview.mjs",
    "./src/spatial/view-panel.mjs",
    "./src/scene/lighting.mjs",
    "./src/scene/depth-policy.mjs",
    "./src/scene/quality.mjs",
    "./src/scene/mesh-stream.mjs",
    "./src/spatial/mesh-tiles.mjs",
    "./src/spatial/region-tiles.mjs",
    "./src/spatial/region-transport.mjs",
    "./src/scene/diagnostics.mjs",
    "./src/geometry/surface-stack.mjs",
    "./src/scene/boundary.mjs",
    "./src/geometry/elevation.mjs",
    "./src/geometry/shapes.mjs",
    "./src/geometry/roads.mjs",
    "./src/geometry/road-spec.mjs",
    "./src/geometry/road-corridor.mjs",
    "./src/geometry/buildings.mjs",
    "./src/geometry/building-exposure.mjs",
    "./src/geometry/building-spec.mjs",
    "./src/geometry/building-roofs.mjs",
    "./src/geometry/building-parts.mjs",
    "./src/materials/building-palette.mjs",
    "./src/materials/surface-classes.mjs",
    "./src/materials/surface-textures.mjs",
    "./src/geometry/terrain.mjs",
    "./src/geometry/vegetation.mjs",
    "./src/geometry/botanical-mesh.mjs",
    "./src/geometry/tree-taxonomy.mjs",
    "./src/geometry/batcher.mjs",
    "./src/materials/ward-mask.mjs",
    "./src/materials/library.mjs",
    "./data/scene-assets.json",
    "./", "./index.html", "./report.html", "./styles/public.css", "./styles/map-controls.css", "./styles/brand.css",
    "./manifest.webmanifest", "./assets/icon.svg", "./assets/category-icons.svg",
    "./src/public-app.mjs", "./src/intake-config.mjs", "./src/maps.mjs", "./src/report-picker.mjs", "./src/leaflet-map.mjs",
    "./src/three-map.mjs", "./src/ward-display.mjs", "./src/map-camera.mjs", "./src/map-style.mjs",
    "./src/map-navigation.mjs", "./src/geography.mjs", "./src/geographic-release.mjs", "./src/public-geography.mjs", "./src/mumbai-context.mjs",
    "./src/taxonomy.mjs", "./src/category-guide.mjs", "./src/validation.mjs", "./src/publication.mjs", "./src/public-board.mjs",
    "./data/publication.json",
    ...["manifest.json","roads.geojson","footpaths.geojson","buildings.geojson","landmarks.geojson","trees.geojson","vegetation.geojson","infrastructure.geojson","water.geojson"].map(name=>"./data/geography/ward60/"+name),
    "./vendor/leaflet/leaflet.esm.js", "./vendor/leaflet/leaflet.css",
    "./vendor/three/three.module.js", "./vendor/three/three.core.js",
    "./vendor/polygon-clipping/polygon-clipping.umd.min.js"
];
const allowed = new Set(SHELL.map(path => new URL(path, self.registration.scope).href));

self.addEventListener("install", event => {
    const requests = SHELL.map(path => new Request(new URL(path, self.registration.scope), { cache: "reload" }));
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => (key.startsWith("cimumw60-pages-") || /^cimumw60-v0[0-9]+-/.test(key)) && key !== CACHE)
        .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

async function offlineResponse(key) {
    const cache = await caches.open(CACHE);
    return await cache.match(key) || Response.error();
}

self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url);
    if (event.request.mode === "navigate" && url.origin === location.origin &&
        url.href.startsWith(self.registration.scope)) {
        event.respondWith(fetch(event.request, { cache: "no-cache" }).catch(() =>
            offlineResponse(new URL(url.pathname.endsWith("/report.html") ? "report.html" : "index.html", self.registration.scope))));
        return;
    }
    if (!allowed.has(event.request.url)) return;

    // Network first for an online release; offline fallback must come from
    // this exact shell cache rather than another version or workspace.
    event.respondWith(fetch(event.request).catch(() => offlineResponse(event.request)));
});
