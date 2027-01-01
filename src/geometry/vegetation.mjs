/** Instanced botanical proxies at mapped tree locations only.
 * Shape families are evidence-driven but illustrative, not species scans.
 */
import {treeDimensions} from "../map-style.mjs";
export function treeFamily(tags={}){
    const taxonomy=[tags.genus,tags.species,tags["species:en"]].filter(Boolean).join(" ").toLowerCase();
    if(/\b(cocos|phoenix|areca|borassus|roystonea|washingtonia|palmyra|coconut|palm|arecaceae)\b/.test(taxonomy))return "palm";
    if(tags.leaf_type==="needleleaved")return "conifer";
    return "broadleaf";
}
function palmFronds(T,count=7){
    const p=[],indices=[];
    // Representative shared crown, not an observation of actual leaf count.
    for(let i=0;i<count;i++){
        const a=i*Math.PI*2/count,dx=Math.cos(a),dz=Math.sin(a),px=-dz,pz=dx;
        const o=p.length/3;
        p.push(0,0,0,dx*.3+px*.085,.13,dz*.3+pz*.085,dx*.3-px*.085,.13,dz*.3-pz*.085,dx*.5,-.13,dz*.5);
        indices.push(o,o+1,o+2,o+1,o+3,o+2);
    }
    const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(p,3));
    g.setAttribute("uv",new T.Float32BufferAttribute(new Float32Array(p.length/3*2),2));
    g.setIndex(indices);g.computeVertexNormals();return g;
}
export function treeParts(tags={}){
    const d=treeDimensions(tags),family=treeFamily(tags),h=d.height,c=d.crown;
    const trunk=family==="palm"?h*.83:family==="conifer"?h*.35:h*.42;
    const radius=Math.max(.10,Math.min(.5,c*.04));
    const parts=[{mesh:"trunk",material:"tree-trunk",position:[0,trunk/2,0],scale:[radius,trunk,radius]}];
    if(family==="palm"){
        parts.push({mesh:"palm",material:"tree-palm",position:[0,h*.89,0],scale:[c,h*.40,c]});
    }else if(family==="conifer"){
        parts.push({mesh:"cone",material:"tree-conifer",position:[0,h*.61,0],scale:[c*.5,h*.78,c*.5]});
    }else{
        parts.push({mesh:"sphere",material:"tree",position:[0,h*.66,0],scale:[c*.5,h*.31,c*.47]});
        parts.push({mesh:"sphere",material:"tree",position:[-c*.19,h*.63,c*.06],scale:[c*.30,h*.21,c*.29]});
        parts.push({mesh:"sphere",material:"tree",position:[c*.17,h*.65,-c*.10],scale:[c*.30,h*.23,c*.30]});
    }
    return {family,dimensions:d,parts};
}
export function treeInstances(T,features,project,terrain,materialFor,groupFor,context=false){
    const cells=new Map(),geometries=new Map(),cellSize=context?500:180;
    function geometry(name,detail="detailed"){
        const key=name+":"+detail,coarse=detail==="coarse";
        if(!geometries.has(key)){
            const g=name==="trunk"?new T.CylinderGeometry(.78,1,1,coarse?4:6):name==="cone"?new T.ConeGeometry(1,1,coarse?5:10):
                name==="palm"?palmFronds(T,coarse?4:7):new T.IcosahedronGeometry(1,coarse?0:1);
            geometries.set(key,g);
        }
        return geometries.get(key);
    }
    for(const feature of features){
        if(feature.properties.layer!=="tree"||feature.geometry.type!=="Point")continue;
        const [x,z]=project(feature.geometry.coordinates),y=terrain.sample(x,z);
        const model=treeParts(feature.properties.tags||{});
        const renderFeature={...feature,properties:{...feature.properties,treeModel:model.family}};
        for(const part of model.parts){
            const key=[Math.floor(x/cellSize),Math.floor(z/cellSize),part.mesh,part.material].join(":");
            if(!cells.has(key))cells.set(key,{mesh:part.mesh,material:part.material,rows:[]});
            cells.get(key).rows.push({feature:renderFeature,position:[x+part.position[0],y+part.position[1],z+part.position[2]],scale:part.scale});
        }
    }
    const result=[],transform=new T.Object3D();
    for(const cell of cells.values()){
        const mesh=new T.InstancedMesh(geometry(cell.mesh),materialFor(cell.material),cell.rows.length);
        const instances=[];
        for(const [i,row] of cell.rows.entries()){
            transform.position.fromArray(row.position);transform.scale.fromArray(row.scale);transform.updateMatrix();
            mesh.setMatrixAt(i,transform.matrix);instances.push(context?null:row.feature);
        }
        mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();
        mesh.userData.layer="tree";mesh.userData.instances=instances;
        mesh.userData.lodGeometries={detailed:mesh.geometry,coarse:geometry(cell.mesh,"coarse")};
        groupFor("tree").add(mesh);result.push(mesh);
    }
    return result;
}
