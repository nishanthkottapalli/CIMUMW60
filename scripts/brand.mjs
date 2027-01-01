/** The same brand markup is used in the public workspace and both forms. */
export const PUBLIC_HOME="https://nishanthkottapalli.github.io/CIMUMW60/";
export function brandMarkup(home=PUBLIC_HOME) {
    return `<a href="${home}" class="brand cw-brand" aria-label="Ward 60 home">
        <span class="brand-mark" aria-hidden="true">60<span>.</span></span>
        <span class="brand-wordmark">CIMUMW60 <small>Civic Intelligence · Mumbai Ward 60</small></span>
    </a>`;
}
export function applyBrand(html,home=PUBLIC_HOME) {
    if(!html.includes("<!-- CW60_BRAND -->"))throw Error("Missing shared brand marker");
    return html.replace("<!-- CW60_BRAND -->",()=>brandMarkup(home));
}
