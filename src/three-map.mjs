/**
 * Orthographic geographic scene. All geometry and camera movement use metres.
 * Pointer gestures are independent of civic data; no external map requests.
 */
import { parts, lines, points, height, width } from "./geography.mjs";
import { COLOURS, markerColour, defaultLayers, treeDimensions, isVegetation, createMapLabels } from "./map-style.mjs";
import { bearing, clamp, fitSpan, panTarget, zoomSpan, mapPreset, fitWardCamera } from "./map-camera.mjs";
import { insideDisplayWard } from "./ward-display.mjs";

const RADIANS = Math.PI / 180;

function shapeFor(T, polygon, project) {
    const shape = new T.Shape();
    function trace(ring, path) {
        ring.slice(0, -1).map(project).forEach(([x, z], index) => {
            if (index === 0) path.moveTo(x, -z);
            else path.lineTo(x, -z);
        });
        path.closePath();
    }
    trace(polygon[0], shape);
    for (const ring of polygon.slice(1)) {
        const hole = new T.Path();
        trace(ring, hole);
        shape.holes.push(hole);
    }
    return shape;
}

function roadGeometry(T,line,project,roadWidth,y=.09){
    const points=line.map(project).filter((p,i,a)=>i===0||Math.hypot(p[0]-a[i-1][0],p[1]-a[i-1][1])>.001);
    if(points.length<2)return null;
    const normals=[];
    for(let i=1;i<points.length;i++){
        const dx=points[i][0]-points[i-1][0],dz=points[i][1]-points[i-1][1],d=Math.hypot(dx,dz);
        normals.push([-dz/d,dx/d]);
    }
    const vertices=[],indices=[],half=roadWidth/2;
    for(let i=0;i<points.length;i++){
        const a=normals[Math.max(0,i-1)],b=normals[Math.min(i,normals.length-1)];
        const sum=[a[0]+b[0],a[1]+b[1]],n=Math.hypot(...sum);
        const m=n>.001?[sum[0]/n,sum[1]/n]:b;
        const scale=half/Math.max(.5,Math.abs(m[0]*b[0]+m[1]*b[1]));
        for(const sign of [1,-1])vertices.push(points[i][0]+m[0]*scale*sign,y,points[i][1]+m[1]*scale*sign);
        if(i){const k=2*(i-1);indices.push(k,k+1,k+2,k+2,k+1,k+3);}
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
    geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}

/** Merge small geographic batches per layer/cell; retain per-face feature identity. */
function makeBatches(T, world, materialFor, groupFor, context=false) {
    const chunks = new Map();
    const project = world.projection.toWorld;

    function add(geometry, layer, feature, material=layer) {
        if (!geometry) return;
        const raw = geometry.index ? geometry.toNonIndexed() : geometry;
        if (raw !== geometry) geometry.dispose();
        raw.computeBoundingBox();
        const box = raw.boundingBox;
        const x = (box.min.x + box.max.x) / 2;
        const z = (box.min.z + box.max.z) / 2;
        const cell=context?500:180;
        const key = layer + ":" + material + ":" + Math.floor(x / cell) + ":" + Math.floor(z / cell);
        if (!chunks.has(key)) chunks.set(key, { layer, material, entries: [] });
        chunks.get(key).entries.push({ geometry: raw, feature });
    }

    for (const feature of world.vectors.features) {
        const layer = feature.properties.layer;
        const geometry = feature.geometry;
        const tags=feature.properties.tags||{};
        const material=layer==="landuse"&&isVegetation(feature)?"vegetation":layer;
        for (const polygon of parts(geometry)) {
            const shape = shapeFor(T, polygon, project);
            const mesh = layer === "building"
                ? new T.ExtrudeGeometry(shape, {
                    depth: height(feature.properties.tags).value, bevelEnabled: false
                }) : new T.ShapeGeometry(shape);
            mesh.rotateX(-Math.PI / 2);
            if (layer !== "building") mesh.translate(0,context?(layer==="water"?-.17:-.22):.03,0);
            add(mesh, layer, feature,material);
        }

        for (const line of lines(geometry)) {
            const roadWidth=layer==="barrier"?.35:layer==="tree"?2.2:layer==="water"?Math.max(1,Number(tags.width)||2):width(tags);
            add(roadGeometry(T,line,project,roadWidth,context?-.12:layer==="tree"?.18:.09),layer,feature,material);
        }

        if (geometry.type === "Point") {
            const [x,z]=project(geometry.coordinates);
            // Tagged OSM junctions and footprint nodes are not buildings/roads.
            if(["road","footpath","building"].includes(layer))continue;
            if(layer==="tree"){
                const d=treeDimensions(tags),trunkHeight=d.height*.42;
                const trunk=new T.CylinderGeometry(Math.max(.10,d.crown*.035),Math.max(.13,d.crown*.05),trunkHeight,6);
                trunk.translate(x,trunkHeight/2,z);add(trunk,layer,feature,"tree-trunk");
                const canopy=d.conifer?new T.ConeGeometry(d.crown/2,d.height*.78,8):
                    new T.SphereGeometry(1,8,6).scale(d.crown/2,d.height*.35,d.crown/2);
                canopy.translate(x,d.conifer?d.height*.61:d.height*.65,z);
                add(canopy,layer,feature,"tree");
            }else if(tags.kind!=="road_label"){
                const mesh=new T.SphereGeometry(layer==="poi"?1.2:.8,8,6);
                mesh.translate(x,1.2,z);add(mesh,layer,feature,material);
            }
        }
    }

    const meshes = [];
    for (const { layer, material, entries } of chunks.values()) {
        const vertexCount = entries.reduce((total, entry) =>
            total + entry.geometry.getAttribute("position").count, 0);
        if (!vertexCount) continue;
        const positions = new Float32Array(vertexCount * 3);
        const normals = new Float32Array(vertexCount * 3);
        const faces = [];
        let cursor = 0;
        for (const entry of entries) {
            const geometry = entry.geometry;
            if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
            const position = geometry.getAttribute("position");
            positions.set(position.array, cursor * 3);
            normals.set(geometry.getAttribute("normal").array, cursor * 3);
            cursor += position.count;
            if(!context)faces.push({ end: cursor / 3, feature: entry.feature });
            geometry.dispose();
        }
        const merged = new T.BufferGeometry();
        merged.setAttribute("position", new T.BufferAttribute(positions, 3));
        merged.setAttribute("normal", new T.BufferAttribute(normals, 3));
        merged.computeBoundingSphere();
        const mesh = new T.Mesh(merged, materialFor(material));
        mesh.userData.faces = faces;
        mesh.userData.layer = layer;
        groupFor(layer).add(mesh);
        meshes.push(mesh);
    }
    return meshes;
}

function featureAt(hit) {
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
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    scene.background = new T.Color("#101c27");
    scene.add(new T.HemisphereLight(0xffffff, 0x929292, 1.65));
    const sun = new T.DirectionalLight(0xffffff, 1.85);
    sun.position.set(200, 350, 150);
    scene.add(sun);

    const canvas = renderer.domElement;
    element.replaceChildren(canvas);
    canvas.style.touchAction = "none";
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Interactive 3D map. Arrow keys pan, plus and minus zoom, Q and E rotate.");

    const projection = world.projection;
    const camera = new T.OrthographicCamera(-150, 150, 150, -150, 0.1, 50000);
    const groups = new Map();
    const materials = new Map();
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

    function materialFor(layer) {
        if (!materials.has(layer)) {
            materials.set(layer, new T.MeshStandardMaterial({
                color: COLOURS[layer] || layer, side: T.DoubleSide, roughness: 1
            }));
        }
        return materials.get(layer);
    }

    const [east, south] = projection.toWorld([world.bounds[2], world.bounds[1]]);
    const extentWidth = Math.abs(east) * 2;
    const extentDepth = Math.abs(south) * 2;
    // Ground follows the ward polygon, including holes and disconnected parts.
    const floors=[];
    for(const polygon of parts(world.ward.geometry)){
        const floor=new T.Mesh(new T.ShapeGeometry(shapeFor(T,polygon,projection.toWorld)),materialFor("#dededf"));
        floor.rotation.x=-Math.PI/2;floor.position.y=-0.1;
        scene.add(floor);floors.push(floor);
    }
    const features=makeBatches(T,world,materialFor,groupFor);
    // The exterior is a continuous cartographic surface, not a claim of
    // surveyed land or terrain elevation. Water polygons overlay this base.
    const contextObjects=[];
    for(const polygon of parts(world.contextGround||{})){
        const floor=new T.Mesh(new T.ShapeGeometry(shapeFor(T,polygon,projection.toWorld)),materialFor("#63727c"));
        floor.rotation.x=-Math.PI/2;floor.position.y=-.27;groupFor("context").add(floor);contextObjects.push(floor);
    }
    const contextColours={building:"#99a5ad",road:"#b0bec4",footpath:"#81949c",water:"#476a82",landuse:"#788780",vegetation:"#527760",tree:"#4c805c","tree-trunk":"#655440",poi:"#9baeb6",barrier:"#89969d"};
    if(world.contextFeatures?.length)contextObjects.push(...makeBatches(T,{...world,vectors:{features:world.contextFeatures}},
        key=>materialFor(contextColours[key]||"#637782"),()=>groupFor("context"),true));
    const nonReportableObjects=new Set(contextObjects);
    element.dataset.contextCount=String(world.contextFeatures?.length||0);
    element.dataset.contextBuildingCount=String(world.contextFeatures?.filter(f=>f.properties.layer==="building").length||0);
    element.dataset.regionalContext=world.contextExtended?"extended":"local";
    element.dataset.treeCount=String(world.vectors.features.filter(f=>f.properties.layer==="tree"&&f.geometry.type==="Point").length);
    const labels=createMapLabels(element,world);
    // Static transparent holographic wall, without an additional animation loop.
    const wallHeight=clamp(extentDepth*.025,28,72);
    const wallMaterial=new T.ShaderMaterial({
        transparent:true,depthWrite:false,side:T.DoubleSide,
        uniforms:{wallHeight:{value:wallHeight},glow:{value:new T.Color("#23f1df")}},
        vertexShader:`varying float vHeight;
            void main(){vHeight=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
        fragmentShader:`varying float vHeight;uniform float wallHeight;uniform vec3 glow;
            void main(){float y=clamp(vHeight/wallHeight,0.,1.);
                float scan=smoothstep(.82,.98,cos(y*56.55));
                float edge=pow(1.-y,6.)+pow(y,8.);
                gl_FragColor=vec4(glow,.12+.15*scan+.24*edge);}`
    });
    const railMaterial=new T.LineBasicMaterial({color:"#39ffea",transparent:true,opacity:.95,depthWrite:false});
    for(const polygon of parts(world.ward.geometry)){
        for(const ring of polygon){
            const path=ring.map(projection.toWorld),vertices=[];
            for(let i=1;i<path.length;i++){
                const [a,b]=[path[i-1],path[i]];
                vertices.push(a[0],.35,a[1],b[0],.35,b[1],b[0],wallHeight,b[1],
                    a[0],.35,a[1],b[0],wallHeight,b[1],a[0],wallHeight,a[1]);
            }
            const geometry=new T.BufferGeometry();
            geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
            const curtain=new T.Mesh(geometry,wallMaterial);
            curtain.renderOrder=20;groupFor("boundary").add(curtain);
            for(const y of [.36,wallHeight]){
                const rail=new T.Line(new T.BufferGeometry().setFromPoints(path.map(([x,z])=>new T.Vector3(x,y,z))),railMaterial);
                rail.renderOrder=21;groupFor("boundary").add(rail);
            }
        }
    }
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
        const size = viewport();lastWidth=size.width;lastHeight=size.height;
        renderer.setSize(size.width, size.height, false);
        const aspect = size.width / size.height;
        camera.left = -span * aspect / 2;
        camera.right = span * aspect / 2;
        camera.top = span / 2;
        camera.bottom = -span / 2;
        const angle = heading * RADIANS;
        const altitude = elevation * RADIANS;
        const distance = Math.max(1200, span * 1.6);
        const horizontal = Math.cos(altitude) * distance;
        camera.position.set(target[0] + Math.sin(angle) * horizontal,
            Math.sin(altitude) * distance, target[1] + Math.cos(angle) * horizontal);
        camera.lookAt(target[0], 0, target[1]);
        camera.updateProjectionMatrix();

        element.dataset.bearing=String(Math.round(bearing(heading)));
        element.dataset.elevation=String(Math.round(elevation));
        const markerSize = clamp(span / size.height * 5, 1.3, 60);
        for (const marker of markers.children) marker.scale.setScalar(markerSize);
        selection.scale.setScalar(markerSize * 1.2);
        renderer.render(scene, camera);
        labels.update(point=>{const [x,z]=projection.toWorld(point),p=new T.Vector3(x,1,z).project(camera);return [(p.x+1)*size.width/2,(1-p.y)*size.height/2];},span/size.height,layers);
        if (renderer.getContext().isContextLost()) throw Error("WebGL context unavailable");
        options.onViewChange?.(getView());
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
        homeFit=false;span = zoomSpan(span, steps, maximumSpan());
        draw();
    }

    function rotate(degrees) {
        homeFit=false;heading = bearing(heading + degrees);
        draw();
    }

    function north() {
        homeFit=false;heading = 0;
        draw();
    }

    function tilt() {
        homeFit=false;elevation = elevation >= 84 ? 40 : Math.min(85, elevation + 15);
        draw();
    }

    function setView(view) {
        if (!view?.centre || !Number.isFinite(view.metresPerPixel)) return;
        needsInitialFit = false;homeFit=false;
        target = projection.toWorld(view.centre);
        span = clamp(view.metresPerPixel * viewport().height, 12, maximumSpan());
        heading = view.is3d ? bearing(view.bearing || 0) : preset.bearing;
        elevation = view.is3d ? clamp(view.elevation || preset.elevation, 35, 85) : preset.elevation;
        draw();
    }

    function setLayers(next) {
        Object.assign(layers, next);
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
            let y=4;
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
        homeFit=false;target = panTarget(target, dx, dy, span / viewport().height, heading, elevation);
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

        const visible = features.filter(mesh => mesh.parent.visible);
        // Exterior buildings and ground are visible occluders, not pickable
        // issue assets. Do not click through them to hidden ward geometry.
        const hit = ray.intersectObjects([...visible, ...floors,...contextObjects.filter(mesh=>mesh.parent.visible)], false)[0];
        if (hit && !nonReportableObjects.has(hit.object) && insideDisplayWard(world,projection.toGeo([hit.point.x,hit.point.z]))) {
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
                homeFit=false;span = clamp(span * gesture.distance / next.distance, 12, maximumSpan());
                pan(next.x - gesture.x, next.y - gesture.y);
                heading = bearing(heading - (next.angle - gesture.angle) / RADIANS);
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
        homeFit=false;span = clamp(span * Math.exp(clamp(event.deltaY, -400, 400) * 0.0015), 12, maximumSpan());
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
            observer.disconnect();labels.dispose();
            scene.traverse(object => {
                object.geometry?.dispose();
                if (object.material && !Array.isArray(object.material)) object.material.dispose();
            });
            renderer.dispose();
            renderer.forceContextLoss();
            canvas.remove();
            throw error;
        }
    }

    return {
        label: "Three.js 3D",
        getView, setView, fit, zoom, rotate, north, tilt, setLayers, setSelection,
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
                marker.position.set(x, 3, z);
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
            observer.disconnect();labels.dispose();
            cancelAnimationFrame(frame);
            clearMarkers();
            const geometries = new Set(), usedMaterials = new Set();
            scene.traverse(object => {
                if (object.geometry) geometries.add(object.geometry);
                if (object.material) usedMaterials.add(object.material);
            });
            geometries.forEach(geometry => geometry.dispose());
            usedMaterials.forEach(material => material.dispose());
            renderer.dispose();
            renderer.forceContextLoss();
            canvas.remove();
        }
    };
}
