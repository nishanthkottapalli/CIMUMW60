import {roadSpec} from "./geometry/road-spec.mjs";
/**
 * Read-only public experience. Deliberately independent of OPFS, fixtures,
 * field observation controllers and the private MLOps exchange.
 */
import { leafletMap, threeMap } from "./maps.mjs";
import {loadSceneAssets} from "./scene/assets.mjs";
import { wardDisplayWorld, insideDisplayWard } from "./ward-display.mjs";
import {loadMumbaiContext,attachMumbaiContext} from "./mumbai-context.mjs";
import {readRelease,mergeApprovedGeography} from "./geographic-release.mjs";
import { createMapNavigation } from "./map-navigation.mjs";
import { LAYERS, defaultLayers, featureName, featureSearchText, treeDimensions } from "./map-style.mjs";
import { loadPublishedBoundary, loadPublishedSnapshot, loadPublishedVectors, snapshotWorld, boundaryWorld, VINTAGE } from "./public-geography.mjs";
import { world as buildWorld, membership, points, bounds } from "./geography.mjs";
import {buildingSpec} from "./geometry/building-spec.mjs";

import { GOOGLE_WEBAPP_URL } from "./intake-config.mjs";
import { createPublicBoard } from "./public-board.mjs";
import { createViewPanel } from "./spatial/view-panel.mjs";

const $ = id => document.getElementById(id);
const state = {
    page: "map",
    mode: "2d",
    preferredMode: "3d",
    sceneMode: "focus",
    sceneQuality:"balanced",
    fallbackReason: "",
    map: null,
    world: null,
    boundary: null,
    selection: null,
    selectedFeature: null,
    layers: defaultLayers(),
    snapshot: null,
    needsBoundary: false,
    loading: false,
    hotspots: [],
    publicationState: "unavailable"
};
const navigation = createMapNavigation(() => state.map);
const viewPanel=createViewPanel(()=>state);
let toastTimer;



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
    if (!["map", "data"].includes(page)) page = "map";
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
    if (state.world?.contextFeatures?.length) available.add("context");
    if (state.hotspots.length) available.add("issues");
    for (const layer of LAYERS) {
        if (!available.has(layer.id)) continue;
        const row = node("label", undefined, "layer-item");
        const swatch = node("span", undefined, "swatch");
        swatch.style.background = layer.colour;
        swatch.setAttribute("aria-hidden", "true");
        const checkbox = node("input");
        checkbox.type = "checkbox";
        checkbox.checked = layer.id === "boundary" || state.layers[layer.id] !== false;
        checkbox.disabled = layer.id === "boundary";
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
    $("map-inspection").hidden=true;
    state.map?.setSelection(null);
    $("selection-info").replaceChildren(
        node("p", "Select a road, building or point on the map to inspect it.", "selection-empty")
    );
    $("selection-actions").hidden = true;
    $("clear-selection").hidden = true;
    $("map-selection-summary").hidden = true;
}

function selectPoint(point, feature) {
    if (!insideDisplayWard(state.world, point)) return;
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
        if(feature.properties.reviewed){const source=feature.properties.source;detail.append(node("p","Human-reviewed · "+source.kind+" · "+source.observed_on+(source.accuracy_m===null?"":" · "+source.accuracy_m+" m accuracy")),node("p",source.attribution+" · "+source.reference+" · "+source.licence));}
        if (feature.properties.layer === "tree" && feature.geometry.type === "Point") {
            const tree=treeDimensions(feature.properties.tags);detail.append(node("p",tree.height+" m height · "+tree.source));
            if(feature.properties.treeModel)detail.append(node("p","Illustrative "+feature.properties.treeModel+" model"));
        }
        if(["road","footpath"].includes(feature.properties.layer)){
            const spec=roadSpec(feature.properties.tags,feature.properties.layer);
            detail.append(node("p",spec.width.toFixed(1)+" m · "+spec.widthSource),node("p",spec.surface.kind+" · "+spec.surface.evidence));
            if(spec.bridge||spec.underground)detail.append(node("p",spec.bridge?"Mapped bridge · elevation not measured":"Mapped underground segment"));
        }
        if (feature.properties.layer === "building") {
            const measurement=buildingSpec(feature.properties.tags);
            const model=feature.properties.architecture;
            detail.append(node("p",measurement.total+" m · "+measurement.heightSource));
            if(measurement.base>0)detail.append(node("p","Raised part · "+measurement.base+" m base"));
            if(model){detail.append(node("p",model.roofFallback?"Roof: flat display fallback": "Roof: "+model.roof),node("p","Facade: "+model.wallSource));
                if(model.textures)detail.append(node("p","Wall / roof textures: "+model.textures.wall+" / "+model.textures.roof+" · illustrative"));
            }
            if(feature.properties.partRemainder)detail.append(node("p","Uncovered parent envelope · approximate"));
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
    $("map-inspection").hidden=true;
}

function updateControls() {
    $("page-map").setAttribute("aria-busy", String(state.loading));
    $("mode2d").setAttribute("aria-pressed", String(state.mode === "2d"));
    $("mode3d").setAttribute("aria-pressed", String(state.mode === "3d"));
    $("mode3d").disabled = state.loading || !state.world || state.world.boundaryOnly;
    $("mode2d").disabled = state.loading;
    $("scene-style").disabled=state.loading||state.mode!=="3d";
    $("scene-quality").disabled=state.loading||state.mode!=="3d";
    updateQualityStatus();
    $("map-fallback").hidden = !state.fallbackReason;
    $("map-fallback").textContent = state.fallbackReason;
    for (const id of ["map-zoom-in", "map-zoom-out", "map-fit", "map-north", "map-rotate-left", "map-rotate-right", "map-tilt"]) {
        $(id).disabled = !state.map;
    }
    $("load-vectors").hidden = state.loading || !!(state.world && !state.world.boundaryOnly && !state.needsBoundary);
    $("load-vectors").textContent = state.needsBoundary && state.world && !state.world.boundaryOnly ? "Retry ward outline" : "Retry map data";
    navigation.update();
    viewPanel.setAvailable(!state.loading&&!!state.map&&!!state.world?.wardClipped&&!state.world.boundaryOnly);
}

function updateQualityStatus(){
    const d=$("map").dataset;
    $("scene-performance").textContent=state.mode==="3d"&&d.renderFrames?
        d.detailLevel+" · "+d.drawCalls+" draw calls · "+Number(d.triangles).toLocaleString("en-IN")+" triangles · "+d.renderMs+" ms CPU submission · shadows "+d.shadows+" · "+d.tileActive+"/"+d.tileTotal+" active context tiles · "+d.tilePending+" loading · "+d.tileResident+" resident":"";
}

async function renderMap(preserveView = false) {
    const previous = state.map;
    const view = preserveView ? previous?.getView() : null;
    state.map = null;
    previous?.dispose();
    $("map").replaceChildren();

    const options = {
        view,sceneMode:state.sceneMode,sceneQuality:state.sceneQuality,
        onViewChange: view=>{navigation.update(view);updateQualityStatus();viewPanel.schedule();},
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
    $("tile-credit").hidden = !(state.world?.vectors.tileDerived||(state.world?.contextExtended&&state.world.regionalContext?.tileDerived));
    const raster=state.world?.sceneAssets;
    const status=$("scene-data-status");
    status.textContent=state.mode==="3d"?[( $("map").dataset.terrain==="reviewed-ground"?"Reviewed terrain":"Flat ground"),"Representative textures",raster?.imagery?"Reviewed satellite colour":"Satellite imagery not approved"].join(" · "):"2D vector map";
    $("scene-attribution").textContent=[raster?.terrain?.source.attribution,raster?.imagery?.source.attribution].filter(Boolean).join(" · ");
    updateControls();
}

function describeMap() {
    if (state.world && !state.world.boundaryOnly) {
        $("geo-label").textContent = state.world.ward
            ? "Ward 60 · approximate 2025 electoral boundary · OSM vectors"
            : "Ward 60 area · real OSM vectors · electoral outline unavailable";
        status(state.world.ward ? "Map ready" : "Map ready · outline unavailable");
        $("geo-label").textContent+=state.world.contextExtended?" · Mumbai context":" · local context only";
    } else if (state.world?.ward) {
        $("geo-label").textContent = "Ward outline available · 3D vectors not loaded";
        status("Vector data unavailable — retry");
    } else {
        $("geo-label").textContent = "Ward outline unavailable · retry map data";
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

        // Load both sources concurrently but never render an unclipped extract.
        const [boundary,snapshot,release,region,sceneAssets]=await Promise.all([
            state.boundary ? Promise.resolve(state.boundary) : loadPublishedBoundary({offlineOnly}).catch(()=>null),
            loadPublishedSnapshot({offlineOnly,refresh:true}).catch(error=>{console.warn("OSM acquisition:",error.message);return null;}),
            readRelease().catch(()=>null),loadMumbaiContext({offlineOnly}).catch(()=>null),loadSceneAssets()
        ]);
        state.boundary=boundary;
        state.snapshot=snapshot;
        state.needsBoundary=!boundary;
        state.world=boundary?boundaryWorld(boundary):null;
        state.fallbackReason="";
        if(boundary){
            try{
                const raw=snapshot?snapshotWorld(snapshot,boundary):buildWorld(await loadPublishedVectors(boundary,{offlineOnly}));
                state.world=await wardDisplayWorld(attachMumbaiContext(mergeApprovedGeography(raw,release),region));
            }catch(error){console.warn("Ward display:",error.message);if(release?.state==="published")state.world=await wardDisplayWorld(mergeApprovedGeography(boundaryWorld(boundary),release));}
        }
        if(state.world)state.world={...state.world,sceneAssets};
        if(state.selection&&!insideDisplayWard(state.world,state.selection))clearSelection();
        state.mode="2d";
        await renderMap(false);
        // The 2D renderer is a temporary loading view, not the user's default.
        // Start the 3D engine once the real OSM vectors are validated.
        if (state.world && !state.world.boundaryOnly &&
            state.preferredMode === "3d" && state.page === "map") {
            status("Opening 3D map", true);
            state.mode = "3d";
            await renderMap(false);
        } else if (!state.world || state.world.boundaryOnly) {
            state.mode = "2d";
            state.fallbackReason = state.world?.ward ? "3D requires road and building data. Retry map data." : "Ward outline unavailable. Map hidden until verified.";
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

    const named = [...(state.world?.vectors.features||[]),...(state.world?.contextFeatures||[])].filter(feature=>feature.properties.tags?.name||feature.properties.tags?.["name:en"]);
    $("place-search-hint").textContent = named.length
        ? "Search " + named.length.toLocaleString("en-IN") + " named mapped features, locally."
        : "Named features depend on the available OSM source. You can also select a point on the map.";

    if (!query) return;
    const matches = named.filter(feature => featureSearchText(feature).includes(query));
    const unique = new Map();
    for (const item of matches) {
        const key = featureName(item) + "|" + item.properties.layer;
        if (!unique.has(key)) unique.set(key, item);
    }

    for (const feature of [...unique.values()].slice(0, 8)) {
        const button = node("button", featureName(feature), "search-result");
        const layer = LAYERS.find(item => item.id === feature.properties.layer);
        button.append(node("small", feature.properties.context?"Outside ward · "+(layer?.label||"Mapped place"):layer?.label||"Mapped place"));
        button.onclick = () => {
            const point = placePoint(feature);
            state.layers[feature.properties.context?"context":feature.properties.layer] = true;
            state.map?.setLayers(state.layers);
            renderLayers();
            if(feature.properties.context||!insideDisplayWard(state.world,point)){
                const view=state.map?.getView();if(view)state.map.setView({...view,centre:point,metresPerPixel:Math.min(view.metresPerPixel,.8)});
            }else{selectPoint(point, feature);state.map?.focus(point);}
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
    state.map?.setIssues(state.hotspots.filter(item=>insideDisplayWard(state.world,item.location)).map(item=>({
        ...item,category:"HOTSPOT",label:item.count+" open cases"
    })),focusHotspot);
}

function updateHotspots(items,publicationState="unavailable") {
    state.hotspots=items;state.publicationState=publicationState;
    renderHotspotPins();renderLayers();viewPanel.schedule();
}

function reportURL(tracking=false){
    const url=new URL(GOOGLE_WEBAPP_URL||"./report.html",location.href);
    if(tracking&&GOOGLE_WEBAPP_URL)url.searchParams.set("view","track");
    return url;
}
function openReport(event){
    if(event)event.preventDefault();
    // One-use same-tab handoff of a selected public map point. Never a URL
    // parameter; the form independently checks membership and asks for consent.
    if(!GOOGLE_WEBAPP_URL){
        try{
            sessionStorage.removeItem("cw60-selected-public-point");
            if(insideDisplayWard(state.world,state.selection))
                sessionStorage.setItem("cw60-selected-public-point",JSON.stringify({point:state.selection,at:Date.now()}));
        }catch{}
    }
    location.assign(reportURL().href);
}
function openTracking(){
    if(GOOGLE_WEBAPP_URL){location.assign(reportURL(true).href);return;}
    $("open-google-report").hidden=true;
    $("reporting-guide").showModal();
}
function publicLandmark(row){
    const matches=(state.world?.vectors.features||[]).filter(f=>[f.properties.tags?.name,f.properties.tags?.["name:en"]].some(n=>typeof n==="string"&&n.trim().toLocaleLowerCase()===row.place.trim().toLocaleLowerCase()));
    if(!matches.length)return null;
    // Multiple disjoint objects with a shared name are ambiguous. Never
    // estimate a case position from a name or from private observation data.
    const candidates=matches.map(placePoint).filter(p=>insideDisplayWard(state.world,p));
    if(!candidates.length)return null;
    const first=candidates[0],origin=state.world.projection.toWorld(first);
    if(candidates.some(p=>{const q=state.world.projection.toWorld(p);return Math.hypot(q[0]-origin[0],q[1]-origin[1])>60;}))return null;
    return first;
}
function locateCase(row){
    const point=publicLandmark(row);
    if(!point){toast("No unambiguous mapped public landmark");return;}
    const view=state.map?.getView();
    if(view){state.map.setView({...view,centre:point,metresPerPixel:Math.min(view.metresPerPixel,1)});$("map").scrollIntoView({block:"nearest"});toast("Public landmark · not exact issue location");}
}

function renderData() {
    const w=state.world,features=w?.vectors.features||[],reviewed=w?.geographicRelease;
    const count=(layer,kind)=>features.filter(f=>f.properties.layer===layer&&(!kind||kind(f.geometry.type))).length;
    const number=n=>n.toLocaleString("en-IN");
    const date=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}):"Not available";
    $("geo-stats").replaceChildren();$("geo-technical").replaceChildren();
    $("reviewed-geography").textContent=reviewed?"Reviewed map updates are included ("+number(reviewed.assets.length)+" approved records).":"No separately reviewed map corrections are included yet.";
    const usable=!!features.length&&!!w?.wardClipped&&!w.boundaryOnly;
    $("source-status").textContent=usable?"The map shows roads, buildings and public places recorded in OpenStreetMap.":features.length?"Map data is available, but the Ward 60 outline is not confirmed.":"Map details are not available right now.";
    $("source-date").textContent=features.length?"Map data dated "+date(w.vectors.timestamp)+(state.snapshot?.manifest.reused?" · earlier saved copy":"")+".":"No map data date available.";
    const polygons=type=>["Polygon","MultiPolygon"].includes(type);
    const roads=type=>["LineString","MultiLineString","Polygon","MultiPolygon"].includes(type);
    for(const [label,n] of [["Mapped road sections",count("road",roads)],["Mapped building records",count("building",polygons)],["Individually mapped trees",count("tree",t=>t==="Point")]]){
        const stat=node("div",undefined,"geo-stat");stat.append(node("strong",usable?number(n):"—"),node("span",label));$("geo-stats").append(stat);
    }
    const region=w?.regionalContext,assets=w?.sceneAssets;
    const rows=[
        ["Electoral outline",w?.ward?"3 October 2025 · approximate":"Unavailable"],
        ["Local map data",date(w?.vectors.timestamp)],
        ["Regional context",w?.contextExtended?"OpenFreeMap · prepared "+date(region?.preparedAt):"Local extract only"],
        ["Regional transport",w?.contextExtended?(region?.transport==="shards"?"Verified spatial files":"Complete snapshot"):"Not available"],
        ["Context map records",usable?number(w.contextFeatures?.length||0):"—"],
        ["Mapped building parts (local extract)",w?.architecture?number(w.architecture.stats.parts):"—"],
        ["3D building envelopes (ward and context)",w?.architecture?number(w.architecture.stats.rendered):"—"],
        ["Geographic review",reviewed?"Revision "+reviewed.revision+" · "+number(reviewed.retirements.length)+" retired records":"No reviewed release loaded"],
        ["Elevation",assets?.terrain?"Reviewed ground elevation":"Flat reference ground"],
        ["Satellite imagery",assets?.imagery?"Reviewed · "+date(assets.imagery.source.acquired):"Not published"],
        ["Building and road materials","Representative textures; not site photographs"]
    ];
    for(const [label,value] of rows){$("geo-technical").append(node("dt",label),node("dd",value));}
}

function bind() {
    navigation.bind();
    document.querySelectorAll("[data-page], [data-open-page]").forEach(button => {
        button.onclick = () => showPage(button.dataset.page || button.dataset.openPage);
    });
    document.querySelector(".brand").onclick = event => { event.preventDefault(); showPage("map"); };
    $("mode2d").onclick = () => changeMode("2d");
    $("mode3d").onclick = () => changeMode("3d");
    $("scene-style").onchange=()=>{state.sceneMode=$("scene-style").value;state.map?.setSceneMode?.(state.sceneMode);};
    $("scene-quality").onchange=()=>{state.sceneQuality=$("scene-quality").value;state.map?.setSceneQuality?.(state.sceneQuality);};
    $("load-vectors").onclick = loadMap;
    $("restore-layers").onclick = () => {
        state.layers = defaultLayers();
        state.map?.setLayers(state.layers);
        renderLayers();
    };
    $("clear-selection").onclick = clearSelection;
    $("map-layer-shortcut").onclick = () => {
        const details=$("map-layers");details.open=!details.open;
    };
    $("map-layers").ontoggle=()=>{$("map-layer-shortcut").setAttribute("aria-expanded",String($("map-layers").open));};
    $("map-inspect-selection").onclick = () => {$("map-inspection").hidden=!$("map-inspection").hidden;};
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
    $("private-report").href=reportURL().href;
    $("private-report").onclick=openReport;
    $("track-report").onclick=openTracking;
    $("close-reporting").onclick=()=>$("reporting-guide").close();
    if(GOOGLE_WEBAPP_URL){
        const link=$("open-google-board");link.href=GOOGLE_WEBAPP_URL+"?view=board";link.hidden=false;
        link.textContent="Google service board";
    }
}

async function init() {
    bind();
    renderLayers();
    if(location.hash==="#report"){openReport();return;}
    const initialPage = location.hash==="#privacy"?"data":"map";
    showPage(initialPage);
    if (isSecureContext && navigator.serviceWorker) {
        navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" }).catch(error =>
            console.warn("Offline cache:", error.message)
        );
    }
    const publicBoard = createPublicBoard(updateHotspots,locateCase);
    // The board and map load independently; a missing snapshot never blocks GIS.
    $("refresh-board").onclick=()=>publicBoard.load();
    publicBoard.load();
    await loadMap();
    if(location.hash==="#live")$("page-board").scrollIntoView({block:"nearest"});
}

init().catch(error => {
    status("Map could not initialise — retry");
    $("load-vectors").hidden = false;
    $("map-loading").hidden = true;
    console.error(error);
});
