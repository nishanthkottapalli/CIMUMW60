/** Pure validation and bounded storage contracts. All helpers are private RPCs. */
const MAX_IMAGE_ = 1024 * 1024;
const MAX_ROWS_ = 5000;
const PUBLIC_STATES_ = ["reported", "sent", "acknowledged", "resolved", "reopened", "closed"];
const RECEIPT_STATES_ = ["received", "under_review", "recorded", "not_actionable", "closed"];
const UUID_ = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH_ = /^[0-9a-f]{64}$/;

function insist_(condition, message) {
    if (!condition) throw new Error(message);
}

function exactKeys_(object, keys) {
    return object && typeof object === "object" && !Array.isArray(object) &&
        Object.keys(object).sort().join(",") === keys.slice().sort().join(",");
}

function canonical_(value) {
    if (Array.isArray(value)) return "[" + value.map(canonical_).join(",") + "]";
    if (value && typeof value === "object") {
        return "{" + Object.keys(value).sort().map(key =>
            JSON.stringify(key) + ":" + canonical_(value[key])).join(",") + "}";
    }
    return JSON.stringify(value);
}

function digest_(bytes) {
    return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
        .map(byte => ((byte + 256) % 256).toString(16).padStart(2, "0")).join("");
}

function textDigest_(value) {
    return digest_(Utilities.newBlob(value).getBytes());
}

function constantEqual_(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    let difference = 0;
    for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
    return difference === 0;
}

function coordinate_(point) {
    insist_(Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
        Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90, "Invalid coordinates");
    return point;
}

function polygons_(feature) {
    insist_(feature && feature.geometry, "Electoral geometry required");
    const geometry = feature.geometry;
    insist_(["Polygon", "MultiPolygon"].includes(geometry.type), "Invalid geometry");
    return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

function ward_(raw) {
    insist_(raw && raw.type === "FeatureCollection" && Array.isArray(raw.features), "Invalid GeoJSON");
    const selected = raw.features.filter(feature => {
        const p = feature.properties || {};
        const ids = [p.ward_no, p.WARD_NO, (p.source_properties || {}).WARD_NO]
            .filter(value => value != null).map(String);
        if (!ids.includes("60")) return false;
        insist_(ids.every(id => id === "60"), "Conflicting ward IDs");
        return true;
    });
    insist_(selected.length === 1, "Expected one Ward 60");
    const feature = selected[0];
    const p = feature.properties;
    insist_(p.dataset_id === "mumbai_electoral_2025_pdf" && p.boundary_vintage === "2025-10-03" &&
        p.geometry_valid === true && !p.synthetic, "Unverified electoral source");
    const points = [];
    for (const polygon of polygons_(feature)) {
        insist_(polygon.length > 0, "Empty polygon");
        for (const ring of polygon) {
            insist_(Array.isArray(ring) && ring.length >= 4 && ring.length <= 100000 &&
                canonical_(ring[0]) === canonical_(ring[ring.length - 1]), "Invalid ring");
            for (const point of ring) {
                coordinate_(point);
                insist_(point[0] > 72.81 && point[0] < 72.84 && point[1] > 19.12 && point[1] < 19.16,
                    "Unexpected Ward 60 extent");
                points.push(point);
            }
        }
    }
    insist_(points.length > 0, "Empty geometry");
    return feature;
}

function ringMembership_(point, ring) {
    const [x, y] = point;
    let inside = false;
    for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
        const dx = bx - ax, dy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < 1e-10) return "boundary";
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside ? "inside" : "outside";
}

function withinWard_(point, feature) {
    coordinate_(point);
    for (const polygon of polygons_(feature)) {
        const outer = ringMembership_(point, polygon[0]);
        if (outer === "boundary") return true;
        if (outer === "inside") {
            const holes = polygon.slice(1).map(ring => ringMembership_(point, ring));
            if (holes.includes("boundary") || !holes.includes("inside")) return true;
        }
    }
    return false;
}

function checkedText_(text, maximum, minimum = 0) {
    insist_(typeof text === "string" && text.trim().length >= minimum &&
        text.length <= maximum && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text),
        "Invalid description");
    // Conservative screening; this is not a complete abuse or identity detector.
    insist_(!/(https?:\/\/|www\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+91[\s-]*)?[6-9]\d{9})/i.test(text),
        "Remove links and personal contact information");
    return text.trim();
}

function crc32_(bytes, start, end) {
    let crc = -1;
    for (let i = start; i < end; i++) {
        crc ^= bytes[i] & 255;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ -1) >>> 0;
}

function u32_(bytes, offset) {
    return (((bytes[offset] & 255) * 16777216) + ((bytes[offset + 1] & 255) << 16) +
        ((bytes[offset + 2] & 255) << 8) + (bytes[offset + 3] & 255)) >>> 0;
}

function png_(bytes) {
    const signature = [137,80,78,71,13,10,26,10];
    insist_(bytes.length > 32 && bytes.length <= MAX_IMAGE_ &&
        signature.every((byte, i) => (bytes[i] & 255) === byte), "Invalid PNG");
    const allowed = new Set(["IHDR","PLTE","IDAT","IEND","tRNS","sRGB","gAMA","cHRM","pHYs","cICP","sBIT","bKGD"]);
    let offset = 8, first = true, pixels = false, ended = false;
    while (offset < bytes.length) {
        insist_(offset + 12 <= bytes.length, "Truncated PNG");
        const length = u32_(bytes, offset);
        const end = offset + 12 + length;
        const kind = String.fromCharCode(...bytes.slice(offset + 4, offset + 8).map(x => x & 255));
        insist_(end <= bytes.length && allowed.has(kind), "Unsupported image metadata");
        insist_(crc32_(bytes, offset + 4, end - 4) === u32_(bytes, end - 4), "Invalid PNG CRC");
        if (first) {
            insist_(kind === "IHDR" && length === 13, "Invalid PNG header");
            const width = u32_(bytes, offset + 8), height = u32_(bytes, offset + 12);
            insist_(width > 0 && height > 0 && width <= 1600 && height <= 1600, "Oversized image");
            first = false;
        } else insist_(kind !== "IHDR", "Repeated PNG header");
        if (kind === "IDAT") pixels = true;
        if (kind === "IEND") {
            insist_(length === 0 && pixels && end === bytes.length, "Invalid PNG ending");
            ended = true;
            break;
        }
        offset = end;
    }
    insist_(ended, "Incomplete PNG");
}

function validateReport_(value, feature) {
    insist_(exactKeys_(value, ["schema","report_id","receipt_secret","category","location",
        "observed_at","condition","note","fields","image","privacy_confirmed"]), "Unexpected report fields");
    insist_(value.schema === "cimumw60.public-report.v2" && typeof value.report_id === "string" && UUID_.test(value.report_id) &&
        typeof value.receipt_secret === "string" && HASH_.test(value.receipt_secret), "Invalid receipt");
    const category = CATEGORIES_.find(item => item.id === value.category);
    insist_(category, "Choose an issue category");
    insist_(withinWard_(value.location, feature), "Choose an issue within the approximate Ward 60 boundary");
    insist_(typeof value.observed_at === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value.observed_at) &&
        Number.isFinite(Date.parse(value.observed_at)), "Invalid observation time");
    const observed = Date.parse(value.observed_at);
    insist_(observed <= Date.now() + 300000 && observed >= Date.now() - 90 * 86400000, "Choose a recent observation time");
    insist_(["present","uncertain"].includes(value.condition) && value.privacy_confirmed === true, "Confirm the report");
    const note = checkedText_(value.note, 1000, 5);
    insist_(value.fields && typeof value.fields === "object" && !Array.isArray(value.fields) &&
        Object.keys(value.fields).every(key => category.fields.includes(key)), "Unexpected category fields");
    const fields = Object.fromEntries(Object.entries(value.fields).map(([key,text]) => [key,checkedText_(text,300)]));
    let image = null;
    let bytes = null;
    if (value.image !== null) {
        const candidate = value.image;
        insist_(category.media && exactKeys_(candidate, ["mime","sha256","data","approved"]) &&
            candidate.mime === "image/png" && candidate.approved === true &&
            HASH_.test(candidate.sha256) && typeof candidate.data === "string" &&
            candidate.data.length <= Math.ceil(MAX_IMAGE_ / 3) * 4 &&
            /^[A-Za-z0-9+/]*={0,2}$/.test(candidate.data), "Invalid approved image");
        bytes = Utilities.base64Decode(candidate.data);
        png_(bytes);
        insist_(digest_(bytes) === candidate.sha256, "Image checksum mismatch");
        image = {mime:"image/png",sha256:candidate.sha256,approved:true};
    }
    const report = {
        schema:value.schema, report_id:value.report_id, category:value.category,
        location:value.location, observed_at:value.observed_at, condition:value.condition,
        note, fields, image, privacy_confirmed:true
    };
    return {report, bytes, secretHash:textDigest_(value.receipt_secret), contentHash:textDigest_(canonical_(report))};
}

function safeBoard_(value) {
    insist_(exactKeys_(value, ["schema","state","updated_at","observations"]) &&
        value.schema === "cimumw60.publication.v2" &&
        ["not_published","published"].includes(value.state) &&
        Array.isArray(value.observations) && value.observations.length <= 150 &&
        typeof value.updated_at === "string", "Invalid publication");
    const ids = new Set();
    const observations = value.observations.map(item => {
        insist_(exactKeys_(item, ["case_id","category","place","office","status","reported_on","updated_on"]) &&
            /^SS-\d{6}$/.test(item.case_id) && !ids.has(item.case_id) &&
            CATEGORIES_.some(c => c.id === item.category) && PUBLIC_STATES_.includes(item.status) &&
            /^\d{4}-\d{2}-\d{2}$/.test(item.reported_on) &&
            /^\d{4}-\d{2}-\d{2}$/.test(item.updated_on), "Invalid approved public case");
        insist_(!/\d{1,3}\.\d{3,}/.test(item.place), "No precise coordinates in public labels");
        ids.add(item.case_id);
        return {
            case_id:item.case_id,category:item.category,
            place:checkedText_(item.place,100,1),office:checkedText_(item.office,100,1),
            status:item.status,reported_on:item.reported_on,updated_on:item.updated_on
        };
    });
    insist_(value.state === "published" || observations.length === 0, "Unapproved publication");
    return {schema:value.schema,state:value.state,updated_at:value.updated_at,observations};
}
