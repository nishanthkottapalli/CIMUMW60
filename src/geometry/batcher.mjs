import {parts,lines,width} from "../geography.mjs";
import {roadGeometry} from "./roads.mjs";
import {buildingMeshes} from "./buildings.mjs";
import {surfaceGeometry} from "./terrain.mjs";
import {treeInstances} from "./vegetation.mjs";
import {roadSpec} from "./road-spec.mjs";
import {roadNetworkProfiles} from "./road-corridor.mjs";
import {depthStyle,roadMaterial} from "../scene/depth-policy.mjs";
import {coverMaterial} from "./surface-stack.mjs";
import {materialKey,splitMaterial} from "../materials/surface-classes.mjs";

/** Merge small geographic batches per layer/cell; retain per-face feature identity. */
export function makeBatches(T, world, materialFor, groupFor, context=false, terrain) {
    const chunks = new Map();
    const project = world.projection.toWorld;
    const roadProfiles=world.roadProfiles??roadNetworkProfiles(world.vectors.features,project);

    function add(geometry, layer, feature, material=layer) {
        if (!geometry) return;
        const raw = geometry.index ? geometry.toNonIndexed() : geometry;
        if (raw !== geometry) geometry.dispose();
        // A shared metre-space horizontal texture phase eliminates visible
        // seams between adjacent road segments and overlapping same-class fills.
        const style=splitMaterial(material);
        if(style.texture&&(!style.base.startsWith("building-")||style.base==="building-roof")){
            const p=raw.getAttribute("position"),uv=new Float32Array(p.count*2);
            for(let i=0;i<p.count;i++){uv[i*2]=p.getX(i);uv[i*2+1]=p.getZ(i);}
            raw.setAttribute("uv",new T.BufferAttribute(uv,2));
        }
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
        const road=["road","footpath"].includes(layer)?roadSpec(tags,layer):null;
        // Underground segments are not surface ribbons; the 2D view retains dashed routes.
        if(road?.underground)continue;
        const material=feature.properties.displayCover||(["landuse","water"].includes(layer)?coverMaterial(feature):layer);
        for (const [polygonIndex,polygon] of parts(geometry).entries()) {
            if(layer==="building"){
                const model=buildingMeshes(T,polygon,project,tags,terrain,feature.id,world.buildingExposure?.get(feature,polygonIndex));
                const rendered={...feature,properties:{...feature.properties,architecture:{roof:model.roof,roofFallback:model.roofFallback,wallSource:model.appearance.wallSource,roofSource:model.appearance.roofSource,heightSource:model.spec.heightSource,textures:model.appearance.textures}}};
                for(const item of model.items)add(item.geometry,layer,rendered,materialKey(item.material,item.texture));
            }else {
                const roadArea=road?.foot?"footpath-area":road?.surface.evidence==="mapped surface class"?"road-area":"road-area-estimated";
                const surface=road?materialKey(roadMaterial(roadArea,road.bridge),road.surface.kind):materialKey(material,material==="mangrove"?"mangrove-canopy":material==="vegetation"?"canopy":null);
                const style=depthStyle(surface);
                add(surfaceGeometry(T,polygon,project,terrain,style.order===30?.06:style.offset),layer,feature,surface);
            }
        }

        for (const line of lines(geometry)) {
            const roadWidth=road?.width??(layer==="barrier"?.35:layer==="tree"?2.2:layer==="water"?Math.max(1,Number(tags.width)||2):width(tags));
            const surface=road?materialKey(roadMaterial(road.material,road.bridge),road.surface.kind):material;
            const edge=roadMaterial("road-edge",road?.bridge);
            const profile=roadProfiles.get(feature);
            const style=depthStyle(surface);
            const y=style.order===30?(layer==="tree"?.18:.09):style.offset;
            if(road&&!road.foot&&!road.construction&&roadWidth>2){
                // All road casings in a tier lie below the carriageway fill,
                // rather than fighting with the adjoining street at a junction.
                // Preserve the specified carriageway width; the understated
                // cartographic casing is outside it, not subtracted from it.
                add(roadGeometry(T,line,project,profile?roadWidth:roadWidth+.24,depthStyle(edge).offset,terrain,{roundCaps:true,profile,casing:profile?.12:0}),layer,feature,edge);
                add(roadGeometry(T,line,project,roadWidth,y,terrain,{roundCaps:true,profile}),layer,feature,surface);
            }else add(roadGeometry(T,line,project,roadWidth,y,terrain,{roundCaps:!!road}),layer,feature,surface);
        }

        if (geometry.type === "Point") {
            const [x,z]=project(geometry.coordinates);
            // Tagged OSM junctions and footprint nodes are not buildings/roads.
            if(["road","footpath","building"].includes(layer))continue;
            if(layer==="tree")continue; // added by the shared instanced tree catalogue
            else if(layer!=="poi"&&tags.kind!=="road_label"){
                const mesh=new T.SphereGeometry(layer==="poi"?1.2:.8,8,6);
                mesh.translate(x,terrain.sample(x,z)+1.2,z);add(mesh,layer,feature,material);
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
        const uv = new Float32Array(vertexCount * 2);
        const colors = new Float32Array(vertexCount * 3).fill(1);
        const faces = [];
        let cursor = 0;
        for (const entry of entries) {
            const geometry = entry.geometry;
            if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
            const position = geometry.getAttribute("position");
            positions.set(position.array, cursor * 3);
            normals.set(geometry.getAttribute("normal").array, cursor * 3);
            const sourceColor=geometry.getAttribute("color");
            if(sourceColor)colors.set(sourceColor.array,cursor*3);
            const sourceUV=geometry.getAttribute("uv");
            if(sourceUV)uv.set(sourceUV.array,cursor*2);
            else for(let i=0;i<position.count;i++){uv[(cursor+i)*2]=position.getX(i);uv[(cursor+i)*2+1]=position.getZ(i);}
            cursor += position.count;
            if(!context)faces.push({ end: cursor / 3, feature: entry.feature });
            geometry.dispose();
        }
        const merged = new T.BufferGeometry();
        merged.setAttribute("position", new T.BufferAttribute(positions, 3));
        merged.setAttribute("normal", new T.BufferAttribute(normals, 3));
        merged.setAttribute("uv", new T.BufferAttribute(uv, 2));
        merged.setAttribute("color",new T.BufferAttribute(colors,3));
        merged.computeBoundingSphere();
        const mesh = new T.Mesh(merged, materialFor(material));
        mesh.userData.faces = faces;
        mesh.userData.layer = layer;
        mesh.userData.materialClass=material;
        mesh.renderOrder=depthStyle(material).order;
        groupFor(layer).add(mesh);
        meshes.push(mesh);
    }
    meshes.push(...treeInstances(T,world.vectors.features,project,terrain,materialFor,groupFor,context));
    return meshes;
}

