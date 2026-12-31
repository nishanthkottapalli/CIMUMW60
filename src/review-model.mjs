/** Durable review and training-consent records, independent of the DOM. */
import { CAT, TEXT_ONLY } from "./taxonomy.mjs";
import { isId, requireThat, resultMatches, str, validBox, uuid } from "./validation.mjs";

const DECISIONS = ["accepted", "corrected", "rejected", "inconclusive"];
const SAFE_GROUP = /^[A-Za-z0-9_-]{1,64}$/;

export function unpackResults(value, approvals) {
    let results;
    if (value?.schema === "cimumw60.result.v1") {
        results = [value];
    } else {
        requireThat(
            value?.schema === "cimumw60.result-batch.v1" &&
            Object.keys(value).sort().join(",") === "results,schema",
            "Unknown processing-result envelope"
        );
        results = value.results;
    }
    requireThat(Array.isArray(results) && results.length > 0 && results.length <= 100,
        "Import 1–100 processing results at a time");
    requireThat(JSON.stringify(results).length <= 16 * 1024 * 1024, "Result batch too large");

    const seen = new Set();
    return results.map(result => {
        const approval = approvals.find(item => item.package_id === result.package_id);
        resultMatches(result, approval);
        requireThat(!seen.has(result.package_id), "Duplicate request in result batch");
        seen.add(result.package_id);
        return { id: uuid(), issue_id: approval.issue_id, result };
    });
}

export function importResults(payload, approvals, imported, at) {
    requireThat(Array.isArray(payload.items) && payload.items.length > 0 &&
        payload.items.length <= 100, "Invalid result batch");
    const ids = new Set(imported.map(item => item.id));
    const seen = new Set();
    for (const item of payload.items) {
        requireThat(isId(item.id) && !ids.has(item.id), "Duplicate result ID");
        const approval = approvals.find(row => row.package_id === item.result?.package_id);
        requireThat(approval && approval.issue_id === item.issue_id, "Unapproved result");
        resultMatches(item.result, approval);
        requireThat(!seen.has(item.result.package_id), "Duplicate request in import");
        seen.add(item.result.package_id);
        ids.add(item.id);
        // Re-importing exactly the same result is idempotent. A genuinely new
        // model result for the same derivative can still be reviewed separately.
        const identical = imported.some(previous =>
            previous.result.package_id === item.result.package_id &&
            JSON.stringify(previous.result) === JSON.stringify(item.result)
        );
        if (!identical) imported.push({ ...item, at });
    }
}

export function validateSuggestionDecisions(payload, entry) {
    requireThat(
        entry && entry.issue_id === payload.issue_id &&
        JSON.stringify(entry.result) === JSON.stringify(payload.result),
        "Review must reference the imported machine result"
    );
    const expected = Math.max(1, entry.result.suggestions.length);
    const decisions = payload.suggestion_decisions;
    requireThat(Array.isArray(decisions) && decisions.length === expected,
        "Review each suggestion independently");

    for (const [index, decision] of decisions.entries()) {
        requireThat(decision.index === index && DECISIONS.includes(decision.decision),
            "Missing or invalid suggestion decision");
        str(decision.reason, 1000);
        if (decision.decision === "corrected") {
            requireThat(CAT[decision.corrected_category] && !TEXT_ONLY.has(decision.corrected_category),
                "Invalid corrected category");
        }
        if (decision.corrected_bbox != null) {
            requireThat(validBox(decision.corrected_bbox), "Invalid corrected bounding box");
        }
        if (decision.relationship != null) {
            requireThat(
                entry.result.suggestions[index]?.kind === "image_duplicate_candidate" &&
                ["same_image", "same_issue_followup", "different_issue", "uncertain"].includes(decision.relationship),
                "Invalid duplicate relationship"
            );
        }
    }
}

export function pendingReviews(state) {
    const completed = new Set(state.reviews.map(review => review.result_id).filter(Boolean));
    return (state.processingResults || []).filter(item => !completed.has(item.id));
}

export function recordTrainingApproval(payload, approvals, training, at) {
    const approved = approvals.find(item => item.package_id === payload.package_id);
    requireThat(approved && approved.category === "R01", "Only approved pothole derivatives can be labelled");
    requireThat(payload.training_approved === true, "Separate training permission required");
    requireThat(typeof payload.group === "string" && SAFE_GROUP.test(payload.group),
        "Use a random, non-identifying capture-group ID");
    str(payload.licence, 200);
    requireThat(Array.isArray(payload.boxes) && payload.boxes.length <= 100 &&
        payload.boxes.every(validBox), "Invalid training annotations");
    requireThat(
        payload.label === (payload.boxes.length ? "positive" : "negative"),
        "Training label must match the reviewed boxes"
    );
    training.set(payload.package_id, {
        package_id: payload.package_id,
        group: payload.group,
        licence: payload.licence,
        boxes: payload.boxes,
        label: payload.label,
        training_approved: true,
        at
    });
}

export function revokeTrainingApproval(payload, training) {
    requireThat(training.has(payload.package_id), "No current training approval");
    str(payload.reason, 500);
    training.delete(payload.package_id);
}
