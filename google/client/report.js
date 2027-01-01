/* Anonymous reporting UI; transport selected by the generated host page. */
(() => {
    const $ = id => document.getElementById(id);
    let config = null, category = null, pending = null, busy = false;
    let bitmap = null, crop = null, masks = [], first = null, tool = "mask";
    let preview = null, previewURL = null, editVersion = 0;
    let map = null, marker = null, boundaryLayer = null, street = null, wardFeature = null;
    let requestedCategory = null;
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
        $("send").disabled = busy || !config?.accepting;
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
            ? "Optional photograph of the condition. Crop and mask identifying details."
            : "Location and description only. Do not photograph people or confront anyone.";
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
                button.type = "button";button.textContent = item.name;button.dataset.category = item.id;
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

    function setLocation(lat,lon) {
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180) return;
        $("lat").value = lat.toFixed(6);$("lon").value = lon.toFixed(6);
        if (map) {
            marker?.remove();
            marker = L.circleMarker([lat,lon],{radius:9,color:"#fff",weight:3,fillColor:"#087d79",fillOpacity:1}).addTo(map);
        }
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
        if (map) return;
        try {
            map = L.map("map",{zoomSnap:0.5}).setView([19.141,72.825],15.5);
            map.attributionControl.addAttribution("Approximate electoral geography");
            map.on("click",event => {if (!busy && !pending) setLocation(event.latlng.lat,event.latlng.lng);});
            try {
                const boundary = await publicBoundary();
                wardFeature = boundary;
                boundaryLayer = L.geoJSON(boundary,{interactive:false,style:{color:"#087d79",weight:3,fillOpacity:.05}}).addTo(map);
                map.fitBounds(boundaryLayer.getBounds(),{padding:[15,15]});
                $("map-status").textContent = "Approximate October 2025 electoral outline.";
                if(evaluation) {
                    try {
                        const geo=await import("./src/public-geography.mjs");
                        const snapshot=await geo.loadPublishedSnapshot({offlineOnly:!navigator.onLine});
                        const world=geo.snapshotWorld(snapshot,{type:"FeatureCollection",features:[boundary]});
                        const features=world.vectors.features.filter(item=>["building","road","footpath","water","landuse"].includes(item.properties.layer));
                        L.geoJSON(features,{interactive:false,style:feature=>({color:feature.properties.layer==="road"?"#777":"#aaa",weight:feature.properties.layer==="road"?2:1,fillOpacity:.32})}).addTo(map).bringToBack();
                        boundaryLayer.bringToFront();
                        map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>');
                        $("map-status").textContent="Real OSM streets and buildings · approximate 2025 ward outline.";
                    }catch{}
                }
            } catch {
                $("map-status").textContent = "Outline unavailable. Use street tiles or enter coordinates. The server still validates ward membership.";
            }
        } catch {
            $("map-status").textContent = "Map unavailable. Enter the issue's coordinates manually.";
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
                "Supervised evaluation · download a report and share it privately with an authorised coordinator." : config.accepting ?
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
        $("photo-controls").hidden=true;marker?.remove();marker=null;timeNow();say("");sync();
    }
    async function send(event) {
        event.preventDefault();
        if(busy || !config?.accepting)return;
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
            say(evaluation?"Report package downloaded. Share it privately with the authorised evaluation coordinator. Nothing was submitted online.":"Report received. Keep the private tracking code.");
        }catch(error){say(error.message);}
        finally{busy=false;sync();}
    }
    $("report-form").onsubmit=send;
    $("clear-report").onclick=reset;
    $("retry-config").onclick=()=>{ if(evaluation&&!wardFeature){if(map){map.remove();map=null;marker=null;boundaryLayer=null;}initMap();}connect(); };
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
        navigator.geolocation.getCurrentPosition(position=>{setLocation(position.coords.latitude,position.coords.longitude);map?.setView([position.coords.latitude,position.coords.longitude],18);},()=>say("GPS unavailable. Select the map point manually."),{enableHighAccuracy:true,timeout:10000,maximumAge:0});
    };
    $("tiles").onclick=()=>{if(!map)return;if(street){street.remove();street=null;$("tiles").textContent="Show street tiles";}else{street=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}).addTo(map);$("tiles").textContent="Hide street tiles";}};
    $("fit").onclick=()=>boundaryLayer?map.fitBounds(boundaryLayer.getBounds()):map?.setView([19.141,72.825],15.5);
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
        const params = new URLSearchParams(location.search);
        requestedCategory = /^[SRE]\d{2}$/.test(params.get("category") || "") ? params.get("category") : null;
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
