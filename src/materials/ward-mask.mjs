/** Raster mask is visual only. Exact report membership stays CPU-side. */
import {parts} from "../geography.mjs";

export function makeWardMask(T,world,extent,resolution=512) {
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=resolution;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    const [minX,minZ,maxX,maxZ]=extent;
    ctx.fillStyle="#ffffff";
    for(const polygon of parts(world.ward.geometry)){
        ctx.beginPath();
        for(const ring of polygon){
            ring.forEach((p,i)=>{
                const [x,z]=world.projection.toWorld(p);
                const u=(x-minX)/(maxX-minX)*resolution,v=(z-minZ)/(maxZ-minZ)*resolution;
                if(i===0)ctx.moveTo(u,v);else ctx.lineTo(u,v);
            });
            ctx.closePath();
        }
        ctx.fill("evenodd");
    }
    const rgba=ctx.getImageData(0,0,resolution,resolution).data;
    const data=new Uint8Array(resolution*resolution);
    for(let i=0;i<data.length;i++)data[i]=rgba[i*4+3];
    const texture=new T.DataTexture(data,resolution,resolution,T.RedFormat);
    texture.minFilter=T.NearestFilter;texture.magFilter=T.NearestFilter;texture.generateMipmaps=false;
    texture.needsUpdate=true;return texture;
}
