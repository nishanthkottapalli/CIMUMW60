/** Shared continuous grid; neighbouring tiles sample identical edge coordinates. */
import {shapeFor} from "./shapes.mjs";

export function groundTiles(T,terrain) {
    const [minX,minZ,maxX,maxZ]=terrain.extent;
    const nx=terrain.active?Math.min(256,Math.max(1,Math.ceil((maxX-minX)/terrain.spacing))):1;
    const nz=terrain.active?Math.min(256,Math.max(1,Math.ceil((maxZ-minZ)/terrain.spacing))):1;
    const result=[];
    for(let rz=0;rz<nz;rz+=32)for(let cx=0;cx<nx;cx+=32){
        const cols=Math.min(32,nx-cx),rows=Math.min(32,nz-rz);
        const position=[],uv=[],indices=[];
        for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
            const u=(cx+i)/nx,v=(rz+j)/nz;
            const x=minX+(maxX-minX)*u,z=minZ+(maxZ-minZ)*v;
            position.push(x,terrain.sample(x,z)-.08,z);uv.push(u,v);
        }
        for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
            const a=j*(cols+1)+i,b=a+cols+1;
            indices.push(a,b,a+1,a+1,b,b+1);
        }
        const g=new T.BufferGeometry();
        g.setAttribute("position",new T.Float32BufferAttribute(position,3));
        g.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
        g.setIndex(indices);g.computeVertexNormals();result.push(g);
    }
    return result;
}

/** Subdivide surface triangles before sampling a non-flat height field.
 * The bounded recursion keeps large land-cover polygons affordable.
 */
export function surfaceGeometry(T,polygon,project,terrain,offset){
    const original=new T.ShapeGeometry(shapeFor(T,polygon,project));
    original.rotateX(-Math.PI/2);
    if(!terrain.active){original.translate(0,offset,0);return original;}
    const source=original.index?original.toNonIndexed():original;
    const p=source.attributes.position;
    const out=[],uv=[];
    const edge=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const point=i=>[p.getX(i),p.getZ(i)];
    function triangle(a,b,c,depth){
        const ab=edge(a,b),bc=edge(b,c),ca=edge(c,a);
        if(depth<7&&Math.max(ab,bc,ca)>terrain.spacing*2){
            if(ab>=bc&&ab>=ca){const m=mid(a,b);triangle(a,m,c,depth+1);triangle(m,b,c,depth+1);}
            else if(bc>=ca){const m=mid(b,c);triangle(a,b,m,depth+1);triangle(a,m,c,depth+1);}
            else {const m=mid(c,a);triangle(a,b,m,depth+1);triangle(m,b,c,depth+1);}
        }else for(const [x,z] of [a,b,c]){out.push(x,terrain.sample(x,z)+offset,z);uv.push(x,z);}
    }
    for(let i=0;i<p.count;i+=3)triangle(point(i),point(i+1),point(i+2),0);
    if(source!==original)source.dispose();original.dispose();
    const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(out,3));
    g.setAttribute("uv",new T.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
}
