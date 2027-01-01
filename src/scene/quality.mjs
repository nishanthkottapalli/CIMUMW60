/** Screen-space LOD and optional bounded daylight shadow maps.
 * Orthographic cameras use metres per pixel, not distance to camera.
 */
export const QUALITY_PROFILES=Object.freeze({
    economy:{pixelRatio:1,facades:false,shadows:false,contact:false},
    balanced:{pixelRatio:1.5,facades:true,shadows:false,contact:true},
    enhanced:{pixelRatio:1.5,facades:true,shadows:true,contact:true}
});
export function detailLevel(previous,metresPerPixel,profile){
    if(profile==="economy")return "coarse";
    // Hysteresis avoids repeatedly exchanging geometry at a zoom threshold.
    return previous==="coarse"?(metresPerPixel<.95?"detailed":"coarse"):
        (metresPerPixel>1.35?"coarse":"detailed");
}
export function createSceneQuality(T,renderer,sun,features,ground,materials,initial="balanced"){
    let profile=Object.hasOwn(QUALITY_PROFILES,initial)?initial:"balanced";
    let detail="detailed",shadowEnabled=false,lastShadowKey="",lastPixelRatio=null;
    const treeMeshes=new Set();
    function register(meshes){
        for(const mesh of meshes){
            if(mesh.userData.layer==="building"||mesh.isInstancedMesh)mesh.castShadow=true;
            mesh.receiveShadow=true;
            if(mesh.isInstancedMesh&&mesh.userData.lodGeometries){
                treeMeshes.add(mesh);mesh.geometry=mesh.userData.lodGeometries[detail];
                mesh.computeBoundingBox();mesh.computeBoundingSphere();
            }
        }
        lastShadowKey="";
    }
    function unregister(meshes){for(const mesh of meshes)treeMeshes.delete(mesh);lastShadowKey="";}
    register([...features,...ground]);
    renderer.shadowMap.type=T.PCFShadowMap;
    renderer.shadowMap.autoUpdate=false;
    // Cap shadow texture dimensions for tablet/mobile GPUs.
    const shadowSize=Math.min(1024,renderer.capabilities.maxTextureSize);
    sun.shadow.mapSize.set(shadowSize,shadowSize);
    sun.shadow.bias=-.00012;sun.shadow.normalBias=.15;sun.shadow.radius=2;
    function update({metresPerPixel,span,aspect,target,targetY,heightRange,contextVisible}){
        const settings=QUALITY_PROFILES[profile];
        const pixelRatio=Math.min(globalThis.devicePixelRatio||1,settings.pixelRatio);
        const resized=pixelRatio!==lastPixelRatio;
        if(resized){renderer.setPixelRatio(pixelRatio);lastPixelRatio=pixelRatio;}
        const next=detailLevel(detail,metresPerPixel,profile);
        if(next!==detail){
            detail=next;
            for(const mesh of treeMeshes){
                mesh.geometry=mesh.userData.lodGeometries[detail];
                mesh.computeBoundingBox();mesh.computeBoundingSphere();
            }
        }
        // In the wide ward view shadow texels would be metres across. Avoid
        // pretending that a low-resolution shadow map can represent details.
        // If context is hidden, disable shadows rather than cast shadows from
        // discarded exterior fragments whose depth material has no ward mask.
        const enabled=settings.shadows&&contextVisible&&metresPerPixel<=1.5&&span*Math.max(1,aspect)<=1800;
        if(enabled!==shadowEnabled){shadowEnabled=enabled;renderer.shadowMap.enabled=enabled;sun.castShadow=enabled;lastShadowKey="";}
        if(enabled){
            const half=Math.min(1024,Math.max(128,2**Math.ceil(Math.log2(span*Math.max(1,aspect)*.7))));
            const texel=2*half/shadowSize;
            const x=Math.round(target[0]/texel)*texel,z=Math.round(target[1]/texel)*texel;
            const y=Math.round(targetY/texel)*texel;
            const lightDistance=Math.max(1800,heightRange.maxY-heightRange.minY+1200);
            const direction=new T.Vector3(-600,1000,450).normalize();
            sun.target.position.set(x,y,z);sun.position.copy(sun.target.position).addScaledVector(direction,lightDistance);
            const camera=sun.shadow.camera;
            camera.left=-half;camera.right=half;camera.top=half;camera.bottom=-half;
            camera.near=.1;camera.far=lightDistance*2.5;camera.updateProjectionMatrix();
            const key=[x,y,z,half,detail].join(":");
            if(key!==lastShadowKey){renderer.shadowMap.needsUpdate=true;lastShadowKey=key;}
        }
        materials.setDetail({textures:profile!=="economy",facades:settings.facades&&detail==="detailed",contact:settings.contact});
        return {profile,detail,shadows:enabled,pixelRatio,resized};
    }
    return {update,register,unregister,setProfile(name){if(Object.hasOwn(QUALITY_PROFILES,name)){profile=name;lastShadowKey="";}},
        invalidate(){lastShadowKey="";},
        dispose(){sun.shadow.map?.dispose();sun.shadow.mapPass?.dispose();}};
}
