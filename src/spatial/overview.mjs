/** North-up, read-only geographic overview. No remote basemap or GPS requests. */
import {parts,lines,points} from "../geography.mjs";
const NS="http://www.w3.org/2000/svg";
function svgNode(tag,attrs){
    const n=document.createElementNS(NS,tag);for(const [key,value] of Object.entries(attrs))n.setAttribute(key,String(value));return n;
}
export function createOverview(element,world){
    const width=240,height=150,pad=12,project=world.projection.toWorld;
    const ps=points(world.ward.geometry).map(project);
    const xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    const scale=Math.min((width-pad*2)/Math.max(1,right-left),(height-pad*2)/Math.max(1,bottom-top))*.86;
    const centre=[(left+right)/2,(top+bottom)/2];
    const xy=p=>{const [x,y]=project(p);return [width/2+(x-centre[0])*scale,height/2+(y-centre[1])*scale];};
    const path=(ring,close=false)=>ring.map((p,i)=>{const [x,y]=xy(p);return (i?"L":"M")+x.toFixed(2)+" "+y.toFixed(2);}).join(" ")+(close?" Z":"");
    const geometryPath=g=>parts(g).flatMap(poly=>poly.map(r=>path(r,true))).join(" ");
    element.setAttribute("viewBox","0 0 "+width+" "+height);
    element.replaceChildren(svgNode("rect",{width,height,rx:8,fill:"#edf0ec"}));
    // Use genuine ward geometry, not a second heavyweight scene.
    const roads=[...world.vectors.features,...(world.contextFeatures||[])].filter(f=>f.properties.layer==="road"&&
        /^(primary|secondary|tertiary|trunk|motorway)(?:_link)?$/.test(f.properties.tags?.highway||""));
    const roadPath=roads.flatMap(f=>lines(f.geometry).map(line=>path(line))).join(" ");
    element.append(svgNode("path",{d:geometryPath(world.ward.geometry),fill:"#cfe1d5","fill-rule":"evenodd",stroke:"#4e7d71","stroke-width":1.1}),
        svgNode("path",{d:roadPath,fill:"none",stroke:"#a0aaa4","stroke-width":.75,"stroke-linejoin":"round"}));
    const view=svgNode("path",{d:"",fill:"#408ccd","fill-opacity":.18,stroke:"#236ba4","stroke-width":1.5,"stroke-dasharray":"4 2","fill-rule":"evenodd"});
    const north=svgNode("text",{x:width-12,y:15,"text-anchor":"end","font-size":10,fill:"#243d39"});
    north.textContent="N ↑";element.append(view,north);
    return {update(footprint){view.setAttribute("d",footprint?geometryPath(footprint):"");}};
}
