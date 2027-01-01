import { COLOURS, defaultLayers, markerColour, featureName, createMapLabels, isVegetation, treeDimensions } from "./map-style.mjs";
import { roadPixelStyle,roadSpec } from "./geometry/road-spec.mjs";
import { clamp, leafletResolution, leafletZoom } from "./map-camera.mjs";
import { insideDisplayWard } from "./ward-display.mjs";
import {rectangleFootprint} from "./spatial/visible-area.mjs";

const toLatLng = point => [point[1], point[0]];
const toGeo = point => [point.lng, point.lat];

export async function leafletMap(element, world, selectPoint, options = {}) {
    const L = await import("../vendor/leaflet/leaflet.esm.js");
    element.dataset.wardBoundary=world?.ward?"outline":"unavailable";
    element.dataset.bearing="0";element.dataset.elevation="90";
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

    let disposed = false,labels=null;
    let contextRenderer = null;
    let needsInitialFit = false;
    const layers = defaultLayers();
    const groups = new Map();
    const roadPaths=[];let roadResolution=null;
    function updateRoadStyles(resolution){
        if(roadResolution===resolution)return;
        roadResolution=resolution;
        for(const row of roadPaths){
            const style=roadPixelStyle(row.tags,row.layer,resolution,row.context);
            row.path.setStyle(row.casing?{...style,color:"#8e9693",weight:style.weight+1.2}:style);
        }
    }
    map.createPane("ward-context-ground");map.getPane("ward-context-ground").style.zIndex="204";
    map.createPane("ward-ground");map.getPane("ward-ground").style.zIndex="205";
    map.createPane("ward-outline");map.getPane("ward-outline").style.zIndex="410";
    map.createPane("ward-context");map.getPane("ward-context").style.zIndex="215";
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
        if(!disposed){const view=getView();updateRoadStyles(view.metresPerPixel);labels?.update(point=>{const p=map.latLngToContainerPoint(toLatLng(point));return [p.x,p.y];},view.metresPerPixel,layers);options.onViewChange?.(view);}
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
    if (world?.vectors.tileDerived||(world?.contextExtended&&world.regionalContext?.tileDerived)) {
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

    const contextColours={building:"#a1adb2",road:"#bdc8cc",footpath:"#8da0a8",water:"#476a82",landuse:"#788780",tree:"#4c805c",poi:"#9baeb6",barrier:"#89969d"};
    if(world?.contextGround)L.geoJSON({type:"Feature",properties:{},geometry:world.contextGround},{pane:"ward-context-ground",interactive:false,style:{stroke:false,fillColor:"#63727c",fillOpacity:1}}).addTo(group("context"));
    const ordered=["landuse","water","road","footpath","barrier","building","tree","poi"];
    const contextRows=(world?.contextFeatures||[]).filter(f=>f.properties.tags?.kind!=="road_label").slice().sort((a,b)=>ordered.indexOf(a.properties.layer)-ordered.indexOf(b.properties.layer));
    if(contextRows.length){
        // Use SVG for the 2D fallback. The pinned Leaflet Canvas renderer
        // schedules redraws during teardown; it failed browser qualification.
        // Context geometry is read-only and shares one renderer.
        const renderer=contextRenderer=L.svg({pane:"ward-context",padding:.25});
        L.geoJSON(contextRows,{pane:"ward-context",renderer,interactive:false,
            style:f=>{const layer=f.properties.layer,colour=layer==="landuse"&&isVegetation(f)?"#527760":contextColours[layer]||"#83949b";return {color:colour,weight:layer==="tree"?2:1,fillColor:colour,fillOpacity:layer==="building"?.85:1,opacity:1,...(["road","footpath"].includes(layer)?roadPixelStyle(f.properties.tags,layer,getView().metresPerPixel,true):{})};},
            onEachFeature:(f,p)=>{if(["road","footpath"].includes(f.properties.layer)&&["LineString","MultiLineString"].includes(f.geometry.type))roadPaths.push({path:p,tags:f.properties.tags,layer:f.properties.layer,context:true});},
            pointToLayer:(f,p)=>{const layer=f.properties.layer,colour=contextColours[layer]||"#83949b";return L.circleMarker(p,{renderer,pane:"ward-context",radius:layer==="tree"?3:2,color:colour,fillColor:colour,fillOpacity:.85,weight:1,interactive:false});}
        }).addTo(group("context"));
    }
    element.dataset.contextCount=String(world?.contextFeatures?.length||0);
    element.dataset.contextBuildingCount=String(world?.contextFeatures?.filter(f=>f.properties.layer==="building").length||0);
    element.dataset.regionalContext=world?.contextExtended?"extended":world?.ward?"local":"unavailable";
    element.dataset.treeCount=String(world?.vectors.features.filter(f=>f.properties.layer==="tree"&&f.geometry.type==="Point").length||0);
    for (const feature of world?.vectors.features || []) {
        const layer = feature.properties.layer;
        const tags=feature.properties.tags||{};
        if(tags.kind==="road_label"||feature.geometry.type==="Point"&&["road","footpath","building"].includes(layer))continue;
        const colour=layer==="landuse"&&isVegetation(feature)?COLOURS.vegetation:COLOURS[layer]||"#8a999b";
        const road=["road","footpath"].includes(layer),lineRoad=road&&["LineString","MultiLineString"].includes(feature.geometry.type);
        const roadStyle=roadPixelStyle(tags,layer,getView().metresPerPixel);
        if(options.reportPicker&&lineRoad&&layer==="road"&&!roadSpec(tags,layer).underground){
            L.geoJSON(feature,{pane:"picker-roadCasing",interactive:false,style:{...roadStyle,color:"#8e9693",weight:roadStyle.weight+1.2},
                onEachFeature:(_,p)=>roadPaths.push({path:p,tags,layer,casing:true})}).addTo(group(layer));
        }
        const pickerStyle={landuse:{color:"#c8d3c4",weight:.6,fillColor:"#e0e9d9",fillOpacity:1},water:{color:"#a9c5d8",weight:1.5,fillColor:"#cddfe9",fillOpacity:1},building:{color:"#969a9d",weight:.65,fillColor:"#c8cace",fillOpacity:.9},road:{color:"#ffffff",weight:3,opacity:1},footpath:{color:"#a6a09a",weight:1,dashArray:"3 3",opacity:.85}};
        const geometry = L.geoJSON(feature, {
            ...(options.reportPicker&&pickerStyle[layer]?{pane:"picker-"+layer}:{}),
            bubblingMouseEvents: false,
            style: {
                color: layer === "road" ? "#b1b4ad" : colour,
                weight: layer==="tree"?3:1,
                fillColor: colour,
                fillOpacity: 0.78,
                bubblingMouseEvents: false,
                ...(options.reportPicker?pickerStyle[layer]:{}),
                ...(lineRoad?roadStyle:road?{color:roadStyle.color,fillColor:roadStyle.color,weight:1,fillOpacity:.95}:{}),
                ...(layer==="landuse"&&isVegetation(feature)?{fillColor:COLOURS.vegetation,fillOpacity:.85}:{} )
            },
            onEachFeature:(_,p)=>{if(lineRoad)roadPaths.push({path:p,tags,layer});},
            pointToLayer: (_, point) => L.circleMarker(point, {
                radius: layer === "tree" ? Math.max(3,Math.min(7,treeDimensions(tags).crown*.75)) : 4,
                color: layer==="tree"?"#2d6741":colour,fillColor:colour,weight:layer==="tree"?1.5:1,fillOpacity: 0.85, bubblingMouseEvents: false
            })
        });
        const name = tags["name:en"]||tags.name;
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
    labels=createMapLabels(element,world);

    function setLayers(next) {
        if (disposed) return;
        Object.assign(layers, next);
        for (const [key, layer] of groups) {
            if (key !== "boundary" && layers[key] === false && map.hasLayer(layer)) map.removeLayer(layer);
            if ((key === "boundary" || layers[key] !== false) && !map.hasLayer(layer)) layer.addTo(map);
        }
        notify();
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
        getViewFootprint(){if(disposed||!element.clientWidth||!element.clientHeight)return null;const b=map.getBounds();return rectangleFootprint(b.getWest(),b.getSouth(),b.getEast(),b.getNorth());},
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
            resizeObserver.disconnect();labels?.dispose();
            map.stop();
            // Detach dependent paths before removing their renderer.
            groups.get("context")?.clearLayers();
            if (contextRenderer && map.hasLayer(contextRenderer)) map.removeLayer(contextRenderer);
            contextRenderer = null;
            map.remove();
        }
    };
}
