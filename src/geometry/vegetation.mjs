/** One instanced bark mesh and one foliage mesh per mapped tree.
 * All model geometry is original and illustrative. No synthetic tree points.
 */
import {treeDimensions} from "../map-style.mjs";
import {treeFamily,treeClassification} from "./tree-taxonomy.mjs";
import {makeBotanicalGeometry} from "./botanical-mesh.mjs";
export {treeFamily} from "./tree-taxonomy.mjs";

export function treeParts(tags={}){
    const dimensions=treeDimensions(tags);
    return {family:treeFamily(tags),classification:treeClassification(tags),dimensions,
        parts:[{mesh:"bark",material:"tree-bark"},{mesh:"foliage",material:"tree-foliage"}]};
}
function stableHash(value){
    let hash=2166136261;
    for(const c of String(value)){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619);}
    return hash>>>0;
}
export function treeInstances(T,features,project,terrain,materialFor,groupFor,context=false){
    const cells=new Map(),models=new Map(),cellSize=context?500:180;
    function geometry(family,variant,mesh,detail){
        const key=family+":"+variant+":"+detail;
        if(!models.has(key))models.set(key,makeBotanicalGeometry(T,family,detail,variant));
        return models.get(key)[mesh];
    }
    for(const feature of features){
        if(feature.properties.layer!=="tree"||feature.geometry.type!=="Point")continue;
        const [x,z]=project(feature.geometry.coordinates),y=terrain.sample(x,z),model=treeParts(feature.properties.tags||{});
        const hash=stableHash(feature.id),variant=hash%2,angle=(hash%360)*Math.PI/180;
        const rendered={...feature,properties:{...feature.properties,treeModel:model.family,treeClassification:model.classification}};
        for(const part of model.parts){
            const key=[Math.floor(x/cellSize),Math.floor(z/cellSize),model.family,variant,part.mesh].join(":");
            if(!cells.has(key))cells.set(key,{family:model.family,variant,mesh:part.mesh,material:part.material,rows:[]});
            cells.get(key).rows.push({feature:rendered,position:[x,y,z],angle,
                scale:[model.dimensions.crown,model.dimensions.height,model.dimensions.crown]});
        }
    }
    const result=[],transform=new T.Object3D();
    for(const cell of cells.values()){
        const detailed=geometry(cell.family,cell.variant,cell.mesh,"detailed"),coarse=geometry(cell.family,cell.variant,cell.mesh,"coarse");
        const mesh=new T.InstancedMesh(detailed,materialFor(cell.material),cell.rows.length);
        const instances=[];
        for(const [i,row] of cell.rows.entries()){
            transform.position.fromArray(row.position);transform.scale.fromArray(row.scale);transform.rotation.set(0,row.angle,0);
            transform.updateMatrix();mesh.setMatrixAt(i,transform.matrix);instances.push(context?null:row.feature);
        }
        mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();
        mesh.userData.layer="tree";mesh.userData.instances=instances;mesh.userData.botanicalFamily=cell.family;
        mesh.userData.lodGeometries={detailed,coarse};
        groupFor("tree").add(mesh);result.push(mesh);
    }
    return result;
}
