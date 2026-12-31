/**
 * Anonymous reporting UI. Original photographs remain in the browser.
 * The only network operations are health, explicit report submission, and
 * receipt lookup. No account, browser persistence or background upload.
 */
import { CAT, TAXONOMY, TEXT_ONLY } from "./taxonomy.mjs";
import { imageBitmap, rectangle, flattened, png } from "./image-editor.mjs";
import { requireThat } from "./validation.mjs";
import { INTAKE_URL } from "./intake-config.mjs";

const $ = id => document.getElementById(id);
const MAX_IMAGE = 4 * 1024 * 1024;
const STATUS = {
    received: "Received — awaiting human review",
    under_review: "Under review",
    recorded: "Recorded by the team",
    not_actionable: "Closed without recording a case",
    closed: "Review closed"
};

function secret() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)),
        value => value.toString(16).padStart(2, "0")).join("");
}

async function imageEnvelope(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 16384) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
    }
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return {
        mime: "image/png",
        sha256: Array.from(hash, value => value.toString(16).padStart(2, "0")).join(""),
        data: btoa(binary),
        approved: true
    };
}

async function api(path, body) {
    requireThat(INTAKE_URL, "Online reporting is not configured on this deployment.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
        const response = await fetch(new URL(path, INTAKE_URL), {
            method: body ? "POST" : "GET",
            credentials: "omit",
            cache: "no-store",
            referrerPolicy: "no-referrer",
            headers: body ? { "Content-Type": "application/json" } : {},
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal
        });
        const value = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = Error(value.error || "Request failed (" + response.status + ")");
            error.status = response.status;
            throw error;
        }
        return value;
    } finally {
        clearTimeout(timer);
    }
}

export function createPublicReporting({ getSelection, chooseOnMap }) {
    let available = false;
    let busy = false;
    let pending = null;
    let bitmap = null;
    let crop = null;
    let masks = [];
    let preview = null;
    let previewURL = null;
    let first = null;
    let tool = "mask";
    let editGeneration = 0;

    function message(text, error = false) {
        $("report-message").textContent = text;
        $("report-message").classList.toggle("report-error", error);
    }

    function invalidatePreview() {
        editGeneration++;
        preview = null;
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = null;
        $("public-final-preview").hidden = true;
        $("public-image-approved").checked = false;
        $("public-image-approved").disabled = true;
    }

    function clearImage() {
        invalidatePreview();
        bitmap?.close();
        bitmap = null;
        crop = null;
        masks = [];
        first = null;
        $("public-photo").value = "";
        $("public-image-editor").hidden = true;
    }

    function draw() {
        if (!bitmap) return;
        const canvas = $("public-image-canvas");
        const scale = canvas.width / bitmap.width;
        const context = canvas.getContext("2d");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        context.fillStyle = "#111111";
        for (const mask of masks) context.fillRect(...mask.map(value => value * scale));
        context.strokeStyle = "#00ffdb";
        context.lineWidth = 2;
        context.strokeRect(...crop.map(value => value * scale));
    }

    function pointer(event) {
        const canvas = $("public-image-canvas");
        const bounds = canvas.getBoundingClientRect();
        return [(event.clientX - bounds.left) / bounds.width * bitmap.width,
            (event.clientY - bounds.top) / bounds.height * bitmap.height];
    }

    function setPoint(point) {
        if (!point) return;
        $("public-lon").value = point[0].toFixed(6);
        $("public-lat").value = point[1].toFixed(6);
    }

    function sync() {
        const textOnly = TEXT_ONLY.has($("public-category").value);
        $("public-photo-label").hidden = textOnly;
        if (textOnly && bitmap) clearImage();
        $("public-submit").disabled = busy || !available;
        $("public-report-form").querySelector("fieldset").disabled = busy || !!pending;
        $("public-reset").disabled = busy;
    }

    async function health() {
        available = false;
        $("intake-status").textContent = INTAKE_URL ?
            "Checking reporting service…" : "Online submission is not configured yet.";
        sync();
        try {
            const result = await api("v1/health");
            available = result.schema === "cimumw60.intake-health.v1" && result.accepting === true;
            $("intake-status").textContent = available ?
                "Anonymous submissions are open." : "Reporting service unavailable.";
        } catch {
            $("intake-status").textContent = INTAKE_URL ?
                "Reporting service unavailable. Retry without losing your form." :
                "Online submission is not configured yet.";
        }
        sync();
    }

    function open() {
        if (!pending && !$("public-lat").value) setPoint(getSelection());
        if (!$("public-time").value) {
            const current = new Date();
            $("public-time").value = new Date(current.getTime() -
                current.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        }
        $("reporting-guide").showModal();
        health();
    }

    function reset() {
        pending = null;
        $("public-report-form").reset();
        clearImage();
        $("public-receipt").hidden = true;
        $("public-receipt-code").value = "";
        setPoint(getSelection());
        const current = new Date();
        $("public-time").value = new Date(current.getTime() -
            current.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        message("");
        sync();
    }

    async function submit(event) {
        event.preventDefault();
        if (busy || !available) return;
        busy = true;
        sync();
        try {
            if (!pending) {
                const category = $("public-category").value;
                requireThat(CAT[category], "Choose an issue category.");
                requireThat($("public-lat").value.trim() && $("public-lon").value.trim(),
                    "Select a location on the map.");
                const location = [Number($("public-lon").value), Number($("public-lat").value)];
                requireThat(location.every(Number.isFinite) && Math.abs(location[0]) <= 180 &&
                    Math.abs(location[1]) <= 90, "Invalid coordinates.");
                const note = $("public-note").value.trim();
                requireThat(note.length >= 5 && note.length <= 1000, "Add a short description.");
                requireThat($("public-privacy-confirm").checked, "Read and confirm the privacy notice.");
                let image = null;
                if (bitmap) {
                    requireThat(preview && $("public-image-approved").checked,
                        "Approve the exact redacted preview, or remove the photograph.");
                    requireThat(!TEXT_ONLY.has(category), "This category permits text only.");
                    image = await imageEnvelope(preview);
                }
                pending = {
                    schema: "cimumw60.public-report.v1",
                    report_id: crypto.randomUUID(),
                    receipt_secret: secret(),
                    category,
                    location,
                    observed_at: new Date($("public-time").value).toISOString(),
                    condition: $("public-condition").value,
                    note,
                    image,
                    privacy_confirmed: true
                };
                // Preserve this code on an ambiguous network failure. A retry
                // uses exactly the same request and cannot create another case.
                $("public-receipt-code").value = pending.report_id + "." + pending.receipt_secret;
                $("public-receipt").hidden = false;
                $("public-receipt-state").textContent = "Not yet confirmed. Save this code if the connection fails.";
                sync();
            }
            const result = await api("v1/reports", pending);
            requireThat(result.report_id === pending.report_id && STATUS[result.status],
                "Unexpected intake response");
            $("public-receipt-state").textContent = STATUS[result.status];
            $("public-status-code").value = $("public-receipt-code").value;
            clearImage();
            pending = null;
            $("public-report-form").reset();
            message("Your report was received. Save the private tracking code.");
        } catch (error) {
            message(error.message || "Submission failed. Retry the same report.", true);
            if ([400, 403, 413, 415].includes(error.status)) {
                // These are definitive validation failures, not uncertain commits.
                pending = null;
                $("public-receipt").hidden = true;
            }
        } finally {
            busy = false;
            sync();
        }
    }

    async function lookup(event) {
        event.preventDefault();
        const code = $("public-status-code").value.trim();
        const match = code.match(/^([a-f0-9-]{36})\.([a-f0-9]{64})$/);
        if (!match) {
            $("public-status-result").textContent = "Enter the complete private tracking code.";
            return;
        }
        $("public-status-result").textContent = "Checking…";
        try {
            const result = await api("v1/status", {
                report_id: match[1], receipt_secret: match[2]
            });
            $("public-status-result").textContent = STATUS[result.status] || "Unknown status";
        } catch (error) {
            $("public-status-result").textContent = error.message || "Unable to check status.";
        }
    }

    function bind() {
        $("public-category").replaceChildren(new Option("Choose an issue", ""));
        for (const group of [...new Set(TAXONOMY.map(item => item.group))]) {
            const options = document.createElement("optgroup");
            options.label = group;
            for (const item of TAXONOMY.filter(item => item.group === group)) {
                options.append(new Option(item.name, item.id));
            }
            $("public-category").append(options);
        }
        $("private-report").onclick = open;
        $("close-reporting").onclick = () => $("reporting-guide").close();
        $("public-pick-location").onclick = () => {
            $("reporting-guide").close();
            chooseOnMap(point => {
                setPoint(point);
                open();
            });
        };
        $("public-retry-service").onclick = health;
        $("public-category").onchange = sync;
        $("public-report-form").onsubmit = submit;
        $("public-status-form").onsubmit = lookup;
        $("public-reset").onclick = () => {
            if (!pending || confirm("Discard this unsent or unconfirmed report? Save the code first if you already attempted submission.")) reset();
        };
        $("public-remove-photo").onclick = clearImage;
        $("public-copy-code").onclick = async () => {
            try {
                await navigator.clipboard.writeText($("public-receipt-code").value);
                $("public-receipt-state").textContent += " · Code copied";
            } catch {
                $("public-receipt-code").select();
            }
        };
        $("public-photo").onchange = async () => {
            const file = $("public-photo").files[0];
            clearImage();
            if (!file) return;
            const generation = editGeneration;
            try {
                const decoded = await imageBitmap(file);
                if (generation !== editGeneration) {
                    decoded.close();
                    return;
                }
                bitmap = decoded;
                crop = [0, 0, bitmap.width, bitmap.height];
                const scale = Math.min(1, 780 / bitmap.width, 480 / bitmap.height);
                const canvas = $("public-image-canvas");
                canvas.width = Math.max(1, Math.round(bitmap.width * scale));
                canvas.height = Math.max(1, Math.round(bitmap.height * scale));
                $("public-image-editor").hidden = false;
                draw();
            } catch (error) { message(error.message, true); }
        };
        $("public-crop").onclick = () => { tool = "crop"; message("Drag around the relevant condition."); };
        $("public-mask").onclick = () => { tool = "mask"; message("Drag opaque masks over identifying details."); };
        $("public-reset-masks").onclick = () => {
            if (!bitmap) return;
            crop = [0, 0, bitmap.width, bitmap.height];
            masks = [];
            invalidatePreview();
            draw();
        };
        const canvas = $("public-image-canvas");
        canvas.onpointerdown = event => {
            if (!bitmap) return;
            first = pointer(event);
            canvas.setPointerCapture(event.pointerId);
        };
        canvas.onpointerup = event => {
            if (!bitmap || !first) return;
            const box = rectangle(first, pointer(event), bitmap.width, bitmap.height);
            first = null;
            if (box[2] < 5 || box[3] < 5) return;
            if (tool === "crop") crop = box;
            else masks.push(box);
            invalidatePreview();
            draw();
        };
        canvas.onpointercancel = () => first = null;
        $("public-prepare-image").onclick = async () => {
            if (!bitmap) return;
            invalidatePreview();
            const generation = editGeneration;
            try {
                const blob = await png(flattened(bitmap, crop, masks));
                if (generation !== editGeneration) return;
                requireThat(blob.size <= MAX_IMAGE, "Crop to a smaller area (4 MiB maximum).");
                preview = blob;
                previewURL = URL.createObjectURL(blob);
                $("public-final-preview").src = previewURL;
                $("public-final-preview").hidden = false;
                $("public-image-approved").disabled = false;
            } catch (error) { message(error.message, true); }
        };
        sync();
    }

    return { bind, open };
}
