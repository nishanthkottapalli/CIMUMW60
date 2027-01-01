import {
    coord,
    requireThat
} from "./validation.mjs";
const R = 6371008.8, D = Math.PI / 180, origin = [72.8246, 19.1431];
export function projection(o = origin) {
    coord(o);
    const sx = R * D * Math.cos(o[1] * D), sy = R * D;
    return {
        toWorld: p => [(p[0] - o[0]) * sx, (o[1] - p[1]) * sy],
        toGeo: p => [o[0] + p[0] / sx, o[1] - p[1] / sy]
    };
}
export const parts = g => g.type === "Polygon" ? [g.coordinates]: g.type === "MultiPolygon" ? g.coordinates: [];
export const lines = g => g.type === "LineString" ? [g.coordinates]: g.type === "MultiLineString" ? g.coordinates: [];
export function points(g) {
    return g.type === "Point" ? [g.coordinates]: lines(g).length ? lines(g).flat(): parts(g).flat(2);
}
export function bounds(ps) {
    requireThat(ps.length, "Empty geometry");
    let a = Infinity, b = Infinity, c = - Infinity, d = - Infinity;
    for (const p of ps) {
        coord(p);
        a = Math.min(a, p[0]);
        b = Math.min(b, p[1]);
        c = Math.max(c, p[0]);
        d = Math.max(d, p[1]);
    } return [a, b, c, d];
}
export function ring(r) {
    requireThat(Array.isArray(r) && r.length >= 4 && r.length <= 100000, "Invalid ring");
    r.forEach(coord);
    requireThat(r[0][0] === r.at(- 1)[0] && r[0][1] === r.at(- 1)[1], "Unclosed ring");
    return r;
}
/**
 * Accept the original legacy property and the current publisher's standardised
 * ward_no / source_properties.WARD_NO. Conflicting identifiers fail closed.
 */
export function extractWard(raw) {
    requireThat(
        raw?.type === "FeatureCollection" && Array.isArray(raw.features),
        "GeoJSON FeatureCollection required"
    );
    requireThat(!raw.crs || /4326|CRS84/i.test(JSON.stringify(raw.crs)), "WGS84 required");

    const matches = raw.features.filter(feature => {
        const properties = feature.properties || {};
        const values = [
            properties.ward_no,
            properties.WARD_NO,
            properties.source_properties?.WARD_NO
        ].filter(value => value !== undefined && value !== null).map(String);
        if (!values.includes("60")) return false;
        requireThat(values.every(value => value === "60"), "Conflicting ward identifiers");
        return true;
    });

    requireThat(
        matches.length === 1 && parts(matches[0].geometry).length,
        "Exactly one electoral Ward 60 polygon required"
    );
    const feature = matches[0];
    for (const polygon of parts(feature.geometry)) {
        requireThat(polygon.length, "Empty polygon");
        polygon.forEach(ring);
    }
    const [west, south, east, north] = bounds(points(feature.geometry));
    requireThat(
        west > 72.65 && east < 73.15 && south > 18.8 &&
        north < 19.4 && east > west && north > south,
        "Invalid Mumbai extent"
    );
    return feature;
}
export function segmentDistance(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function insideRing(p, r) {
    let inside = false;
    for (let i = 1; i < r.length; i++) {
        const a = r[i - 1], b = r[i];
        if (segmentDistance(p, a, b) < 1e-10) return "boundary";
        if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    } return inside ? "inside": "outside";
}
export function membership(p, ward) {
    if (!ward) return "unknown";
    for (const poly of parts(ward.geometry)) {
        const a = insideRing(p, poly[0]);
        if (a === "boundary") return a;
        if (a !== "inside") continue;
        const holes = poly.slice(1).map(r => insideRing(p, r));
        if (holes.includes("boundary")) return "boundary";
        if (!holes.includes("inside")) return "inside";
    } return "outside";
}
export function buffered(ward, m = 80) {
    const b = bounds(points(ward.geometry)), p = projection([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]), a = p.toWorld([b[0], b[3]]), z = p.toWorld([b[2], b[1]]), nw = p.toGeo([a[0] - m, a[1] - m]), se = p.toGeo([z[0] + m, z[1] + m]);
    return [nw[0], se[1], se[0], nw[1]];
}
export function query(b) {
    const box = [b[1], b[0], b[3], b[2]].join(",");
    return "[out:json][timeout:90];(" + ["highway", "building", "building:part", "landuse", "leisure", "natural", "waterway", "barrier", "amenity", "shop", "tourism", "public_transport", "railway", "historic", "place"].map(t => 'nwr["' + t + '"](' + box + ');').join("") + ");(._;>;);out body;";
}
function layers(t) {
    if (t.building && t.building !== "no" || t["building:part"]&&t["building:part"]!=="no") return "building";
    if (t.highway) return ["footway", "path", "pedestrian", "steps", "cycleway"].includes(t.highway) ? "footpath": "road";
    if (t.natural === "water" || t.waterway) return "water";
    if (["tree","tree_row"].includes(t.natural)) return "tree";
    if (t.barrier) return "barrier";
    if (t.landuse || t.leisure || ["wood","scrub","grassland","wetland","heath"].includes(t.natural)) return "landuse";
    if (t.amenity || t.shop || t.tourism || t.historic || t.public_transport || t.railway === "station" || t.railway === "halt" || t.place) return "poi";
    return null;
}
function joined(parts) {
    const todo = parts.map(r => r.slice()), out = [];
    while (todo.length) {
        const r = todo.pop();
        while (r[0] !== r.at(- 1)) {
            const j = todo.findIndex(a => a[0] === r.at(- 1) || a.at(- 1) === r.at(- 1));
            requireThat(j >= 0, "Unclosed relation");
            const a = todo.splice(j, 1)[0];
            if (a[0] !== r.at(- 1)) a.reverse();
            r.push(...a.slice(1));
        } requireThat(r.length >= 4, "Short ring");
        out.push(r);
    } return out;
}
// Tile-derived display geometry is kept distinct from original OSM entities.
export function parseDisplayVectors(raw, ward) {
    requireThat(
        raw.format === "cimumw60.osm-display-v1" &&
        raw.licence === "ODbL-1.0" &&
        Array.isArray(raw.features) && raw.features.length <= 30000,
        "Invalid OSM display vector dataset"
    );
    const extent = Array.isArray(ward) ? ward : buffered(ward);
    const features = [];
    const ids = new Set();
    for (const feature of raw.features) {
        requireThat(
            feature?.type === "Feature" &&
            typeof feature.id === "string" && feature.id.startsWith("tile/") &&
            !ids.has(feature.id) &&
            ["building", "road", "footpath", "water", "landuse", "tree", "poi"].includes(feature.properties?.layer) &&
            feature.properties?.tile_derived === true &&
            feature.properties.tags &&
            Object.values(feature.properties.tags).every(value => typeof value === "string"),
            "Invalid tile-derived feature"
        );
        const geometry = feature.geometry;
        requireThat(
            geometry && ["Point", "LineString", "MultiLineString", "Polygon", "MultiPolygon"].includes(geometry.type),
            "Unsupported display geometry"
        );
        for (const polygon of parts(geometry)) polygon.forEach(ring);
        const box = bounds(points(geometry));
        ids.add(feature.id);
        if (box[0] > extent[2] || box[2] < extent[0] || box[1] > extent[3] || box[3] < extent[1]) continue;
        features.push(feature);
    }
    return {
        type: "FeatureCollection", features, skipped: 0, warnings: [],
        source: "OpenFreeMap · OpenMapTiles · OpenStreetMap contributors — ODbL",
        timestamp: raw.timestamp || null,
        tileDerived: true
    };
}

export function parseOSM(raw, ward) {
    if (raw?.format === "cimumw60.osm-display-v1") return parseDisplayVectors(raw, ward);
    requireThat(Array.isArray(raw?.elements) && raw.elements.length <= 300000 && !raw.remark, "Complete bounded Overpass JSON required");
    const ns = new Map(), ws = new Map(), rs = [], warnings = [];
    for (const e of raw.elements) {
        if (!e || !Number.isSafeInteger(e.id)) continue;
        if (e.type === "node") {
            try {
                ns.set(e.id, {
                    ...e,
                    p: coord([e.lon, e.lat])
                });
            } catch {}
        } else if (e.type === "way" && Array.isArray(e.nodes)) ws.set(e.id, e);
        else if (e.type === "relation" && Array.isArray(e.members)) rs.push(e);
    }
    const features = [];
    const consumed = new Set();
    // A real public extract may be available before the electoral polygon.
    // Its verified bounding box is a filter, never a substitute ward boundary.
    const box = Array.isArray(ward) ? ward : buffered(ward);
    const coords = ids => ids.map(id => {
        requireThat(ns.has(id), "Missing OSM node");
        return ns.get(id).p;
    });
    let skipped = 0;
    function add(e, g) {
        const t = e.tags || {}, layer = layers(t);
        if (!layer) return;
        const b = bounds(points(g));
        if (b[0] > box[2] || b[2] < box[0] || b[1] > box[3] || b[3] < box[1]) return;
        // Ignore tagged road/building nodes: these are not actual centrelines or footprints.
        if(g.type==="Point"&&["road","footpath","building"].includes(layer))return;
        features.push({
            type: "Feature",
            id: e.type + "/" + e.id,
            geometry: g,
            properties: {
                layer,
                tags: Object.fromEntries(Object.entries(t).filter(([k, v]) => typeof v === "string").slice(0, 100))
            }
        });
    }
    function attempt(e, fn) {
        try {
            fn();
        } catch (err) {
            skipped++;
            if (warnings.length < 30) warnings.push(e.type + "/" + e.id + ": " + err.message);
        }
    }
    for (const e of rs) if (e.tags?.type === "multipolygon" && layers(e.tags)) attempt(e, () => {
        const outer = [], inner = [];
        for (const m of e.members) {
            if (m.type !== "way") continue;
            requireThat(ws.has(m.ref), "Missing relation way");
            if (m.role === "inner") inner.push(ws.get(m.ref).nodes);
            else if (!m.role || m.role === "outer") outer.push(ws.get(m.ref).nodes);
        } const polys = joined(outer).map(r => [ring(coords(r))]);
        requireThat(polys.length, "Missing outer ring");
        for (const r of joined(inner).map(r => ring(coords(r)))) {
            const p = polys.find(p => insideRing(r[0], p[0]) !== "outside");
            requireThat(p, "Unassigned hole");
            p.push(r);
        } add(e, {
            type: "MultiPolygon",
            coordinates: polys
        });
        for (const m of e.members) if (m.type === "way" && layers(ws.get(m.ref)?.tags || {}) === layers(e.tags)) {
            const tags=ws.get(m.ref)?.tags||{};
            // A part with its own vertical geometry is not the parent outline.
            if(!(tags["building:part"]&&tags["building:part"]!=="no"&&!e.tags["building:part"]))consumed.add(m.ref);
        }
    });
    for (const e of ws.values()) if (layers(e.tags || {}) && !consumed.has(e.id)) attempt(e, () => {
        const r = coords(e.nodes);
        requireThat(r.length >= 2, "Short way");
        const l = layers(e.tags), closed = e.nodes.length >= 4 && e.nodes[0] === e.nodes.at(- 1), polygon = closed && (["building", "landuse", "water"].includes(l) || e.tags.area === "yes");
        add(e, polygon ? {
            type: "Polygon", coordinates: [ring(r)]
        }: {
            type: "LineString",
            coordinates: r
        });
    });
    for (const e of ns.values()) if (layers(e.tags || {})) attempt(e, () => add(e, {
        type: "Point",
        coordinates: e.p
    }));
    return {
        type: "FeatureCollection",
        features,
        skipped,
        warnings,
        source: "OpenStreetMap contributors — ODbL",
        timestamp: raw.osm3s?.timestamp_osm_base ?? null
    };
}
export function world(raw, {
    synthetic = false
} = {}) {
    const ward = extractWard(raw.boundary);
    requireThat(!!ward.properties.synthetic === synthetic && !!raw.osm.synthetic === synthetic, "Synthetic and real geography must remain separate");
    const vectors = parseOSM(raw.osm, ward);
    const b = bounds(points(ward.geometry));
    return {
        ward,
        vectors,
        synthetic,
        boundaryOnly: !vectors.features.length,
        projection: projection([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]),
        bounds: b
    };
}
/**
 * Display a verified OSM extract even when the electoral publisher is
 * unavailable. The extent is NOT a ward polygon. Membership stays unknown.
 * This is public-display geography only, never private-field geography.
 */
export function worldFromExtent(osm, extent) {
    requireThat(!osm?.synthetic, "Synthetic data cannot be public geography");
    requireThat(Array.isArray(extent) && extent.length === 4 &&
        extent.every(Number.isFinite), "Invalid public extract extent");
    const [west, south, east, north] = extent;
    requireThat(west > 72.80 && east < 72.85 && south > 19.11 && north < 19.17 &&
        east > west && north > south, "Unexpected Ward 60 extract extent");
    const vectors = parseOSM(osm, extent);
    requireThat(vectors.features.length > 0, "Empty public extract");
    return {
        ward: null,
        vectors,
        synthetic: false,
        boundaryOnly: false,
        boundaryUnavailable: true,
        bounds: extent.slice(),
        projection: projection([(west + east) / 2, (south + north) / 2])
    };
}

export function syntheticWorld() {
    const p = projection(), geo = q => p.toGeo(q), r = [[- 160, - 140], [160, - 140], [160, 140], [- 160, 140], [- 160, - 140]].map(geo);
    let id = 1;
    const elements = [];
    function n(x, z, tags) {
        const q = geo([x, z]);
        const o = {
            type: "node",
            id: id++,
            lon: q[0],
            lat: q[1],
            tags
        };
        elements.push(o);
        return o.id;
    } function w(ps, tags, closed = false) {
        const ids = ps.map(p => n(...p));
        if (closed) ids.push(ids[0]);
        elements.push({
            type: "way",
            id: id++,
            nodes: ids,
            tags
        });
    } w([[- 150, 0], [150, 0]], {
        highway: "residential",
        width: "8"
    });
    w([[0, - 130], [0, 130]], {
        highway: "residential",
        width: "6"
    });
    for (let i = 0; i < 12; i++) {
        const x = - 143 + (i % 6) * 48, z = i < 6 ? - 110: 30;
        w([[x, z], [x + 28, z], [x + 28, z + 40], [x, z + 40]], {
            building: "apartments",
            "building:levels": String(2 + i % 6)
        }, true);
    } for (let i = 0; i < 10; i++) n(- 135 + i * 28, 15, {
        natural: "tree"
    });
    w([[- 100, 85], [- 20, 85], [- 20, 127], [- 100, 127]], {
        leisure: "park"
    }, true);
    return {
        boundary: {
            type: "FeatureCollection",
            features: [{
                type: "Feature",
                properties: {
                    WARD_NO: 60,
                    synthetic: true
                },
                geometry: {
                    type: "Polygon",
                    coordinates: [r]
                }
            }]
        },
        osm: {
            elements,
            synthetic: true
        }
    };
}
export function height(t) {
    const h = Number(t.height);
    if (h > 0 && h < 600) return {
        value: h,
        source: "OSM height"
    };
    const n = Number(t["building:levels"]);
    return n > 0 && n < 100 ? {
        value: n * 3, source: "estimated floors"
    }: {
        value: t.building === "apartments" ? 18: 9,
        source: "estimated default"
    };
}
export function width(t) {
    const w = Number(t.width), n = Number(t.lanes);
    return w > 0 && w < 60 ? w: n > 0 && n < 20 ? n * 3: layers(t) === "footpath" ? 1.8: ({motorway:12,trunk:11,primary:10,secondary:8,tertiary:7,residential:5.5,service:3.5,living_street:4,track:3}[t.highway]||5.5);
}
