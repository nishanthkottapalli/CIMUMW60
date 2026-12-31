import { CAT, TEXT_ONLY, requireThat, uuid } from "./domain.mjs";
import { sha, base64 } from "./files.mjs";
import { stripPNG } from "./image-editor.mjs";
export { imageBitmap, rectangle, flattened, stripPNG, png } from "./image-editor.mjs";

const MAX_IMAGE = 8 * 1024 * 1024;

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
