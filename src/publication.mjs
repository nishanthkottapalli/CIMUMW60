/** Strict public allowlist. Private reports cannot be used as a publication. */
import { CAT } from "./taxonomy.mjs";

const STATUS = new Set(["reported","sent","acknowledged","pending_verification","resolved","reopened","closed"]);
const OPEN = new Set(["reported","sent","acknowledged","pending_verification","reopened"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function ensure(condition) { if (!condition) throw Error("Invalid public publication"); }
function keys(value, expected) {
    return value && typeof value === "object" && !Array.isArray(value) &&
        Object.keys(value).sort().join(",") === expected.split(" ").sort().join(",");
}
function label(value) {
    return typeof value === "string" && value.trim().length > 0 && value.length <= 100 &&
        !/https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+91[\s-]*)?[6-9]\d{9}|\d{1,3}\.\d{3,}|[\u0000-\u001f]/i.test(value);
}
function day(value) {
    return typeof value === "string" && DAY.test(value) &&
        Number.isFinite(Date.parse(value+"T00:00:00Z")) &&
        new Date(value+"T00:00:00Z").toISOString().slice(0,10) === value;
}

export function validatePublication(value) {
    ensure(keys(value,"schema state scope updated_at observations hotspots") &&
        value.schema === "cimumw60.evaluation-publication.v1" && value.scope === "evaluation" &&
        ["published","not_published"].includes(value.state) &&
        Array.isArray(value.observations) && value.observations.length <= 500 &&
        Array.isArray(value.hotspots) && value.hotspots.length <= 170);
    ensure(value.state === "published" ? Number.isFinite(Date.parse(value.updated_at)) :
        value.updated_at === "" && !value.observations.length && !value.hotspots.length);
    const ids = new Set();
    for (const row of value.observations) {
        ensure(keys(row,"case_id category place office status reported_on updated_on sent_on verified_on resolution_days closure_reason") &&
            /^CW-\d{6}$/.test(row.case_id) && !ids.has(row.case_id) && CAT[row.category] &&
            label(row.place) && label(row.office) && STATUS.has(row.status) &&
            day(row.reported_on) && day(row.updated_on) && row.updated_on >= row.reported_on &&
            (row.sent_on === null || day(row.sent_on)) && (row.verified_on === null || day(row.verified_on)) &&
            (row.status === "closed" ? ["wrong","duplicate","other"].includes(row.closure_reason) : row.closure_reason === null));
        ensure(row.resolution_days === null || (row.status === "resolved" && row.sent_on &&
            row.verified_on && Number.isFinite(row.resolution_days) && row.resolution_days >= 0));
        ids.add(row.case_id);
    }
    const hotspotIds = new Set();
    let count = 0;
    for (const spot of value.hotspots) {
        ensure(keys(spot,"id location count") && /^cell--?\d+--?\d+$/.test(spot.id) &&
            !hotspotIds.has(spot.id) && Array.isArray(spot.location) && spot.location.length === 2 &&
            spot.location.every(x=>Number.isFinite(x) && Math.abs(x*10000-Math.round(x*10000))<1e-6) &&
            spot.location[0]>72.809 && spot.location[0]<72.841 &&
            spot.location[1]>19.119 && spot.location[1]<19.161 &&
            Number.isInteger(spot.count) && spot.count >= 3);
        const cell=spot.id.match(/^cell-(-?\d+)-(-?\d+)$/);
        const x=Number(cell[1]), y=Number(cell[2]);
        const expected=[
            Math.round((72.825+(x+.5)*80/(111195*Math.cos(19.141*Math.PI/180)))*10000)/10000,
            Math.round((19.141+(y+.5)*80/111195)*10000)/10000
        ];
        ensure(spot.location.every((point,index)=>Math.abs(point-expected[index])<1e-8));
        hotspotIds.add(spot.id);count+=spot.count;
    }
    ensure(count <= value.observations.filter(row=>OPEN.has(row.status)).length);
    return value;
}
export function metrics(value) {
    if (!value || value.state !== "published") return ["—","—","—","—"];
    const rows=value.observations;
    const resolved=rows.filter(row=>row.status==="resolved");
    const durations=resolved.map(row=>row.resolution_days).filter(Number.isFinite).sort((a,b)=>a-b);
    const middle=Math.floor(durations.length/2);
    const median=durations.length ? (durations.length%2 ? durations[middle] : (durations[middle-1]+durations[middle])/2) : null;
    return [rows.length,rows.filter(row=>OPEN.has(row.status)).length,resolved.length,
        median===null?"—":median.toFixed(1)+" days"];
}
export function openCase(row) { return OPEN.has(row.status); }
