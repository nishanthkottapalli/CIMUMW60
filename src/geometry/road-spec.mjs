/** Shared road styling. The geographic centreline is never changed by styling. */
import {roadSurfaceClass} from "../materials/surface-classes.mjs";
const FOOT=new Set(["footway","path","pedestrian","steps","cycleway","bridleway"]);
const DEFAULT_WIDTH={motorway:12,trunk:11,primary:10,secondary:8,tertiary:7,
    residential:5.5,unclassified:5.5,minor:5.5,service:3.5,living_street:4,track:3,
    motorway_link:5,trunk_link:5,primary_link:4.5,secondary_link:4.5,tertiary_link:4};
const FOOT_WIDTH={pedestrian:5,footway:1.8,path:1.8,steps:1.5,cycleway:2.5,bridleway:2.5};
export const footHighway=kind=>FOOT.has(kind);
const VEHICLE=/^(motorway|trunk|primary|secondary|tertiary)(?:_link)?$|^(residential|unclassified|minor|service|living_street|track|road|busway|bus_guideway|raceway)$/;
const RESTRICTED=new Set(["no","private","customers","delivery","destination","permit","agricultural","forestry"]);
export function vehicleClass(tags={},layer=null){
    const kind=String(tags["area:highway"]||tags.highway||"road").toLowerCase();
    const foot=layer==="footpath"||FOOT.has(kind);
    const access=String(tags.motorcar??tags.motor_vehicle??tags.vehicle??tags.access??"").toLowerCase();
    if(foot||!VEHICLE.test(kind)||kind==="construction"||tags.construction==="yes")return "non-vehicle";
    if(RESTRICTED.has(access)||["busway","bus_guideway","raceway"].includes(kind))return "restricted";
    // A road class is not proof of public access or current traffic legality.
    return ["yes","designated","permissive"].includes(access)?"mapped-permitted":"vehicle-class";
}
export function mappedWidth(value){
    const m=String(value??"").trim().match(/^(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet)?$/i);
    if(!m)return null;
    const n=Number(m[1])*(/^(ft|feet)$/i.test(m[2]||"")?.3048:1);
    return n>0&&n<=60?n:null;
}
export function roadSpec(tags={},layer=null){
    const kind=String(tags["area:highway"]||tags.highway||"road").toLowerCase();
    const foot=layer==="footpath"||FOOT.has(kind);
    const explicit=mappedWidth(tags["width:carriageway"])??mappedWidth(tags.width);
    const lanes=Number(tags.lanes),hasLanes=Number.isInteger(lanes)&&lanes>0&&lanes<=16;
    const oneWay=["yes","1","-1","true"].includes(String(tags.oneway))||tags.junction==="roundabout";
    const major=/^(motorway|trunk|primary|secondary|tertiary)(?:_link)?$/.test(kind);
    // A traffic lane is not the whole paved envelope. Allow a modest
    // cartographic margin on arterial roads; minor alleys remain narrow.
    const oneLane=kind==="service"||kind==="track"?3.5:major?4.5:3.5;
    const estimate=foot?(FOOT_WIDTH[kind]??1.8):hasLanes?(lanes===1?oneLane:lanes*3+(major?.75:0)):
        oneWay?(major?Math.max(4.5,(DEFAULT_WIDTH[kind]??5.5)*.55):oneLane):(DEFAULT_WIDTH[kind]??5.5);
    const underground=["yes","building_passage","culvert"].includes(String(tags.tunnel))||Number(tags.layer)<0&&tags.covered==="yes";
    const bridge=!!tags.bridge&&tags.bridge!=="no";
    const construction=kind==="construction"||tags.construction==="yes";
    const unpaved=["unpaved","gravel","ground","dirt","sand","earth","compacted","fine_gravel"].includes(tags.surface);
    return {kind,width:explicit??estimate,widthSource:explicit!==null?"Mapped width":hasLanes&&!foot?"Lane-based estimate":"Class-based estimate",
        foot,underground,bridge,construction,major,unpaved,oneWay,vehicle:vehicleClass(tags,layer),surface:roadSurfaceClass(tags,foot,unpaved,construction),
        // A small rendering offset for overlapping surfaces; not bridge elevation.
        displayOffset:bridge?.18:major?.12:.09,
        material:foot?"footpath":construction?"road-construction":unpaved?"road-unpaved":major?"road-major":"road-local"};
}
export function roadPixelStyle(tags={},layer="road",resolution=1,context=false){
    const spec=roadSpec(tags,layer);
    return {weight:Math.max(.9,Math.min(38,spec.width/Math.max(.1,resolution))),
        color:spec.underground?"#8d9197":spec.construction?"#b69b7b":
        spec.foot?"#999d99":spec.unpaved?"#b9aa95":context?"#aebbc1":spec.major?"#f4f1e8":"#e3e4e1",
        opacity:spec.underground?.6:.95,dashArray:spec.underground||spec.construction?"5 4":spec.foot?"3 2":null};
}
