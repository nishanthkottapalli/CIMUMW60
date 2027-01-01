/** Shared-engine report location picker. No raw report data is uploaded here. */
import { leafletMap, threeMap } from "./maps.mjs";
import {loadSceneAssets} from "./scene/assets.mjs";
import { wardDisplayWorld, insideDisplayWard } from "./ward-display.mjs";
import {loadMumbaiContext,attachMumbaiContext} from "./mumbai-context.mjs";
import {readRelease,mergeApprovedGeography} from "./geographic-release.mjs";
import { loadPublishedBoundary, loadPublishedSnapshot, snapshotWorld, boundaryWorld } from "./public-geography.mjs";
import { extractWard, points, bounds } from "./geography.mjs";
import { featureSearchText } from "./map-style.mjs";
import { fitSpan } from "./map-camera.mjs";
import { createMapNavigation } from "./map-navigation.mjs";

const $=id=>document.getElementById(id);
const LINE=new Set(["LineString","MultiLineString"]);
const POLYGON=new Set(["Polygon","MultiPolygon"]);

export function reportGeometry(world) {
    if(!world)return null;
    const features=world.vectors.features.filter(f=>{
        const kind=f.geometry.type, layer=f.properties.layer;
        return (["road","footpath"].includes(layer)&&(LINE.has(kind)||POLYGON.has(kind))) ||
            (["building","landuse"].includes(layer)&&POLYGON.has(kind)) ||
            (layer==="water"&&(LINE.has(kind)||POLYGON.has(kind))) ||
            (layer==="tree"&&(kind==="Point"||LINE.has(kind))) ||
            (["poi","infrastructure"].includes(layer)&&(kind==="Point")&&!!(f.properties.tags?.name||f.properties.tags?.["name:en"]||f.properties.tags?.kind));
    });
    return {...world,vectors:{...world.vectors,features},boundaryOnly:features.length===0};
}

function catalogue(world) {
    const names=new Map();
    for(const feature of [...(world?.vectors.features||[]),...(world?.contextFeatures||[])]){
        if(!["road","footpath","building","landuse","poi","infrastructure"].includes(feature.properties.layer))continue;
        const name=(feature.properties.tags?.["name:en"]||feature.properties.tags?.name||"").trim();
        if(!name)continue;
        const extent=bounds(points(feature.geometry)),key=name.toLocaleLowerCase();
        if(!extent.every(Number.isFinite))continue;
        if(names.has(key)){
            const item=names.get(key);item.contextOnly=item.contextOnly&&!!feature.properties.context;item.search+=" "+featureSearchText(feature);
            item.extent=[Math.min(item.extent[0],extent[0]),Math.min(item.extent[1],extent[1]),
                Math.max(item.extent[2],extent[2]),Math.max(item.extent[3],extent[3])];
        }else names.set(key,{name,extent,contextOnly:!!feature.properties.context,search:featureSearchText(feature)});
    }
    return [...names.values()].sort((a,b)=>a.name.localeCompare(b.name));
}

export function createReportPicker({onSelect,onBoundary,getSelection,canSelect,onBusy=()=>{}}) {
    let renderer=null,world=null,mode=null,preferredMode="3d",loading=false,switching=false;
    let reason="",epoch=0,names=[],sceneMode="focus",sceneQuality="balanced";
    const navigation=createMapNavigation(()=>renderer);
    const element=$("map");
    navigation.bind();
    $("report-scene-style").onchange=()=>{sceneMode=$("report-scene-style").value;renderer?.setSceneMode?.(sceneMode);};
    $("report-scene-quality").onchange=()=>{sceneQuality=$("report-scene-quality").value;renderer?.setSceneQuality?.(sceneQuality);};

    function controls() {
        const busy=loading||switching;
        $("retry-map").disabled=busy;
        $("place-search").disabled=busy||!names.length;
        $("place-search").placeholder=names.length?"Find a mapped street or place":"No mapped names in this extract";
        $("report-mode3d").disabled=busy||!world||world.boundaryOnly;
        $("report-mode2d").disabled=busy||!renderer;
        $("report-scene-style").disabled=busy||mode!=="3d";
        $("report-scene-quality").disabled=busy||mode!=="3d";
        $("report-scene-attribution").textContent=[world?.sceneAssets?.terrain?.source.attribution,world?.sceneAssets?.imagery?.source.attribution].filter(Boolean).join(" · ");
        $("report-scene-status").textContent=!busy&&mode==="3d"?[(element.dataset.terrain==="reviewed-ground"?"Reviewed terrain":"Flat ground"),"Representative textures",(element.dataset.imagery==="reviewed"?"Reviewed satellite colour":"Satellite imagery not approved")].join(" · "):"";
        $("report-mode3d").setAttribute("aria-pressed",String(mode==="3d"));
        $("report-mode2d").setAttribute("aria-pressed",String(mode==="2d"));
        $("report-engine").textContent=busy?"Opening map…":renderer?.label||"Map unavailable";
        $("report-map-navigation").hidden=!renderer;
        $("report-map-indicators").hidden=!renderer;
        $("report-attribution").hidden=mode!=="3d"||!renderer;
        $("report-tile-credit").hidden=!(world?.vectors.tileDerived||(world?.contextExtended&&world.regionalContext?.tileDerived));
        $("report-map-fallback").textContent=reason;
        $("report-map-fallback").hidden=!reason;
        element.dataset.mode=mode||"";
        if(renderer){
            navigation.update();
            $("map-gesture").textContent=mode==="3d"?
                "Tap to pin · Drag · Pinch · Rotate":
                "Tap to pin · Drag · Pinch";
        }
        onBusy(busy);
    }

    function dispose() {
        ++epoch;
        renderer?.dispose();
        renderer=null;
        element.replaceChildren();
        // Leaflet disposes its own classes. Clear any residual map pane styles.
        element.classList.remove("leaflet-container");
    }

    async function replace(requested,view=null) {
        if(switching)return;
        switching=true;controls();
        let target=requested;
        if(target==="3d"&&(!world||world.boundaryOnly)){
            target="2d";reason="3D unavailable · 2D fallback.";
        }
        const choose=point=>{if(!loading&&!switching&&canSelect()&&insideDisplayWard(world,point))onSelect(point);};
        try {
            dispose();
            if(target==="3d"){
                const stamp=epoch;
                let lost=false;
                try{
                    renderer=await threeMap(element,world,choose,{
                        view,reportPicker:true,sceneMode,sceneQuality,selectionColour:"#c3362d",onViewChange:navigation.update,
                        onContextLost:()=>{
                            if(stamp!==epoch)return;
                            lost=true;
                            if(!switching&&mode==="3d"){
                                preferredMode="2d";
                                reason="3D interrupted · pin preserved in 2D.";
                                void replace("2d",renderer?.getView()).catch(()=>{});
                            }
                        }
                    });
                    if(lost)throw Error("WebGL context lost during initialisation");
                    mode="3d";
                }catch{
                    preferredMode="2d";
                    reason="3D unavailable · pin preserved in 2D.";
                    dispose();target="2d";
                }
            }
            if(target==="2d"){
                renderer=await leafletMap(element,world,choose,{
                    view,reportPicker:true,selectionColour:"#c3362d",onViewChange:navigation.update
                });
                mode="2d";
            }
            renderer.setSelection(getSelection());
        }catch{
            dispose();mode=null;reason="Map could not initialise. Retry map data.";
        }finally{switching=false;controls();}
    }

    async function load() {
        if(loading||switching)return;
        loading=true;controls();
        $("map-status").textContent="Loading available ward geography…";
        $("place-results").replaceChildren();
        const previous=renderer?.getView();
        try {
            const offlineOnly=!navigator.onLine;
            const [boundary,snapshot,release,region,sceneAssets]=await Promise.all([
                loadPublishedBoundary({offlineOnly}).catch(()=>null),
                loadPublishedSnapshot({offlineOnly}).catch(()=>null),readRelease().catch(()=>null),loadMumbaiContext({offlineOnly}).catch(()=>null),loadSceneAssets()
            ]);
            let parsed=null;
            if(snapshot&&boundary){try{parsed=await wardDisplayWorld(attachMumbaiContext(mergeApprovedGeography(snapshotWorld(snapshot,boundary),release),region));}catch{}}
            if(!parsed&&boundary)parsed=await wardDisplayWorld(mergeApprovedGeography(boundaryWorld(boundary),release));
            world=reportGeometry(parsed);
            if(world)world={...world,sceneAssets};
            names=catalogue(world);
            element.dataset.vectorCount=String(world?.vectors.features.length||0);
            element.dataset.pointCount=String(parsed?.vectors.features.filter(f=>f.geometry.type==="Point").length||0);
            element.dataset.treeCount=String(world?.vectors.features.filter(f=>f.properties.layer==="tree"&&f.geometry.type==="Point").length||0);
            element.dataset.contextCount=String(world?.contextFeatures?.length||0);
            onBoundary(boundary?extractWard(boundary):null);
            if(world&&!world.boundaryOnly&&boundary)$("map-status").textContent="Verified OSM vector snapshot · approximate October 2025 ward outline."+(world.contextExtended?" Mumbai context.":" Local context only.")+(world.vectors.features.some(f=>f.properties.layer==="tree"&&f.geometry.type==="Point")?"":" Tree inventory incomplete.");
            else if(world&&!world.boundaryOnly)$("map-status").textContent="Verified OSM vectors · ward outline unavailable; membership cannot be confirmed.";
            else if(boundary)$("map-status").textContent="Approximate October 2025 ward outline · street vectors unavailable. Use GPS or known coordinates, or retry the map.";
            else $("map-status").textContent="Ward outline unavailable. Map hidden until verified."
            reason="";
            await replace(preferredMode,previous);
        }catch{
            $("map-status").textContent="Map data unavailable. Retry to load the ward outline.";
            onBoundary(null);
            await replace("2d",previous);
        }finally{loading=false;controls();}
    }

    async function setMode(next) {
        if(loading||switching||!renderer||next===mode)return;
        if(next==="3d"&&(!world||world.boundaryOnly))return;
        preferredMode=next;
        reason="";
        await replace(next,renderer.getView());
    }
    $("report-mode3d").onclick=()=>void setMode("3d");
    $("report-mode2d").onclick=()=>void setMode("2d");

    function focus(point) {
        if(!renderer||!point)return;
        const view=renderer.getView();
        renderer.setView({...view,centre:point,metresPerPixel:Math.min(view.metresPerPixel,.45)});
        renderer.setSelection(getSelection());
    }
    function search() {
        const query=$("place-search").value.trim().toLocaleLowerCase(),list=$("place-results");
        list.replaceChildren();
        if(query.length<2)return;
        for(const item of names.filter(x=>x.search.includes(query)).slice(0,8)){
            const button=document.createElement("button");
            button.type="button";button.className="secondary place-result";button.textContent=item.name+(item.contextOnly?" · outside ward":"");
            button.onclick=()=>{
                const [w,s,e,n]=item.extent,view=renderer?.getView();
                if(!view||!world)return;
                const a=world.projection.toWorld([w,n]),b=world.projection.toWorld([e,s]);
                const span=fitSpan(Math.max(40,Math.abs(b[0]-a[0])),Math.max(40,Math.abs(b[1]-a[1])),
                    element.clientWidth,element.clientHeight,view.bearing,view.elevation);
                renderer.setView({...view,centre:[(w+e)/2,(s+n)/2],metresPerPixel:Math.max(.3,span/Math.max(1,element.clientHeight))});
                renderer.setSelection(getSelection());
                $("place-search").value=item.name;list.replaceChildren();
                $("pin-status").textContent="Centred on "+item.name+". "+(getSelection()?"Existing pin unchanged. ":"")+"Tap the exact issue location to place a pin.";
                $("pin-status").classList.remove("pin-outside");
            };
            list.append(button);
        }
        if(!list.children.length){
            const p=document.createElement("p");p.className="help";
            p.textContent="No matching mapped name. Pan, zoom or use GPS instead.";list.append(p);
        }
    }

    return {load,search,focus,fit:()=>{renderer?.fit();renderer?.setSelection(getSelection());},
        setSelection:point=>renderer?.setSelection(point)};
}
