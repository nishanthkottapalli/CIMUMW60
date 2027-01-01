/** Shared cartographic palette and layer vocabulary. */
import {lines,points,bounds} from "./geography.mjs";
export const COLOURS = {
    building: "#c7c7ca",
    road: "#ffffff",
    footpath: "#9c9ca1",
    landuse: "#ced5ce",
    water: "#c4d3df",
    tree: "#428454",
    "tree-trunk": "#765638",
    vegetation: "#9aba93",
    context: "#617781",
    barrier: "#9d9da0",
    poi: "#727275",
    infrastructure:"#6b7995"
};

export const LAYERS = [
    { id: "boundary", label: "Ward 60 boundary", colour: "#16c8b9" },
    { id: "road", label: "Roads", colour: COLOURS.road },
    { id: "footpath", label: "Footpaths", colour: COLOURS.footpath },
    { id: "building", label: "Buildings", colour: COLOURS.building },
    { id: "landuse", label: "Parks & land use", colour: COLOURS.landuse },
    { id: "tree", label: "Mapped trees", colour: COLOURS.tree },
    { id: "context", label: "Connecting roads & places", colour: COLOURS.context },
    { id: "water", label: "Water", colour: COLOURS.water },
    { id: "barrier", label: "Barriers", colour: COLOURS.barrier },
    { id: "poi", label: "Mapped places", colour: COLOURS.poi },
    { id: "infrastructure", label: "Public infrastructure", colour: COLOURS.infrastructure },
    { id: "issues", label: "Reviewed hotspots", colour: "#c77b36" }
];

export const defaultLayers = () => Object.fromEntries(LAYERS.map(item => [item.id, true]));

export function featureName(feature) {
    if (!feature) return "";
    const tags = feature.properties.tags || {};
    return tags["name:en"] || tags.name ||
        LAYERS.find(item => item.id === feature.properties.layer)?.label || "Mapped feature";
}

export const markerColour = category =>
    category === "HOTSPOT" ? "#c3362d" : category.startsWith("S") ? "#ca8530" :
        category.startsWith("R") ? "#3178b8" : "#238763";


export const featureSearchText=f=>[f.properties.tags?.name,f.properties.tags?.["name:en"],
    f.properties.tags?.alt_name,f.properties.tags?.loc_name,f.properties.tags?.official_name,f.properties.tags?.ref]
    .filter(Boolean).join(" ").toLocaleLowerCase();
export const isVegetation=f=>["wood","scrub","grassland","wetland","forest","grass","park","garden","village_green","recreation_ground","mangrove","mangroves"].some(v=>Object.values(f.properties.tags||{}).includes(v));

export function treeDimensions(tags={}){
    const value=(key,min,max)=>{const n=Number(String(tags[key]||"").trim().replace(/\s*m$/i,""));return n>=min&&n<=max?n:null;};
    const mappedHeight=value("height",1,60),mappedCrown=value("diameter_crown",.5,40);
    const height=mappedHeight||7,crown=mappedCrown||Math.min(7,height*.68);
    return {height,crown,conifer:tags.leaf_type==="needleleaved",
        source:mappedHeight&&mappedCrown?"Mapped dimensions":"Estimated dimensions"};
}

/** Name anchors come from mapped geometry, never hardcoded neighbourhood coordinates. */
export function mapLabelCandidates(world){
    if(!world?.ward)return [];
    const names=new Map();
    for(const f of [...world.vectors.features,...(world.contextFeatures||[])]){
        const tags=f.properties.tags||{},name=tags["name:en"]||tags.name;
        if(!name||!["road","footpath","poi","landuse","building","infrastructure"].includes(f.properties.layer))continue;
        const layer=f.properties.layer,road=layer==="road"||tags.kind==="road_label";
        const major=["motorway","trunk","primary","secondary","tertiary"].includes(tags.highway);
        const publicPlace=tags.kind==="neighbourhood"||layer==="landuse"&&isVegetation(f)||!!tags.public_transport||["station","halt"].includes(tags.railway)||["school","hospital","police","fire_station","marketplace","college","university","bus_station","place_of_worship","library"].includes(tags.amenity)||["park","school","hospital","railway","bus","college","town_hall"].includes(tags.kind);
        const vertices=points(f.geometry);if(!vertices.length)continue;
        let point=vertices[Math.floor(vertices.length/2)],length=0;
        for(const line of lines(f.geometry)){
            let l=0;for(let i=1;i<line.length;i++)l+=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]);
            if(l>length){length=l;let travelled=0;for(let i=1;i<line.length;i++){const d=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]);if(d&&travelled+d>=l/2){const t=(l/2-travelled)/d;point=[line[i-1][0]+(line[i][0]-line[i-1][0])*t,line[i-1][1]+(line[i][1]-line[i-1][1])*t];break;}travelled+=d;}}
        }
        const priority=road?(major?5:4):publicPlace?3:layer==="poi"?1:0;
        const score=priority*10+Math.min(9,length*1000)+(f.properties.context?(f.properties.regional?0:1):3);
        const key=name.toLocaleLowerCase();if(!names.has(key)||score>names.get(key).score)names.set(key,{name,point,layer,priority,score,context:!!f.properties.context,road});
    }
    return [...names.values()].sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,1000);
}

/** Shared collision-aware overlay; all labels remain non-interactive. */
export function createMapLabels(element,world){
    const candidates=mapLabelCandidates(world);
    const overlay=document.createElement("div");overlay.className="geo-label-overlay";overlay.setAttribute("aria-hidden","true");
    Object.assign(overlay.style,{position:"absolute",inset:"0",pointerEvents:"none",overflow:"hidden",zIndex:"420"});
    element.append(overlay);
    function update(project,resolution,layers={}){
        if(!element.clientWidth||!element.clientHeight)return;
        const occupied=[],fragment=document.createDocumentFragment(),limit=resolution>3?12:resolution>1?24:38;
        for(const item of candidates){
            if((item.context&&layers.context===false)||(!item.context&&layers[item.layer]===false))continue;
            if(resolution>3&&item.priority<3||resolution>1&&item.priority<2)continue;
            const p=project(item.point),w=Math.min(160,Math.max(32,item.name.length*6.4)),h=17;
            if(!p||!p.every(Number.isFinite)||p[0]<w/2+8||p[0]>element.clientWidth-w/2-8||p[1]<22||p[1]>element.clientHeight-28)continue;
            const rect=[p[0]-w/2-4,p[1]-h/2-3,p[0]+w/2+4,p[1]+h/2+3];
            if(occupied.some(o=>o[0]<rect[2]&&o[2]>rect[0]&&o[1]<rect[3]&&o[3]>rect[1]))continue;
            const label=document.createElement("span");label.className="geo-map-label"+(item.context?" geo-context-label":"");
            label.textContent=item.name;label.style.left=p[0]+"px";label.style.top=p[1]+"px";
            fragment.append(label);occupied.push(rect);if(occupied.length>=limit)break;
        }
        overlay.replaceChildren(fragment);element.dataset.mapLabelCount=String(occupied.length);
    }
    return {update,dispose:()=>overlay.remove()};
}
