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
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const EPSILON=.001;
/** Rounded road ends make touching centreline features continuous at junctions.
 * Caps are cartographic buffers of the specified width, not surveyed pavement.
 * Other line layers retain flat ends. All horizontal UVs share a metre phase.
 */
export function roadGeometry(T,line,project,roadWidth,y=.09,terrain={sample:()=>0,spacing:Infinity},options={}){
    if(!Number.isFinite(roadWidth)||roadWidth<=0)return null;
    const projected=line.map(project);
    if(projected.some(p=>!p||!Number.isFinite(p[0])||!Number.isFinite(p[1])))return null;
    const distinct=[];
    for(const p of projected)if(!distinct.length||distance(p,distinct.at(-1))>EPSILON)distinct.push(p);
    const closed=distinct.length>=4&&distance(distinct[0],distinct.at(-1))<=EPSILON;
    if(closed)distinct[distinct.length-1]=distinct[0];
    const points=densify(distinct,terrain.spacing);
    if(points.length<2)return null;
    const normals=[];
    for(let i=1;i<points.length;i++){
        const dx=points[i][0]-points[i-1][0],dz=points[i][1]-points[i-1][1],d=Math.hypot(dx,dz);
        normals.push([-dz/d,dx/d]);
    }
    const vertices=[],uv=[],indices=[],half=roadWidth/2;
    const vertex=(x,z)=>{
        const index=vertices.length/3;
        vertices.push(x,terrain.sample(x,z)+y,z);uv.push(x,z);return index;
    };
    for(let i=0;i<points.length;i++){
        const a=normals[i===0&&closed?normals.length-1:Math.max(0,i-1)];
        const b=normals[i===points.length-1&&closed?0:Math.min(i,normals.length-1)];
        const sum=[a[0]+b[0],a[1]+b[1]],n=Math.hypot(...sum);
        const m=n>.001?[sum[0]/n,sum[1]/n]:b;
        const scale=half/Math.max(.5,Math.abs(m[0]*b[0]+m[1]*b[1]));
        for(const sign of [1,-1])vertex(points[i][0]+m[0]*scale*sign,points[i][1]+m[1]*scale*sign);
        // Upward winding in the X/Z plane: correct physical lighting.
        if(i){const k=2*(i-1);indices.push(k,k+2,k+1,k+2,k+3,k+1);}
    }
    if(options.roundCaps&&!closed){
        const cap=(p,normal,start,first,last)=>{
            const centre=vertex(p[0],p[1]),angle=Math.atan2(normal[1],normal[0])+(start?0:Math.PI);
            // Reuse the edge vertices exactly, including their terrain sample.
            const steps=12;
            let previous=first;
            for(let i=1;i<=steps;i++){
                const theta=angle+Math.PI*i/steps;
                const next=i===steps?last:vertex(p[0]+Math.cos(theta)*half,p[1]+Math.sin(theta)*half);
                indices.push(centre,next,previous);previous=next;
            }
        };
        cap(points[0],normals[0],true,0,1);
        const last=2*(points.length-1);
        cap(points.at(-1),normals.at(-1),false,last+1,last);
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
    geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}
