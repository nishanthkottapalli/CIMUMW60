// WGS84 coordinates are [longitude, latitude]. The taxonomy is the approved 21-problem list.
const groups = ["Street", "Roads and public space", "Construction and environment"];
const names = [
["Spitting", "Gutka or paan stains", "Littering", "Graffiti", "Smoking", "Vaping", "Public urination", "Drinking behind vehicles"],
["Pothole", "Broken drain cover", "Encroachment", "Abandoned vehicle", "Banners on poles, metro pillars", "Broken traffic signal", "Faded zebra crossing"],
["Construction dust", "Debris from trucks", "Work after hours", "AQI board mismatch", "Burning waste", "Illegal tree cutting"]];
const radii = [[8, 10, 12, 10, 8, 8, 8, 8], [12, 8, 15, 10, 10, 15, 10], [25, 15, 25, 25, 20, 12]];
export const TEXT_ONLY = new Set(["S01", "S05", "S06", "S07", "S08"]);
const extra = {
    S01: ["Context"],
    S02: ["Surface", "Extent"],
    S03: ["Waste type", "Extent"],
    S04: ["Affected asset", "Authorisation unknown/verified"],
    S05: ["Location context", "Restriction unknown/verified"],
    S06: ["Location context"],
    S07: ["Sanitation condition"],
    S08: ["Public-space impact"],
    R01: ["Road segment", "Approximate dimensions (optional)"],
    R02: ["Asset reference", "Hazard"],
    R03: ["Obstructed space", "Permission unknown/verified"],
    R04: ["Obstruction", "Duration observed"],
    R05: ["Supporting structure", "Authorisation unknown/verified"],
    R06: ["Junction", "Observed malfunction"],
    R07: ["Crossing", "Marking condition"],
    E01: ["Site context", "Visible dust"],
    E02: ["Deposited material", "Source unknown/verified"],
    E03: ["Activity", "Permitted hours unknown/verified"],
    E04: ["Displayed reading and timestamp", "Reference reading, source and timestamp", "Index and averaging context"],
    E05: ["Visible smoke/flames", "Material unknown/observed"],
    E06: ["Tree/site", "Permission unknown/verified"]
};
const time = {
    S01: 2,
    S05: 2,
    S06: 2,
    S07: 2,
    S08: 2,
    E01: 72,
    E03: 2,
    E04: 2,
    E05: 2,
    E06: 2
};
export const TAXONOMY = names.flatMap((ns, g) => ns.map((name, i) => {
    const id = "SRE"[g] + String(i + 1).padStart(2, "0");
    return {
        id,
        name,
        group: groups[g],
        radius: radii[g][i],
        hours: time[id] ?? null,
        fields: extra[id],
        media: !TEXT_ONLY.has(id)
    };
}));
export const CAT = Object.fromEntries(TAXONOMY.map(x => [x.id, x]));
export const STATES = ["draft", "recorded", "under_observation", "unresolved", "resolved", "verified", "reopened", "duplicate", "dismissed"];
const NEXT = {
    draft: ["recorded", "dismissed"],
    recorded: ["under_observation", "unresolved", "duplicate", "dismissed"],
    under_observation: ["unresolved", "resolved", "duplicate", "dismissed"],
    unresolved: ["under_observation", "resolved", "duplicate", "dismissed"],
    resolved: ["verified", "reopened"],
    verified: ["reopened"],
    reopened: ["under_observation", "unresolved", "resolved", "duplicate", "dismissed"],
    duplicate: [],
    dismissed: []
};
export const allowed = s => NEXT[s] || [];
export const uuid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export const isHash = x => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
export const isId = x => typeof x === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
export function requireThat(v, m) {
    if (!v) throw Error(m);
}
export function coord(p) {
    requireThat(Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90, "Invalid WGS84 coordinates");
    return p;
}
export function date(v) {
    requireThat(typeof v === "string" && /T/.test(v) && /(Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)), "Timestamp with timezone required");
    return v;
}
export function str(v, n = 2000) {
    requireThat(typeof v === "string" && v.trim().length > 0 && v.length <= n, "Invalid text");
    return v;
}
export function distance(a, b) {
    coord(a);
    coord(b);
    const r = Math.PI / 180, d1 = (b[1] - a[1]) * r, d2 = (b[0] - a[0]) * r, h = Math.sin(d1 / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(d2 / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}
export function observation(o, category) {
    requireThat(o && isId(o.id) && ["present", "absent", "uncertain"].includes(o.condition), "Invalid observation");
    date(o.at);
    str(o.note);
    coord(o.location);
    requireThat(o.accuracy === null || Number.isFinite(o.accuracy) && o.accuracy >= 0, "Invalid accuracy");
    requireThat(["gps", "manual", "map"].includes(o.source), "Invalid source");
    requireThat(o.fields && typeof o.fields === "object" && !Array.isArray(o.fields) && Object.keys(o.fields).every(k => CAT[category].fields.includes(k)) && Object.values(o.fields).every(v => typeof v === "string" && v.length <= 500), "Invalid category fields");
    requireThat(Array.isArray(o.media) && o.media.length <= 4 && o.media.every(isHash) && new Set(o.media).size === o.media.length, "Invalid media");
    requireThat(!TEXT_ONLY.has(category) || o.media.length === 0, "Conduct categories are text-only");
    return o;
}
export function approval(a, issue) {
    requireThat(a && isId(a.package_id) && isHash(a.image_sha256) && isHash(a.original_sha256) && isId(a.observation_id) && a.category === issue.category && a.privacy_approved === true && !TEXT_ONLY.has(a.category), "Invalid privacy approval");
    requireThat(issue.observations.some(o => o.id === a.observation_id && o.media.includes(a.original_sha256)), "Approval must reference local evidence");
}
export function resultMatches(r, a) {
    requireThat(r && Object.keys(r).sort().join(",") === "category,image_sha256,package_id,pipeline_version,schema,status,suggestions" && typeof r.pipeline_version === "string" && r.pipeline_version.length <= 80 && r.schema === "cimumw60.result.v1" && r.package_id === a.package_id && r.image_sha256 === a.image_sha256 && r.category === a.category && ["processed", "partial", "failed"].includes(r.status) && Array.isArray(r.suggestions) && r.suggestions.length <= 200 && r.suggestions.every(s => s && typeof s.kind === "string" && s.kind.length <= 80) && JSON.stringify(r).length <= 1024 * 1024, "Result does not match approved derivative");
    return r;
}
export function replay(events, workspace) {
    requireThat(["evaluation", "field"].includes(workspace) && Array.isArray(events) && events.length <= 30000, "Invalid event stream");
    const records = new Map(), ids = new Set(), obsIds = new Set(), packageIds = new Set(), inspections = [], reviews = [], approvals = [];
    for (const [i, e] of events.entries()) {
        requireThat(e && e.seq === i + 1 && e.workspace === workspace && isId(e.id) && !ids.has(e.id), "Invalid event ordering or workspace");
        ids.add(e.id);
        date(e.at);
        const p = e.payload || {}, issue = records.get(p.issue_id);
        if (e.type === "create") {
            requireThat(!issue && isId(p.issue_id) && CAT[p.category] && ["draft", "recorded"].includes(p.status) && ["low", "medium", "high"].includes(p.severity), "Invalid create");
            const o = observation(p.observation, p.category);
            requireThat(!obsIds.has(o.id), "Duplicate observation");
            obsIds.add(o.id);
            records.set(p.issue_id, {
                id: p.issue_id,
                category: p.category,
                severity: p.severity,
                status: p.status,
                created_at: e.at,
                location: o.location,
                observations: [o],
                history: [{
                    from: null,
                    to: p.status,
                    at: e.at,
                    observation_id: o.id
                }],
                last_transition_seq: i + 1,
                revision: 1
            });
        } else if (e.type === "observation") {
            requireThat(issue, "Missing issue");
            const o = observation(p.observation, issue.category);
            requireThat(!obsIds.has(o.id), "Duplicate observation");
            obsIds.add(o.id);
            issue.observations.push({
                ...o,
                seq: i + 1
            });
            issue.revision++;
        } else if (e.type === "transition") {
            requireThat(issue && allowed(issue.status).includes(p.to), "Illegal state transition");
            const prev = issue.status, o = issue.observations.at(- 1);
            if (["resolved", "verified", "reopened"].includes(p.to)) {
                requireThat((o.seq ?? 0) > issue.last_transition_seq && Date.parse(o.at) >= Date.parse(issue.history.at(- 1).at), "Fresh follow-up required");
                requireThat(o.condition === (p.to === "reopened" ? "present": "absent"), "Follow-up condition conflicts with transition");
            }
            if (p.to === "duplicate") {
                const other = records.get(p.target);
                requireThat(other && other.id !== issue.id && other.category === issue.category && !["draft", "duplicate", "dismissed"].includes(other.status), "Invalid duplicate target");
                requireThat(![...records.values()].some(x => x.duplicate_of === issue.id), "Cannot mark a referenced issue duplicate");
                issue.duplicate_of = other.id;
            }
            if (p.to === "dismissed") requireThat(![...records.values()].some(x => x.duplicate_of === issue.id), "Cannot dismiss a referenced issue");
            str(p.reason, 500);
            issue.status = p.to;
            issue.history.push({
                from: prev,
                to: p.to,
                at: e.at,
                reason: p.reason,
                observation_id: o.id
            });
            issue.last_transition_seq = i + 1;
            issue.revision++;
        } else if (e.type === "inspection") {
            coord(p.location);
            str(p.note, 500);
            inspections.push({
                location: p.location,
                at: e.at,
                note: p.note
            });
        }
        else if (e.type === "privacy_approval") {
            requireThat(issue, "Missing issue");
            approval(p, issue);
            requireThat(!packageIds.has(p.package_id), "Duplicate package");
            packageIds.add(p.package_id);
            approvals.push({
                ...p,
                at: e.at
            });
        }
        else if (e.type === "evidence_review") {
            const a = approvals.find(a => a.package_id === p.result?.package_id);
            requireThat(a && a.issue_id === p.issue_id, "Unknown approval");
            resultMatches(p.result, a);
            requireThat(["accepted", "corrected", "rejected", "inconclusive"].includes(p.decision), "Invalid review");
            str(p.reason, 1000);
            if (p.decision === "corrected") {
                requireThat(CAT[p.corrected_category] && !TEXT_ONLY.has(p.corrected_category), "Invalid corrected category");
            } if (p.corrected_bbox != null) {
                const b = p.corrected_bbox;
                requireThat(Array.isArray(b) && b.length === 4 && b.every(x => Number.isFinite(x) && x >= 0 && x <= 1) && b[0] < b[2] && b[1] < b[3], "Invalid corrected bounding box");
            } reviews.push({
                ...p,
                at: e.at
            });
        }
        else throw Error("Unknown event type");
    }
    return {
        records: [...records.values()],
        inspections,
        approvals,
        reviews
    };
}
export function duplicates(records, category, location, at) {
    coord(location);
    date(at);
    const c = CAT[category];
    requireThat(c, "Invalid category");
    return records.filter(r => r.category === category && !["draft", "verified", "duplicate", "dismissed"].includes(r.status)).map(r => ({
        id: r.id,
        distance: distance(location, r.observations.at(- 1).location),
        hours: Math.abs(Date.parse(at) - Date.parse(r.observations.at(- 1).at)) / 3600000
    })).filter(x => x.distance <= c.radius && (c.hours === null || x.hours <= c.hours)).sort((a, b) => a.distance - b.distance).slice(0, 8);
}
export function analytics(records, inspections = []) {
    const included = records.filter(r => !["draft", "duplicate", "dismissed"].includes(r.status)), verified = included.filter(r => r.status === "verified"), byCategory = Object.fromEntries(TAXONOMY.map(c => [c.id, 0])), byStatus = Object.fromEntries(STATES.map(s => [s, 0])), cells = new Map();
    const cell = p => {
        const x = (p[0] - 72.8246) * Math.PI / 180 * 6371008.8 * Math.cos(19.1431 * Math.PI / 180), z = (19.1431 - p[1]) * Math.PI / 180 * 6371008.8;
        const k = Math.floor(x / 50) + ":" + Math.floor(z / 50);
        if (!cells.has(k)) cells.set(k, {
            cell: k,
            issues: 0,
            inspections: 0
        });
        return cells.get(k);
    };
    for (const r of records) byStatus[r.status]++;
    for (const r of included) {
        byCategory[r.category]++;
        cell(r.location).issues++;
    } for (const i of inspections) cell(i.location).inspections++;
    const days = verified.map(r => (Date.parse(r.history.filter(h => h.to === "verified").at(- 1).at) - Date.parse(r.created_at)) / 86400000).sort((a, b) => a - b), m = days.length;
    return {
        total: records.length,
        included: included.length,
        open: included.length - verified.length,
        verified: verified.length,
        rate: included.length ? verified.length / included.length: null,
        medianDays: m ? (days[Math.floor((m - 1) / 2)] + days[Math.floor(m / 2)]) / 2: null,
        reopened: included.filter(r => r.history.some(h => h.to === "reopened")).length,
        byCategory,
        byStatus,
        hotspots: [...cells.values()].sort((a, b) => b.issues - a.issues).slice(0, 30),
        inspections: inspections.length
    };
}
const csvCell = v => '"' + String(v ?? "").replace(/"/g, '""').replace(/^[=+@\t\r]/, "'$&") + '"';
export function csv(records) {
    return [["id", "category", "status", "severity", "longitude", "latitude", "observations"], ...records.map(r => [r.id, r.category, r.status, r.severity, ...r.location, r.observations.length])].map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
export function geojson(records) {
    return {
        type: "FeatureCollection",
        features: records.map(r => ({
            type: "Feature",
            geometry: {
                type: "Point",
                coordinates: r.location
            },
            properties: {
                id: r.id,
                category: r.category,
                status: r.status,
                severity: r.severity
            }
        }))
    };
}
