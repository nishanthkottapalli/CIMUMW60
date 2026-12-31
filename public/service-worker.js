/** The public shell has no reporting fixtures or private application data. */
const CACHE = "cimumw60-pages-v042-1";
const SHELL = [
    "./", "./index.html", "./styles/public.css", "./styles/map-controls.css",
    "./manifest.webmanifest", "./assets/icon.svg",
    "./src/public-app.mjs", "./src/maps.mjs", "./src/leaflet-map.mjs",
    "./src/three-map.mjs", "./src/map-camera.mjs", "./src/map-style.mjs",
    "./src/map-navigation.mjs", "./src/geography.mjs", "./src/public-geography.mjs",
    "./src/taxonomy.mjs", "./src/validation.mjs",
    "./data/publication.json",
    "./vendor/leaflet/leaflet.esm.js", "./vendor/leaflet/leaflet.css",
    "./vendor/three/three.module.js", "./vendor/three/three.core.js"
];
const allowed = new Set(SHELL.map(path => new URL(path, self.registration.scope).href));

self.addEventListener("install", event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => (key.startsWith("cimumw60-pages-") || /^cimumw60-v0[0-9]+-/.test(key)) && key !== CACHE)
        .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url);
    if (event.request.mode === "navigate" && url.origin === location.origin &&
        url.href.startsWith(self.registration.scope)) {
        event.respondWith(fetch(event.request).catch(() =>
            caches.match(new URL("index.html", self.registration.scope))));
        return;
    }
    if (!allowed.has(event.request.url)) return;
    event.respondWith(fetch(event.request).then(response => {
        if (response.ok && response.type === "basic") {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy)));
        }
        return response;
    }).catch(() => caches.match(event.request).then(response => response || Response.error())));
});
