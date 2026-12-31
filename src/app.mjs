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
const $ = id => document.getElementById(id), el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
};
let store, workspace = "evaluation", events = [], state, world, map, mode = "2d", selected = null, source = "manual", accuracy = null, view = "map", busy = false, follow = null, original = null, editing = null, resultContext = null, urls = [];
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
    if (state && map) map.setIssues(filtered($("map-category").value, $("map-status").value), id => run(() => openCase(id)));
}
function selectPoint(p, f = null) {
    selected = coord(p);
    $("selected").textContent = p[1].toFixed(6) + ", " + p[0].toFixed(6) + " · " + membership(p, world?.ward) + (f ? " · " + (f.properties.tags.name || f.id) + (f.properties.layer === "building" ? " · " + height(f.properties.tags).value + " m (" + height(f.properties.tags).source + ")": ""): "");
}
async function renderMap() {
    const previousMap = map;
    map = null;
    previousMap?.dispose();
    $("engine").textContent = "Loading map…";
    $("map").replaceChildren();
    try {
        map = mode === "3d" ? await threeMap($("map"), world, selectPoint): await leafletMap($("map"), world, selectPoint);
    } catch (e) {
        if (mode === "3d") {
            mode = "2d";
            message("3D unavailable: " + e.message + "; returning to 2D", true);
            map = await leafletMap($("map"), world, selectPoint);
        } else throw e;
    } $("engine").textContent = map.label;
    $("mode2d").classList.toggle("active", mode === "2d");
    $("mode3d").classList.toggle("active", mode === "3d");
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
    message("Workspace opened: " + w);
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
    $("photos-label").hidden = TEXT_ONLY.has(cat.id);
    if (TEXT_ONLY.has(cat.id)) $("photos").value = "";
    $("extra-fields").replaceChildren(...cat.fields.map((f, i) => {
        const l = el("label", f), input = el("input");
        input.id = "extra-" + i;
        input.maxLength = 500;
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
    const p = r ? r.observations.at(- 1).location: selected;
    if (p) {
        $("lat").value = p[1];
        $("lon").value = p[0];
    } categoryFields();
    $("report-dialog").showModal();
}
async function saveReport(draft = false) {
    const category = $("category").value, p = locationFromInputs(), at = new Date($("observed").value).toISOString(), media = [], files = [...$("photos").files];
    requireThat(files.length <= 4 && (!TEXT_ONLY.has(category) || files.length === 0), "Invalid photographs");
    const fields = Object.fromEntries(CAT[category].fields.map((f, i) => [f, $("extra-" + i).value]));
    requireThat($("note").value.trim(), "Observation is required");
    for (const f of files) {
        const b = await imageBitmap(f);
        b.close();
        media.push(await store.putImage(f));
    } const o = {
        id: uuid(),
        at,
        condition: $("condition").value,
        note: $("note").value.trim(),
        location: p,
        accuracy,
        source,
        fields,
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
    } const rev = state.reviews.filter(x => x.issue_id === id);
    if (rev.length) {
        body.append(el("h3", "Human review history"));
        for (const v of rev) body.append(el("p", v.decision + " · " + v.reason));
    } if (!$("case-dialog").open) $("case-dialog").showModal();
}
let tool = "crop", start = null;
async function openPrivacy(r, o, h) {
    requireThat(!TEXT_ONLY.has(r.category), "Text-only category");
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
        preview: null
    };
    $("case-dialog").close();
    drawEdit();
    invalidateApproval();
    $("privacy-dialog").showModal();
}
function invalidateApproval() {
    if (editing) editing.preview = null;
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
    const canvas = flattened(original.bitmap, editing.crop, editing.masks), b = await png(canvas);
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
    const req = await requestFor(original.r.category, editing.preview, workspace === "evaluation", true), h = await store.putImage(editing.preview);
    requireThat(h === req.image_sha256, "Image changed");
    await append("privacy_approval", {
        issue_id: original.r.id,
        observation_id: original.o.id,
        original_sha256: original.h,
        category: req.category,
        image_sha256: h,
        package_id: req.package_id,
        privacy_approved: true
    });
    download(req, req.package_id + ".processing-request.json");
    $("privacy-dialog").close();
    original.bitmap.close();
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
let correction = null, reviewStart = null;
async function importResult() {
    const r = await pickJSON(8 * 1024 * 1024);
    if (!r) return;
    const a = state.approvals.find(x => x.package_id === r.package_id);
    resultMatches(r, a || {});
    const b = await imageBitmap(await store.image(a.image_sha256));
    resultContext = {
        r,
        a,
        b
    };
    correction = null;
    $("review-reason").value = "";
    $("correct-category").value = a.category;
    $("decision").value = "accepted";
    $("machine-output").textContent = JSON.stringify(r, null, 2);
    $("review-image").hidden = true;
    const c = $("annotation"), s = Math.min(1, 900 / b.width, 600 / b.height);
    c.width = Math.round(b.width * s);
    c.height = Math.round(b.height * s);
    drawReview();
    $("review-dialog").showModal();
}
function drawReview() {
    const {
        r,
        b
    } = resultContext, c = $("annotation"), ctx = c.getContext("2d");
    ctx.drawImage(b, 0, 0, c.width, c.height);
    ctx.strokeStyle = "#60dfc5";
    ctx.lineWidth = 2;
    for (const s of r.suggestions) {
        if (Array.isArray(s.bbox) && s.bbox.length === 4 && s.bbox.every(x => Number.isFinite(x) && x >= 0 && x <= 1)) {
            const [x, y, x2, y2] = s.bbox;
            ctx.strokeRect(x * c.width, y * c.height, (x2 - x) * c.width, (y2 - y) * c.height);
        }
    } if (correction) {
        ctx.strokeStyle = "#ffc777";
        const [x, y, x2, y2] = correction;
        ctx.strokeRect(x * c.width, y * c.height, (x2 - x) * c.width, (y2 - y) * c.height);
    }
}
function reviewPoint(e) {
    const c = $("annotation"), r = c.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
}
async function saveReview() {
    const {
        r,
        a,
        b
    } = resultContext;
    await append("evidence_review", {
        issue_id: a.issue_id,
        result: r,
        decision: $("decision").value,
        reason: $("review-reason").value,
        corrected_category: $("correct-category").value,
        corrected_bbox: correction
    });
    $("review-dialog").close();
    b.close();
    resultContext = null;
    message("Human decision recorded separately. Civic state unchanged.");
}
function bind() {
    const categories = TAXONOMY.map(c => [c.id, c.id + " — " + c.name]), states = STATES.map(s => [s, s]);
    for (const id of ["map-category", "filter-category"]) fillSelect(id, categories, "All categories");
    for (const id of ["map-status", "filter-status"]) fillSelect(id, states, "All statuses");
    fillSelect("category", categories);
    fillSelect("correct-category", categories.filter(([id]) => !TEXT_ONLY.has(id)));
    document.querySelectorAll("nav [data-view]").forEach(b => b.onclick = () => show(b.dataset.view));
    document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => $(b.dataset.close).close());
    for (const id of ["map-category", "map-status"]) $(id).onchange = pins;
    for (const id of ["filter-category", "filter-status", "search"]) $(id).oninput = renderRegister;
    $("new-report").onclick = () => run(() => openReport());
    $("mode2d").onclick = () => run(async() => {
        mode = "2d";
        await renderMap();
    });
    $("mode3d").onclick = () => run(async() => {
        mode = "3d";
        await renderMap();
    });
    $("zoom-selected").onclick = () => selected && map?.focus(selected);
    $("evaluation").onclick = () => run(() => openWorkspace("evaluation"));
    $("field").disabled = PUBLIC_SITE;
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
    $("restore").onclick = () => run(async() => {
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
        requireThat(selected, "Select inspection point on map");
        const note = prompt("Inspection note; no personal details");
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
    $("import-result").onclick = () => run(importResult);
    $("save-review").onclick = () => run(saveReview);
    const rc = $("annotation");
    rc.onpointerdown = e => {
        reviewStart = reviewPoint(e);
        rc.setPointerCapture(e.pointerId);
    };
    rc.onpointerup = e => {
        if (!reviewStart) return;
        const a = reviewStart, b = reviewPoint(e);
        reviewStart = null;
        correction = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
        drawReview();
    };
    $("privacy-dialog").addEventListener("close", () => {
        if (original) {
            original.bitmap.close();
            original = null;
            editing = null;
        }
    });
    $("review-dialog").addEventListener("close", () => {
        if (resultContext) {
            resultContext.b.close();
            resultContext = null;
        }
    });
}
async function init() {
    bind();
    await openWorkspace("evaluation");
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
