import {
    parts,
    lines,
    points,
    height,
    width
} from "./geography.mjs";
const colours = {
    building: "#98aeb4",
    road: "#667682",
    footpath: "#b9ab8d",
    landuse: "#739c78",
    water: "#477caa",
    tree: "#44835a",
    barrier: "#9c8168",
    poi: "#dc9d50"
};
// Leaflet expects latitude first; the civic domain uses GeoJSON order.
const toLatLng = point => [point[1], point[0]];

export async function leafletMap(element, world, selectPoint, { onlineTiles = false } = {}) {
    const L = await import("../vendor/leaflet/leaflet.esm.js");
    const map = L.map(element, {
        // SVG is the conservative pilot renderer. Avoid canvas redraw work
        // surviving disposal during rapid map/workspace switching.
        preferCanvas: false,
        attributionControl: true,
        zoomAnimation: false,
        fadeAnimation: false,
        markerZoomAnimation: false,
        inertia: false,
        trackResize: false
    });
    map.setView([19.1431, 72.8246], 16, { animate: false });
    let disposed = false;

    const attribution = world?.synthetic
        ? "Synthetic geography"
        : world
            ? '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · approximate imported boundary'
            : "No imported boundary";
    map.attributionControl.addAttribution(attribution);
    if (world?.vectors.tileDerived) map.attributionControl.addAttribution("OpenFreeMap · © OpenMapTiles");

    // Online raster tiles are only available in the public map viewer.
    // Private field mode never sends a viewport derived from a report.
    let tileLayer = null;
    function setOnlineTiles(enabled) {
        if (disposed) return;
        if (enabled && !tileLayer) {
            tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
                maxZoom: 19,
                attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
                referrerPolicy: "strict-origin-when-cross-origin"
            }).addTo(map);
        } else if (!enabled && tileLayer) {
            map.removeLayer(tileLayer);
            tileLayer = null;
        }
    }
    setOnlineTiles(onlineTiles);

    const vectors = L.layerGroup().addTo(map);
    const markers = L.layerGroup().addTo(map);

    if (world) {
        for (const feature of world.vectors.features) {
            const layer = feature.properties.layer;
            const colour = colours[layer] || "#67878f";
            const geometry = L.geoJSON(feature, {
                bubblingMouseEvents: false,
                style: {
                    color: colour,
                    weight: layer === "road" ? 4 : 1,
                    fillOpacity: 0.65,
                    bubblingMouseEvents: false
                },
                pointToLayer: (_, point) => L.circleMarker(point, {
                    radius: 4,
                    color: colour,
                    fillOpacity: 0.8,
                    bubblingMouseEvents: false
                })
            });
            geometry.on("click", event => {
                if (!disposed) selectPoint([event.latlng.lng, event.latlng.lat], feature);
            });
            geometry.addTo(vectors);
        }

        L.geoJSON(world.ward, {
            interactive: false,
            style: {
                color: "#20b8a3",
                weight: 3,
                dashArray: "6 4",
                fillOpacity: 0.05
            }
        }).addTo(map);

        const [west, south, east, north] = world.bounds;
        map.fitBounds([[south, west], [north, east]], {
            padding: [20, 20],
            animate: false
        });
    }

    map.on("click", event => {
        if (!disposed) selectPoint([event.latlng.lng, event.latlng.lat], null);
    });

    // Resize only while the map is mounted and has a visible viewport.
    function resize() {
        if (disposed || !element.clientWidth || !element.clientHeight) return;
        map.invalidateSize({ animate: false, pan: false, debounceMoveend: false });
    }

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(element);

    return {
        label: "Leaflet 2D",
        setOnlineTiles,
        focus(point) {
            if (disposed) return;
            map.stop();
            map.setView(toLatLng(point), Math.max(map.getZoom(), 17), { animate: false });
        },
        setIssues(records, openIssue) {
            if (disposed) return;
            markers.clearLayers();
            for (const record of records.slice(0, 600)) {
                const colour = record.category.startsWith("S")
                    ? "#e8a658"
                    : record.category.startsWith("R") ? "#6aaff1" : "#72d6a0";
                const marker = L.circleMarker(toLatLng(record.location), {
                    radius: 7,
                    color: "#18232b",
                    fillColor: colour,
                    weight: 2,
                    fillOpacity: 1,
                    bubblingMouseEvents: false
                });
                marker.bindTooltip(record.category);
                marker.on("click", () => {
                    if (!disposed) openIssue(record.id);
                });
                marker.addTo(markers);
            }
        },
        resize,
        dispose() {
            if (disposed) return;
            disposed = true;
            resizeObserver.disconnect();
            map.stop();
            map.remove();
        }
    };
}

export async function threeMap(el, w, select) {
    if (!w || w.boundaryOnly) throw Error("Load OSM vectors before opening 3D");
    const T = await import("../vendor/three/three.module.js"), scene = new T.Scene(), renderer = new T.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance"
    });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    scene.background = new T.Color("#253b45");
    scene.add(new T.HemisphereLight(0xffffff, 0x526857, 2));
    const sun = new T.DirectionalLight(0xffe9ce, 2);
    sun.position.set(200, 300, 100);
    scene.add(sun);
    el.replaceChildren(renderer.domElement);
    const canvas = renderer.domElement;
    canvas.style.touchAction = "none";
    const P = w.projection, cam = new T.OrthographicCamera(- 150, 150, 150, - 150, .1, 10000), features = [], materials = new Map(), markers = new T.Group();
    scene.add(markers);
    let target = [0, 0], angle = Math.PI / 4, span = Math.max(180, Math.hypot(...P.toWorld([w.bounds[2], w.bounds[1]])) * 2.1), frame = 0, drag = null, issueOpen = () => {};
    const mat = (k) => {
        if (!materials.has(k)) materials.set(k, new T.MeshStandardMaterial({
            color: colours[k] || k,
            side: T.DoubleSide,
            roughness: 1
        }));
        return materials.get(k);
    };
    const makeShape = poly => {
        const s = new T.Shape();
        const path = (r, obj) => {
            r.slice(0, - 1).map(P.toWorld).forEach(([x, z], i) => i ? obj.lineTo(x, - z): obj.moveTo(x, - z));
            obj.closePath();
        };
        path(poly[0], s);
        for (const r of poly.slice(1)) {
            const h = new T.Path();
            path(r, h);
            s.holes.push(h);
        } return s;
    };
    function add(g, k, f, y = 0) {
        g.translate(0, y, 0);
        const m = new T.Mesh(g, mat(k));
        m.userData.feature = f;
        scene.add(m);
        features.push(m);
    }
    const corners = P.toWorld([w.bounds[2], w.bounds[1]]), floor = new T.Mesh(new T.PlaneGeometry(Math.abs(corners[0]) * 2 + 200, Math.abs(corners[1]) * 2 + 200), mat("#81927c"));
    floor.rotation.x = - Math.PI / 2;
    floor.position.y = - .1;
    scene.add(floor);
    features.push(floor);
    for (const f of w.vectors.features) {
        const k = f.properties.layer, g = f.geometry;
        for (const p of parts(g)) {
            const s = makeShape(p), m = k === "building" ? new T.ExtrudeGeometry(s, {
                depth: height(f.properties.tags).value,
                bevelEnabled: false
            }): new T.ShapeGeometry(s);
            m.rotateX(- Math.PI / 2);
            add(m, k, f, k === "building" ? 0: .03);
        } for (const l of lines(g)) {
            const q = l.map(P.toWorld), v = [], idx = [];
            for (let i = 1; i < q.length; i++) {
                const a = q[i - 1], b = q[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
                if (d < .001) continue;
                const half = (k === "barrier"?.35: width(f.properties.tags)) / 2, n = [- (b[1] - a[1]) / d * half, (b[0] - a[0]) / d * half], j = v.length / 3;
                for (const [p, sign] of [[a, 1], [a, - 1], [b, 1], [b, - 1]]) v.push(p[0] + sign * n[0], .07, p[1] + sign * n[1]);
                idx.push(j, j + 1, j + 2, j + 2, j + 1, j + 3);
            } if (v.length) {
                const m = new T.BufferGeometry();
                m.setAttribute("position", new T.Float32BufferAttribute(v, 3));
                m.setIndex(idx);
                m.computeVertexNormals();
                add(m, k, f);
            }
        } if (g.type === "Point") {
            const [x, z] = P.toWorld(g.coordinates), m = k === "tree" ? new T.ConeGeometry(2, 5, 8): new T.SphereGeometry(.8, 8, 6);
            m.translate(x, k === "tree" ? 2.5: 1, z);
            add(m, k, f);
        }
    }
    for (const p of parts(w.ward.geometry)) for (const r of p) {
        const g = new T.BufferGeometry().setFromPoints(r.map(P.toWorld).map(([x, z]) => new T.Vector3(x, .2, z)));
        scene.add(new T.Line(g, new T.LineBasicMaterial({
            color: 0x49dfc2
        })));
    }
    function render() {
        frame = 0;
        const wi = Math.max(1, el.clientWidth), he = Math.max(1, el.clientHeight), a = wi / he;
        renderer.setSize(wi, he, false);
        cam.left = - span * a / 2;
        cam.right = span * a / 2;
        cam.top = span / 2;
        cam.bottom = - span / 2;
        cam.position.set(target[0] + Math.sin(angle) * span, span * 1.25, target[1] + Math.cos(angle) * span);
        cam.lookAt(target[0], 0, target[1]);
        cam.updateProjectionMatrix();
        renderer.render(scene, cam);
    }
    function draw() {
        if (!frame) frame = requestAnimationFrame(render);
    }
    function clearMarkers() {
        for (const m of [...markers.children]) {
            markers.remove(m);
            m.geometry.dispose();
            m.material.dispose();
        }
    }
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    canvas.addEventListener("pointerdown", e => {
        drag = {
            x: e.clientX,
            y: e.clientY,
            target: target.slice(),
            angle,
            rotate: e.shiftKey || e.button === 2
        };
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("contextmenu", e => e.preventDefault());
    canvas.addEventListener("pointermove", e => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (drag.rotate) {
            angle = drag.angle + dx * .008;
        } else {
            const k = span / Math.max(1, el.clientHeight);
            target = [drag.target[0] - k * (dx * Math.cos(angle) + dy * Math.sin(angle)), drag.target[1] + k * (dx * Math.sin(angle) - dy * Math.cos(angle))];
        } draw();
    });
    canvas.addEventListener("pointerup", e => {
        if (drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) {
            const b = canvas.getBoundingClientRect(), ray = new T.Raycaster();
            ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, - (e.clientY - b.top) / b.height * 2 + 1), cam);
            const hit = ray.intersectObjects([...markers.children, ...features], false)[0];
            if (hit) {
                if (hit.object.userData.issue) issueOpen(hit.object.userData.issue);
                else select(P.toGeo([hit.point.x, hit.point.z]), hit.object.userData.feature ?? null);
            }
        } drag = null;
    });
    canvas.addEventListener("pointercancel", () => {
        drag = null;
    });
    canvas.addEventListener("wheel", e => {
        e.preventDefault();
        span = Math.max(15, Math.min(5000, span * Math.exp(e.deltaY * .001)));
        draw();
    }, {
        passive: false
    });
    draw();
    return {
        label: "Three.js r180 — orthographic; shift-drag rotates",
        focus: p => {
            target = P.toWorld(p);
            span = 100;
            draw();
        },
        setIssues(rows, open) {
            issueOpen = open;
            clearMarkers();
            for (const r of rows.slice(0, 600)) {
                const [x, z] = P.toWorld(r.location), m = new T.Mesh(new T.SphereGeometry(1.5, 10, 8), new T.MeshBasicMaterial({
                    color: r.category[0] === "R" ? 0x6aaff1: r.category[0] === "S" ? 0xe8a658: 0x72d6a0,
                    depthTest: false
                }));
                m.position.set(x, 3, z);
                m.userData.issue = r.id;
                m.renderOrder = 100;
                markers.add(m);
            } draw();
        },
        resize: draw,
        dispose() {
            observer.disconnect();
            cancelAnimationFrame(frame);
            clearMarkers();
            scene.traverse(o => {
                o.geometry?.dispose();
                if (o.material && !Array.isArray(o.material)) o.material.dispose();
            });
            renderer.dispose();
            canvas.remove();
        }
    };
}
