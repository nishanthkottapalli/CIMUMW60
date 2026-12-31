/** Import private SSH-exported submissions as unverified draft cases. */
import { CAT, TEXT_ONLY, isId, isHash, requireThat, date, uuid, now, replay } from "./domain.mjs";
import { membership } from "./geography.mjs";
import { sha, decode64 } from "./files.mjs";
import { imageBitmap, stripPNG } from "./image-editor.mjs";

export async function importIntake(envelope, store, ward, expectedCount) {
    requireThat(store.workspace === "field" && ward && !ward.properties?.synthetic,
        "Open private field workspace with actual electoral geography first");
    requireThat(envelope?.schema === "cimumw60.admin-intake.v1" &&
        Array.isArray(envelope.reports) && envelope.reports.length <= 100,
        "Invalid private intake bundle");
    const prepared = [];
    const ids = new Set();

    for (const entry of envelope.reports) {
        const report = entry?.report;
        requireThat(report?.schema === "cimumw60.public-report.v1" &&
            isId(report.report_id) && !ids.has(report.report_id) &&
            CAT[report.category] && ["present", "uncertain"].includes(report.condition) &&
            typeof report.note === "string" && report.note.trim().length >= 5 &&
            report.note.length <= 1000 && report.privacy_confirmed === true &&
            Object.keys(report).sort().join(",") ===
                "category,condition,image,location,note,observed_at,privacy_confirmed,report_id,schema",
            "Invalid intake report");
        ids.add(report.report_id);
        date(report.observed_at);
        date(entry.received_at);
        requireThat(["inside", "boundary"].includes(membership(report.location, ward)),
            "Incoming location is outside the local electoral boundary");
        const media = [];
        if (report.image != null) {
            const image = report.image;
            requireThat(!TEXT_ONLY.has(report.category) && image.approved === true &&
                image.mime === "image/png" && isHash(image.sha256), "Invalid intake image");
            const blob = new Blob([decode64(image.data)], { type: "image/png" });
            requireThat(blob.size <= 4 * 1024 * 1024 && await sha(blob) === image.sha256,
                "Intake image integrity failure");
            requireThat(await sha(await stripPNG(blob)) === image.sha256, "Unexpected image metadata");
            const bitmap = await imageBitmap(blob);
            bitmap.close();
            media.push(await store.putImage(blob));
        }
        prepared.push({ report, media });
    }

    // Commit all new draft events in one logical update. Re-importing a
    // report skips an existing identifier rather than creating duplicate cases.
    return store.lock(async () => {
        const current = await store.snapshot();
        requireThat(current.events.length === expectedCount, "Workspace changed; reopen it");
        const events = [...current.events];
        const existing = new Set(replay(events, "field").records.map(item => item.id));
        let imported = 0;
        for (const { report, media } of prepared) {
            if (existing.has(report.report_id)) continue;
            events.push({
                id: uuid(), seq: events.length + 1, workspace: "field", type: "create", at: now(),
                payload: {
                    issue_id: report.report_id, category: report.category, status: "draft",
                    severity: "medium",
                    observation: {
                        id: uuid(), at: report.observed_at, location: report.location,
                        condition: report.condition, source: "map", accuracy: null,
                        note: "Anonymous community submission (unverified): " + report.note,
                        fields: {}, media
                    }
                }
            });
            existing.add(report.report_id);
            imported++;
        }
        await store.commit({ ...current, events });
        return { events, imported };
    });
}
