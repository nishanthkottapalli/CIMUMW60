import {
    TAXONOMY,
    CAT,
    TEXT_ONLY,
    STATES,
    allowed,
    uuid,
    now,
    coord,
    requireThat,
    replay,
    duplicates,
    analytics,
    csv,
    geojson,
    resultMatches
} from "./domain.mjs";
import {
    Files,
    sha
} from "./files.mjs";
import {
    syntheticWorld,
    world as createWorld,
    membership,
    height
} from "./geography.mjs";
import {
    leafletMap,
    threeMap
} from "./maps.mjs";
import {
    imageBitmap,
    rectangle,
    flattened,
    png,
    requestFor
} from "./privacy.mjs";
import {
    fixtures
} from "./fixtures.mjs";
import {
    PUBLIC_SITE
} from "./site-mode.mjs";
import {
    loadPublishedBoundary, loadPublishedVectors, boundaryWorld
} from "./public-geography.mjs";

import { createReviewController } from "./review-controller.mjs";
import { syntheticEvidence } from "./synthetic-evidence.mjs";
import { createMapNavigation } from "./map-navigation.mjs";
import { defaultLayers } from "./map-style.mjs";
import { importIntake } from "./admin-import.mjs";

let reviewController;
let demoImage = null;
let mapMode = "synthetic";
let publicBoundary = null;
let publicVectors = null;
let onlineTiles = false;

const $ = id => document.getElementById(id), el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
};
let store, workspace = "evaluation", events = [], state, world, map, mode = "2d", selected = null, source = "manual", accuracy = null, view = "map", busy = false, follow = null, original = null, editing = null, resultContext = null, urls = [];
const navigation = createMapNavigation(() => map);
const mapLayers = defaultLayers();

function message(s, error = false) {
    $("status").textContent = s;
    $("status").classList.toggle("error", error);
}
function download(value, name, mime = "application/json") {
    const b = value instanceof Blob ? value: new Blob([typeof value === "string" ? value: JSON.stringify(value, null, 2) + "\n"], {
        type: mime
    }), u = URL.createObjectURL(b), a = el("a");
    a.href = u;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 1500);
}
function url(blob) {
    const u = URL.createObjectURL(blob);
    urls.push(u);
    return u;
}
function clearUrls() {
    urls.forEach(URL.revokeObjectURL);
    urls = [];
}
function button(text, fn) {
    const b = el("button", text);
    b.type = "button";
    b.onclick = () => run(fn);
    return b;
}
async function run(fn) {
    if (busy) return;
    busy = true;
    try {
        await fn();
    } catch (e) {
        message(e.message || String(e), true);
        console.error(e);
    } finally {
        busy = false;
    }
}
function fillSelect(id, items, all) {
    const s = $(id);
    s.replaceChildren();
    if (all) s.append(new Option(all, ""));
    for (const [v, t] of items) s.append(new Option(t, v));
}
function updateState() {
    state = replay(events, workspace);
    renderRegister();
    renderAnalytics();
    reviewController?.render();
    pins();
}
async function append(type, payload) {
    events = await store.append(type, payload, events.length);
    updateState();
}
function filtered(cat, status, q = "") {
    return state.records.filter(r => (!cat || r.category === cat) && (!status || r.status === status) && (!q || JSON.stringify([r.id, CAT[r.category].name, r.status, r.observations.map(o => o.note)]).toLowerCase().includes(q.toLowerCase())));
}
function pins() {
    if (!state || !map) return;
    const visibleRecords = mapMode === "ward" ? [] :
        filtered($("map-category").value, $("map-status").value);
    map.setIssues(visibleRecords, id => run(() => openCase(id)));
}
function selectPoint(p, f = null) {
    selected = coord(p);
    map?.setSelection?.(selected);
    $("selected").textContent = p[1].toFixed(6) + ", " + p[0].toFixed(6) + " · " + membership(p, world?.ward) + (f ? " · " + (f.properties.tags.name || f.id) + (f.properties.layer === "building" ? " · " + height(f.properties.tags).value + " m (" + height(f.properties.tags).source + ")": ""): "");
}
async function renderMap(preserveView = false) {
    const previousMap = map;
    const previousView = preserveView ? previousMap?.getView?.() : null;
    map = null;
    previousMap?.dispose();
    $("engine").textContent = "Loading map…";
    $("map").replaceChildren();
    try {
        const options = { onlineTiles: mapMode === "ward" && onlineTiles, view: previousView, onViewChange: navigation.update };
        map = mode === "3d" ? await threeMap($("map"), world, selectPoint, options) :
            await leafletMap($("map"), world, selectPoint, options);
    } catch (e) {
        if (mode === "3d") {
            mode = "2d";
            message("3D unavailable: " + e.message + "; returning to 2D", true);
            map = await leafletMap($("map"), world, selectPoint, { onlineTiles: mapMode === "ward" && onlineTiles, view: previousView, onViewChange: navigation.update });
        } else throw e;
    } $("engine").textContent = map.label;
    $("mode2d").classList.toggle("active", mode === "2d");
    $("mode3d").classList.toggle("active", mode === "3d");
    $("mode3d").disabled = !world || !!world.boundaryOnly;
    map.setLayers?.(mapLayers);
    map.setSelection?.(selected);
    navigation.update();
    pins();
}
function show(next) {
    view = next;
    document.querySelectorAll(".view").forEach(x => x.hidden = x.id !== "view-" + next);
    document.querySelectorAll("nav [data-view]").forEach(x => x.classList.toggle("active", x.dataset.view === next));
    if (next === "map" && map) {
        const visibleMap = map;
        requestAnimationFrame(() => {
            if (map === visibleMap) visibleMap.resize();
        });
    }
}
async function openWorkspace(w) {
    requireThat(w === "evaluation" || (!PUBLIC_SITE && w === "field"), "Public deployment is synthetic-only");
    clearUrls();
    const previousMap = map;
    map = null;
    previousMap?.dispose();
    $("engine").textContent = "Opening workspace…";
    $("workspace-badge").textContent = "Opening workspace";
    store = await Files.open(w);
    workspace = w;
    mapMode = w === "field" ? "field" : "synthetic";
    onlineTiles = false;
    events = await store.events();
    if (w === "evaluation" && !events.length) {
        await store.lock(async() => {
            const current = await store.events();
            if (!current.length) await store.saveEvents(fixtures());
        });
        events = await store.events();
    } const g = w === "evaluation" ? syntheticWorld(): await store.geography();
    world = g ? createWorld(g, {
        synthetic: w === "evaluation"
    }): null;
    selected = null;
    mode = "2d";
    $("workspace-note").textContent = w === "evaluation" ? "Synthetic geometry and observations. No real civic claims.": "Private on-device JSON and files. No upload without explicit export.";
    $("geo-label").textContent = world?.synthetic ? "Synthetic map — not actual Ward 60": world ? "Imported Ward 60 · " + world.vectors.features.length + " vectors · " + world.vectors.skipped + " parser skips": "No ward boundary loaded; membership unknown";
    $("selected").textContent = "Select a map point";
    show("map");
    updateState();
    await renderMap();
    $("workspace-badge").textContent = w === "evaluation" ? "SYNTHETIC EVALUATION" : "PRIVATE FIELD";
    syncMapControls();
    message("Workspace opened: " + w);
}
// Real geography and synthetic observation fixtures must not share a map layer.
function syncMapControls() {
    const viewingWard = mapMode === "ward";
    $("ward-map").classList.toggle("active", viewingWard || mapMode === "field");
    $("demo-map").classList.toggle("active", mapMode === "synthetic");
    $("load-vectors").hidden = mapMode === "synthetic";
    $("osm-tiles").hidden = !viewingWard;
    $("osm-tiles").textContent = onlineTiles ? "Hide online basemap" : "Show online basemap";
    $("new-report").disabled = viewingWard || !store;
    $("map-category").disabled = viewingWard;
    $("map-status").disabled = viewingWard;
    $("map-source").textContent = mapMode === "synthetic"
        ? "Synthetic geometry and simulated observations"
        : viewingWard
            ? "2025 electoral boundary · public geography only · no report markers"
            : "Private field geography · local vectors only";
}

function geographyLabel() {
    if (!world) return "Ward boundary not loaded; retry or import authorised data";
    if (world.synthetic) return "Synthetic map — not actual Ward 60";
    if (world.boundaryOnly) return "Ward 60 · 3 Oct 2025 · approximate boundary · vectors not loaded";
    return "Ward 60 · " + world.vectors.features.length +
        (world.vectors.tileDerived ? " OSM vectors (tile-derived display)" : " OSM vectors") +
        " · " + world.vectors.skipped + " parser skips";
}

async function openWardMap() {
    mapMode = "ward";
    mode = "2d";
    selected = null;
    onlineTiles = true;
    world = null;
    syncMapControls();
    show("map");
    $("selected").textContent = "Public geography only — no civic evidence";
    $("geo-label").textContent = "Loading the October 2025 Ward 60 boundary…";
    message("Loading public map; no private location is transmitted.");

    // Display the public basemap immediately, even if boundary download is slow.
    await renderMap();

    try {
        publicBoundary = publicBoundary || await loadPublishedBoundary();
        world = boundaryWorld(publicBoundary);
        $("geo-label").textContent = geographyLabel();
        await renderMap();
        message("Verified publisher boundary loaded. Checking local OSM snapshot…");

        try {
            publicVectors = publicVectors ||
                await loadPublishedVectors(publicBoundary, { snapshotOnly: true });
        } catch {
            publicVectors = null;
        }
        if (publicVectors) {
            world = createWorld(publicVectors);
            onlineTiles = false;
            $("geo-label").textContent = geographyLabel();
            await renderMap();
            message("Ward 60 boundary and OSM vectors loaded. 2D and 3D are available.");
        } else {
            message("Ward 60 boundary loaded. Online basemap only; vector snapshot unavailable. Load 3D / OSM vectors to retry.");
        }
        syncMapControls();
    } catch (error) {
        $("geo-label").textContent = "Boundary unavailable — basemap is not a ward outline";
        message("Publisher boundary unavailable: " + error.message +
            ". Retry Ward 60 map or load authorised geography locally.", true);
    }
}

async function loadVectors() {
    if (mapMode === "field") {
        requireThat(!PUBLIC_SITE && workspace === "field", "Private field workspace required");
        const geography = await store.geography();
        requireThat(geography, "Use Workspace → Load published geography into field workspace");
        world = createWorld(geography);
    } else {
        requireThat(mapMode === "ward", "Open the real Ward 60 map first");
        publicBoundary = publicBoundary || await loadPublishedBoundary();
        message("Loading OpenStreetMap vectors for the fixed ward extent…");
        publicVectors = await loadPublishedVectors(publicBoundary);
        world = createWorld(publicVectors);
    }
    $("geo-label").textContent = geographyLabel();
    if (mapMode === "ward") onlineTiles = false;
    await renderMap();
    syncMapControls();
    message("OSM vectors ready — 2D and 3D are available.");
}

async function loadFieldGeography() {
    requireThat(!PUBLIC_SITE && workspace === "field", "Private field workspace required");
    requireThat($("geo-consent").checked, "Review the boundary reuse note first");
    message("Retrieving only the fixed public Ward 60 geographic extent…");
    const boundary = await loadPublishedBoundary();
    const geography = await loadPublishedVectors(boundary);
    await store.putGeography(geography);
    await openWorkspace("field");
}

function renderRegister() {
    const out = $("register");
    out.replaceChildren();
    const rows = filtered($("filter-category").value, $("filter-status").value, $("search").value);
    out.append(el("p", rows.length + " matching records"));
    for (const r of rows.slice(0, 300)) {
        const box = el("div", undefined, "record"), info = el("div");
        info.append(el("strong", r.category + " · " + CAT[r.category].name), el("small", r.status + " · " + r.observations.length + " observations · " + r.location.map(v => v.toFixed(5)).join(", ")));
        box.append(info, button("Open", () => openCase(r.id)));
        out.append(box);
    } if (rows.length > 300) out.append(el("p", "Showing 300; narrow the filters."));
}
function renderAnalytics() {
    const a = analytics(state.records, state.inspections), m = $("metrics");
    m.replaceChildren();
    for (const [k, v] of [["Records", a.total], ["Included", a.included], ["Outstanding", a.open], ["Verified", a.verified], ["Verified rate", a.rate === null ? "—": (a.rate * 100).toFixed(1) + "%"], ["Median days", a.medianDays === null ? "—": a.medianDays.toFixed(1)], ["Ever reopened", a.reopened], ["Inspections", a.inspections]]) {
        const d = el("div", undefined, "metric");
        d.append(el("small", k), el("strong", String(v)));
        m.append(d);
    } const c = $("charts");
    c.replaceChildren(el("h3", "Included issues by category"));
    for (const t of TAXONOMY) {
        const row = el("div", undefined, "chart-row"), bar = el("div", undefined, "bar"), fill = el("span");
        fill.style.width = (100 * a.byCategory[t.id] / Math.max(1, ...Object.values(a.byCategory))) + "%";
        bar.append(fill);
        row.append(el("span", t.id + " " + t.name), bar, el("span", String(a.byCategory[t.id])));
        c.append(row);
    } $("hotspots").replaceChildren(...a.hotspots.map(x => el("p", x.cell + " · " + x.issues + " issues · " + x.inspections + " inspections")));
}
function categoryFields() {
    const cat = CAT[$("category").value];
    $("category-hint").textContent = TEXT_ONLY.has(cat.id) ? "Text only. Do not capture or identify people.": "Capture physical conditions only from a safe public position. Media optional; privacy review required before export.";
    const canCapture = !PUBLIC_SITE && workspace === "field" && !TEXT_ONLY.has(cat.id);
    $("photos-label").hidden = !canCapture;
    $("photos").disabled = !canCapture;
    if (!canCapture) $("photos").value = "";
    $("attach-demo-image").hidden = PUBLIC_SITE || workspace !== "evaluation" || TEXT_ONLY.has(cat.id);
    if (TEXT_ONLY.has(cat.id)) demoImage = null;
    $("demo-image-status").textContent = demoImage ? "Generated synthetic image attached" : "";
    $("extra-fields").replaceChildren(...cat.fields.map((f, i) => {
        const l = el("label", f), input = el("input");
        input.id = "extra-" + i;
        input.maxLength = 500;
        input.disabled = PUBLIC_SITE;
        l.append(input);
        return l;
    }));
    suggest();
}
function locationFromInputs() {
    requireThat($("lat").value.trim() && $("lon").value.trim(), "Choose coordinates");
    return coord([Number($("lon").value), Number($("lat").value)]);
}
function suggest() {
    try {
        const p = locationFromInputs(), at = new Date($("observed").value).toISOString();
        $("location-info").textContent = "Membership: " + membership(p, world?.ward) + (accuracy === null ? "": " · GPS accuracy ±" + Math.round(accuracy) + " m");
        const d = follow ? []: duplicates(state.records, $("category").value, p, at);
        $("duplicates").replaceChildren(el("h3", "Possible related issues"), ...(d.length ? d.map(x => button(CAT[$("category").value].name + " · " + x.distance.toFixed(1) + " m — open case", () => {
            $("report-dialog").close();
            return openCase(x.id);
        })): [el("p", "No candidate at the configured spatial/time threshold.")]));
    } catch {
        $("location-info").textContent = "Select or enter a location.";
    }
}
function openReport(r = null) {
    requireThat(store && mapMode !== "ward", "Open writable synthetic demo or private field workspace first");
    if (workspace === "field") requireThat(world && !world.synthetic && !world.boundaryOnly,
        "Load verified Ward 60 geography in Workspace before reporting");
    demoImage = null;
    follow = r;
    source = selected ? "map": "manual";
    accuracy = null;
    $("report").reset();
    $("category").disabled = !!r;
    $("severity").disabled = !!r;
    $("draft").hidden = !!r;
    $("report-title").textContent = r ? "Follow-up observation": "New observation";
    if (r) {
        $("category").value = r.category;
        $("severity").value = r.severity;
    } $("observed").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const p = r ? r.observations.at(- 1).location : (selected || (PUBLIC_SITE ? [72.8246, 19.1431] : null));
    $("lat").readOnly = PUBLIC_SITE;
    $("lon").readOnly = PUBLIC_SITE;
    $("note").readOnly = PUBLIC_SITE;
    if (PUBLIC_SITE) $("note").value = "Synthetic demonstration observation — not an actual civic condition";
    if (p) {
        $("lat").value = p[1];
        $("lon").value = p[0];
    } categoryFields();
    $("report-dialog").showModal();
}
async function saveReport(draft = false) {
    requireThat(mapMode !== "ward", "Public geography is view-only");
    const category = $("category").value, p = locationFromInputs(), at = new Date($("observed").value).toISOString(), media = [], files = [...$("photos").files];
    requireThat(files.length <= 4 && (!TEXT_ONLY.has(category) || files.length === 0) &&
        (workspace === "field" && !PUBLIC_SITE || files.length === 0), "Invalid photographs");
    const boundaryStatus = membership(p, world?.ward);
    requireThat(world && (boundaryStatus === "inside" || boundaryStatus === "boundary"),
        "Select a point within the currently loaded ward or synthetic test boundary");
    const fields = Object.fromEntries(CAT[category].fields.map((f, i) => [f, $("extra-" + i).value]));
    requireThat($("note").value.trim(), "Observation is required");
    if (demoImage && workspace === "evaluation" && !PUBLIC_SITE && !TEXT_ONLY.has(category)) {
        media.push(await store.putImage(demoImage));
    }
    for (const f of files) {
        const b = await imageBitmap(f);
        b.close();
        media.push(await store.putImage(f));
    } const o = {
        id: uuid(),
        at,
        condition: $("condition").value,
        note: PUBLIC_SITE ? "Synthetic demonstration observation — not an actual civic condition" : $("note").value.trim(),
        location: p,
        accuracy,
        source,
        fields: PUBLIC_SITE ? {} : fields,
        media: [...new Set(media)]
    };
    if (follow) await append("observation", {
        issue_id: follow.id,
        observation: o
    });
    else await append("create", {
        issue_id: uuid(),
        category,
        severity: $("severity").value,
        status: draft ? "draft": "recorded",
        observation: o
    });
    $("report-dialog").close();
    message("Observation saved to local JSON and image files.");
}
async function openCase(id) {
    const r = state.records.find(r => r.id === id);
    requireThat(r, "Issue not found");
    clearUrls();
    $("case-title").textContent = r.category + " · " + CAT[r.category].name;
    const body = $("case-body");
    body.replaceChildren(el("p", r.status + " · " + r.severity + " · " + r.id), button("Show on map", () => {
        $("case-dialog").close();
        show("map");
        if (mapMode === "ward") return openWorkspace("evaluation").then(() => { map.focus(r.location); selectPoint(r.location); });
        map.focus(r.location);
        selectPoint(r.location);
    }), button("Add follow-up", () => {
        $("case-dialog").close();
        openReport(r);
    }));
    for (const o of r.observations) {
        const box = el("article", undefined, "observation");
        box.append(el("strong", o.condition + " · " + o.at), el("p", o.note), el("small", o.location.map(v => v.toFixed(6)).join(", ")), el("p", Object.entries(o.fields).map(([k, v]) => k + ": " + v).join(" · ")));
        for (const h of o.media) {
            const f = await store.image(h), img = el("img");
            img.src = url(f);
            img.alt = "Local evidence";
            box.append(img, button("Check integrity", async() => {
                await store.image(h);
                message("Original hash verified.");
            }), button("Privacy edit", () => openPrivacy(r, o, h)));
        } body.append(box);
    } const history = el("p", r.history.map(h => (h.from || "initial") + " → " + h.to + " · " + h.at).join("\n"), "history");
    body.append(el("h3", "History"), history);
    const choices = allowed(r.status);
    if (choices.length) {
        const select = el("select");
        choices.forEach(s => select.append(new Option(s, s)));
        const reason = el("input");
        reason.placeholder = "Reason for transition";
        const target = el("select");
        target.append(new Option("Select duplicate target (if applicable)", ""));
        state.records.filter(x => x.id !== r.id && x.category === r.category).forEach(x => target.append(new Option(x.id.slice(0, 8) + " · " + x.status, x.id)));
        body.append(el("h3", "Lifecycle"), select, reason, target, button("Apply reviewed transition", async() => {
            await append("transition", {
                issue_id: r.id,
                to: select.value,
                reason: reason.value,
                target: target.value
            });
            await openCase(r.id);
        }));
    } const a = state.approvals.filter(x => x.issue_id === id);
    if (a.length) {
        body.append(el("h3", "Approved processing packages"));
        for (const p of a) body.append(button("Re-export approved " + p.package_id.slice(0, 8), async() => {
            const b = await store.image(p.image_sha256);
            const req = await requestFor(p.category, new Blob([b], {
                type: "image/png"
            }), workspace === "evaluation", true);
            req.package_id = p.package_id;
            download(req, p.package_id + ".processing-request.json");
        }));
        if (!PUBLIC_SITE && r.category === "R01") {
            for (const approved of a) {
                body.append(button("Label approved derivative for training " +
                    approved.package_id.slice(0, 8), () => reviewController.openTraining(approved)));
                if (state.trainingApprovals.some(item => item.package_id === approved.package_id)) {
                    body.append(button("Revoke local training approval " +
                        approved.package_id.slice(0, 8), async () => {
                        if (!confirm("Revoke future local training exports? Already exported copies are not deleted.")) return;
                        await append("training_revocation", {
                            package_id: approved.package_id, reason: "Operator revoked permission"
                        });
                        await openCase(r.id);
                    }));
                }
            }
        }
    } const rev = state.reviews.filter(x => x.issue_id === id);
    if (rev.length) {
        body.append(el("h3", "Human review history"));
        for (const v of rev) body.append(el("p", v.decision + " · " + v.reason));
    } if (!$("case-dialog").open) $("case-dialog").showModal();
}
let tool = "crop", start = null;
async function openPrivacy(r, o, h) {
    requireThat(!PUBLIC_SITE && !TEXT_ONLY.has(r.category), "Real media processing is local-only");
    original = {
        r,
        o,
        h,
        bitmap: await imageBitmap(await store.image(h))
    };
    const b = original.bitmap, scale = Math.min(1, 900 / b.width, 650 / b.height), c = $("edit-canvas");
    c.width = Math.round(b.width * scale);
    c.height = Math.round(b.height * scale);
    editing = {
        crop: [0, 0, b.width, b.height],
        masks: [],
        scale,
        revision: 0,
        preview: null
    };
    $("case-dialog").close();
    drawEdit();
    invalidateApproval();
    $("privacy-dialog").showModal();
}
function invalidateApproval() {
    if (editing) { editing.preview = null; editing.revision++; }
    $("final-preview").hidden = true;
    $("privacy-confirm").checked = false;
    $("privacy-confirm").disabled = true;
    $("approve-export").disabled = true;
}
function drawEdit() {
    const c = $("edit-canvas"), ctx = c.getContext("2d"), s = editing.scale;
    ctx.drawImage(original.bitmap, 0, 0, c.width, c.height);
    ctx.fillStyle = "#111";
    for (const r of editing.masks) ctx.fillRect(...r.map(x => x * s));
    ctx.strokeStyle = "#63e3ca";
    ctx.lineWidth = 2;
    ctx.strokeRect(...editing.crop.map(x => x * s));
}
function editPoint(e) {
    const c = $("edit-canvas"), r = c.getBoundingClientRect();
    return [(e.clientX - r.left) * c.width / r.width / editing.scale, (e.clientY - r.top) * c.height / r.height / editing.scale];
}
async function preparePreview() {
    const session = editing;
    const revision = session.revision;
    const canvas = flattened(original.bitmap, session.crop, session.masks);
    const b = await png(canvas);
    requireThat(editing === session && session.revision === revision, "Evidence changed; prepare another preview");
    requireThat(b.size <= 8 * 1024 * 1024, "Derivative too large");
    editing.preview = b;
    $("final-preview").src = url(b);
    $("final-preview").hidden = false;
    $("privacy-confirm").checked = false;
    $("privacy-confirm").disabled = false;
    $("approve-export").disabled = true;
}
async function approveExport() {
    requireThat(editing.preview && $("privacy-confirm").checked, "Review exact final pixels first");
    const session = editing;
    const revision = session.revision;
    const evidence = original;
    const preview = session.preview;
    const req = await requestFor(evidence.r.category, preview, workspace === "evaluation", true);
    const h = await store.putImage(preview);
    requireThat(editing === session && revision === session.revision && $("privacy-confirm").checked && h === req.image_sha256,
        "Image or approval changed; review the current preview again");
    await append("privacy_approval", {
        issue_id: evidence.r.id,
        observation_id: evidence.o.id,
        original_sha256: evidence.h,
        category: req.category,
        image_sha256: h,
        package_id: req.package_id,
        privacy_approved: true
    });
    download(req, req.package_id + ".processing-request.json");
    $("privacy-dialog").close();
    original?.bitmap.close();
    original = null;
    editing = null;
    message("Approved derivative exported. Upload only to private MLOps.");
}
async function pickJSON(max = 140 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const f = $("file-picker");
        f.value = "";
        f.oncancel = () => resolve(null);
        f.onchange = async() => {
            try {
                const file = f.files[0];
                if (!file) {
                    resolve(null);
                    return;
                } requireThat(file.size <= max, "File too large");
                resolve(JSON.parse(await file.text()));
            } catch (e) {
                reject(e);
            }
        };
        f.click();
    });
}
function bind() {
    navigation.bind();
    document.querySelectorAll("[data-map-layer]").forEach(input => {
        input.addEventListener("change", () => {
            mapLayers[input.dataset.mapLayer] = input.checked;
            map?.setLayers?.(mapLayers);
        });
    });
    const categories = TAXONOMY.map(c => [c.id, c.id + " — " + c.name]), states = STATES.map(s => [s, s]);
    for (const id of ["map-category", "filter-category"]) fillSelect(id, categories, "All categories");
    for (const id of ["map-status", "filter-status"]) fillSelect(id, states, "All statuses");
    fillSelect("category", categories);
    fillSelect("correct-category", categories.filter(([id]) => !TEXT_ONLY.has(id)));
    document.querySelectorAll("nav [data-view]").forEach(b => b.onclick = () => show(b.dataset.view));
    document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => $(b.dataset.close).close());
    for (const id of ["map-category", "map-status"]) $(id).onchange = pins;
    for (const id of ["filter-category", "filter-status", "search"]) $(id).oninput = renderRegister;
    $("ward-map").onclick = () => run(openWardMap);
    $("demo-map").onclick = () => run(() => openWorkspace("evaluation"));
    $("load-vectors").onclick = () => run(loadVectors);
    $("osm-tiles").onclick = () => {
        if (mapMode !== "ward") return;
        onlineTiles = !onlineTiles;
        map?.setOnlineTiles?.(onlineTiles);
        syncMapControls();
    };
    $("download-geography").disabled = PUBLIC_SITE;
    $("download-geography").onclick = () => run(loadFieldGeography);
    $("new-report").onclick = () => run(() => openReport());
    $("mode2d").onclick = () => run(async() => {
        mode = "2d";
        await renderMap(true);
    });
    $("mode3d").onclick = () => run(async() => {
        mode = "3d";
        await renderMap(true);
    });
    $("zoom-selected").onclick = () => selected && map?.focus(selected);
    $("evaluation").onclick = () => run(() => openWorkspace("evaluation"));
    $("field").disabled = PUBLIC_SITE;
    $("import-community").onclick = () => run(async () => {
        requireThat(workspace === "field" && world?.ward && mapMode === "field", "Open private field workspace with geography");
        const batch = await pickJSON(110 * 1024 * 1024);
        if (!batch) return;
        const imported = await importIntake(batch, store, world.ward, events.length);
        events = imported.events;
        updateState();
        show("register");
        message(imported.imported + " anonymous reports imported as unverified drafts. Review before recording.");
    });
    $("field").onclick = () => run(() => openWorkspace("field"));
    $("reset-evaluation").onclick = () => run(async() => {
        requireThat(workspace === "evaluation", "Evaluation only");
        if (confirm("Replace synthetic observations with initial fixtures?")) {
            await store.restore({
                schema: "cimumw60.backup.v1",
                workspace,
                events: fixtures(),
                images: {},
                geography: null
            }, () => {});
            await openWorkspace(workspace);
        }
    });
    $("category").onchange = categoryFields;
    $("attach-demo-image").onclick = () => run(async () => {
        requireThat(!PUBLIC_SITE && workspace === "evaluation" && !TEXT_ONLY.has($("category").value),
            "Synthetic local image only");
        demoImage = await syntheticEvidence();
        $("demo-image-status").textContent = "Generated synthetic image attached";
    });
    for (const id of ["lat", "lon", "observed"]) $(id).oninput = () => {
        if (id !== "observed") {
            source = "manual";
            accuracy = null;
        } suggest();
    };
    $("gps").disabled = PUBLIC_SITE;
    $("gps").onclick = () => run(async() => {
        requireThat(workspace === "field" && !PUBLIC_SITE && navigator.geolocation, "GPS only in private field workspace");
        const p = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0
        }));
        $("lat").value = p.coords.latitude;
        $("lon").value = p.coords.longitude;
        accuracy = p.coords.accuracy;
        source = "gps";
        suggest();
    });
    $("report").onsubmit = e => {
        e.preventDefault();
        run(() => saveReport());
    };
    $("draft").onclick = () => run(() => saveReport(true));
    $("load-geography").disabled = PUBLIC_SITE;
    $("load-geography").onclick = () => run(async() => {
        requireThat(workspace === "field" && $("geo-consent").checked, "Field workspace and permission confirmation required");
        const [b, o] = [$("boundary").files[0], $("osm").files[0]];
        requireThat(b && o && b.size + o.size <= 60 * 1024 * 1024, "Select bounded GeoJSON and OSM JSON");
        const g = {
            boundary: JSON.parse(await b.text()),
            osm: JSON.parse(await o.text())
        };
        createWorld(g);
        await store.putGeography(g);
        await openWorkspace(workspace);
    });
    $("backup").onclick = () => run(async() => {
        if (confirm("Export private originals and precise locations? Keep this file offline.")) download(await store.backup(), workspace + ".observation-backup.json");
    });
    $("restore").disabled = PUBLIC_SITE;
    $("restore").onclick = () => run(async() => {
        requireThat(!PUBLIC_SITE, "Backup restore is local-only");
        const b = await pickJSON();
        if (b && confirm("Replace the current workspace? Export a backup first.")) {
            await store.restore(b, g => createWorld(g));
            await openWorkspace(workspace);
        }
    });
    $("csv").onclick = () => download(csv(state.records), workspace + "-issues.csv", "text/csv");
    $("geojson").onclick = () => download(geojson(state.records), workspace + "-issues.geojson");
    $("events").onclick = () => download({
        schema: "cimumw60.events.v1",
        workspace,
        events
    }, workspace + "-events.json");
    $("inspection").onclick = () => run(async() => {
        requireThat(mapMode !== "ward", "Public geography is view-only");
        requireThat(selected && world && ["inside", "boundary"].includes(membership(selected, world.ward)),
            "Select inspection point within the current boundary");
        const note = PUBLIC_SITE ? "Synthetic inspection" : prompt("Inspection note; no personal details");
        if (note) await append("inspection", {
            location: selected,
            note
        });
    });
    $("crop-tool").onclick = () => {
        tool = "crop";
        $("crop-tool").classList.add("active");
        $("mask-tool").classList.remove("active");
    };
    $("mask-tool").onclick = () => {
        tool = "mask";
        $("mask-tool").classList.add("active");
        $("crop-tool").classList.remove("active");
    };
    $("clear-masks").onclick = () => {
        editing.crop = [0, 0, original.bitmap.width, original.bitmap.height];
        editing.masks = [];
        invalidateApproval();
        drawEdit();
    };
    const c = $("edit-canvas");
    c.onpointerdown = e => {
        start = editPoint(e);
        c.setPointerCapture(e.pointerId);
    };
    c.onpointerup = e => {
        if (!start) return;
        const r = rectangle(start, editPoint(e), original.bitmap.width, original.bitmap.height);
        start = null;
        if (r[2] < 2 || r[3] < 2) return;
        if (tool === "crop") editing.crop = r;
        else editing.masks.push(r);
        invalidateApproval();
        drawEdit();
    };
    c.onpointercancel = () => start = null;
    $("preview-derivative").onclick = () => run(preparePreview);
    $("privacy-confirm").onchange = () => $("approve-export").disabled = !$("privacy-confirm").checked || !editing?.preview;
    $("approve-export").onclick = () => run(approveExport);
    $("import-result").disabled = PUBLIC_SITE;
    $("export-pending").disabled = PUBLIC_SITE;

    $("export-pending").onclick = () => run(async () => {
        requireThat(!PUBLIC_SITE, "Approved evidence export is local-only");
        const reviewed = new Set([...state.reviews.map(item => item.result.package_id),
            ...(state.processingResults || []).map(item => item.result.package_id)]);
        const pending = state.approvals.filter(item => !reviewed.has(item.package_id));
        requireThat(pending.length > 0, "No approved unreviewed requests");
        requireThat(pending.length <= 100, "Export smaller approved batches");
        const requests = [];
        for (const approval of pending) {
            const file = await store.image(approval.image_sha256);
            const request = await requestFor(
                approval.category, new Blob([file], { type: "image/png" }),
                workspace === "evaluation", true
            );
            request.package_id = approval.package_id;
            requests.push(request);
        }
        const envelope = { schema: "cimumw60.request-batch.v1", requests };
        requireThat(JSON.stringify(envelope).length <= 128 * 1024 * 1024, "Export a smaller approved batch");
        download(envelope, "approved.processing-batch.json");
        message("Approved pending request batch exported. Use private MLOps or local processing.");
    });
    $("privacy-dialog").addEventListener("close", () => {
        if (original) {
            original.bitmap.close();
            original = null;
            editing = null;
        }
    });
    reviewController = createReviewController({
        publicSite: PUBLIC_SITE,
        getState: () => state,
        getStore: () => store,
        getWorkspace: () => workspace,
        append, run, pickJSON, download, message
    });
    reviewController.bind();
}
async function init() {
    bind();
    try {
        await openWorkspace("evaluation");
    } catch (error) {
        if (!PUBLIC_SITE) throw error;
        // OPFS is not a prerequisite for a read-only public map.
        store = null;
        workspace = "evaluation";
        events = fixtures();
        state = replay(events, workspace);
        $("workspace-badge").textContent = "READ-ONLY PUBLIC MAP";
        $("workspace-note").textContent = "Browser file storage is unavailable.";
        renderRegister();
        renderAnalytics();
        reviewController?.render();
        for (const id of ["demo-map", "evaluation", "reset-evaluation", "backup",
            "restore", "inspection", "new-report", "import-result", "export-pending"]) {
            $(id).disabled = true;
        }
        message("Private storage unavailable; public geography remains available.", true);
    }
    if (PUBLIC_SITE) await run(openWardMap);
    if (isSecureContext && "serviceWorker" in navigator) {
        try {
            await navigator.serviceWorker.register("./service-worker.js");
            $("offline").textContent = "Service worker registered; reopen after offline cache is ready.";
        } catch (e) {
            $("offline").textContent = "Offline setup failed: " + e.message;
        }
    } else $("offline").textContent = "Use HTTPS or localhost for OPFS and offline support.";
}
init().catch (e => message(e.message, true));
