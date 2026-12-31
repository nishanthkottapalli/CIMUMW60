/**
 * The approved 21 categories. Each row contains:
 * id, display name, group, duplicate radius (metres), time limit (hours or
 * null for persistent conditions), additional reporting fields.
 *
 * A radius/time match is only a review suggestion, never a merged case.
 */
const STREET = "Street";
const ROADS = "Roads and public space";
const ENVIRONMENT = "Construction and environment";

export const TEXT_ONLY = new Set(["S01", "S05", "S06", "S07", "S08"]);

const definitions = [
    ["S01", "Spitting", STREET, 8, 2, ["Context"]],
    ["S02", "Gutka or paan stains", STREET, 10, null, ["Surface", "Extent"]],
    ["S03", "Littering", STREET, 12, null, ["Waste type", "Extent"]],
    ["S04", "Graffiti", STREET, 10, null,
        ["Affected asset", "Authorisation unknown/verified"]],
    ["S05", "Smoking", STREET, 8, 2,
        ["Location context", "Restriction unknown/verified"]],
    ["S06", "Vaping", STREET, 8, 2, ["Location context"]],
    ["S07", "Public urination", STREET, 8, 2, ["Sanitation condition"]],
    ["S08", "Drinking behind vehicles", STREET, 8, 2, ["Public-space impact"]],
    ["R01", "Pothole", ROADS, 12, null,
        ["Road segment", "Approximate dimensions (optional)"]],
    ["R02", "Broken drain cover", ROADS, 8, null, ["Asset reference", "Hazard"]],
    ["R03", "Encroachment", ROADS, 15, null,
        ["Obstructed space", "Permission unknown/verified"]],
    ["R04", "Abandoned vehicle", ROADS, 10, null, ["Obstruction", "Duration observed"]],
    ["R05", "Banners on poles, metro pillars", ROADS, 10, null,
        ["Supporting structure", "Authorisation unknown/verified"]],
    ["R06", "Broken traffic signal", ROADS, 15, null, ["Junction", "Observed malfunction"]],
    ["R07", "Faded zebra crossing", ROADS, 10, null, ["Crossing", "Marking condition"]],
    ["E01", "Construction dust", ENVIRONMENT, 25, 72, ["Site context", "Visible dust"]],
    ["E02", "Debris from trucks", ENVIRONMENT, 15, null,
        ["Deposited material", "Source unknown/verified"]],
    ["E03", "Work after hours", ENVIRONMENT, 25, 2,
        ["Activity", "Permitted hours unknown/verified"]],
    ["E04", "AQI board mismatch", ENVIRONMENT, 25, 2,
        ["Displayed reading and timestamp", "Reference reading, source and timestamp",
            "Index and averaging context"]],
    ["E05", "Burning waste", ENVIRONMENT, 20, 2,
        ["Visible smoke/flames", "Material unknown/observed"]],
    ["E06", "Illegal tree cutting", ENVIRONMENT, 12, 2,
        ["Tree/site", "Permission unknown/verified"]]
];

export const TAXONOMY = definitions.map(([id, name, group, radius, hours, fields]) => ({
    id, name, group, radius, hours, fields, media: !TEXT_ONLY.has(id)
}));

// A null prototype ensures unknown keys (including "constructor") are not categories.
export const CAT = Object.assign(
    Object.create(null),
    Object.fromEntries(TAXONOMY.map(category => [category.id, category]))
);
