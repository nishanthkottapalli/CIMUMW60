import { CAT, TAXONOMY } from "./taxonomy.mjs";
import { STATES } from "./lifecycle.mjs";
import { coord, date, requireThat } from "./validation.mjs";

const EARTH_RADIUS_METRES = 6371008.8;
const RADIANS = Math.PI / 180;
const CELL_METRES = 50;
const HOURS = 3600000;
const DAYS = 86400000;

// Haversine distance between two longitude/latitude pairs.
export function distance(first, second) {
    coord(first);
    coord(second);
    const latitudeChange = (second[1] - first[1]) * RADIANS;
    const longitudeChange = (second[0] - first[0]) * RADIANS;
    const haversine =
        Math.sin(latitudeChange / 2) ** 2 +
        Math.cos(first[1] * RADIANS) * Math.cos(second[1] * RADIANS) *
        Math.sin(longitudeChange / 2) ** 2;
    return 2 * EARTH_RADIUS_METRES *
        Math.asin(Math.sqrt(Math.max(0, Math.min(1, haversine))));
}

export function duplicates(records, category, location, observedAt) {
    coord(location);
    date(observedAt);
    const rule = CAT[category];
    requireThat(rule, "Invalid category");

    return records
        .filter(record =>
            record.category === category &&
            !["draft", "verified", "duplicate", "dismissed"].includes(record.status)
        )
        .map(record => {
            const latest = record.observations.at(-1);
            return {
                id: record.id,
                distance: distance(location, latest.location),
                hours: Math.abs(Date.parse(observedAt) - Date.parse(latest.at)) / HOURS
            };
        })
        .filter(candidate =>
            candidate.distance <= rule.radius &&
            (rule.hours === null || candidate.hours <= rule.hours)
        )
        .sort((first, second) => first.distance - second.distance)
        .slice(0, 8);
}

function cellKey(location) {
    // Fixed local origin makes cells comparable across successive imports.
    const origin = [72.8246, 19.1431];
    const east = (location[0] - origin[0]) * RADIANS *
        EARTH_RADIUS_METRES * Math.cos(origin[1] * RADIANS);
    const south = (origin[1] - location[1]) * RADIANS * EARTH_RADIUS_METRES;
    return Math.floor(east / CELL_METRES) + ":" + Math.floor(south / CELL_METRES);
}

function median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((first, second) => first - second);
    const middle = sorted.length;
    return (sorted[Math.floor((middle - 1) / 2)] + sorted[Math.floor(middle / 2)]) / 2;
}

export function analytics(records, inspections = []) {
    const included = records.filter(record =>
        !["draft", "duplicate", "dismissed"].includes(record.status)
    );
    const verified = included.filter(record => record.status === "verified");
    const byCategory = Object.fromEntries(TAXONOMY.map(category => [category.id, 0]));
    const byStatus = Object.fromEntries(STATES.map(status => [status, 0]));
    const cells = new Map();

    function cell(location) {
        const key = cellKey(location);
        if (!cells.has(key)) {
            cells.set(key, { cell: key, issues: 0, inspections: 0 });
        }
        return cells.get(key);
    }

    for (const record of records) byStatus[record.status]++;
    for (const record of included) {
        byCategory[record.category]++;
        cell(record.location).issues++;
    }
    for (const inspection of inspections) cell(inspection.location).inspections++;

    const daysToVerification = verified.map(record => {
        const latestVerification = record.history.filter(item => item.to === "verified").at(-1);
        return (Date.parse(latestVerification.at) - Date.parse(record.created_at)) / DAYS;
    });

    return {
        total: records.length,
        included: included.length,
        open: included.length - verified.length,
        verified: verified.length,
        rate: included.length ? verified.length / included.length : null,
        medianDays: median(daysToVerification),
        reopened: included.filter(record =>
            record.history.some(item => item.to === "reopened")
        ).length,
        byCategory,
        byStatus,
        hotspots: [...cells.values()].sort((a, b) => b.issues - a.issues).slice(0, 30),
        inspections: inspections.length
    };
}

// CSV summaries intentionally omit free-text notes, but locations are private.
function csvCell(value) {
    const escaped = String(value ?? "").replace(/"/g, '""').replace(/^[=+@\t\r]/, "'$&");
    return '"' + escaped + '"';
}

export function csv(records) {
    const rows = [
        ["id", "category", "status", "severity", "longitude", "latitude", "observations"],
        ...records.map(record => [
            record.id, record.category, record.status, record.severity,
            ...record.location, record.observations.length
        ])
    ];
    return rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function geojson(records) {
    return {
        type: "FeatureCollection",
        features: records.map(record => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: record.location },
            properties: {
                id: record.id,
                category: record.category,
                status: record.status,
                severity: record.severity
            }
        }))
    };
}
