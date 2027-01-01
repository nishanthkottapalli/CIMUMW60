/** OSM Simple 3D Buildings measurements. All vertical distances are metres.
 * The source's total height includes the roof; min_height is not extra height.
 */
export function metres(value, max=600) {
    if (typeof value !== "string" && typeof value !== "number") return null;
    const match=String(value).trim().match(/^(\d+(?:\.\d+)?)(?:\s*(m|ft|feet))?$/i);
    if (!match) return null;
    const n=Number(match[1])*(/^(ft|feet)$/i.test(match[2]||"")?.3048:1);
    return Number.isFinite(n)&&n>=0&&n<=max?n:null;
}
function levels(value) {
    if(typeof value!=="number"&&!(typeof value==="string"&&/^\d+(?:\.\d+)?$/.test(value.trim())))return null;
    const n=Number(value);
    return Number.isFinite(n)&&n>=0&&n<=100?n:null;
}
export function isBuildingPart(tags={}) {
    return !!tags["building:part"]&&tags["building:part"]!=="no";
}
export function buildingSpec(tags={}) {
    const mapped=metres(tags.height)||metres(tags["building:height"]);
    const floorCount=levels(tags["building:levels"]);
    const minLevel=levels(tags["building:min_level"]);
    const sourceMin=metres(tags.min_height)??(minLevel===null?0:minLevel*3);
    const requestedRoof=String(tags["roof:shape"]||"flat").toLowerCase();
    const roofTagged=metres(tags["roof:height"],150);
    const roofLevels=levels(tags["roof:levels"]);
    // Only estimate a pitched roof if its shape was actually mapped.
    const roofEstimate=requestedRoof==="flat"?0:(roofTagged??(roofLevels===null?3:roofLevels*3));
    let total=mapped!==null&&mapped>0?mapped:
        floorCount!==null&&floorCount>0?floorCount*3+roofEstimate:
        sourceMin+((tags.building==="apartments")?18:9);
    total=Math.min(600,total);
    const base=sourceMin<total?sourceMin:0;
    const conflict=sourceMin>=total;
    const rise=Math.min(roofEstimate,Math.max(0,total-base-.3));
    const roofHeight=requestedRoof==="flat"?0:rise;
    const wallHeight=total-base-roofHeight;
    // building:levels is an above-ground count, not roof levels.
    const occupied=floorCount===null?null:Math.max(1,floorCount-(minLevel??Math.round(base/3)));
    const floorPitch=occupied===null?3:Math.max(1.8,Math.min(5,wallHeight/occupied));
    return {base,total,roofHeight,eave:total-roofHeight,floorPitch,requestedRoof,
        heightSource:mapped!==null&&mapped>0?"mapped height":floorCount!==null&&floorCount>0?"estimated floors":"estimated default",
        roofSource:roofTagged!==null?"mapped roof height":roofLevels!==null?"estimated roof levels":"estimated roof height",
        conflict,part:isBuildingPart(tags)};
}
