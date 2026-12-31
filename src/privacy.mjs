import { CAT, TEXT_ONLY, requireThat, uuid } from "./domain.mjs";
import { sha, base64 } from "./files.mjs";

const MAX_IMAGE = 8 * 1024 * 1024;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

// Decode locally. The original photograph is never sent to the ML worker.
export async function imageBitmap(blob) {
    requireThat(blob.size > 0 && blob.size <= MAX_IMAGE, "Image must be at most 8 MiB");
    const header = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
    const png = PNG_SIGNATURE.every((byte, index) => header[index] === byte);
    const webp =
        String.fromCharCode(...header.slice(0, 4)) === "RIFF" &&
        String.fromCharCode(...header.slice(8, 12)) === "WEBP";
    requireThat(jpeg || png || webp, "Invalid image signature");

    const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    if (bitmap.width * bitmap.height > 24000000) {
        bitmap.close();
        throw Error("Image dimensions exceed 24 megapixels");
    }
    return bitmap;
}

export function rectangle(first, second, width, height) {
    const x = Math.max(0, Math.min(width, Math.min(first[0], second[0])));
    const y = Math.max(0, Math.min(height, Math.min(first[1], second[1])));
    const right = Math.max(0, Math.min(width, Math.max(first[0], second[0])));
    const bottom = Math.max(0, Math.min(height, Math.max(first[1], second[1])));
    return [Math.floor(x), Math.floor(y), Math.ceil(right - x), Math.ceil(bottom - y)];
}

/**
 * Flatten the crop and opaque masks to new RGB pixels. Overpaint the mask
 * edges by one pixel to cover resampling boundaries. The operator must still
 * inspect the final image, including contextual identifiers and reflections.
 */
export function flattened(bitmap, crop, masks) {
    const [x, y, width, height] = crop;
    requireThat(width > 4 && height > 4, "Select a meaningful crop");

    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));

    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#20272b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, x, y, width, height, 0, 0, canvas.width, canvas.height);

    context.fillStyle = "#111111";
    for (const [left, top, maskWidth, maskHeight] of masks) {
        context.fillRect(
            Math.floor((left - x) * scale) - 1,
            Math.floor((top - y) * scale) - 1,
            Math.ceil(maskWidth * scale) + 2,
            Math.ceil(maskHeight * scale) + 2
        );
    }
    return canvas;
}

// Match the Python intake allowlist; strip ancillary text, EXIF, ICC profiles
// and unknown metadata before displaying the exact export preview.
export async function stripPNG(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    requireThat(PNG_SIGNATURE.every((byte, i) => bytes[i] === byte), "Expected PNG");

    const allowed = new Set([
        "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "sRGB",
        "gAMA", "cHRM", "pHYs", "cICP", "sBIT", "bKGD"
    ]);
    const chunks = [bytes.slice(0, 8)];
    let offset = 8;
    let ended = false;
    let first = true;
    let pixels = false;

    while (offset < bytes.length) {
        requireThat(offset + 12 <= bytes.length, "Truncated PNG");
        const length = view.getUint32(offset);
        const end = offset + 12 + length;
        const kind = String.fromCharCode(...bytes.slice(offset + 4, offset + 8));
        requireThat(end <= bytes.length, "Truncated PNG");
        if (first) {
            requireThat(kind === "IHDR" && length === 13, "Invalid PNG header");
            const width = view.getUint32(offset + 8);
            const height = view.getUint32(offset + 12);
            requireThat(width > 0 && height > 0 && width <= 1600 && height <= 1600, "Invalid crop size");
            first = false;
        } else {
            requireThat(kind !== "IHDR", "Duplicate PNG header");
        }
        if (allowed.has(kind)) {
            chunks.push(bytes.slice(offset, end));
        } else {
            requireThat(kind.charCodeAt(0) >= 97, "Unknown critical PNG chunk");
        }
        if (kind === "IDAT") pixels = true;
        offset = end;
        if (kind === "IEND") {
            requireThat(length === 0 && offset === bytes.length && pixels, "Invalid PNG termination");
            ended = true;
            break;
        }
    }
    requireThat(ended, "Incomplete PNG");
    return new Blob(chunks, { type: "image/png" });
}

export async function png(canvas) {
    const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
            image => image ? resolve(image) : reject(Error("PNG encoding failed")),
            "image/png"
        );
    });
    return stripPNG(blob);
}

// Only this minimised contract crosses the private processing boundary.
export async function requestFor(category, blob, synthetic, approved) {
    requireThat(
        approved === true && CAT[category] && !TEXT_ONLY.has(category) &&
        blob.type === "image/png" && blob.size > 0 && blob.size <= MAX_IMAGE,
        "Privacy approval and permitted PNG required"
    );

    // The preview/export must contain the same already-sanitised PNG bytes.
    // Recheck at the package boundary, not only in the canvas editor.
    const cleaned = await stripPNG(blob);
    const digest = await sha(blob);
    requireThat(await sha(cleaned) === digest, "Review metadata-stripped PNG before export");

    return {
        schema: "cimumw60.request.v1",
        package_id: uuid(),
        category,
        image_sha256: digest,
        mime: "image/png",
        image_base64: base64(new Uint8Array(await blob.arrayBuffer())),
        privacy_approved: true,
        synthetic: !!synthetic
    };
}
