import { scaleBar } from "./map-camera.mjs";

/** Wire the accessible map buttons to either renderer, without DOM globals in GIS. */
export function createMapNavigation(getMap) {
    const get = id => document.getElementById(id);

    function update(view = getMap()?.getView()) {
        if (!view) return;
        const scale = scaleBar(view.metresPerPixel);
        if (scale && get("map-scale")) {
            get("map-scale").textContent = scale.label;
            get("map-scale").style.width = scale.pixels + "px";
            get("map-scale").dataset.resolution = String(view.metresPerPixel);
        }
        if (get("map-bearing")) {
            get("map-bearing").textContent = view.is3d ? Math.round(view.bearing) + "° N" : "N ↑";
        }
        if (get("map-tilt")) {
            get("map-tilt").hidden = !view.is3d;
            get("map-tilt").textContent = Math.round(view.elevation) + "°";
        }
        for (const id of ["map-rotate-left", "map-rotate-right", "map-north"]) {
            if (get(id)) get(id).hidden = !view.is3d;
        }
        if (get("map-gesture")) {
            get("map-gesture").textContent = view.is3d ?
                "Drag to pan · Pinch or scroll to zoom · Two fingers or rotate buttons to turn" :
                "Drag to pan · Pinch or scroll to zoom";
        }
    }

    function bind() {
        const actions = {
            "map-zoom-in": map => map.zoom(1),
            "map-zoom-out": map => map.zoom(-1),
            "map-fit": map => map.fit(),
            "map-north": map => map.north?.(),
            "map-rotate-left": map => map.rotate?.(-30),
            "map-rotate-right": map => map.rotate?.(30),
            "map-tilt": map => map.tilt?.()
        };
        for (const [id, action] of Object.entries(actions)) {
            const button = get(id);
            if (button) button.addEventListener("click", () => {
                const map = getMap();
                if (map) {
                    action(map);
                    update();
                }
            });
        }
    }

    return { bind, update };
}
