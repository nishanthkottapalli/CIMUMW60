/** Three.js adapter. Tile boxes contain the full source volume, not just a
 * centroid. A frustum guard band reduces popping at the viewport edge.
 */
import {meshTileCatalogue,meshResidency} from "../spatial/mesh-tiles.mjs";
import {makeBatches} from "../geometry/batcher.mjs";

export function createMeshStream(T,world,features,terrain,materials,group,quality,options={}){
    const heights=terrain.active?world.sceneAssets.terrain.heights:[0];
    let minY=Infinity,maxY=-Infinity;
    for(const height of heights){minY=Math.min(minY,height);maxY=Math.max(maxY,height);}
    const tiles=meshTileCatalogue(features,world.projection.toWorld,{minY,maxY});
    const maxHeight=tiles.reduce((n,t)=>Math.max(n,t.bounds[4]),maxY);
    const frustum=new T.Frustum(),matrix=new T.Matrix4(),box=new T.Box3();
    const cache=meshResidency(tiles,{
        maxInactive:options.maxInactive??16,
        build(tile){
            const meshes=makeBatches(T,{...world,vectors:{features:tile.features}},key=>materials.get(key,true),()=>group,true,terrain);
            for(const mesh of meshes)mesh.userData.streamedContext=true;
            quality.register(meshes);
            return meshes;
        },
        show(meshes,visible){for(const mesh of meshes)mesh.visible=visible;},
        release(meshes){
            quality.unregister(meshes);
            const geometries=new Set();
            for(const mesh of meshes){
                mesh.removeFromParent();
                if(mesh.isInstancedMesh){
                    mesh.dispose();
                    for(const g of Object.values(mesh.userData.lodGeometries||{}))geometries.add(g);
                }
                if(mesh.geometry)geometries.add(mesh.geometry);
            }
            for(const g of geometries)g.dispose();
            // Materials and ward/satellite textures are shared by the scene.
        }
    });
    function update(camera,target,enabled,budget=4){
        camera.updateMatrixWorld(true);
        matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(matrix);
        const visible=tile=>{
            const [x0,y0,z0,x1,y1,z1]=tile.bounds;
            box.min.set(x0-120,y0-2,z0-120);box.max.set(x1+120,y1+2,z1+120);
            return enabled&&frustum.intersectsBox(box);
        };
        const distance=tile=>{
            const b=tile.bounds;return Math.hypot((b[0]+b[3])/2-target[0],(b[2]+b[5])/2-target[1]);
        };
        const result=cache.update(visible,distance,budget);
        if(result.changed)quality.invalidate();
        return result;
    }
    return {update,minY,maxHeight,get pending(){return cache.pending;},
        activeMeshes(){return cache.activeValues().flat();},dispose(){cache.dispose();}};
}
