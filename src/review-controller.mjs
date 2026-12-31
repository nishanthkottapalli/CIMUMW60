/** Browser review workstation. Domain state remains owned by the event log. */
import { CAT, TEXT_ONLY, TAXONOMY } from "./taxonomy.mjs";
import { requireThat, validBox } from "./validation.mjs";
import { imageBitmap, requestFor } from "./privacy.mjs";
import { unpackResults, pendingReviews } from "./review-model.mjs";

const $ = id => document.getElementById(id);
function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
}
function action(label, callback) {
    const button = element("button", label);
    button.type = "button";
    button.onclick = callback;
    return button;
}
function pointer(canvas, event) {
    const bounds = canvas.getBoundingClientRect();
    return [
        Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
        Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    ];
}
function boxFrom(first, second) {
    return [
        Math.min(first[0], second[0]), Math.min(first[1], second[1]),
        Math.max(first[0], second[0]), Math.max(first[1], second[1])
    ];
}
function sizeCanvas(canvas, bitmap) {
    const scale = Math.min(1, 900 / bitmap.width, 600 / bitmap.height);
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
}
function paintBox(canvas, context, box, colour) {
    if (!validBox(box)) return;
    context.strokeStyle = colour;
    context.lineWidth = 2;
    const [x1, y1, x2, y2] = box;
    context.strokeRect(x1 * canvas.width, y1 * canvas.height,
        (x2 - x1) * canvas.width, (y2 - y1) * canvas.height);
}

export function createReviewController(api) {
    let current = null;
    let training = null;
    let dragStart = null;
    let comparisonURL = null;
    const wrap = operation => () => api.run(operation);

    function clearReview() {
        current?.bitmap.close();
        current = null;
        dragStart = null;
        if (comparisonURL) URL.revokeObjectURL(comparisonURL);
        comparisonURL = null;
        $("duplicate-preview").replaceChildren();
    }

    function render() {
        const target = $("review-queue");
        target.replaceChildren();
        if (api.publicSite || !api.getStore()) {
            target.append(element("p", "Evidence review is available in the local application."));
            return;
        }
        const state = api.getState();
        const pending = pendingReviews(state);
        target.append(element("p", pending.length + " result packages awaiting review"));
        for (const item of pending) {
            const row = element("div");
            row.className = "record";
            row.append(
                element("span", CAT[item.result.category].name + " · " +
                    item.result.status + " · " + item.result.suggestions.length + " suggestions"),
                action("Review", wrap(() => open(item)))
            );
            target.append(row);
        }
    }

    async function importFile() {
        requireThat(!api.publicSite && api.getStore(), "Local workspace required");
        const value = await api.pickJSON(20 * 1024 * 1024);
        if (!value) return;
        const items = unpackResults(value, api.getState().approvals);
        await api.append("processing_import", { items });
        api.message("Imported processing results into the durable review queue.");
        render();
    }

    async function open(entry) {
        clearReview();
        const approved = api.getState().approvals.find(item =>
            item.package_id === entry.result.package_id
        );
        requireThat(approved, "Missing local approval");
        const bitmap = await imageBitmap(await api.getStore().image(approved.image_sha256));
        current = {
            entry, approved, bitmap, index: 0,
            decisions: Array(Math.max(1, entry.result.suggestions.length)).fill(null),
            correction: null
        };
        sizeCanvas($("annotation"), bitmap);
        $("suggestion-index").replaceChildren();
        const suggestions = entry.result.suggestions.length
            ? entry.result.suggestions : [{ kind: "No machine suggestion" }];
        suggestions.forEach((item, index) => {
            $("suggestion-index").append(new Option((index + 1) + ". " + item.kind, index));
        });
        $("review-dialog").showModal();
        await selectSuggestion(0);
    }

    function drawReview() {
        if (!current) return;
        const canvas = $("annotation");
        const context = canvas.getContext("2d");
        context.drawImage(current.bitmap, 0, 0, canvas.width, canvas.height);
        const selected = current.entry.result.suggestions[current.index];
        if (selected) {
            paintBox(canvas, context, selected.bbox, "#60dfc5");
            for (const region of selected.regions || []) paintBox(canvas, context, region.bbox, "#60dfc5");
        }
        paintBox(canvas, context, current.correction, "#ffc777");
    }

    async function selectSuggestion(index) {
        if (!current) return;
        current.index = index;
        const previous = current.decisions[index];
        const suggestion = current.entry.result.suggestions[index] || { kind: "empty_result" };
        current.correction = previous?.corrected_bbox ?? null;
        $("decision").value = previous?.decision ?? "";
        $("correct-category").value = previous?.corrected_category ?? current.entry.result.category;
        $("review-reason").value = previous?.reason ?? "";
        $("relationship").value = previous?.relationship ?? "";
        $("relationship-label").hidden = suggestion.kind !== "image_duplicate_candidate";
        $("machine-output").textContent = JSON.stringify(suggestion, null, 2);
        $("review-progress").textContent = current.decisions.filter(Boolean).length +
            " / " + current.decisions.length + " suggestions reviewed";
        $("save-review").disabled = current.decisions.some(item => item === null);
        drawReview();

        if (comparisonURL) URL.revokeObjectURL(comparisonURL);
        comparisonURL = null;
        const panel = $("duplicate-preview");
        panel.replaceChildren();
        if (suggestion.kind !== "image_duplicate_candidate") return;
        const match = api.getState().approvals.find(item =>
            item.package_id === suggestion.candidate_package_id
        );
        if (!match) {
            panel.append(element("p", "Historical candidate not available in this local workspace."));
            return;
        }
        try {
            const blob = await api.getStore().image(match.image_sha256);
            comparisonURL = URL.createObjectURL(blob);
            const image = element("img");
            image.src = comparisonURL;
            image.alt = "Earlier approved derivative";
            panel.append(element("h3", "Earlier approved evidence"), image);
        } catch {
            panel.append(element("p", "Historical image unavailable; review as inconclusive."));
        }
    }

    async function saveSuggestion() {
        requireThat(current, "Open a review first");
        const decision = $("decision").value;
        const reason = $("review-reason").value.trim();
        const suggestion = current.entry.result.suggestions[current.index];
        requireThat(decision && reason, "Choose a decision and enter a reason");
        let relationship = null;
        if (suggestion?.kind === "image_duplicate_candidate") {
            relationship = $("relationship").value;
            requireThat(relationship, "Choose the image/issue relationship explicitly");
        }
        const record = {
            index: current.index,
            decision,
            reason,
            corrected_category: $("correct-category").value,
            corrected_bbox: decision === "corrected" ? current.correction : null,
            relationship
        };
        current.decisions[current.index] = record;
        const next = current.decisions.findIndex(item => item === null);
        if (next >= 0) {
            $("suggestion-index").value = String(next);
            await selectSuggestion(next);
        } else {
            $("review-progress").textContent = "All suggestions reviewed. Save the human decisions.";
            $("save-review").disabled = false;
        }
    }

    async function saveReview() {
        requireThat(current && current.decisions.every(Boolean), "Review every suggestion first");
        const { entry, decisions } = current;
        const allAccepted = decisions.every(item => item.decision === "accepted");
        const allRejected = decisions.every(item => item.decision === "rejected");
        // The overall result is only a summary, never an issue-state transition.
        const decision = allAccepted ? "accepted" : allRejected ? "rejected" : "inconclusive";
        await api.append("evidence_review", {
            issue_id: entry.issue_id,
            result_id: entry.id,
            result: entry.result,
            decision,
            reason: "Individual human decisions recorded for every machine suggestion.",
            suggestion_decisions: decisions
        });
        $("review-dialog").close();
        api.message("Human review saved; the civic issue lifecycle is unchanged.");
        render();
    }

    async function openTraining(approval) {
        requireThat(!api.publicSite && approval.category === "R01", "Local pothole derivative required");
        training?.bitmap.close();
        const bitmap = await imageBitmap(await api.getStore().image(approval.image_sha256));
        training = { approval, bitmap, boxes: [] };
        sizeCanvas($("training-canvas"), bitmap);
        $("training-group").value = "";
        $("training-licence").value = "";
        $("training-label").value = "";
        $("training-consent").checked = false;
        drawTraining();
        $("case-dialog").close();
        $("training-dialog").showModal();
    }

    function drawTraining() {
        if (!training) return;
        const canvas = $("training-canvas");
        const context = canvas.getContext("2d");
        context.drawImage(training.bitmap, 0, 0, canvas.width, canvas.height);
        for (const box of training.boxes) paintBox(canvas, context, box, "#60dfc5");
        $("training-count").textContent = training.boxes.length + " manually labelled boxes";
    }

    async function saveTraining() {
        requireThat(training && $("training-consent").checked, "Separate training permission required");
        const label = $("training-label").value;
        requireThat(label === (training.boxes.length ? "positive" : "negative"),
            "Label must match the reviewed boxes");
        await api.append("training_approval", {
            package_id: training.approval.package_id,
            group: $("training-group").value.trim(),
            licence: $("training-licence").value.trim(),
            boxes: training.boxes,
            label,
            training_approved: true
        });
        $("training-dialog").close();
        api.message("Training approval recorded locally. No automatic training or upload.");
    }

    async function exportTraining() {
        requireThat(!api.publicSite && api.getStore(), "Local workspace required");
        const state = api.getState();
        const approvals = state.trainingApprovals || [];
        requireThat(approvals.length > 0 && approvals.length <= 100, "Approve 1–100 training examples");
        const images = [];
        for (const label of approvals) {
            const approved = state.approvals.find(item => item.package_id === label.package_id);
            const blob = await api.getStore().image(approved.image_sha256);
            const request = await requestFor(
                "R01", new Blob([blob], { type: "image/png" }),
                api.getWorkspace() === "evaluation", true
            );
            request.package_id = approved.package_id;
            images.push({
                request, group: label.group, licence: label.licence,
                boxes: label.boxes, training_approved: true
            });
        }
        const envelope = { schema: "cimumw60.training-exchange.v1", images };
        requireThat(JSON.stringify(envelope).length <= 128 * 1024 * 1024, "Export a smaller training package");
        api.download(envelope, "approved.training-batch.json");
        api.message("Separately approved training derivatives exported. Keep private.");
    }

    function bind() {
        $("import-result").onclick = wrap(importFile);
        $("suggestion-index").onchange = () => api.run(() =>
            selectSuggestion(Number($("suggestion-index").value))
        );
        $("save-suggestion").onclick = wrap(saveSuggestion);
        $("save-review").onclick = wrap(saveReview);
        $("review-dialog").addEventListener("close", clearReview);
        const canvas = $("annotation");
        canvas.onpointerdown = event => {
            if (!current) return;
            dragStart = pointer(canvas, event);
            canvas.setPointerCapture(event.pointerId);
        };
        canvas.onpointerup = event => {
            if (!current || !dragStart) return;
            const box = boxFrom(dragStart, pointer(canvas, event));
            dragStart = null;
            if (validBox(box)) current.correction = box;
            drawReview();
        };
        canvas.onpointercancel = () => dragStart = null;

        $("export-training").disabled = api.publicSite;
        $("export-training").onclick = wrap(exportTraining);
        $("save-training").onclick = wrap(saveTraining);
        $("undo-training-box").onclick = () => {
            training?.boxes.pop();
            drawTraining();
        };
        const tc = $("training-canvas");
        tc.onpointerdown = event => {
            if (!training) return;
            dragStart = pointer(tc, event);
            tc.setPointerCapture(event.pointerId);
        };
        tc.onpointerup = event => {
            if (!training || !dragStart) return;
            const box = boxFrom(dragStart, pointer(tc, event));
            dragStart = null;
            if (validBox(box) && training.boxes.length < 100) training.boxes.push(box);
            drawTraining();
        };
        tc.onpointercancel = () => dragStart = null;
        $("training-dialog").addEventListener("close", () => {
            training?.bitmap.close();
            training = null;
            dragStart = null;
        });
    }

    return { bind, render, openTraining };
}
