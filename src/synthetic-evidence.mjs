/** Local demo image: intentionally artificial, with no captured personal data. */
import { png } from "./privacy.mjs";

export async function syntheticEvidence() {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#747b7e";
    context.fillRect(0, 0, 320, 240);
    context.fillStyle = "#4a5154";
    context.fillRect(0, 150, 320, 90);
    context.fillStyle = "#26292b";
    context.beginPath();
    context.ellipse(155, 140, 66, 35, -0.1, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#fff";
    context.font = "16px sans-serif";
    context.fillText("SYNTHETIC TEST IMAGE", 15, 28);
    return png(canvas);
}
