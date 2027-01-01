/** Shared cartographic palette and layer vocabulary. */
export const COLOURS = {
    building: "#c7c7ca",
    road: "#ffffff",
    footpath: "#9c9ca1",
    landuse: "#ced5ce",
    water: "#c4d3df",
    tree: "#a0b4a3",
    barrier: "#9d9da0",
    poi: "#727275"
};

export const LAYERS = [
    { id: "boundary", label: "Ward 60 boundary", colour: "#16c8b9" },
    { id: "road", label: "Roads", colour: COLOURS.road },
    { id: "footpath", label: "Footpaths", colour: COLOURS.footpath },
    { id: "building", label: "Buildings", colour: COLOURS.building },
    { id: "landuse", label: "Parks & land use", colour: COLOURS.landuse },
    { id: "tree", label: "Trees", colour: COLOURS.tree },
    { id: "water", label: "Water", colour: COLOURS.water },
    { id: "barrier", label: "Barriers", colour: COLOURS.barrier },
    { id: "poi", label: "Mapped places", colour: COLOURS.poi },
    { id: "issues", label: "Reviewed hotspots", colour: "#c77b36" }
];

export const defaultLayers = () => Object.fromEntries(LAYERS.map(item => [item.id, true]));

export function featureName(feature) {
    if (!feature) return "";
    const tags = feature.properties.tags || {};
    return tags.name || tags["name:en"] ||
        LAYERS.find(item => item.id === feature.properties.layer)?.label || "Mapped feature";
}

export const markerColour = category =>
    category === "HOTSPOT" ? "#c3362d" : category.startsWith("S") ? "#ca8530" :
        category.startsWith("R") ? "#3178b8" : "#238763";
