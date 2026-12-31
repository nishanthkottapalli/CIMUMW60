import {
    TAXONOMY,
    replay
} from "./domain.mjs";
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
export function fixtures() {
    const events = [];
    for (const [i, c] of TAXONOMY.entries()) for (let j = 0; j < 3; j++) {
        const n = i * 3 + j, at = new Date(Date.UTC(2026, 11, 1 + j)).toISOString();
        events.push({
            id: id(n + 1),
            seq: n + 1,
            workspace: "evaluation",
            type: "create",
            at,
            payload: {
                issue_id: id(n + 100),
                category: c.id,
                status: "recorded",
                severity: ["low", "medium", "high"][j],
                observation: {
                    id: id(n + 200),
                    at,
                    condition: "present",
                    note: "Synthetic test observation — not an actual civic condition",
                    location: [72.8246 + (n % 9 - 4) * .00025, 19.1431 + (Math.floor(n / 9) - 3) * .00025],
                    accuracy: null,
                    source: "manual",
                    fields: {},
                    media: []
                }
            }
        });
    } replay(events, "evaluation");
    return events;
}
