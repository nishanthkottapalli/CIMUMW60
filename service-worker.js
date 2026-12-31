const CACHE = "cimumw60-v041-2";
const FILES = ["./", "./index.html", "./styles/main.css", "./manifest.webmanifest", "./assets/icon.svg", "./src/app.mjs", "./src/domain.mjs", "./src/taxonomy.mjs", "./src/validation.mjs", "./src/lifecycle.mjs", "./src/review-model.mjs", "./src/review-controller.mjs", "./src/analytics.mjs", "./src/files.mjs", "./src/geography.mjs", "./src/public-geography.mjs", "./src/maps.mjs", "./src/privacy.mjs", "./src/fixtures.mjs", "./src/synthetic-evidence.mjs", "./src/site-mode.mjs", "./vendor/leaflet/leaflet.esm.js", "./vendor/leaflet/leaflet.css", "./vendor/three/three.module.js", "./vendor/three/three.core.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("cimumw60-v040-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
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
