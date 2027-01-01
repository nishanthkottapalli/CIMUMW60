/** Source colours win; material-class palettes are representative estimates.
 * No random building colour or satellite-derived facade claim.
 */
import {buildingSurfaceClasses} from "./surface-classes.mjs";
const COLORS={white:"#edece6",grey:"#b0b3b3",gray:"#b0b3b3",black:"#3e4344",red:"#aa594d",
    brown:"#8a7060",beige:"#d7c5aa",cream:"#e5d8bb",yellow:"#d9c16e",blue:"#7899ab",
    green:"#8eaa87",orange:"#c18c61",silver:"#c1c7c8",terracotta:"#b5775f"};
const WALL={concrete:"#c5c3ba",cement:"#c5c3ba",brick:"#b18c73",stone:"#b8ad99",
    plaster:"#d5c5b2",glass:"#7899a7",metal:"#b1babd",wood:"#a38a6f"};
const ROOF={concrete:"#aaa8a2",tiles:"#b2816b",tile:"#b2816b",metal:"#a1aeb0",
    asphalt:"#696d6b",slate:"#777f82",tar:"#646b6d",gravel:"#a7a394"};
export function mappedColour(value) {
    if(typeof value!=="string")return null;
    const c=value.trim().toLowerCase();
    if(/^#[0-9a-f]{6}$/.test(c))return c;
    if(/^#[0-9a-f]{3}$/.test(c))return "#"+[...c.slice(1)].map(v=>v+v).join("");
    return COLORS[c]||null;
}
export function buildingAppearance(tags={}) {
    const wallMaterial=String(tags["building:material"]||"").toLowerCase();
    const roofMaterial=String(tags["roof:material"]||"").toLowerCase();
    const wall=mappedColour(tags["building:colour"]||tags["building:color"]);
    const roof=mappedColour(tags["roof:colour"]||tags["roof:color"]);
    const type=tags.building||tags["building:part"];
    const material=wallMaterial==="glass"?"building-glass":
        ["garage","garages","shed","warehouse","industrial","roof","carport"].includes(type)?"building-plain":"building-wall";
    return {wallColour:wall||WALL[wallMaterial]||"#c8bdb0",roofColour:roof||ROOF[roofMaterial]||"#b9b6ae",
        wallSource:wall?"mapped colour":WALL[wallMaterial]?"representative mapped material":"representative default",
        roofSource:roof?"mapped colour":ROOF[roofMaterial]?"representative mapped material":"representative default",
        material,textures:buildingSurfaceClasses(tags,material)};
}
