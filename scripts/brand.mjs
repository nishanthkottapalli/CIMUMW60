/** The same brand markup is used in the public workspace and both forms. */
import {readFileSync} from "node:fs";
export const RELEASE_VERSION=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8")).version;
if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/.test(RELEASE_VERSION))throw Error("Invalid release version");
export const PUBLIC_HOME="https://nishanthkottapalli.github.io/CIMUMW60/";
export function brandMarkup(home=PUBLIC_HOME) {
    return `<a href="${home}" class="brand cw-brand" aria-label="Ward 60 home">
        <span class="brand-mark" aria-hidden="true">60<span>.</span></span>
        <span class="brand-wordmark">CIMUMW60 <small>Civic Intelligence · Mumbai Ward 60</small></span>
    </a>`;
}
export function applyBrand(html,home=PUBLIC_HOME) {
    if(!html.includes("<!-- CW60_BRAND -->"))throw Error("Missing shared brand marker");
    if(!html.includes("<!-- CW60_FOOTER -->"))throw Error("Missing shared footer marker");
    return html.replace("<!-- CW60_BRAND -->",()=>brandMarkup(home))
        .replace("<!-- CW60_FOOTER -->",()=>`<footer class="cw-footer">CIMUMW60 · Public reporting · v${RELEASE_VERSION}</footer>`);
}
