/** Source-anchored cartographic cross sections for Lokhandwala Market Road.
 * No source geometry, access, measured width or reporting jurisdiction is changed.
 * The two one-way OSM carriageways and their separate outer footways support
 * estimating the paved envelope. The central divider is documented, but its
 * width and exact openings are not surveyed; retain a narrow illustrative gap.
 */
import {lines} from "../geography.mjs";
import {roadSpec} from "./road-spec.mjs";

export const MARKET_CORRIDOR=Object.freeze({
    directions:[["way/74866626"],["way/1144606142","way/1518009779"]],
    sidewalks:["way/1340592813","way/1340592806"],
    dividerWidth:.75, // representative, not measured
    spacing:2,
});
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const norm=a=>Math.hypot(...a);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const namedMarket=t=>/^(purshottam tondan marg|p tandon marg)$/i.test(String(t.name||"").trim());
const eligible=f=>{
    const t=f.properties.tags||{},spec=roadSpec(t,f.properties.layer);
    return f.properties.layer==="road"&&namedMarket(t)&&t.highway==="secondary"&&t.surface==="concrete"&&
        String(t.lanes)==="1"&&["yes","1","-1","true"].includes(String(t.oneway))&&
        !spec.underground&&!spec.bridge&&!spec.construction&&spec.widthSource!=="Mapped width";
};
function segments(rows,project){
    return rows.flatMap(f=>lines(f.geometry).flatMap(line=>{
        const points=line.map(project),out=[];
        for(let i=1;i<points.length;i++){
            const a=points[i-1],d=sub(points[i],a),length=norm(d);
            if(length>.01)out.push({a,d,length,direction:f.properties.tags?.oneway==="-1"?-1:1});
        }
        return out;
    }));
}
// Intersect a perpendicular cross-section, rejecting near-perpendicular side streets
// and far-away segments. A signed result identifies the correct side of the road.
function hit(p,n,tangent,segments,min,max,oppositeDirection=0){
    let best=null;
    for(const s of segments){
        const alignment=dot(tangent,s.d)/s.length;
        if(Math.abs(alignment)<.70||oppositeDirection&&alignment*s.direction*oppositeDirection>-.70)continue;
        const det=cross(n,s.d);
        if(Math.abs(det)<1e-8)continue;
        const q=sub(s.a,p),distance=cross(q,s.d)/det,u=cross(q,n)/det;
        if(u<-.000001||u>1.000001||Math.abs(distance)<min||Math.abs(distance)>max)continue;
        if(best===null||Math.abs(distance)<Math.abs(best))best=distance;
    }
    return best;
}
/** A bounded, explicit presentation profile. Missing or changed evidence fails
 * back to ordinary rendering, and mapped carriageway widths always win.
 */
export function marketRoadProfiles(features,project){
    const directions=MARKET_CORRIDOR.directions.map(ids=>features.filter(f=>ids.includes(f.id)&&eligible(f)&&lines(f.geometry).length));
    if(directions.some(rows=>!rows.length))return new Map();
    const sidewalks=MARKET_CORRIDOR.sidewalks.map(id=>features.filter(f=>f.id===id&&f.properties.layer==="footpath"&&lines(f.geometry).length));
    if(sidewalks.some(rows=>!rows.length))return new Map();
    const axes=directions.map(rows=>segments(rows,project)),edges=sidewalks.map(rows=>segments(rows,project));
    const profiles=new Map();
    for(let side=0;side<2;side++)for(const f of directions[side]){
        const direction=f.properties.tags.oneway==="-1"?-1:1;
        profiles.set(f,{spacing:MARKET_CORRIDOR.spacing,section(p,n,tangent){
            const other=hit(p,n,tangent,axes[1-side],3.5,12,direction);
            if(other===null)return null;
            const inner=clamp(Math.abs(other)/2-MARKET_CORRIDOR.dividerWidth/2,1.25,5.5);
            const sidewalk=hit(p,n,tangent,edges[side],2,9);
            // Outer sidewalk centreline is not the kerb; subtract half its
            // representative width and never widen through the opposite side.
            const outer=sidewalk!==null&&Math.sign(sidewalk)!==Math.sign(other)?clamp(Math.abs(sidewalk)-.9,1.5,5.5):inner;
            return other>0?[inner,outer]:[outer,inner];
        }});
    }
    return profiles;
}
