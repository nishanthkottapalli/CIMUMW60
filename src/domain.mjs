// Stable import facade. Keep domain algorithms independent of browser UI and storage.
export { TAXONOMY, CAT, TEXT_ONLY } from "./taxonomy.mjs";
export {
    uuid, now, isHash, isId, requireThat, coord, date, str,
    observation, approval, resultMatches, validBox
} from "./validation.mjs";
export { STATES, allowed, replay } from "./lifecycle.mjs";
export { distance, duplicates, analytics, csv, geojson } from "./analytics.mjs";
