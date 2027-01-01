/** Generate a standalone reporting page using the existing reviewed form. */
import fs from "node:fs/promises";
import path from "node:path";
import { TAXONOMY } from "../src/taxonomy.mjs";
import { CATEGORY_HELP } from "../src/category-guide.mjs";
import {applyBrand} from "./brand.mjs";

const read = file => fs.readFile(file,"utf8");
const escapeScript = source => source.replace(/<\/script/gi,"<\\/script");
export async function buildEvaluation(output) {
    let html = applyBrand(await read("google/client/Index.template.html"),"./");
    const brandCSS=await read("styles/brand.css");
    const css = await read("google/client/styles.css");
    const leafletCSS = (await read("node_modules/leaflet/dist/leaflet.css"))
        .replace(/url\([^)]*images\/[^)]+\)/g,"none");
    const leaflet = await read("node_modules/leaflet/dist/leaflet.js");
    const editor = (await read("src/image-editor.mjs")).replace(/^import .*;\s*$/gm,"").replace(/^export /gm,"");
    const helper = "function requireThat(condition,message){if(!condition)throw Error(message);}\n";
    const transport = (await read("src/evaluation-transport.js"))
        .replace("/* CATEGORY_CATALOGUE */ []",JSON.stringify(TAXONOMY));
    const sprite = (await read("assets/category-icons.svg")).replace("<svg ","<svg width=\"0\" height=\"0\" style=\"position:absolute;overflow:hidden\" ");
    const reporter = "const CATEGORY_HELP = "+JSON.stringify(CATEGORY_HELP)+";\n"+await read("google/client/report.js");
    html = html.replace('<base target="_top">','<meta name="referrer" content="no-referrer">')
        .replace(/https:\/\/nishanthkottapalli\.github\.io\/CIMUMW60\//g,"./")
        .replace("Citizens' reporting website","Supervised evaluation")
        .replace("Connecting to reporting service…","Preparing the local evaluation form…")
        .replace("Retry connection","Reload map / form")
        .replace("The server independently checks membership.","The internal importer independently checks membership.")
        .replace("My report goes privately to the review team. Nothing is automatically published or sent to an authority.",
            "I will share this package only with the authorised evaluation coordinator. Nothing is automatically uploaded or sent to an authority.")
        .replace('<p class="help">The service does not ask who you are.',
            '<label class="check"><input type="checkbox" id="evaluation-consent" required> I agree that the evaluation team may store my minimised report and approved derivative in its encrypted private GitHub evaluation store. Git history and existing copies may persist.</label><label class="check" id="training-choice" hidden><input type="checkbox" id="training-permission"> Optional: I separately permit this derivative to be used for internal model training, subject to human approval. Reporting is unaffected if I decline.</label><p class="help">The service does not ask who you are.')
        .replace("Send anonymously","Download report package")
        .replace("Private tracking code</h2>","Evaluation report reference</h2>")
        .replace("Save the complete code. We cannot recover a lost secret.","Save this reference and transfer the downloaded package privately. It is not a submission receipt.")
        .replace("Copy tracking code","Copy reference")
        .replace('<section class="step" id="tracking-section">','<section class="step" id="tracking-section" hidden>')
        .replace("<!-- CIVIC_ICONS -->",()=>sprite).replace("/* LEAFLET_CSS */",()=>leafletCSS)
        .replace("/* CLIENT_CSS */",()=>css).replace("/* BRAND_CSS */",()=>brandCSS)
        .replace("/* LEAFLET_JS */",()=>escapeScript(leaflet))
        .replace("/* SHARED_EDITOR_JS */",()=>escapeScript(helper+editor))
        .replace("/* REPORT_CLIENT_JS */",()=>escapeScript(transport+"\n"+reporter));
    // Generated inline source hashes, not an unrestricted inline script policy.
    const {createHash} = await import("node:crypto");
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match =>
        "'sha256-"+createHash("sha256").update(match[1]).digest("base64")+"'");
    html = html.replace("<head>","<head>\n    <meta name=\"cimumw60-revision\" content=\"" + (process.env.GITHUB_SHA || "local") + "\">");
    const policy = "default-src 'self'; script-src 'self' "+scripts.join(" ")+"; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' https://raw.githubusercontent.com https://cdn.jsdelivr.net https://nishanthkottapalli.github.io; object-src 'none'; base-uri 'none'; form-action 'none'";
    html = html.replace("<head>","<head>\n    <meta http-equiv=\"Content-Security-Policy\" content=\""+policy+"\">");
    await fs.writeFile(path.join(output,"report.html"),html);
}
