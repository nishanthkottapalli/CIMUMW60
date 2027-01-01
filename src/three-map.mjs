/**
 * Orthographic geographic scene. All geometry and camera movement use metres.
 * Pointer gestures are independent of civic data; no external map requests.
 */
import { points } from "./geography.mjs";
import {makeBatches} from "./geometry/batcher.mjs";
import {buildExposureCatalogue} from "./geometry/building-exposure.mjs";
import {makeElevationSampler} from "./geometry/elevation.mjs";
import {groundTiles} from "./geometry/terrain.mjs";
import {createMaterials} from "./materials/library.mjs";
import {configureLighting} from "./scene/lighting.mjs";
import {addWardBoundary} from "./scene/boundary.mjs";
import { markerColour, defaultLayers, createMapLabels } from "./map-style.mjs";
import { bearing, clamp, fitSpan, panTarget, zoomSpan, mapPreset, fitWardCamera, anchorGesture } from "./map-camera.mjs";
import { insideDisplayWard } from "./ward-display.mjs";
import {referencePlaneFootprint} from "./spatial/visible-area.mjs";
import {composeLandCover} from "./geometry/surface-stack.mjs";
import {marketRoadProfiles,roadNetworkProfiles} from "./geometry/road-corridor.mjs";
import {cameraDepthRange,sceneHeightRange} from "./scene/depth-policy.mjs";
import {createSceneQuality} from "./scene/quality.mjs";
import {createDiagnostics} from "./scene/diagnostics.mjs";
import {createMeshStream} from "./scene/mesh-stream.mjs";
import {streamable} from "./spatial/mesh-tiles.mjs";

const RADIANS = Math.PI / 180;

function featureAt(hit) {
    if(hit.instanceId!=null)return hit.object.userData.instances?.[hit.instanceId]||null;
    const faces = hit.object.userData.faces;
    if (!faces || hit.faceIndex == null) return null;
    let first = 0, last = faces.length - 1;
    while (first < last) {
        const middle = Math.floor((first + last) / 2);
        if (hit.faceIndex < faces[middle].end) last = middle;
        else first = middle + 1;
    }
    return faces[first]?.feature || null;
}

export async function threeMap(element, world, selectPoint, options = {}) {
    if (!world?.ward || !world.wardClipped || world.boundaryOnly) throw Error("Load road and building vectors before opening 3D");

    const T = await import("../vendor/three/three.module.js");
    const scene = new T.Scene();
    const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    const sun=configureLighting(T,scene,renderer);

    const canvas = renderer.domElement;
    element.replaceChildren(canvas);
    canvas.style.touchAction = "none";
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Interactive 3D map. Arrow keys pan, plus and minus zoom, Q and E rotate.");

    const projection = world.projection;
    const camera = new T.OrthographicCamera(-150, 150, 150, -150, 0.1, 5000);
    const groups = new Map();
    const terrain=makeElevationSampler(world,world.sceneAssets?.terrain);
    const materials=createMaterials(T,world,terrain,world.sceneAssets?.imagery,options.sceneMode);
    element.dataset.terrain=terrain.reason;
    element.dataset.imagery=world.sceneAssets?.imagery?"reviewed":"procedural";
    element.dataset.regionalTransport=world.regionalContext?.transport||"snapshot";
    element.dataset.sceneMode=options.sceneMode||"focus";
    const layers = defaultLayers();
    const markers = new T.Group();
    scene.add(markers);
    groups.set("issues", markers);

    function groupFor(layer) {
        if (!groups.has(layer)) {
            const group = new T.Group();
            scene.add(group);
            groups.set(layer, group);
        }
        return groups.get(layer);
    }

    const [east, south] = projection.toWorld([world.bounds[2], world.bounds[1]]);
    const extentWidth = Math.abs(east) * 2;
    const extentDepth = Math.abs(south) * 2;
    // One continuous, tiled ground surface. GPU mask affects colour only.
    const floors=groundTiles(T,terrain).map(g=>{
        const mesh=new T.Mesh(g,materials.get("ground"));
        scene.add(mesh);return mesh;
    });
    // The 3D building catalogue preserves full source footprints across the
    // electoral wall. The 2D renderer still uses clipped geography.
    const interiorRows=world.architecture?[...world.vectors.features.filter(f=>f.properties.layer!=="building"),...world.architecture.interior]:world.vectors.features;
    const contextRows=world.architecture?[...(world.contextFeatures||[]).filter(f=>f.properties.layer!=="building"),...world.architecture.context]:(world.contextFeatures||[]);
    const boolean=globalThis.polygonClipping;
    if(!boolean?.difference||!boolean?.union){await import("../vendor/polygon-clipping/polygon-clipping.umd.min.js");}
    const clipping=globalThis.polygonClipping;
    const insideCover=composeLandCover(interiorRows,projection,clipping),outsideCover=composeLandCover(contextRows,projection,clipping);
    const buildingExposure=buildExposureCatalogue([...insideCover.features,...outsideCover.features],projection.toWorld,terrain,clipping);
    const roadRows=[...insideCover.features,...outsideCover.features];
    const roadProfiles=roadNetworkProfiles(roadRows,projection.toWorld);
    const renderWorld={...world,buildingExposure,roadProfiles};
    const features=makeBatches(T,{...renderWorld,vectors:{features:insideCover.features}},key=>materials.get(key),groupFor,false,terrain);
    const contextObjects=[];
    // Retain continuous exterior surfaces and roads. Stream only buildings
    // and individual trees, leaving the entire ward and geographic data resident.
    const streamedRows=outsideCover.features.filter(streamable);
    const residentRows=outsideCover.features.filter(f=>!streamable(f));
    if(residentRows.length)contextObjects.push(...makeBatches(T,{...renderWorld,vectors:{features:residentRows}},
        key=>materials.get(key,true),()=>groupFor("context"),true,terrain));
    element.dataset.marketRoadProfiles=String(marketRoadProfiles(roadRows,projection.toWorld).size);
    element.dataset.roadNetworkProfiles=String(roadProfiles.size);
    element.dataset.architectureCount=String(world.architecture?.stats.rendered||0);
    element.dataset.buildingParts=String(world.architecture?.stats.parts||0);
    element.dataset.treeInstances=String(features.filter(m=>m.isInstancedMesh).reduce((n,m)=>n+m.count,0));
    const nonReportableObjects=new Set(contextObjects);
    element.dataset.coverTrimmed=String(insideCover.stats.trimmed+outsideCover.stats.trimmed);
    element.dataset.coverRemoved=String(insideCover.stats.removed+outsideCover.stats.removed);
    element.dataset.coverSkipped=String(insideCover.stats.skipped+outsideCover.stats.skipped);
    const quality=createSceneQuality(T,renderer,sun,[...features,...contextObjects],floors,materials,options.sceneQuality);
    const stream=createMeshStream(T,renderWorld,streamedRows,terrain,materials,groupFor("context"),quality);
    const diagnostics=createDiagnostics(element,renderer);
    const heightRange=sceneHeightRange([...floors,...features,...contextObjects]);
    heightRange.minY=Math.min(heightRange.minY,stream.minY);
    heightRange.maxY=Math.max(heightRange.maxY,stream.maxHeight);
    // Include the exact wall height in the conservative vertical envelope.
    heightRange.maxY+=80;
    element.dataset.contextCount=String(world.contextFeatures?.length||0);
    element.dataset.contextBuildingCount=String(world.contextFeatures?.filter(f=>f.properties.layer==="building").length||0);
    element.dataset.regionalContext=world.contextExtended?"extended":"local";
    element.dataset.treeCount=String(world.vectors.features.filter(f=>f.properties.layer==="tree"&&f.geometry.type==="Point").length);
    const labels=createMapLabels(element,world);
    const streamStatus=document.createElement("span");
    streamStatus.textContent="Loading nearby 3D detail…";streamStatus.hidden=true;streamStatus.setAttribute("role","status");
    Object.assign(streamStatus.style,{position:"absolute",top:"12px",left:"12px",zIndex:"430",pointerEvents:"none",background:"#fffffff2",color:"#263b39",font:"600 11px/1.4 system-ui,sans-serif",padding:"5px 8px",borderRadius:"5px"});
    element.append(streamStatus);
    addWardBoundary(T,world,terrain,groupFor,extentDepth);
    element.dataset.wardBoundary="holographic-wall";

    const selection = new T.Mesh(
        new T.SphereGeometry(1, 12, 8),
        new T.MeshBasicMaterial({ color: options.selectionColour || 0x087d79, depthTest: false })
    );
    selection.visible = false;
    selection.renderOrder = 110;
    scene.add(selection);

    const preset=mapPreset(options.reportPicker);
    const wardVertices=points(world.ward.geometry).map(projection.toWorld);
    let target = [0, 0];
    let heading = preset.bearing;
    let elevation = preset.elevation;
    let span = 1000;
    let frame = 0;
    let disposed = false;
    let needsInitialFit = false,homeFit=true,lastWidth=0,lastHeight=0;
    let openIssue = () => {};
    let gesture = null;
    const pointers = new Map();

    const viewport = () => ({
        width: Math.max(1, element.clientWidth),
        height: Math.max(1, element.clientHeight)
    });

    function maximumSpan() {
        const size = viewport();
        if(world.contextBounds){const [w,s,e,n]=world.contextBounds,a=projection.toWorld([w,n]),b=projection.toWorld([e,s]);return Math.max(fitWardCamera(wardVertices,size.width,size.height,{bearing:heading,elevation}).span,fitSpan(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]),size.width,size.height,heading,elevation));}
        return Math.max(12000, fitSpan(extentWidth, extentDepth, size.width, size.height) * 2);
    }

    function getView() {
        return {
            centre: projection.toGeo(target),
            metresPerPixel: span / viewport().height,
            bearing: bearing(heading),
            elevation,
            is3d: true
        };
    }

    function render() {
        frame = 0;
        if (disposed || !element.clientWidth || !element.clientHeight) return;
        if (needsInitialFit || (homeFit&&(element.clientWidth!==lastWidth||element.clientHeight!==lastHeight))) {
            const visible = viewport();
            const fit=fitWardCamera(wardVertices,visible.width,visible.height,{bearing:heading,elevation});
            target=fit.target;span=fit.span;
            needsInitialFit = false;
        }
        const size = viewport();
        const sizeChanged=size.width!==lastWidth||size.height!==lastHeight;
        const aspect = size.width / size.height;
        camera.left = -span * aspect / 2;
        camera.right = span * aspect / 2;
        camera.top = span / 2;
        camera.bottom = -span / 2;
        const angle = heading * RADIANS;
        const altitude = elevation * RADIANS;
        const targetY=terrain.sample(...target);
        const depth=cameraDepthRange({span,elevation,targetY,...heightRange});
        const distance=depth.distance;
        camera.near=depth.near;camera.far=depth.far;
        element.dataset.depthRange=String(Math.round(depth.far-depth.near));
        const horizontal = Math.cos(altitude) * distance;
        camera.position.set(target[0] + Math.sin(angle) * horizontal,
            targetY+Math.sin(altitude) * distance, target[1] + Math.cos(angle) * horizontal);
        camera.lookAt(target[0], targetY, target[1]);
        camera.updateProjectionMatrix();
        const residency=stream.update(camera,target,layers.context!==false,4);
        streamStatus.hidden=residency.pending===0;
        for(const key of ["pending","active","resident","total","evictions","builds"])element.dataset["tile"+key[0].toUpperCase()+key.slice(1)]=String(residency[key]);
        const settings=quality.update({metresPerPixel:span/size.height,span,aspect,target,targetY,heightRange,contextVisible:layers.context!==false});
        // Do not reset the drawing buffer during each rotation frame.
        if(sizeChanged||settings.resized)renderer.setSize(size.width,size.height,false);
        lastWidth=size.width;lastHeight=size.height;

        element.dataset.bearing=String(Math.round(bearing(heading)));
        element.dataset.elevation=String(Math.round(elevation));
        const markerSize = clamp(span / size.height * 5, 1.3, 60);
        for (const marker of markers.children) marker.scale.setScalar(markerSize);
        selection.scale.setScalar(markerSize * 1.2);
        const submitStart=performance.now();
        renderer.render(scene, camera);
        diagnostics.record(submitStart,settings);
        element.dataset.wallClips=String(buildingExposure.stats.wallClips);
        element.dataset.capClips=String(buildingExposure.stats.capClips);
        element.dataset.exposureWarnings=String(buildingExposure.stats.warnings);
        element.dataset.materialTextures=String(materials.textureCount);
        labels.update(point=>{const [x,z]=projection.toWorld(point),p=new T.Vector3(x,terrain.sample(x,z)+1,z).project(camera);return [(p.x+1)*size.width/2,(1-p.y)*size.height/2];},span/size.height,layers);
        if (renderer.getContext().isContextLost()) throw Error("WebGL context unavailable");
        options.onViewChange?.(getView());
        if(residency.pending)draw();
    }

    function draw() {
        if (!disposed && !frame) frame = requestAnimationFrame(() => {
            try { render(); } catch { options.onContextLost?.(); }
        });
    }

    function fit() {
        homeFit=true;target = [0, 0];
        heading = preset.bearing;
        elevation = preset.elevation;
        if (!element.clientWidth || !element.clientHeight) {
            needsInitialFit = true;
            return;
        }
        needsInitialFit = false;
        const size = viewport();
        const fit=fitWardCamera(wardVertices,size.width,size.height,preset);
        target=fit.target;span=fit.span;
        draw();
    }

    function zoom(steps) {
        homeFit=false;needsInitialFit=false;span = zoomSpan(span, steps, maximumSpan());
        draw();
    }

    function rotate(degrees) {
        heading = bearing(heading + degrees);
        if(homeFit)needsInitialFit=true;
        draw();
    }

    function north() {
        heading = 0;
        if(homeFit)needsInitialFit=true;
        draw();
    }

    function tilt() {
        elevation = elevation >= 84 ? 40 : Math.min(85, elevation + 15);
        if(homeFit)needsInitialFit=true;
        draw();
    }

    function setView(view) {
        if (!view?.centre || !Number.isFinite(view.metresPerPixel)) return;
        needsInitialFit = false;homeFit=false;
        target = projection.toWorld(view.centre);
        heading = view.is3d ? bearing(view.bearing || 0) : preset.bearing;
        elevation = view.is3d ? clamp(view.elevation || preset.elevation, 35, 85) : preset.elevation;
        span = clamp(view.metresPerPixel * viewport().height, 12, maximumSpan());
        draw();
    }

    function setLayers(next) {
        Object.assign(layers, next);
        materials.setContextVisible(layers.context!==false);
        quality.invalidate();
        for (const [name, group] of groups) group.visible = name === "boundary" || layers[name] !== false;
        draw();
    }

    function setSelection(point) {
        selection.visible = !!point && insideDisplayWard(world,point);
        if (selection.visible) {
            const [x, z] = projection.toWorld(point);
            // The location is always a horizontal geographic coordinate.
            // For report picking, draw the indicator above the visible surface
            // at that coordinate (including a building roof), not behind it.
            let y=terrain.sample(x,z)+4;
            if(options.reportPicker){
                const vertical=new T.Raycaster(new T.Vector3(x,10000,z),new T.Vector3(0,-1,0),0,20000);
                scene.updateMatrixWorld(true);
                const hit=vertical.intersectObjects(features.filter(mesh=>mesh.parent.visible),false)[0];
                if(hit)y=Math.max(y,hit.point.y+3);
            }
            selection.position.set(x, y, z);
        }
        draw();
    }

    function pan(dx, dy) {
        homeFit=false;needsInitialFit=false;target = panTarget(target, dx, dy, span / viewport().height, heading, elevation);
        draw();
    }

    function pick(event) {
        const bounds = canvas.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        camera.updateMatrixWorld();
        const ray = new T.Raycaster();
        ray.setFromCamera(new T.Vector2(
            (event.clientX - bounds.left) / bounds.width * 2 - 1,
            -(event.clientY - bounds.top) / bounds.height * 2 + 1
        ), camera);

        const marker = markers.visible ? ray.intersectObjects(markers.children, false)[0] : null;
        if (marker) {
            openIssue(marker.object.userData.issue);
            return;
        }

        // A half-loaded view must not allow a click through a missing exterior
        // building. Defer the click until the visible tile set is complete.
        if(stream.pending){draw();return;}
        const visible = features.filter(mesh => mesh.parent.visible&&mesh.visible);
        // Exterior buildings and ground are visible occluders, not pickable
        // issue assets. Do not click through them to hidden ward geometry.
        const hit = ray.intersectObjects([...visible, ...floors,...contextObjects.filter(mesh=>mesh.parent.visible&&mesh.visible),...stream.activeMeshes().filter(mesh=>mesh.parent.visible&&mesh.visible)], false)
            .find(candidate=>layers.context!==false||insideDisplayWard(world,projection.toGeo([candidate.point.x,candidate.point.z])));
        if (hit && !nonReportableObjects.has(hit.object) && !hit.object.userData.streamedContext && insideDisplayWard(world,projection.toGeo([hit.point.x,hit.point.z]))) {
            selectPoint(projection.toGeo([hit.point.x, hit.point.z]), featureAt(hit));
        }
    }

    function pair() {
        const [first, second] = [...pointers.values()];
        return {
            x: (first.x + second.x) / 2, y: (first.y + second.y) / 2,
            distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
            angle: Math.atan2(second.y - first.y, second.x - first.x)
        };
    }

    canvas.addEventListener("pointerdown", event => {
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        gesture = pointers.size === 1
            ? { kind: event.shiftKey || event.button === 2 ? "rotate" : "pan",
                x: event.clientX, y: event.clientY, moved: false }
            : { kind: "multi", ...pair(), moved: true };
    });

    canvas.addEventListener("pointermove", event => {
        if (!pointers.has(event.pointerId) || !gesture) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size >= 2) {
            const next = pair();
            if (gesture.kind === "multi") {
                homeFit=false;needsInitialFit=false;
                const previousSpan=span,previousHeading=heading;
                heading=bearing(heading-(next.angle-gesture.angle)/RADIANS);
                span=clamp(span*gesture.distance/next.distance,12,maximumSpan());
                const rect=canvas.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
                target=anchorGesture(target,[gesture.x-cx,gesture.y-cy],[next.x-cx,next.y-cy],previousSpan/viewport().height,span/viewport().height,previousHeading,heading,elevation);
                draw();
            }
            gesture = { kind: "multi", ...next, moved: true };
        } else {
            const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
            if (gesture.moved || Math.hypot(dx, dy) > 4) {
                if (gesture.kind === "rotate") rotate(dx * 0.45);
                else pan(dx, dy);
                gesture = { ...gesture, x: event.clientX, y: event.clientY, moved: true };
            }
        }
    });

    function release(event, cancelled = false) {
        if (!pointers.has(event.pointerId)) return;
        if (!cancelled && pointers.size === 1 && gesture && !gesture.moved &&
            gesture.kind === "pan") pick(event);
        pointers.delete(event.pointerId);
        if (pointers.size === 1) {
            const remaining = [...pointers.values()][0];
            gesture = { kind: "pan", ...remaining, moved: true };
        } else if (pointers.size >= 2) {
            gesture = { kind: "multi", ...pair(), moved: true };
        } else gesture = null;
    }

    canvas.addEventListener("pointerup", event => release(event));
    canvas.addEventListener("pointercancel", event => release(event, true));
    canvas.addEventListener("contextmenu", event => event.preventDefault());
    canvas.addEventListener("wheel", event => {
        event.preventDefault();
        homeFit=false;needsInitialFit=false;span = clamp(span * Math.exp(clamp(event.deltaY, -400, 400) * 0.0015), 12, maximumSpan());
        draw();
    }, { passive: false });

    canvas.addEventListener("keydown", event => {
        const actions = {
            "+": () => zoom(1), "=": () => zoom(1), "-": () => zoom(-1),
            Home: fit, q: () => rotate(-15), e: () => rotate(15), t: tilt,
            ArrowLeft: () => pan(60, 0), ArrowRight: () => pan(-60, 0),
            ArrowUp: () => pan(0, 60), ArrowDown: () => pan(0, -60)
        };
        if (actions[event.key]) {
            event.preventDefault();
            actions[event.key]();
        }
    });

    function clearMarkers() {
        for (const marker of [...markers.children]) {
            markers.remove(marker);
            marker.geometry.dispose();
            marker.material.dispose();
        }
    }

    // WebGL can be lost later on a mobile device, not just at startup.
    canvas.addEventListener("webglcontextlost", event => {
        event.preventDefault();
        if (disposed) return;
        cancelAnimationFrame(frame);
        frame = 0;
        options.onContextLost?.();
    });

    const observer = new ResizeObserver(draw);
    observer.observe(element);
    fit();
    if (options.view) setView(options.view);

    // Verify a visible first frame before announcing that 3D is ready.
    // A constructor alone does not establish successful rendering.
    if (element.clientWidth && element.clientHeight) {
        cancelAnimationFrame(frame);
        try { render(); }
        catch (error) {
            disposed = true;
            observer.disconnect();labels.dispose();streamStatus.remove();cancelAnimationFrame(frame);stream.dispose();
            scene.traverse(object => {
                if(object.isInstancedMesh){object.dispose();for(const g of Object.values(object.userData.lodGeometries||{}))g.dispose();}
                object.geometry?.dispose();
                if (object.material && !Array.isArray(object.material)) object.material.dispose();
            });
            quality.dispose();materials.dispose();renderer.dispose();
            renderer.forceContextLoss();
            canvas.remove();
            throw error;
        }
    }

    return {
        label: "Three.js 3D",
        getView, setView, fit, zoom, rotate, north, tilt, setLayers, setSelection,
        getViewFootprint(){return !disposed&&lastWidth&&lastHeight?referencePlaneFootprint(T,camera,projection,terrain.sample(...target)):null;},
        setSceneMode(mode){materials.setMode(mode);element.dataset.sceneMode=mode;draw();},
        setSceneQuality(profile){quality.setProfile(profile);draw();},
        focus(point) {
            homeFit=false;target = projection.toWorld(point);
            span = Math.min(span, 160);
            setSelection(point);
            draw();
        },
        setIssues(records, open) {
            openIssue = open;
            clearMarkers();
            for (const record of records.filter(record=>insideDisplayWard(world,record.location)).slice(0, 600)) {
                const [x, z] = projection.toWorld(record.location);
                const marker = new T.Mesh(new T.SphereGeometry(1, 10, 8),
                    new T.MeshBasicMaterial({ color: markerColour(record.category), depthTest: false }));
                marker.position.set(x,terrain.sample(x,z)+3,z);
                marker.userData.issue = record.id;
                marker.renderOrder = 100;
                markers.add(marker);
            }
            draw();
        },
        resize: draw,
        dispose() {
            if (disposed) return;
            disposed = true;
            observer.disconnect();labels.dispose();streamStatus.remove();
            cancelAnimationFrame(frame);
            clearMarkers();stream.dispose();
            const geometries = new Set(), usedMaterials = new Set();
            scene.traverse(object => {
                if(object.isInstancedMesh){object.dispose();for(const g of Object.values(object.userData.lodGeometries||{}))geometries.add(g);}
                if (object.geometry) geometries.add(object.geometry);
                if (object.material) usedMaterials.add(object.material);
            });
            geometries.forEach(geometry => geometry.dispose());
            usedMaterials.forEach(material => material.dispose());
            quality.dispose();materials.dispose();renderer.dispose();
            renderer.forceContextLoss();
            canvas.remove();
        }
    };
}
