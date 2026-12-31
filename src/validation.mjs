import { CAT, TEXT_ONLY } from "./taxonomy.mjs";

export const uuid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

export function requireThat(condition, message) {
    if (!condition) throw Error(message);
}

export function isHash(value) {
    return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function isId(value) {
    return typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
}

// GeoJSON and all stored locations use longitude first, then latitude.
export function coord(point) {
    requireThat(
        Array.isArray(point) && point.length === 2 &&
        point.every(Number.isFinite) &&
        Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90,
        "Invalid WGS84 coordinates"
    );
    return point;
}

export function date(value) {
    requireThat(
        typeof value === "string" &&
        /T/.test(value) &&
        /(Z|[+-]\d\d:\d\d)$/.test(value) &&
        Number.isFinite(Date.parse(value)),
        "Timestamp with timezone required"
    );
    return value;
}

export function str(value, limit = 2000) {
    requireThat(
        typeof value === "string" && value.trim().length > 0 && value.length <= limit,
        "Invalid text"
    );
    return value;
}

export function observation(value, category) {
    requireThat(
        CAT[category] && value && isId(value.id) &&
        ["present", "absent", "uncertain"].includes(value.condition),
        "Invalid observation"
    );
    date(value.at);
    str(value.note);
    coord(value.location);

    requireThat(
        value.accuracy === null ||
        Number.isFinite(value.accuracy) && value.accuracy >= 0,
        "Invalid accuracy"
    );
    requireThat(["gps", "manual", "map"].includes(value.source), "Invalid source");

    const fields = value.fields;
    requireThat(
        fields && typeof fields === "object" && !Array.isArray(fields) &&
        Object.keys(fields).every(key => CAT[category].fields.includes(key)) &&
        Object.values(fields).every(text => typeof text === "string" && text.length <= 500),
        "Invalid category fields"
    );

    const media = value.media;
    requireThat(
        Array.isArray(media) && media.length <= 4 &&
        media.every(isHash) && new Set(media).size === media.length,
        "Invalid media"
    );
    requireThat(!TEXT_ONLY.has(category) || media.length === 0, "Conduct categories are text-only");
    return value;
}

export function approval(value, issue) {
    requireThat(
        value && isId(value.package_id) && isHash(value.image_sha256) &&
        isHash(value.original_sha256) && isId(value.observation_id) &&
        value.category === issue.category && value.privacy_approved === true &&
        !TEXT_ONLY.has(value.category),
        "Invalid privacy approval"
    );
    requireThat(
        issue.observations.some(item =>
            item.id === value.observation_id && item.media.includes(value.original_sha256)
        ),
        "Approval must reference local evidence"
    );
}

const RESULT_KEYS = [
    "category", "image_sha256", "package_id", "pipeline_version",
    "schema", "status", "suggestions"
].join(",");

export function validBox(box) {
    return Array.isArray(box) && box.length === 4 &&
        box.every(value => Number.isFinite(value) && value >= 0 && value <= 1) &&
        box[0] < box[2] && box[1] < box[3];
}

// Imported machine output may inform the review, but never change issue state.
export function resultMatches(result, approvedPackage) {
    requireThat(
        result && approvedPackage &&
        Object.keys(result).sort().join(",") === RESULT_KEYS &&
        typeof result.pipeline_version === "string" &&
        result.pipeline_version.length <= 80 &&
        result.schema === "cimumw60.result.v1" &&
        isId(result.package_id) && isHash(result.image_sha256) &&
        result.package_id === approvedPackage.package_id &&
        result.image_sha256 === approvedPackage.image_sha256 &&
        result.category === approvedPackage.category &&
        ["processed", "partial", "failed"].includes(result.status) &&
        Array.isArray(result.suggestions) && result.suggestions.length <= 200 &&
        result.suggestions.every(suggestion =>
            suggestion && typeof suggestion.kind === "string" &&
            suggestion.kind.length <= 80 &&
            (suggestion.bbox == null || validBox(suggestion.bbox))
        ) &&
        JSON.stringify(result).length <= 1024 * 1024,
        "Result does not match approved derivative"
    );
    return result;
}
