/** Visual material classes, not inferred measurements or photographs.
 * Source attributes determine a class when available; otherwise defaults
 * are explicitly representative. This module does not change source tags.
 */
const WALL={brick:"brick",stone:"stone",glass:"glass",metal:"metal-wall",wood:"wood",plaster:"render",concrete:"render",cement:"render"};
const ROOF={tile:"roof-tile",tiles:"roof-tile",metal:"roof-metal",slate:"roof-tile",asphalt:"roof-membrane",tar:"roof-membrane",gravel:"gravel",concrete:"roof-concrete"};
const ROAD={asphalt:"asphalt",chipseal:"asphalt",paving_stones: "pavers",concrete:"road-concrete","concrete:lanes":"road-concrete","concrete:plates":"road-concrete",sett:"pavers",cobblestone:"pavers",unhewn_cobblestone:"pavers",gravel:"gravel",fine_gravel:"gravel",compacted:"gravel",ground:"gravel",dirt:"gravel",earth:"gravel",sand:"gravel",unpaved:"gravel"};
const own=(object,key)=>Object.hasOwn(object,key)?object[key]:null;
export function buildingSurfaceClasses(tags={},base="building-wall"){
    const wall=own(WALL,String(tags["building:material"]||"").toLowerCase());
    const roof=own(ROOF,String(tags["roof:material"]||"").toLowerCase());
    // Do not invent windows on roof-only or industrial volumes.
    return {wall:base==="building-glass"?"glass":base==="building-plain"?(wall==="metal-wall"?"metal-wall":"plain"):wall||"render",
        roof:roof||"roof-concrete",wallEvidence:wall?"mapped material class":"representative material class",
        roofEvidence:roof?"mapped material class":"representative material class"};
}
export function roadSurfaceClass(tags={},foot=false,unpaved=false,construction=false){
    const mapped=own(ROAD,String(tags.surface||"").toLowerCase());
    return {kind:mapped||(unpaved?"gravel":construction||foot?"neutral-surface":"asphalt"),
        evidence:mapped?"mapped surface class":"representative surface class"};
}
export const materialKey=(base,texture)=>texture?base+"~"+texture:base;
export function splitMaterial(key){const [base,texture=null]=key.split("~");return {base,texture};}
export const ROAD_TEXTURE_PRIORITY=Object.freeze({gravel:0,"neutral-surface":1,asphalt:2,"road-concrete":3,pavers:4});
