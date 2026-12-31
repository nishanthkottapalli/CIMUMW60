import test from "node:test";
import assert from "node:assert/strict";
import {
    TAXONOMY,
    TEXT_ONLY,
    replay,
    analytics,
    duplicates,
    uuid,
    csv,
    geojson,
    resultMatches,
    distance
} from "../src/domain.mjs";
import {
    world,
    syntheticWorld,
    projection,
    membership,
    extractWard,
    parseOSM,
    buffered,
    height
} from "../src/geography.mjs";
import {
    fixtures
} from "../src/fixtures.mjs";
import {
    sha,
    base64,
    decode64
} from "../src/files.mjs";
import {
    rectangle,
    requestFor
} from "../src/privacy.mjs";
const p = [72.8246, 19.1431], hash = "a".repeat(64), at = "2026-12-01T00:00:00Z";
const obs = (condition = "present", media = []) => ({
    id: uuid(),
    at,
    condition,
    note: "Synthetic fixture",
    location: p,
    accuracy: null,
    source: "manual",
    fields: {},
    media
});
const ev = (a, type, payload) => a.push({
    id: uuid(),
    seq: a.length + 1,
    workspace: "evaluation",
    type,
    at,
    payload
});
function initial(category = "R01", media = []) {
    const a = [], id = uuid();
    ev(a, "create", {
        issue_id: id,
        category,
        status: "recorded",
        severity: "medium",
        observation: obs("present", media)
    });
    return {
        a,
        id
    };
}
test("21 unique categories and 5 text-only conduct categories", () => {
    assert.equal(TAXONOMY.length, 21);
    assert.equal(new Set(TAXONOMY.map(c => c.id)).size, 21);
    assert.equal(TEXT_ONLY.size, 5);
    assert.throws(() => replay(initial("S01", [hash]).a, "evaluation"));
});
test("63 fixtures, analytics, CSV and GeoJSON", () => {
    const s = replay(fixtures(), "evaluation"), a = analytics(s.records);
    assert.equal(a.total, 63);
    assert.ok(Object.values(a.byCategory).every(n => n === 3));
    assert.equal(geojson(s.records).features.length, 63);
    assert.equal(csv(s.records).trim().split("\r\n").length, 64);
});
test("workspace and sequence enforced", () => {
    const {
        a
    } = initial();
    assert.throws(() => replay(a, "field"));
    a[0].seq = 2;
    assert.throws(() => replay(a, "evaluation"));
});
test("fresh absent observations required for resolution and verification", () => {
    const {
        a,
        id
    } = initial();
    ev(a, "transition", {
        issue_id: id,
        to: "unresolved",
        reason: "Test"
    });
    const bad = [...a];
    ev(bad, "transition", {
        issue_id: id,
        to: "resolved",
        reason: "Test"
    });
    assert.throws(() => replay(bad, "evaluation"));
    ev(a, "observation", {
        issue_id: id,
        observation: obs("absent")
    });
    ev(a, "transition", {
        issue_id: id,
        to: "resolved",
        reason: "Test"
    });
    const bad2 = [...a];
    ev(bad2, "transition", {
        issue_id: id,
        to: "verified",
        reason: "Test"
    });
    assert.throws(() => replay(bad2, "evaluation"));
    ev(a, "observation", {
        issue_id: id,
        observation: obs("absent")
    });
    ev(a, "transition", {
        issue_id: id,
        to: "verified",
        reason: "Test"
    });
    assert.equal(replay(a, "evaluation").records[0].status, "verified");
    ev(a, "observation", {
        issue_id: id,
        observation: obs("present")
    });
    ev(a, "transition", {
        issue_id: id,
        to: "reopened",
        reason: "Test"
    });
    assert.equal(analytics(replay(a, "evaluation").records).reopened, 1);
});
test("invalid duplicate target rejected", () => {
    const {
        a,
        id
    } = initial();
    ev(a, "transition", {
        issue_id: id,
        to: "duplicate",
        target: id,
        reason: "Test"
    });
    assert.throws(() => replay(a, "evaluation"));
});
test("duplicate suggestion respects category and location", () => {
    const {
        a,
        id
    } = initial();
    const r = replay(a, "evaluation").records;
    assert.equal(duplicates(r, "R01", p, at)[0].id, id);
    assert.deepEqual(duplicates(r, "R02", p, at), []);
    assert.deepEqual(duplicates(r, "R01", [p[0] + .01, p[1]], at), []);
    assert.ok(distance(p, [p[0] + .0001, p[1]]) > 10);
});
test("privacy approval binds original and processing result to derivative", () => {
    const {
        a,
        id
    } = initial("R01", [hash]);
    const approval = {
        issue_id: id,
        observation_id: a[0].payload.observation.id,
        original_sha256: hash,
        category: "R01",
        image_sha256: "b".repeat(64),
        package_id: uuid(),
        privacy_approved: true
    };
    ev(a, "privacy_approval", approval);
    const result = {
        schema: "cimumw60.result.v1",
        package_id: approval.package_id,
        image_sha256: approval.image_sha256,
        category: "R01",
        status: "partial",
        suggestions: [{
            kind: "quality"
        }],
        pipeline_version: "0.4.0"
    };
    assert.throws(() => resultMatches({
        ...result,
        image_sha256: hash
    }, approval));
    ev(a, "evidence_review", {
        issue_id: id,
        result,
        decision: "accepted",
        reason: "Reviewed"
    });
    const s = replay(a, "evaluation");
    assert.equal(s.reviews.length, 1);
    assert.equal(s.records[0].status, "recorded");
});
test("projection, boundary membership and synthetic isolation", () => {
    const w = world(syntheticWorld(), {
        synthetic: true
    });
    assert.equal(w.vectors.skipped, 0);
    assert.equal(membership(p, w.ward), "inside");
    assert.equal(membership([0, 0], w.ward), "outside");
    assert.throws(() => world(syntheticWorld()));
    const proj = projection(p), q = [p[0] + .001, p[1] + .001];
    assert.ok(distance(q, proj.toGeo(proj.toWorld(q))) < .0001);
    assert.ok(buffered(w.ward)[0] < w.bounds[0]);
    assert.equal(height({
        "building:levels": "8"
    }).value, 24);
});
test("ward and OSM input guards", () => {
    const g = syntheticWorld();
    assert.throws(() => extractWard({
        ...g.boundary,
        features: []
    }));
    assert.throws(() => parseOSM({
        remark: "timeout",
        elements: []
    }, g.boundary.features[0]));
});
test("SHA256 and Base64", async() => {
    assert.equal(await sha(new Blob(["abc"])), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.deepEqual([...decode64(base64(new Uint8Array([0, 2, 255])))], [0, 2, 255]);
    assert.throws(() => decode64("!!"));
});
test("crop bounds", () => assert.deepEqual(rectangle([20, 10], [- 5, 60], 30, 40), [0, 10, 20, 30]));
test("request denies conduct and unapproved images, excludes original and coordinates", async() => {
    const b = new Blob([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGP0jUhmwAaYsIoOWgkA0yIBGEDhgF8AAAAASUVORK5CYII="), c => c.charCodeAt(0))], { type: "image/png" });
    await assert.rejects(requestFor("S01", b, true, true));
    await assert.rejects(requestFor("R01", b, true, false));
    const r = await requestFor("R01", b, true, true);
    assert.equal(r.image_sha256, await sha(b));
    assert.equal(r.location, undefined);
    assert.equal(r.original_sha256, undefined);
});
