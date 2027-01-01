import { COLOURS, defaultLayers, markerColour, featureName } from "./map-style.mjs";
import { clamp, leafletResolution, leafletZoom } from "./map-camera.mjs";
import { insideDisplayWard } from "./ward-display.mjs";

const toLatLng = point => [point[1], point[0]];
const toGeo = point => [point.lng, point.lat];

export async function leafletMap(element, world, selectPoint, options = {}) {
    const L = await import("../vendor/leaflet/leaflet.esm.js");
    element.dataset.wardBoundary=world?.ward?"outline":"unavailable";
    if(world?.ward&&!world.wardClipped&&world.vectors.features.length)throw Error("Unclipped ward geography");
    const map = L.map(element, {
        preferCanvas: false,
        zoomControl: false,
        attributionControl: true,
        zoomSnap: 0.5,
        zoomDelta: 0.5,
        minZoom: 12,
        maxZoom: 21,
        zoomAnimation: false,
        fadeAnimation: false,
        markerZoomAnimation: false,
        inertia: false,
        trackResize: false
    });

    let disposed = false;
    let needsInitialFit = false;
    const layers = defaultLayers();
    const groups = new Map();
    map.createPane("ward-ground");map.getPane("ward-ground").style.zIndex="205";
    map.createPane("ward-outline");map.getPane("ward-outline").style.zIndex="410";
    if(world?.ward)L.geoJSON(world.ward,{pane:"ward-ground",interactive:false,style:{stroke:false,fillColor:"#dededf",fillOpacity:1}}).addTo(map);
    const selectionGroup = L.layerGroup().addTo(map);
    const issueGroup = L.layerGroup().addTo(map);

    function getView() {
        const centre = map.getCenter();
        return {
            centre: toGeo(centre),
            metresPerPixel: leafletResolution(centre.lat, map.getZoom()),
            bearing: 0,
            elevation: 90,
            is3d: false
        };
    }

    function notify() {
        if (!disposed) options.onViewChange?.(getView());
    }

    function fit() {
        if (disposed) return;
        if (!element.clientWidth || !element.clientHeight) {
            needsInitialFit = true;
            return;
        }
        needsInitialFit = false;
        if (world) {
            const [west, south, east, north] = world.bounds;
            map.fitBounds([[south, west], [north, east]], {
                padding: [36, 36], animate: false
            });
        } else {
            map.setView([19.1431, 72.8246], 15.5, { animate: false });
        }
        notify();
    }

    map.setView([19.1431, 72.8246], 16, { animate: false });
    const attribution = world?.synthetic ? "Test geography" :
        '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';
    map.attributionControl.addAttribution(attribution);
    if (world?.vectors.tileDerived) {
        map.attributionControl.addAttribution("OpenFreeMap · © OpenMapTiles");
    }

    if(options.reportPicker){
        for(const [id,z] of Object.entries({landuse:310,water:320,building:330,roadCasing:340,road:350,footpath:360,boundary:410,selection:650})){
            map.createPane("picker-"+id);map.getPane("picker-"+id).style.zIndex=String(z);
        }
    }

    function group(id) {
        if (!groups.has(id)) groups.set(id, L.layerGroup().addTo(map));
        return groups.get(id);
    }

    for (const feature of world?.vectors.features || []) {
        const layer = feature.properties.layer;
        const colour = COLOURS[layer] || "#8a999b";
        if(options.reportPicker&&layer==="road")L.geoJSON(feature,{pane:"picker-roadCasing",interactive:false,style:{color:"#a6a7a9",weight:5,opacity:1}}).addTo(group(layer));
        const pickerStyle={landuse:{color:"#c8d3c4",weight:.6,fillColor:"#e0e9d9",fillOpacity:1},water:{color:"#a9c5d8",weight:1.5,fillColor:"#cddfe9",fillOpacity:1},building:{color:"#969a9d",weight:.65,fillColor:"#c8cace",fillOpacity:.9},road:{color:"#ffffff",weight:3,opacity:1},footpath:{color:"#a6a09a",weight:1,dashArray:"3 3",opacity:.85}};
        const geometry = L.geoJSON(feature, {
            ...(options.reportPicker&&pickerStyle[layer]?{pane:"picker-"+layer}:{}),
            bubblingMouseEvents: false,
            style: {
                color: layer === "road" ? "#b1b4ad" : colour,
                weight: layer === "road" ? 4 : 1,
                fillColor: colour,
                fillOpacity: 0.78,
                bubblingMouseEvents: false,
                ...(options.reportPicker?pickerStyle[layer]:{})
            },
            pointToLayer: (_, point) => L.circleMarker(point, {
                radius: layer === "tree" ? 3 : 4,
                color: colour, fillOpacity: 0.85, bubblingMouseEvents: false
            })
        });
        const name = feature.properties.tags?.name;
        if (name) {
            const label = document.createElement("span");
            label.textContent = name;
            geometry.bindTooltip(label);
        }
        geometry.on("click", event => {
            if (!disposed && insideDisplayWard(world,toGeo(event.latlng))) selectPoint(toGeo(event.latlng), feature);
        });
        geometry.addTo(group(layer));
    }

    if (world?.ward) {
        L.geoJSON(world.ward, {
            interactive: false,
            pane:"ward-outline",
            style: { color: "#16c8b9", weight: 4, fillOpacity: 0, className:"ward-outline" }
        }).addTo(group("boundary"));
    }
    groups.set("issues", issueGroup);

    function setLayers(next) {
        if (disposed) return;
        Object.assign(layers, next);
        for (const [key, layer] of groups) {
            if (key !== "boundary" && layers[key] === false && map.hasLayer(layer)) map.removeLayer(layer);
            if ((key === "boundary" || layers[key] !== false) && !map.hasLayer(layer)) layer.addTo(map);
        }
    }

    function setSelection(point) {
        selectionGroup.clearLayers();
        if (!point || !insideDisplayWard(world,point)) return;
        L.circleMarker(toLatLng(point), {
            ...(options.reportPicker?{pane:"picker-selection"}:{}),
            radius: 9, color: "#ffffff", weight: 3, fillColor: options.selectionColour || "#087d79",
            fillOpacity: 1, interactive: false
        }).addTo(selectionGroup).bringToFront();
    }

    function resize() {
        if (disposed || !element.clientWidth || !element.clientHeight) return;
        map.invalidateSize({ animate: false, pan: false, debounceMoveend: false });
        if (needsInitialFit) fit();
        else notify();
    }

    function setView(view) {
        if (!view?.centre || !Number.isFinite(view.metresPerPixel)) return;
        needsInitialFit = false;
        map.setView(
            toLatLng(view.centre),
            clamp(leafletZoom(view.centre[1], view.metresPerPixel), 12, 21),
            { animate: false }
        );
        notify();
    }

    map.on("click", event => { if (!disposed && insideDisplayWard(world,toGeo(event.latlng))) selectPoint(toGeo(event.latlng), null); });
    map.on("moveend zoomend", notify);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(element);
    fit();
    if (options.view) setView(options.view);

    return {
        label: "Leaflet 2D",
        getView,
        setView,
        setLayers,
        setSelection,
        fit,
        zoom(steps) {
            if (disposed) return;
            map.setZoom(clamp(map.getZoom() + steps * 0.5, 12, 21), { animate: false });
            notify();
        },
        focus(point) {
            if (disposed) return;
            map.stop();
            map.setView(toLatLng(point), Math.max(map.getZoom(), 17.5), { animate: false });
            setSelection(point);
        },
        setIssues(records, openIssue) {
            if (disposed) return;
            issueGroup.clearLayers();
            for (const record of records.filter(record=>insideDisplayWard(world,record.location)).slice(0, 600)) {
                const marker = L.circleMarker(toLatLng(record.location), {
                    radius: 7, color: "#ffffff", fillColor: markerColour(record.category),
                    weight: 2, fillOpacity: 1, bubblingMouseEvents: false
                });
                marker.bindTooltip(record.label || record.category);
                marker.on("click", () => { if (!disposed) openIssue(record.id); });
                marker.addTo(issueGroup);
            }
        },
        resize,
        dispose() {
            if (disposed) return;
            disposed = true;
            resizeObserver.disconnect();
            map.stop();
            map.remove();
        }
    };
}
