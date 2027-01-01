/** Metre-space centreline ribbon with terrain-conforming vertices and UVs. */
export function densify(points, spacing) {
    if (!points.length || !Number.isFinite(spacing) || spacing<=0) return points;
    const result=[points[0]];
    for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i];
        const count=Math.min(1024,Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/spacing)));
        for(let j=1;j<=count;j++)result.push([a[0]+(b[0]-a[0])*j/count,a[1]+(b[1]-a[1])*j/count]);
    }
    return result;
}
export function roadGeometry(T,line,project,roadWidth,y=.09,terrain={sample:()=>0,spacing:Infinity}){
    const points=densify(line.map(project).filter((p,i,a)=>i===0||Math.hypot(p[0]-a[i-1][0],p[1]-a[i-1][1])>.001),terrain.spacing);
    if(points.length<2)return null;
    const normals=[];
    for(let i=1;i<points.length;i++){
        const dx=points[i][0]-points[i-1][0],dz=points[i][1]-points[i-1][1],d=Math.hypot(dx,dz);
        normals.push([-dz/d,dx/d]);
    }
    const vertices=[],uv=[],indices=[],half=roadWidth/2;let travelled=0;
    for(let i=0;i<points.length;i++){
        const a=normals[Math.max(0,i-1)],b=normals[Math.min(i,normals.length-1)];
        const sum=[a[0]+b[0],a[1]+b[1]],n=Math.hypot(...sum);
        const m=n>.001?[sum[0]/n,sum[1]/n]:b;
        const scale=half/Math.max(.5,Math.abs(m[0]*b[0]+m[1]*b[1]));
        if(i)travelled+=Math.hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]);
        for(const sign of [1,-1]){
            const x=points[i][0]+m[0]*scale*sign,z=points[i][1]+m[1]*scale*sign;
            vertices.push(x,terrain.sample(x,z)+y,z);
            uv.push(sign===1?0:roadWidth,travelled);
        }
        if(i){const k=2*(i-1);indices.push(k,k+1,k+2,k+2,k+1,k+3);}
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
    geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}

