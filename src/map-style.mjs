/** Shared cartographic palette and layer vocabulary. */
export const COLOURS = {
    building: "#a2aeb5",
    road: "#faf9f5",
    footpath: "#b3a99a",
    landuse: "#a9c6a0",
    water: "#87b5d0",
    tree: "#6b9d72",
    barrier: "#a7998b",
    poi: "#ba7838"
};

export const LAYERS = [
    { id: "boundary", label: "Ward boundary", colour: "#087d79" },
    { id: "road", label: "Roads", colour: COLOURS.road },
    { id: "footpath", label: "Footpaths", colour: COLOURS.footpath },
    { id: "building", label: "Buildings", colour: COLOURS.building },
    { id: "landuse", label: "Parks & land use", colour: COLOURS.landuse },
    { id: "tree", label: "Trees", colour: COLOURS.tree },
    { id: "water", label: "Water", colour: COLOURS.water },
    { id: "barrier", label: "Barriers", colour: COLOURS.barrier },
    { id: "poi", label: "Mapped places", colour: COLOURS.poi },
    { id: "issues", label: "Civic observations", colour: "#c77b36" }
];

export const defaultLayers = () => Object.fromEntries(LAYERS.map(item => [item.id, true]));

export function featureName(feature) {
    if (!feature) return "";
    const tags = feature.properties.tags || {};
    return tags.name || tags["name:en"] ||
        LAYERS.find(item => item.id === feature.properties.layer)?.label || "Mapped feature";
}

export const markerColour = category =>
    category.startsWith("S") ? "#ca8530" :
        category.startsWith("R") ? "#3178b8" : "#238763";
