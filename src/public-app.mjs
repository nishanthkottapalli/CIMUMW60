/**
 * Read-only public experience. Deliberately independent of OPFS, fixtures,
 * field observation controllers and the private MLOps exchange.
 */
import { leafletMap, threeMap } from "./maps.mjs";
import { createMapNavigation } from "./map-navigation.mjs";
import { LAYERS, defaultLayers, featureName } from "./map-style.mjs";
import { loadPublishedBoundary, loadPublishedSnapshot, loadPublishedVectors, snapshotWorld, boundaryWorld, VINTAGE } from "./public-geography.mjs";
import { world as buildWorld, membership, points, bounds, height } from "./geography.mjs";
import { TAXONOMY, TEXT_ONLY } from "./taxonomy.mjs";
import { GOOGLE_WEBAPP_URL } from "./intake-config.mjs";
import { createPublicBoard } from "./public-board.mjs";

const $ = id => document.getElementById(id);
const state = {
    page: "map",
    mode: "2d",
    preferredMode: "3d",
    fallbackReason: "",
    map: null,
    world: null,
    boundary: null,
    selection: null,
    selectedFeature: null,
    layers: defaultLayers(),
    onlineTiles: false,
    snapshot: null,
    needsBoundary: false,
    loading: false,
    hotspots: []
};
const navigation = createMapNavigation(() => state.map);
let toastTimer;
let selectedCategory = null;


function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function toast(text) {
    $("toast").textContent = text;
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3500);
}

function status(text, loading = false) {
    $("map-toolbar-status").textContent = text;
    $("map-loading").textContent = text;
    $("map-loading").hidden = !loading;
}

function showPage(page) {
    if (!["map", "civic", "board", "data"].includes(page)) page = "map";
    state.page = page;
    document.querySelectorAll(".page").forEach(element => {
        element.hidden = element.id !== "page-" + page;
    });
    document.querySelectorAll("[data-page]").forEach(button => {
        if (button.dataset.page === page) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });
    if (page === "map") requestAnimationFrame(() => {
        state.map?.resize();
        if (!state.loading && state.preferredMode === "3d" && state.mode !== "3d" &&
            state.world && !state.world.boundaryOnly) changeMode("3d");
    });
    if (page === "data") renderData();
    window.scrollTo({ top: 0, behavior: "instant" });
}

function renderLayers() {
    $("layer-list").replaceChildren();
    const available = new Set(state.world?.vectors.features.map(item => item.properties.layer));
    if (state.world?.ward) available.add("boundary");
    if (state.hotspots.length) available.add("issues");
    for (const layer of LAYERS) {
        if (!available.has(layer.id)) continue;
        const row = node("label", undefined, "layer-item");
        const swatch = node("span", undefined, "swatch");
        swatch.style.background = layer.colour;
        swatch.setAttribute("aria-hidden", "true");
        const checkbox = node("input");
        checkbox.type = "checkbox";
        checkbox.checked = state.layers[layer.id] !== false;
        checkbox.dataset.mapLayer = layer.id;
        checkbox.addEventListener("change", () => {
            state.layers[layer.id] = checkbox.checked;
            state.map?.setLayers(state.layers);
        });
        row.append(swatch, node("span", layer.label), checkbox);
        $("layer-list").append(row);
    }
    if (!available.size) $("layer-list").append(node("p", "Map layers are loading.", "help"));
}

function clearSelection() {
    state.selection = null;
    state.selectedFeature = null;
    state.map?.setSelection(null);
    $("selection-info").replaceChildren(
        node("p", "Select a road, building or point on the map to inspect it.", "selection-empty")
    );
    $("selection-actions").hidden = true;
    $("clear-selection").hidden = true;
    $("map-selection-summary").hidden = true;
}

function selectPoint(point, feature) {
    state.selection = point;
    state.selectedFeature = feature || null;
    state.map?.setSelection(point);
    const detail = node("div", undefined, "selection-detail");
    const inside = membership(point, state.world?.ward);
    detail.append(
        node("strong", feature ? featureName(feature) : "Selected map point"),
        node("p", inside === "inside" ? "Inside approximate ward boundary" :
            inside === "boundary" ? "On approximate ward boundary" :
                inside === "outside" ? "Outside ward boundary" : "Ward boundary unavailable"),
        node("p", point[1].toFixed(6) + ", " + point[0].toFixed(6))
    );
    if (feature) {
        const layer = LAYERS.find(item => item.id === feature.properties.layer);
        if (layer) detail.append(node("p", layer.label));
        if (feature.properties.layer === "building") {
            const measurement = height(feature.properties.tags);
            detail.append(node("p", measurement.value + " m · " + measurement.source));
        }
        detail.append(node("p", feature.properties.tile_derived ?
            "Tile-derived display geometry" : "OpenStreetMap mapped feature"));
    }
    $("selection-info").replaceChildren(detail);
    $("selection-actions").hidden = false;
    $("clear-selection").hidden = false;
    $("map-selection-name").textContent = feature ? featureName(feature) : "Selected map point";
    $("map-selection-location").textContent = point[1].toFixed(5) + ", " + point[0].toFixed(5) +
        (inside === "inside" ? " · within ward" : inside === "outside" ? " · outside ward" : "");
    $("map-selection-summary").hidden = false;
}

function updateControls() {
    $("page-map").setAttribute("aria-busy", String(state.loading));
    $("mode2d").setAttribute("aria-pressed", String(state.mode === "2d"));
    $("mode3d").setAttribute("aria-pressed", String(state.mode === "3d"));
    $("mode3d").disabled = state.loading || !state.world || state.world.boundaryOnly;
    $("mode2d").disabled = state.loading;
    $("map-fallback").hidden = !state.fallbackReason;
    $("map-fallback").textContent = state.fallbackReason;
    for (const id of ["map-zoom-in", "map-zoom-out", "map-fit", "map-north", "map-rotate-left", "map-rotate-right", "map-tilt"]) {
        $(id).disabled = !state.map;
    }
    $("osm-tiles").hidden = state.mode === "3d";
    $("osm-tiles").setAttribute("aria-pressed", String(state.onlineTiles));
    $("osm-tiles").textContent = state.onlineTiles ? "Hide street basemap" : "Street basemap";
    $("load-vectors").hidden = state.loading || !!(state.world && !state.world.boundaryOnly && !state.needsBoundary);
    $("load-vectors").textContent = state.needsBoundary && state.world && !state.world.boundaryOnly ? "Retry ward outline" : "Retry map data";
    navigation.update();
}

async function renderMap(preserveView = false) {
    const previous = state.map;
    const view = preserveView ? previous?.getView() : null;
    state.map = null;
    previous?.dispose();
    $("map").replaceChildren();

    const options = {
        view,
        onlineTiles: state.onlineTiles,
        onViewChange: navigation.update,
        onContextLost: () => {
            if (state.mode !== "3d") return;
            state.preferredMode = "2d";
            state.fallbackReason = "3D graphics were interrupted. Showing the 2D map. Select 3D to try again.";
            if (!state.loading) changeMode("2d", true);
        }
    };

    try {
        state.map = state.mode === "3d"
            ? await threeMap($("map"), state.world, selectPoint, options)
            : await leafletMap($("map"), state.world, selectPoint, options);
    } catch (error) {
        if (state.mode !== "3d") throw error;
        state.mode = "2d";
        state.preferredMode = "2d";
        state.fallbackReason = "3D could not start on this device. Showing the 2D map. Select 3D to try again.";
        $("map").replaceChildren();
        state.map = await leafletMap($("map"), state.world, selectPoint, options);
        toast("3D is unavailable on this device; showing the 2D map.");
    }

    state.map.setLayers(state.layers);
    state.map.setSelection(state.selection);
    renderHotspotPins();
    $("engine").textContent = state.map.label;
    $("tile-credit").hidden = !state.world?.vectors.tileDerived;
    updateControls();
}

function describeMap() {
    if (state.world && !state.world.boundaryOnly) {
        $("geo-label").textContent = state.world.ward
            ? "Ward 60 · 3 Oct 2025 electoral boundary · OSM vectors"
            : "Ward 60 area · real OSM vectors · electoral outline unavailable";
        status(state.world.ward ? "Map ready" : "Map ready · outline unavailable");
    } else if (state.world?.ward) {
        $("geo-label").textContent = "Ward outline available · 3D vectors not loaded";
        status("Vector data unavailable — retry");
    } else {
        $("geo-label").textContent = "Ward outline unavailable · public basemap only";
        status("Map data unavailable — retry");
    }
}

async function loadMap() {
    if (state.loading) return;
    state.loading = true;
    updateControls();
    const offlineOnly = !navigator.onLine;

    try {
        if (!state.map) {
            status("Opening public map", true);
            await renderMap();
        }
        status("Loading real roads and buildings", true);

        // Start the two downloads concurrently. A missing boundary must not
        // block the bundled OSM vectors, or falsely turn a rectangle into a ward.
        const boundaryTask = state.boundary
            ? Promise.resolve(state.boundary)
            : loadPublishedBoundary({ offlineOnly }).catch(() => null);
        const snapshotTask = loadPublishedSnapshot({ offlineOnly, refresh: true })
            .catch(error => { console.warn("OSM acquisition:", error.message); return null; });

        const snapshot = await snapshotTask;
        if (snapshot) {
            state.snapshot = snapshot;
            state.world = snapshotWorld(snapshot, state.boundary);
            state.onlineTiles = false;
            state.needsBoundary = !state.world.ward;
            await renderMap(true);
            if (!state.boundary) state.map.fit();
            $("geo-label").textContent = state.world.ward
                ? "Ward 60 · OSM vectors"
                : "Ward 60 area · OSM vectors · checking electoral outline";
            status(state.boundary ? "Preparing map controls" : "Roads and buildings ready · checking ward outline", true);
            renderLayers();
            renderData();
            searchPlaces();
            // Pan and zoom remain available while the outline loads; mode
            // switches wait for this load operation to settle.
            updateControls();
        }

        const boundary = await boundaryTask;
        // A retry/mode switch can happen while the outline is loading. Keep
        // the current mode and view; only replace the geographic overlay.
        if (boundary) {
            state.boundary = boundary;
            state.needsBoundary = false;
            if (state.snapshot) {
                state.world = snapshotWorld(state.snapshot, boundary);
            } else {
                state.world = boundaryWorld(boundary);
                try {
                    const geography = await loadPublishedVectors(boundary, { offlineOnly });
                    state.world = buildWorld(geography);
                } catch {}
            }
            state.onlineTiles = !offlineOnly && state.world.boundaryOnly;
            await renderMap(!!snapshot);
        } else {
            state.needsBoundary = true;
            if (!state.world) {
                state.onlineTiles = !offlineOnly;
                state.map?.setOnlineTiles?.(state.onlineTiles);
            }
        }
        // The 2D renderer is a temporary loading view, not the user's default.
        // Start the 3D engine once the real OSM vectors are validated.
        if (state.world && !state.world.boundaryOnly &&
            state.preferredMode === "3d" && state.page === "map") {
            status("Opening 3D map", true);
            state.mode = "3d";
            await renderMap(false);
        } else if (!state.world || state.world.boundaryOnly) {
            state.mode = "2d";
            state.fallbackReason = "3D requires road and building data. Showing available 2D geography; retry map data to load 3D.";
        }
        if (state.mode === "3d" && state.preferredMode === "2d") {
            state.mode = "2d";
            await renderMap(true);
        }
        describeMap();
    } catch (error) {
        status("Map data unavailable — retry");
        console.warn("Geographic data:", error.message);
    } finally {
        state.loading = false;
        $("map-loading").hidden = true;
        updateControls();
        renderLayers();
        renderData();
        searchPlaces();
    }
}

async function changeMode(mode, automatic = false) {
    if (state.loading || state.mode === mode) return;
    if (mode === "3d" && (!state.world || state.world.boundaryOnly)) return;
    state.mode = mode;
    state.preferredMode = mode;
    if (!automatic) state.fallbackReason = "";
    state.loading = true;
    updateControls();
    status("Changing map view", true);
    try {
        await renderMap(true);
        if (state.mode === "3d" && state.preferredMode === "2d") {
            state.mode = "2d";
            await renderMap(true);
        }
        describeMap();
    } catch (error) {
        status("Map view unavailable — retry");
        console.warn("Map view:", error.message);
    } finally {
        state.loading = false;
        updateControls();
        $("map-loading").hidden = true;
    }
}

function placePoint(feature) {
    if (feature.geometry.type === "Point") return feature.geometry.coordinates;
    const [west, south, east, north] = bounds(points(feature.geometry));
    return [(west + east) / 2, (south + north) / 2];
}

function searchPlaces() {
    const query = $("place-search").value.trim().toLowerCase();
    const results = $("place-results");
    results.replaceChildren();

    const named = (state.world?.vectors.features || []).filter(feature =>
        feature.properties.tags?.name || feature.properties.tags?.["name:en"]
    );
    $("place-search-hint").textContent = named.length
        ? "Search " + named.length.toLocaleString("en-IN") + " named mapped features, locally."
        : "Named features depend on the available OSM source. You can also select a point on the map.";

    if (!query) return;
    const matches = named.filter(feature => featureName(feature).toLowerCase().includes(query));
    const unique = new Map();
    for (const item of matches) {
        const key = featureName(item) + "|" + item.properties.layer;
        if (!unique.has(key)) unique.set(key, item);
    }

    for (const feature of [...unique.values()].slice(0, 8)) {
        const button = node("button", featureName(feature), "search-result");
        const layer = LAYERS.find(item => item.id === feature.properties.layer);
        button.append(node("small", layer?.label || "Mapped place"));
        button.onclick = () => {
            const point = placePoint(feature);
            state.layers[feature.properties.layer] = true;
            state.map?.setLayers(state.layers);
            renderLayers();
            selectPoint(point, feature);
            state.map?.focus(point);
            results.replaceChildren();
            $("map").scrollIntoView({ block: "nearest" });
        };
        results.append(button);
    }
    if (!unique.size) results.append(node("p", "No named mapped feature matches this search.", "help"));
}

function focusHotspot(id) {
    const hotspot = state.hotspots.find(item=>item.id===id);
    if (!hotspot) return;
    state.map?.focus(hotspot.location);
    toast(hotspot.count+" open reviewed cases in this generalised cell. Exact pins are private.");
}

function renderHotspotPins() {
    state.map?.setIssues(state.hotspots.map(item=>({
        ...item,category:"HOTSPOT",label:item.count+" open cases"
    })),focusHotspot);
}

function updateHotspots(items) {
    state.hotspots=items;
    $("hotspot-list").replaceChildren();
    $("hotspot-state").textContent=items.length ?
        "Reviewed hotspots · 80-metre cells · at least three distinct open cases" :
        "No approved hotspot data published.";
    for(const item of [...items].sort((a,b)=>b.count-a.count)){
        const button=node("button",item.count+" open reviewed cases","hotspot-row");
        button.type="button";button.dataset.hotspot=item.id;
        button.onclick=()=>focusHotspot(item.id);
        $("hotspot-list").append(button);
    }
    renderHotspotPins();renderLayers();
}

function openReport(category = null, tracking = false) {
    selectedCategory = category;
    $("reporting-title").textContent = tracking ? "Track a previous report" :
        category ? "Report · " + category.name : "Report a civic issue";
    const link = $("open-google-report");
    if (!GOOGLE_WEBAPP_URL) {
        const url = new URL("./report.html",location.href);
        if (category) url.searchParams.set("category",category.id);
        link.href=url.href;
        link.textContent="Open evaluation form";
        link.hidden=tracking;
        $("intake-status").textContent=tracking?"Online tracking is not enabled. Contact the authorised coordinator using your private evaluation reference.":"Supervised evaluation. Reports are downloaded, not submitted online.";
    }
    if (GOOGLE_WEBAPP_URL) {
        const url = new URL(GOOGLE_WEBAPP_URL);
        if (category) url.searchParams.set("category", category.id);
        if (tracking) url.searchParams.set("view", "track");
        link.href = url.href;
        link.textContent = tracking ? "Open tracking form" : "Open reporting form";
        link.hidden = false;
    }
    $("reporting-guide").showModal();
}

function renderCategories() {
    const query = $("category-search").value.trim().toLowerCase();
    const target = $("category-groups");
    target.replaceChildren();
    const groups = [...new Set(TAXONOMY.map(item => item.group))];
    for (const group of groups) {
        const matches = TAXONOMY.filter(item => item.group === group &&
            (item.name + " " + item.id).toLowerCase().includes(query));
        if (!matches.length) continue;
        const section = node("section", undefined, "category-group");
        section.append(node("h2", group));
        for (const category of matches) {
            const article = node("button", undefined, "category-item");
            article.type = "button";
            article.dataset.category = category.id;
            const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            icon.setAttribute("viewBox", "0 0 24 24");
            icon.setAttribute("aria-hidden", "true");
            icon.setAttribute("class", "category-icon");
            const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
            use.setAttribute("href", "./assets/category-icons.svg#" + category.id);
            icon.append(use);
            article.append(icon, node("strong", category.name), node("span", TEXT_ONLY.has(category.id)
                ? "Location and description only"
                : "Optional reviewed photo", "category-hint"));
            article.onclick = () => openReport(category);
            section.append(article);
        }
        target.append(section);
    }
    if (!target.children.length) target.append(node("p", "No matching issue categories.", "muted"));
}

function renderData() {
    const features = state.world?.vectors.features || [];
    $("geo-stats").replaceChildren();
    if (!features.length) {
        $("source-status").textContent = "Road and building geometry is not loaded.";
        $("source-date").textContent = "No vector snapshot available.";
        return;
    }
    $("source-status").textContent = state.world.vectors.tileDerived
        ? "OpenStreetMap-derived display geometry via OpenFreeMap"
        : "OpenStreetMap road, building and public-space vectors";
    for (const [label, count] of [
        ["Road vectors", features.filter(item => item.properties.layer === "road").length],
        ["Building features", features.filter(item => item.properties.layer === "building").length]
    ]) {
        const stat = node("div", undefined, "geo-stat");
        stat.append(node("strong", count.toLocaleString("en-IN")), node("span", label));
        $("geo-stats").append(stat);
    }
    $("source-date").textContent = (state.world?.ward ? "Electoral vintage: " + VINTAGE : "Electoral outline unavailable") +
        (state.world.vectors.timestamp ? " · OSM data: " + state.world.vectors.timestamp : " · OSM timestamp unavailable");
}

function bind() {
    navigation.bind();
    document.querySelectorAll("[data-page], [data-open-page]").forEach(button => {
        button.onclick = () => showPage(button.dataset.page || button.dataset.openPage);
    });
    document.querySelector(".brand").onclick = event => { event.preventDefault(); showPage("map"); };
    $("mode2d").onclick = () => changeMode("2d");
    $("mode3d").onclick = () => changeMode("3d");
    $("load-vectors").onclick = loadMap;
    $("osm-tiles").onclick = () => {
        if (state.mode !== "2d") return;
        state.onlineTiles = !state.onlineTiles;
        state.map?.setOnlineTiles(state.onlineTiles);
        updateControls();
    };
    $("restore-layers").onclick = () => {
        state.layers = defaultLayers();
        state.map?.setLayers(state.layers);
        renderLayers();
    };
    $("clear-selection").onclick = clearSelection;
    $("map-search-shortcut").onclick = () => {
        $("place-search").scrollIntoView({ block: "center" });
        $("place-search").focus({ preventScroll: true });
    };
    $("map-layer-shortcut").onclick = () => {
        const details = document.querySelector(".layers-section");
        details.open = true;
        details.scrollIntoView({ block: "start" });
    };
    $("map-inspect-selection").onclick = () =>
        $("selection-info").scrollIntoView({ block: "center" });
    $("zoom-selected").onclick = () => state.selection && state.map?.focus(state.selection);
    $("copy-coordinates").onclick = async () => {
        if (!state.selection) return;
        const text = state.selection[1].toFixed(6) + ", " + state.selection[0].toFixed(6);
        try {
            await navigator.clipboard.writeText(text);
            toast("Coordinates copied");
        } catch {
            toast("Coordinates: " + text);
        }
    };
    $("place-search").oninput = searchPlaces;
    $("category-search").oninput = renderCategories;
    $("private-report").onclick = () => openReport();
    $("track-report").onclick = () => openReport(null, true);
    $("close-reporting").onclick = () => $("reporting-guide").close();
    if (GOOGLE_WEBAPP_URL) {
        const link = $("open-google-report");
        link.href = GOOGLE_WEBAPP_URL;
        link.hidden = false;
        $("intake-status").textContent = "Continue to the CIMUMW60 reporting service.";
        const board = $("open-google-board");
        if (board) {
            board.href = GOOGLE_WEBAPP_URL + "?view=board";
            board.hidden = false;
            $("board-heading").textContent = "Reviewed live board";
            $("board-note").textContent = "Open the current Google-hosted board for actual published counts, filters and cases.";
            $("report-availability").textContent = "Anonymous reporting is available through the connected reporting page.";
            $("hotspot-state").textContent = "No generalised hotspot coordinates published in this version.";
        }
    }
}

async function init() {
    bind();
    renderCategories();
    renderLayers();
    const initialPage = { "#report":"civic", "#live":"board", "#map":"map", "#privacy":"data" }[location.hash] || "map";
    showPage(initialPage);
    if (isSecureContext && navigator.serviceWorker) {
        navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" }).catch(error =>
            console.warn("Offline cache:", error.message)
        );
    }
    const publicBoard = createPublicBoard(updateHotspots);
    // The board and map load independently; a missing snapshot never blocks GIS.
    if (!GOOGLE_WEBAPP_URL) publicBoard.load();
    await loadMap();
}

init().catch(error => {
    status("Map could not initialise — retry");
    $("load-vectors").hidden = false;
    $("map-loading").hidden = true;
    console.error(error);
});
