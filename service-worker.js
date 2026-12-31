const CACHE = "cimumw60-v050-1";
const FILES = ["./", "./index.html", "./styles/main.css", "./styles/map-controls.css", "./manifest.webmanifest", "./assets/icon.svg", "./src/app.mjs", "./src/domain.mjs", "./src/taxonomy.mjs", "./src/validation.mjs", "./src/lifecycle.mjs", "./src/review-model.mjs", "./src/review-controller.mjs", "./src/analytics.mjs", "./src/files.mjs", "./src/geography.mjs", "./src/public-geography.mjs", "./src/maps.mjs", "./src/leaflet-map.mjs", "./src/three-map.mjs", "./src/map-camera.mjs", "./src/map-style.mjs", "./src/map-navigation.mjs", "./src/privacy.mjs", "./src/image-editor.mjs", "./src/admin-import.mjs", "./src/fixtures.mjs", "./src/synthetic-evidence.mjs", "./src/site-mode.mjs", "./vendor/leaflet/leaflet.esm.js", "./vendor/leaflet/leaflet.css", "./vendor/three/three.module.js", "./vendor/three/three.core.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => /^cimumw60-v0[0-9]+-/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const allowed = new Set(FILES.map(p => new URL(p, self.registration.scope).href));
self.addEventListener("fetch", e => {
    if (e.request.method !== "GET" || !allowed.has(e.request.url)) return;
    e.respondWith(fetch(e.request).then(r => {
        if (r.ok && r.type === "basic") {
            const copy = r.clone();
            e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
        } return r;
    }).catch (() => caches.match(e.request).then(r => r || Response.error())));
});
