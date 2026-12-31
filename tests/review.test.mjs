import test from "node:test";
import assert from "node:assert/strict";
import { replay, uuid } from "../src/domain.mjs";
import { unpackResults, pendingReviews } from "../src/review-model.mjs";

const at = "2026-12-31T00:00:00Z";
function scenario() {
    const events = [];
    const issue = uuid(), observation = uuid(), original = "a".repeat(64), derivative = "b".repeat(64);
    function add(type, payload) {
        events.push({ id: uuid(), seq: events.length + 1, workspace: "evaluation", at, type, payload });
    }
    add("create", {
        issue_id: issue, category: "R01", severity: "medium", status: "recorded",
        observation: { id: observation, at, location: [72.8246, 19.1431], note: "Synthetic",
            condition: "present", accuracy: null, source: "manual", fields: {}, media: [original] }
    });
    const approval = { issue_id: issue, observation_id: observation, original_sha256: original,
        image_sha256: derivative, category: "R01", package_id: uuid(), privacy_approved: true };
    add("privacy_approval", approval);
    const result = { schema: "cimumw60.result.v1", package_id: approval.package_id,
        image_sha256: derivative, category: "R01", status: "partial", pipeline_version: "0.4.1",
        suggestions: [{ kind: "quality" }, { kind: "pothole_detection", status: "unavailable" }] };
    return { events, add, issue, approval, result };
}

test("result batch persists and each suggestion requires a human decision", () => {
    const { events, add, issue, approval, result } = scenario();
    const items = unpackResults({ schema: "cimumw60.result-batch.v1", results: [result] }, [approval]);
    add("processing_import", { items });
    add("processing_import", { items: unpackResults(result, [approval]) });
    let state = replay(events, "evaluation");
    assert.equal(pendingReviews(state).length, 1);
    const review = { issue_id: issue, result_id: items[0].id, result,
        decision: "inconclusive", reason: "Reviewed each item",
        suggestion_decisions: [{ index: 0, decision: "accepted", reason: "Quality checked" },
            { index: 1, decision: "inconclusive", reason: "No model" }] };
    add("evidence_review", review);
    state = replay(events, "evaluation");
    assert.equal(pendingReviews(state).length, 0);
    assert.equal(state.records[0].status, "recorded");
    assert.throws(() => unpackResults({ ...result, image_sha256: "c".repeat(64) }, [approval]));
});

test("missing decisions and duplicate batch items fail closed", () => {
    const { events, add, issue, approval, result } = scenario();
    assert.throws(() => unpackResults({ schema: "cimumw60.result-batch.v1", results: [result, result] }, [approval]));
    const items = unpackResults(result, [approval]);
    add("processing_import", { items });
    add("evidence_review", { issue_id: issue, result_id: items[0].id, result,
        decision: "accepted", reason: "Not enough decisions", suggestion_decisions: [] });
    assert.throws(() => replay(events, "evaluation"));
});

test("training approval and revocation are independent of processing consent", () => {
    const { events, add, approval } = scenario();
    assert.equal(replay(events, "evaluation").trainingApprovals.length, 0);
    add("training_approval", { package_id: approval.package_id, group: "capture-1",
        licence: "Synthetic test", boxes: [[0.1, 0.2, 0.6, 0.7]], label: "positive",
        training_approved: true });
    assert.equal(replay(events, "evaluation").trainingApprovals.length, 1);
    add("training_revocation", { package_id: approval.package_id, reason: "Test revoke" });
    assert.equal(replay(events, "evaluation").trainingApprovals.length, 0);
});
