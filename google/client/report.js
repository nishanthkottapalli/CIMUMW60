/* Anonymous reporting UI; transport selected by the generated host page. */
(() => {
    const $ = id => document.getElementById(id);
    let config = null, category = null, pending = null, busy = false;
    let bitmap = null, crop = null, masks = [], first = null, tool = "mask";
    let preview = null, previewURL = null, editVersion = 0;
    let map = null, marker = null, boundaryLayer = null, wardFeature = null;
    let vectorLayer = null, vectorBounds = null, namedPlaces = [], mapLoading = false;
    let contextRenderer = null;
    let mapObserver = null;
    let requestedCategory = null, sharedPicker = null, sharedLoading = false;
    let selectionSource = "Selected point", selectionAccuracy = null;
    const evaluation = typeof EVALUATION_TRANSPORT !== "undefined" && EVALUATION_TRANSPORT;
    const statusLabels = {
        exported:"Package downloaded — not submitted",received:"Received — awaiting human review",under_review:"Under review",
        recorded:"Recorded by the team",not_actionable:"Closed without recording",closed:"Review closed"
    };

    async function rpc(method, value) {
        if (evaluation) {
            if (method === "getConfig") return {
                accepting: true, categories: EVALUATION_CATEGORIES, max_image_bytes: 1024 * 1024
            };
            if (method === "submitReport") return saveEvaluationPackage(value);
            throw Error("Online tracking is not available in supervised evaluation.");
        }
        return new Promise((resolve,reject) => {
            const timer = setTimeout(() => reject(Error("Connection not confirmed. Retry with the same tracking reference.")), 25000);
            const runner = google.script.run.withSuccessHandler(result => {
                clearTimeout(timer);
                if (result && result.ok) resolve(result.value);
                else reject(Error(result?.error || "Request failed."));
            }).withFailureHandler(() => {
                clearTimeout(timer);
                reject(Error("Service unavailable. Retry without losing your report."));
            });
            if (value === undefined) runner[method]();
            else runner[method](value);
        });
    }

    function say(text) { $("message").textContent = text; }
    function sync() {
        $("report-fields").disabled = busy || !!pending || !config?.accepting;
        $("send").disabled = busy || !config?.accepting || (evaluation && (!wardFeature || sharedLoading));
        $("send").textContent = evaluation ? "Download report package" : pending ? "Retry same submission" : "Send anonymously";
        $("clear-report").disabled = busy;
    }
    function clearPreview() {
        editVersion++;
        preview = null;
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = null;
        $("final-preview").hidden = true;
        $("image-approved").checked = false;
        $("image-approved").disabled = true;
    }
    function removePhoto() {
        clearPreview();
        bitmap?.close();
        bitmap = null;
        crop = null;
        masks = [];
        first = null;
        $("photo").value = "";
        $("camera-photo").value = "";
        $("photo-placeholder").hidden = false;
        $("image-editor").hidden = true;
    }
    function selectCategory(item) {
        category = item;
        document.querySelectorAll("[data-category]").forEach(button =>
            button.setAttribute("aria-pressed", String(button.dataset.category === item.id)));
        $("category-selection").textContent = item.name;
        $("photo-controls").hidden = !item.media;
        $("photo-policy").textContent = item.media
            ? "Optional photo · redact identifying details."
            : "Text only. Do not photograph or confront people.";
        if (!item.media) removePhoto();
        if (evaluation) {
            $("training-choice").hidden = !item.media;
            if (!item.media) $("training-permission").checked = false;
        }
        $("photo-placeholder").hidden = !item.media || !!bitmap;
        $("extra-fields").replaceChildren();
        for (const field of item.fields) {
            const label = document.createElement("label");
            label.textContent = field + " (optional)";
            const input = document.createElement("input");
            input.maxLength = 300;
            input.dataset.field = field;
            label.append(input);
            $("extra-fields").append(label);
        }
    }
    function renderCategories() {
        $("category-groups").replaceChildren();
        for (const group of [...new Set(config.categories.map(item => item.group))]) {
            const section = document.createElement("section");section.className = "category-group";
            const title = document.createElement("h3");title.textContent = group;
            const row = document.createElement("div");row.className = "category-buttons";
            for (const item of config.categories.filter(item => item.group === group)) {
                const button = document.createElement("button");
                button.type = "button";button.dataset.category = item.id;
                const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
                svg.setAttribute("viewBox","0 0 48 48");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");
                const use=document.createElementNS("http://www.w3.org/2000/svg","use");
                use.setAttribute("href","#"+item.id);svg.append(use);
                const name=document.createElement("strong");name.textContent=item.name;
                button.title=CATEGORY_HELP[item.id]||item.name;
                button.append(svg,name);
                button.setAttribute("aria-pressed","false");
                button.onclick = () => selectCategory(item);
                row.append(button);
            }
            section.append(title,row);$("category-groups").append(section);
        }
        if (category) {
            const values = Object.fromEntries([...document.querySelectorAll("[data-field]")].map(input=>[input.dataset.field,input.value]));
            const replacement = config.categories.find(item => item.id === category.id);
            if (replacement) {
                selectCategory(replacement);
                document.querySelectorAll("[data-field]").forEach(input=>input.value=values[input.dataset.field]||"");
            }
        }
    }

    function selectionStatus(lat,lon,source="Selected point",accuracy=null) {
        const known = wardFeature && withinWard([lon,lat]);
        const label = !wardFeature ? "Ward outline unavailable — membership unknown" :
            known ? "Inside approximate Ward 60" : "Outside approximate Ward 60 — choose another point";
        $("pin-status").textContent = source + " · " + label +
            (accuracy === null ? "" : " · GPS accuracy approximately " + Math.round(accuracy) + " m");
        $("pin-status").classList.toggle("pin-outside", !!wardFeature && !known);
    }

    function setLocation(lat,lon,source="Selected point",accuracy=null) {
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180) return;
        $("lat").value = lat.toFixed(6);$("lon").value = lon.toFixed(6);
        selectionSource=source;selectionAccuracy=accuracy;
        sharedPicker?.setSelection([Number($("lon").value),Number($("lat").value)]);
        if (map) {
            marker?.remove();
            marker = L.circleMarker([lat,lon],{
                pane:"report-selection",radius:9,color:"#fff",weight:3,fillColor:"#c3362d",
                fillOpacity:1,interactive:false
            }).addTo(map);
        }
        selectionStatus(lat,lon,source,accuracy);
    }

    function currentSelection() {
        if (!$("lat").value.trim() || !$("lon").value.trim()) return null;
        const point=[Number($("lon").value),Number($("lat").value)];
        return point.every(Number.isFinite)&&Math.abs(point[0])<=180&&Math.abs(point[1])<=90?point:null;
    }

    function manualLocation() {
        if (!$("lat").value.trim() || !$("lon").value.trim()) {
            marker?.remove();marker=null;sharedPicker?.setSelection(null);
            $("pin-status").textContent="Tap the map or enter the issue coordinates.";
            $("pin-status").classList.remove("pin-outside");
            return;
        }
        const lat=Number($("lat").value),lon=Number($("lon").value);
        if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180){
            marker?.remove();marker=null;sharedPicker?.setSelection(null);$("pin-status").textContent="Invalid coordinates.";return;
        }
        setLocation(lat,lon,"Manual coordinates");
    }

    function fitMap() {
        if(sharedPicker){sharedPicker.fit();return;}
        if(!map)return;
        map.invalidateSize({pan:false});
        const bounds=boundaryLayer?.getBounds() || vectorBounds;
        if(bounds?.isValid()) map.fitBounds(bounds,{padding:[18,18],animate:false,maxZoom:17});
        else map.setView([19.141,72.825],15.5,{animate:false});
    }

    function disposeVectors() {
        // Remove dependent paths before their Leaflet Canvas renderer.
        vectorLayer?.clearLayers();
        vectorLayer?.remove();
        if (contextRenderer && map?.hasLayer(contextRenderer)) map.removeLayer(contextRenderer);
        contextRenderer = null;
        vectorLayer = null;
    }

    function drawVectors(world) {
        disposeVectors();
        vectorLayer=L.layerGroup().addTo(map);
        // OSM nodes with highway/building tags are not street centre lines or
        // footprints. Suppress them instead of creating Leaflet image markers.
        const features=world.vectors.features;
        if(world.contextGround)L.geoJSON({type:"Feature",properties:{},geometry:world.contextGround},{pane:"report-context",interactive:false,style:{stroke:false,fillColor:"#63727c",fillOpacity:1}}).addTo(vectorLayer);
        const contextColours={building:"#a1adb2",road:"#bdc8cc",footpath:"#8da0a8",water:"#476a82",landuse:"#788780",tree:"#4c805c",poi:"#9baeb6"};
        if(world.contextFeatures?.length){const renderer=contextRenderer=L.canvas({pane:"report-context"});L.geoJSON(world.contextFeatures.filter(f=>f.properties.tags?.kind!=="road_label"),{renderer,pane:"report-context",interactive:false,style:f=>({color:contextColours[f.properties.layer]||"#83949b",weight:f.properties.layer==="road"?3:1,fillOpacity:.85}),pointToLayer:(f,p)=>L.circleMarker(p,{renderer,pane:"report-context",radius:3,color:contextColours[f.properties.layer]||"#83949b",interactive:false})}).addTo(vectorLayer);}
        const lines=feature=>["LineString","MultiLineString"].includes(feature.geometry.type);
        const polygons=feature=>["Polygon","MultiPolygon"].includes(feature.geometry.type);
        const buckets=[
            {id:"landuse",matches:f=>f.properties.layer==="landuse"&&polygons(f),style:{color:"#c8d3c4",weight:.6,fillColor:"#e0e9d9",fillOpacity:1}},
            {id:"water",matches:f=>f.properties.layer==="water"&&(lines(f)||polygons(f)),style:{color:"#a9c5d8",weight:1.5,fillColor:"#cddfe9",fillOpacity:1}},
            {id:"building",matches:f=>f.properties.layer==="building"&&polygons(f),style:{color:"#969a9d",weight:.65,fillColor:"#c8cace",fillOpacity:.9}},
            {id:"road-casing",matches:f=>f.properties.layer==="road"&&lines(f),style:{color:"#a6a7a9",weight:5,opacity:1}},
            {id:"road",matches:f=>f.properties.layer==="road"&&lines(f),style:{color:"#ffffff",weight:3,opacity:1}},
            {id:"footpath",matches:f=>f.properties.layer==="footpath"&&lines(f),style:{color:"#a6a09a",weight:1,dashArray:"3 3",opacity:.85}},
            {id:"tree",matches:f=>f.properties.layer==="tree"&&(f.geometry.type==="Point"||lines(f)),style:{color:"#428454",weight:3,fillColor:"#428454",fillOpacity:.85}},
            {id:"poi",matches:f=>f.properties.layer==="poi"&&f.geometry.type==="Point"&&f.properties.tags?.kind!=="road_label",style:{color:"#727275",weight:1,fillOpacity:.8}}
        ];
        let drawn=0;
        for(const bucket of buckets){
            const rows=features.filter(bucket.matches);
            if(bucket.id!=="road-casing")drawn+=rows.length;
            L.geoJSON(rows,{
                pane:"report-"+bucket.id,interactive:false,
                style:bucket.style,
                // Defence in depth: even if point geometry is enabled later,
                // use vector paths, never an external marker icon.
                pointToLayer:(_,latlng)=>L.circleMarker(latlng,{...bucket.style,radius:bucket.id==="tree"?4:3,interactive:false})
            }).addTo(vectorLayer);
        }
        const [west,south,east,north]=world.bounds;
        vectorBounds=L.latLngBounds([south,west],[north,east]);
        const names=new Map();
        for(const feature of features){
            if(!["road","footpath","building","landuse","poi"].includes(feature.properties.layer))continue;
            const name=(feature.properties.tags?.name || feature.properties.tags?.["name:en"] || "").trim();
            if(!name)continue;
            const bounds=L.geoJSON(feature,{pointToLayer:(_,point)=>L.circleMarker(point)}).getBounds();
            if(!bounds.isValid())continue;
            const key=name.toLocaleLowerCase();
            if(names.has(key))names.get(key).bounds.extend(bounds);
            else names.set(key,{name,bounds});
        }
        namedPlaces=[...names.values()].sort((a,b)=>a.name.localeCompare(b.name));
        $("place-search").disabled=!namedPlaces.length;
        $("place-search").placeholder=namedPlaces.length?"Find a mapped street or place":"No mapped names in this extract";
        $("map").dataset.vectorCount=String(drawn);
        $("map").dataset.pointCount=String(features.filter(f=>f.geometry.type==="Point").length);
        map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>');
        if(world.vectors.tileDerived||(world.contextExtended&&world.regionalContext?.tileDerived))map.attributionControl.addAttribution("OpenFreeMap · © OpenMapTiles");
    }

    function searchMappedPlaces() {
        if(sharedPicker){sharedPicker.search();return;}
        const query=$("place-search").value.trim().toLocaleLowerCase(), list=$("place-results");
        list.replaceChildren();
        if(query.length<2)return;
        const matches=namedPlaces.filter(item=>item.name.toLocaleLowerCase().includes(query)).slice(0,8);
        for(const item of matches){
            const button=document.createElement("button");
            button.type="button";button.className="secondary place-result";button.textContent=item.name;
            button.onclick=()=>{
                map.fitBounds(item.bounds,{padding:[25,25],maxZoom:18,animate:false});
                $("place-search").value=item.name;list.replaceChildren();
                $("pin-status").textContent="Centred on "+item.name+". Tap the exact issue location to place a pin.";
            };
            list.append(button);
        }
        if(!matches.length){const message=document.createElement("p");message.className="help";message.textContent="No matching mapped name. Pan, zoom or use GPS instead.";list.append(message);}
    }

    async function publicBoundary() {
        if (evaluation) {
            const {loadPublishedBoundary} = await import("./src/public-geography.mjs");
            const {extractWard} = await import("./src/geography.mjs");
            return extractWard(await loadPublishedBoundary({offlineOnly:!navigator.onLine}));
        }
        const rev = "e7867df1451d09351d4f2d870fe1603e17ca41d4";
        const tail = "/data/boundaries/mumbai_electoral_2025_pdf/wards.geojson";
        const sources = [
            "https://raw.githubusercontent.com/in-rolls/mumbai-ward-shp/" + rev + tail,
            "https://cdn.jsdelivr.net/gh/in-rolls/mumbai-ward-shp@" + rev + tail
        ];
        return Promise.any(sources.map(async url => {
            const response = await fetch(url,{credentials:"omit",signal:AbortSignal.timeout(12000)});
            if (!response.ok) throw Error("Boundary unavailable");
            const data = await response.json();
            const matches = data.features.filter(f => {
                const p=f.properties||{};const ids=[p.ward_no,p.WARD_NO,p.source_properties?.WARD_NO].filter(v=>v!=null).map(String);
                return ids.includes("60")&&ids.every(id=>id==="60")&&p.boundary_vintage==="2025-10-03"&&p.geometry_valid===true&&!p.synthetic;
            });
            if(matches.length!==1) throw Error("Boundary unavailable");
            return matches[0];
        }));
    }
    async function initMap() {
        if(sharedLoading || mapLoading || busy || pending)return;
        if(sharedPicker){await sharedPicker.load();return;}
        // Static evaluation uses exactly the main application's local renderer
        // modules. A future Apps Script deployment can use the same published
        // public modules when its sandbox/network permits them.
        sharedLoading=true;sync();
        try{
            const source=evaluation?"./src/report-picker.mjs":
                "https://nishanthkottapalli.github.io/CIMUMW60/src/report-picker.mjs";
            const {createReportPicker}=await import(source);
            if(map){mapObserver?.disconnect();disposeVectors();map.remove();map=null;marker=null;}
            sharedPicker=createReportPicker({
                onSelect:point=>setLocation(point[1],point[0]),
                onBoundary:boundary=>{
                    wardFeature=boundary;
                    const point=currentSelection();
                    if(point)selectionStatus(point[1],point[0],selectionSource,selectionAccuracy);
                    sync();
                },
                getSelection:currentSelection,
                canSelect:()=>!busy&&!pending,
                onBusy:value=>{sharedLoading=value;sync();}
            });
            await sharedPicker.load();
        }catch{
            sharedPicker=null;
            // Self-contained Leaflet outline fallback if a module could not
            // load. No raster requests or external marker icons.
            $("report-mode3d").disabled=true;
            $("report-mode2d").disabled=true;
            $("report-mode2d").setAttribute("aria-pressed","true");
            $("report-mode3d").setAttribute("aria-pressed","false");
            $("report-engine").textContent="Leaflet 2D";
            $("report-map-navigation").hidden=true;
            $("report-map-indicators").hidden=true;
            $("report-attribution").hidden=true;
            $("report-map-fallback").textContent="Shared 3D map could not load. Showing available 2D geography.";
            $("report-map-fallback").hidden=false;
            await initMap2D();
            $("map").dataset.mode="2d";
        }finally{sharedLoading=false;sync();}
    }

    async function initMap2D() {
        if (mapLoading) return;
        mapLoading=true;
        $("map-status").textContent="Loading available ward geography…";
        $("retry-map").disabled=true;
        $("place-search").disabled=true;
        $("place-results").replaceChildren();
        $("map").dataset.vectorCount="0";
        try {
            if (map) {mapObserver?.disconnect();disposeVectors();map.remove();}
            map=null;marker=null;boundaryLayer=null;vectorLayer=null;vectorBounds=null;wardFeature=null;namedPlaces=[];
            sync();
            map = L.map("map",{
                zoomSnap:0.5,zoomDelta:0.5,minZoom:12,maxZoom:21,
                zoomAnimation:false,fadeAnimation:false,markerZoomAnimation:false
            }).setView([19.141,72.825],15.5);
            for(const [id,z] of Object.entries({context:215,landuse:310,water:320,building:330,"road-casing":340,road:350,footpath:360,tree:365,poi:370,boundary:410,selection:650})){
                map.createPane("report-"+id);
                map.getPane("report-"+id).style.zIndex=String(z);
            }
            map.attributionControl.addAttribution("Approximate electoral geography");
            map.on("click",event=>{if(!busy&&!pending&&withinWard([event.latlng.lng,event.latlng.lat]))setLocation(event.latlng.lat,event.latlng.lng);});
            mapObserver=new ResizeObserver(()=>map?.invalidateSize({pan:false,debounceMoveend:true}));
            mapObserver.observe($("map"));
            // On Pages the boundary and vector snapshot are independent. Never
            // wait for or fall back to OpenStreetMap's volunteer raster server.
            const boundaryTask=publicBoundary().catch(()=>null);
            const vectorTask=evaluation?import("./src/public-geography.mjs").then(async geo=>{
                const snapshot=await geo.loadPublishedSnapshot({offlineOnly:!navigator.onLine});
                return {geo,snapshot};
            }).catch(()=>null):Promise.resolve(null);
            const [boundary,result]=await Promise.all([boundaryTask,vectorTask]);
            if(boundary){
                wardFeature=boundary;
                boundaryLayer=L.geoJSON(boundary,{
                    pane:"report-boundary",interactive:false,
                    style:{color:"#16c8b9",weight:4,fillColor:"#dededf",fillOpacity:.15,className:"ward-outline"}
                }).addTo(map);
            }
            if(result){
                try{
                    const {wardDisplayWorld}=await import("./src/ward-display.mjs");
                    const {loadMumbaiContext,attachMumbaiContext}=await import("./src/mumbai-context.mjs");
                    const region=await loadMumbaiContext({offlineOnly:!navigator.onLine}).catch(()=>null);
                    const world=await wardDisplayWorld(attachMumbaiContext(result.geo.snapshotWorld(result.snapshot,boundary?{type:"FeatureCollection",features:[boundary]}:null),region));
                    if(world)drawVectors(world);
                }catch{}
            }
            fitMap();
            if($("lat").value&&$("lon").value)manualLocation();
            if(boundary&&vectorLayer)$("map-status").textContent="Verified OSM vector snapshot · approximate October 2025 ward outline.";
            else if(vectorLayer)$("map-status").textContent="Verified OSM vectors · ward outline unavailable; membership cannot be confirmed.";
            else if(boundary)$("map-status").textContent="Approximate October 2025 ward outline · street vectors unavailable. Use GPS or known coordinates, or retry the map.";
            else $("map-status").textContent="Map data unavailable. Retry to load the ward outline.";
        } catch {
            $("map-status").textContent="Map could not initialise. Retry map data.";
        } finally {
            mapLoading=false;$("retry-map").disabled=false;sync();
        }
    }

    function withinWard(point) {
        if (!wardFeature) return false;
        const polygons = wardFeature.geometry.type === "Polygon" ?
            [wardFeature.geometry.coordinates] : wardFeature.geometry.coordinates;
        function membership(ring) {
            let inside = false;
            const [x,y] = point;
            for (let i=1;i<ring.length;i++) {
                const [ax,ay]=ring[i-1], [bx,by]=ring[i], dx=bx-ax, dy=by-ay;
                const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
                if(Math.hypot(x-ax-t*dx,y-ay-t*dy)<1e-10)return "boundary";
                if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
            }
            return inside?"inside":"outside";
        }
        return polygons.some(polygon=>{
            const outer=membership(polygon[0]);
            if(outer==="boundary")return true;
            const holes=polygon.slice(1).map(membership);
            return outer==="inside"&&(holes.includes("boundary")||!holes.includes("inside"));
        });
    }

    async function connect() {
        if (busy || pending) return;
        $("service-status").textContent = "Connecting…";
        config = null;sync();
        try {
            config = await rpc("getConfig");
            if (!Array.isArray(config.categories) || config.categories.length !== 21) throw Error("Invalid category catalogue.");
            renderCategories();
            if (requestedCategory && !category) {
                const match = config.categories.find(item => item.id === requestedCategory);
                if (match) selectCategory(match);
            }
            $("service-status").textContent = evaluation ?
                "Evaluation · download and share privately." : config.accepting ?
                "Anonymous reporting is open." : "Reporting is temporarily closed.";
        } catch(error) {$("service-status").textContent = error.message;}
        sync();
    }

    function draw() {
        if (!bitmap) return;
        const canvas = $("image-canvas"), ratio = canvas.width / bitmap.width;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        ctx.fillStyle = "#111";
        for(const mask of masks) ctx.fillRect(...mask.map(x=>x*ratio));
        ctx.strokeStyle = "#00ffdb";ctx.lineWidth = 2;ctx.strokeRect(...crop.map(x=>x*ratio));
    }
    function pointAt(event) {
        const r=$("image-canvas").getBoundingClientRect();
        return [(event.clientX-r.left)/r.width*bitmap.width,(event.clientY-r.top)/r.height*bitmap.height];
    }
    async function envelope(blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary="";
        for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
        return {mime:"image/png",sha256:Array.from(hash,x=>x.toString(16).padStart(2,"0")).join(""),data:btoa(binary),approved:true};
    }
    function timeNow() {
        const date = new Date();
        $("observed").value = new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
    }
    function reset() {
        if(pending && !confirm("Discard the unconfirmed submission? Save its tracking code first."))return;
        pending=null;category=null;removePhoto();HTMLFormElement.prototype.reset.call($("report-form"));$("receipt").hidden=true;
        if(config)renderCategories();$("extra-fields").replaceChildren();$("category-selection").textContent="Choose an issue";
        $("photo-controls").hidden=true;marker?.remove();marker=null;manualLocation();timeNow();say("");sync();
    }
    async function send(event) {
        event.preventDefault();
        if(busy || !config?.accepting || (evaluation && sharedLoading))return;
        busy=true;sync();
        try {
            if(!pending){
                if(!category)throw Error("Choose an issue category.");
                if(!$("lat").value || !$("lon").value)throw Error("Choose the issue location.");
                if(!$("privacy").checked)throw Error("Confirm the privacy notice.");
                if(evaluation&&!$("evaluation-consent").checked)throw Error("Confirm evaluation storage.");
                if(evaluation && !withinWard([Number($("lon").value),Number($("lat").value)])) throw Error("Choose a location in the loaded Ward 60 area. Reload the boundary if needed.");
                let image=null;
                if(bitmap){
                    if(!category.media||!preview||!$("image-approved").checked)throw Error("Approve the redacted preview, or remove the image.");
                    image=await envelope(preview);
                }
                const fields=Object.fromEntries([...document.querySelectorAll("[data-field]")].map(input=>[input.dataset.field,input.value.trim()]));
                pending={schema:"cimumw60.public-report.v2",report_id:crypto.randomUUID(),
                    receipt_secret:Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join(""),
                    category:category.id,location:[Number($("lon").value),Number($("lat").value)],
                    observed_at:new Date($("observed").value).toISOString(),condition:$("condition").value,
                    note:$("note").value.trim(),fields,image,privacy_confirmed:true};
                $("receipt-code").value=evaluation?pending.report_id:pending.report_id+"."+pending.receipt_secret;
                $("receipt-status").textContent=evaluation?"Package not yet downloaded.":"Not yet confirmed. Keep this code if the connection fails.";
                $("receipt").hidden=false;
            }
            const result=await rpc("submitReport",pending);
            if(result.report_id!==pending.report_id||!statusLabels[result.status])throw Error("Unconfirmed response. Retry the same report.");
            $("receipt-status").textContent=statusLabels[result.status];
            $("lookup-code").value=$("receipt-code").value;
            pending=null;removePhoto();HTMLFormElement.prototype.reset.call($("report-form"));category=null;renderCategories();timeNow();
            $("extra-fields").replaceChildren();$("category-selection").textContent="Choose an issue";
            $("photo-controls").hidden=true;
            manualLocation();
            say(evaluation?"Report package downloaded. Share it privately with the authorised evaluation coordinator. Nothing was submitted online.":"Report received. Keep the private tracking code.");
        }catch(error){say(error.message);}
        finally{busy=false;sync();}
    }
    $("report-form").onsubmit=send;
    $("clear-report").onclick=reset;
    $("retry-config").onclick=()=>{if(!wardFeature)initMap();connect();};
    $("retry-map").onclick=()=>{if(!busy&&!pending)initMap();};
    $("place-search").oninput=searchMappedPlaces;
    $("lat").onchange=manualLocation;
    $("lon").onchange=manualLocation;
    $("lookup-form").onsubmit=async event=>{
        event.preventDefault();
        const match=$("lookup-code").value.trim().match(/^([a-f0-9-]{36})\.([a-f0-9]{64})$/);
        if(!match){$("lookup-result").textContent="Enter the complete tracking code.";return;}
        $("lookup-result").textContent="Checking…";
        try{const result=await rpc("getReceipt",{report_id:match[1],receipt_secret:match[2]});$("lookup-result").textContent=statusLabels[result.status]||"Unknown status";}
        catch(error){$("lookup-result").textContent=error.message;}
    };
    $("copy-code").onclick=async()=>{try{await navigator.clipboard.writeText($("receipt-code").value);say(evaluation?"Report reference copied.":"Tracking code copied.");}catch{$("receipt-code").select();}};
    $("locate").onclick=()=>{
        if(!navigator.geolocation){say("Location access unavailable. Select the map point manually.");return;}
        navigator.geolocation.getCurrentPosition(position=>{if(busy||pending)return;setLocation(position.coords.latitude,position.coords.longitude,"GPS",position.coords.accuracy);if(sharedPicker)sharedPicker.focus([position.coords.longitude,position.coords.latitude]);else map?.setView([position.coords.latitude,position.coords.longitude],18);},()=>say("GPS unavailable. Select the map point manually."),{enableHighAccuracy:true,timeout:10000,maximumAge:0});
    };
    $("fit").onclick=fitMap;
    $("centre-pin").onclick=()=>{const point=currentSelection();if(!point)return;if(sharedPicker){sharedPicker.focus(point);selectionStatus(point[1],point[0],selectionSource,selectionAccuracy);}else if(map){manualLocation();if(marker)map.setView(marker.getLatLng(),18,{animate:false});}};
    async function attachPhoto(event) {
        const file=event.currentTarget.files[0];removePhoto();if(!file||!category?.media)return;
        const version=editVersion;
        try{
            const decoded=await imageBitmap(file);
            if(version!==editVersion){decoded.close();return;}
            bitmap=decoded;crop=[0,0,bitmap.width,bitmap.height];
            const ratio=Math.min(1,780/bitmap.width,450/bitmap.height);
            $("image-canvas").width=Math.max(1,Math.round(bitmap.width*ratio));$("image-canvas").height=Math.max(1,Math.round(bitmap.height*ratio));
            $("image-editor").hidden=false;$("photo-placeholder").hidden=true;draw();
        }catch(error){say(error.message);}
    }
    $("photo").onchange=attachPhoto;
    $("camera-photo").onchange=attachPhoto;
    $("crop").onclick=()=>{tool="crop";say("Drag around the relevant condition.");};
    $("mask").onclick=()=>{tool="mask";say("Drag opaque rectangles over identifying details.");};
    $("remove").onclick=removePhoto;
    $("undo").onclick=()=>{if(bitmap){masks=[];crop=[0,0,bitmap.width,bitmap.height];clearPreview();draw();}};
    $("image-canvas").onpointerdown=event=>{if(bitmap){first=pointAt(event);event.currentTarget.setPointerCapture(event.pointerId);}};
    $("image-canvas").onpointerup=event=>{if(!first||!bitmap)return;const box=rectangle(first,pointAt(event),bitmap.width,bitmap.height);first=null;if(box[2]<5||box[3]<5)return;if(tool==="crop")crop=box;else masks.push(box);clearPreview();draw();};
    $("image-canvas").onpointercancel=()=>first=null;
    $("preview").onclick=async()=>{
        if(!bitmap)return;clearPreview();const version=editVersion;
        try{
            let canvas=flattened(bitmap,crop,masks);
            let blob=await png(canvas);
            while(blob.size>config.max_image_bytes && Math.max(canvas.width,canvas.height)>320){
                const resized=document.createElement("canvas");
                resized.width=Math.max(1,Math.floor(canvas.width*.75));resized.height=Math.max(1,Math.floor(canvas.height*.75));
                resized.getContext("2d",{alpha:false}).drawImage(canvas,0,0,resized.width,resized.height);
                canvas=resized;blob=await png(canvas);
            }
            if(version!==editVersion)return;
            if(blob.size>config.max_image_bytes)throw Error("Crop the photograph to a smaller area.");
            preview=blob;previewURL=URL.createObjectURL(blob);$("final-preview").src=previewURL;$("final-preview").hidden=false;$("image-approved").disabled=false;
            say("Inspect and approve this exact preview.");
        }catch(error){say(error.message);}
    };
    timeNow();$("photo-controls").hidden=true;initMap();
    // Only non-sensitive category/track preferences are accepted from the URL.
    if (evaluation) {
        // Consume a short-lived, same-tab public map selection. It is not a
        // confirmed report location and no coordinates are carried in a URL.
        try{
            const raw=sessionStorage.getItem("cw60-selected-public-point");sessionStorage.removeItem("cw60-selected-public-point");
            if(raw){const handoff=JSON.parse(raw);if(Date.now()-handoff.at>=0&&Date.now()-handoff.at<120000&&Array.isArray(handoff.point)&&handoff.point.length===2&&handoff.point.every(Number.isFinite))setLocation(handoff.point[1],handoff.point[0],"Map selection · confirm location");}
        }catch{}
        const params = new URLSearchParams(location.search);
        requestedCategory = /^[SRE]\d{2}$/.test(params.get("category") || "") ? params.get("category") : null;
        if(isSecureContext && navigator.serviceWorker)navigator.serviceWorker.register("./service-worker.js",{updateViaCache:"none"}).catch(()=>{});
    } else if (google.script.url?.getLocation) {
        google.script.url.getLocation(location => {
            const params = location.parameter || {};
            requestedCategory = /^[SRE]\d{2}$/.test(params.category || "") ? params.category : null;
            if (params.view === "track") $("tracking-section").scrollIntoView({block:"start"});
            if (requestedCategory && config && !category) {
                const match = config.categories.find(item => item.id === requestedCategory);
                if (match) selectCategory(match);
            }
        });
    }
    connect();
})();
