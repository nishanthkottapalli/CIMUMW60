import { CAT, TEXT_ONLY } from "./taxonomy.mjs";
import {
    approval, coord, date, isId, observation, requireThat,
    resultMatches, str, validBox
} from "./validation.mjs";

import { importResults, validateSuggestionDecisions, recordTrainingApproval, revokeTrainingApproval } from "./review-model.mjs";

export const STATES = [
    "draft", "recorded", "under_observation", "unresolved",
    "resolved", "verified", "reopened", "duplicate", "dismissed"
];

const TRANSITIONS = {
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

export function allowed(status) {
    return Object.hasOwn(TRANSITIONS, status) ? TRANSITIONS[status] : [];
}

function registerObservation(value, category, observationIds) {
    const item = observation(value, category);
    requireThat(!observationIds.has(item.id), "Duplicate observation");
    observationIds.add(item.id);
    return item;
}

function createIssue(event, existing, observationIds) {
    const payload = event.payload;
    requireThat(
        !existing && isId(payload.issue_id) && CAT[payload.category] &&
        ["draft", "recorded"].includes(payload.status) &&
        ["low", "medium", "high"].includes(payload.severity),
        "Invalid create"
    );
    const first = registerObservation(payload.observation, payload.category, observationIds);
    return {
        id: payload.issue_id,
        category: payload.category,
        severity: payload.severity,
        status: payload.status,
        created_at: event.at,
        location: first.location,
        observations: [first],
        history: [{
            from: null,
            to: payload.status,
            at: event.at,
            observation_id: first.id
        }],
        last_transition_seq: event.seq,
        revision: 1
    };
}

function transitionIssue(issue, event, records) {
    const payload = event.payload;
    requireThat(issue && allowed(issue.status).includes(payload.to), "Illegal state transition");

    const previousStatus = issue.status;
    const latest = issue.observations.at(-1);

    // A new observation is required each time; an old image cannot be reused
    // as the sole evidence for a new resolution or verification.
    if (["resolved", "verified", "reopened"].includes(payload.to)) {
        requireThat(
            (latest.seq ?? 0) > issue.last_transition_seq &&
            Date.parse(latest.at) >= Date.parse(issue.history.at(-1).at),
            "Fresh follow-up required"
        );
        requireThat(
            latest.condition === (payload.to === "reopened" ? "present" : "absent"),
            "Follow-up condition conflicts with transition"
        );
    }

    const referenced = [...records.values()].some(record => record.duplicate_of === issue.id);
    if (payload.to === "duplicate") {
        const target = records.get(payload.target);
        requireThat(
            target && target.id !== issue.id && target.category === issue.category &&
            !["draft", "duplicate", "dismissed"].includes(target.status),
            "Invalid duplicate target"
        );
        requireThat(!referenced, "Cannot mark a referenced issue duplicate");
        issue.duplicate_of = target.id;
    }
    if (payload.to === "dismissed") {
        requireThat(!referenced, "Cannot dismiss a referenced issue");
    }

    str(payload.reason, 500);
    issue.status = payload.to;
    issue.history.push({
        from: previousStatus,
        to: payload.to,
        at: event.at,
        reason: payload.reason,
        observation_id: latest.id
    });
    issue.last_transition_seq = event.seq;
    issue.revision++;
}

function reviewEvidence(payload, approvals) {
    const approved = approvals.find(item => item.package_id === payload.result?.package_id);
    requireThat(approved && approved.issue_id === payload.issue_id, "Unknown approval");
    resultMatches(payload.result, approved);
    requireThat(
        ["accepted", "corrected", "rejected", "inconclusive"].includes(payload.decision),
        "Invalid review"
    );
    str(payload.reason, 1000);
    if (payload.decision === "corrected") {
        requireThat(
            CAT[payload.corrected_category] && !TEXT_ONLY.has(payload.corrected_category),
            "Invalid corrected category"
        );
    }
    if (payload.corrected_bbox != null) {
        requireThat(validBox(payload.corrected_bbox), "Invalid corrected bounding box");
    }
}

/**
 * Reconstruct all current records from append-only JSON events.
 * It is deterministic: the same ordered event stream gives the same result.
 */
export function replay(events, workspace) {
    requireThat(
        ["evaluation", "field"].includes(workspace) &&
        Array.isArray(events) && events.length <= 30000,
        "Invalid event stream"
    );

    const records = new Map();
    const eventIds = new Set();
    const observationIds = new Set();
    const packageIds = new Set();
    const inspections = [];
    const reviews = [];
    const approvals = [];
    const processingResults = [];
    const training = new Map();

    for (const [index, event] of events.entries()) {
        requireThat(
            event && event.seq === index + 1 && event.workspace === workspace &&
            isId(event.id) && !eventIds.has(event.id),
            "Invalid event ordering or workspace"
        );
        eventIds.add(event.id);
        date(event.at);

        const payload = event.payload || {};
        const issue = records.get(payload.issue_id);
        switch (event.type) {
            case "create":
                records.set(
                    payload.issue_id,
                    createIssue(event, issue, observationIds)
                );
                break;

            case "observation": {
                requireThat(issue, "Missing issue");
                const item = registerObservation(
                    payload.observation, issue.category, observationIds
                );
                issue.observations.push({ ...item, seq: event.seq });
                issue.revision++;
                break;
            }

            case "transition":
                transitionIssue(issue, event, records);
                break;

            case "inspection":
                coord(payload.location);
                str(payload.note, 500);
                inspections.push({
                    location: payload.location,
                    at: event.at,
                    note: payload.note
                });
                break;

            case "privacy_approval":
                requireThat(issue, "Missing issue");
                approval(payload, issue);
                requireThat(!packageIds.has(payload.package_id), "Duplicate package");
                packageIds.add(payload.package_id);
                approvals.push({ ...payload, at: event.at });
                break;

            case "processing_import":
                importResults(payload, approvals, processingResults, event.at);
                break;

            case "evidence_review":
                reviewEvidence(payload, approvals);
                if (payload.result_id) {
                    const entry = processingResults.find(item => item.id === payload.result_id);
                    requireThat(!reviews.some(item => item.result_id === payload.result_id), "Result already reviewed");
                    validateSuggestionDecisions(payload, entry);
                }
                reviews.push({ ...payload, at: event.at });
                break;

            case "training_approval":
                recordTrainingApproval(payload, approvals, training, event.at);
                break;

            case "training_revocation":
                revokeTrainingApproval(payload, training);
                break;

            default:
                throw Error("Unknown event type");
        }
    }

    return { records: [...records.values()], inspections, approvals, reviews,
        processingResults, trainingApprovals: [...training.values()] };
}
