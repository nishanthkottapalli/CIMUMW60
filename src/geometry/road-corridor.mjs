/** Source-anchored cartographic cross sections for Lokhandwala Market Road.
 * No source geometry, access, measured width or reporting jurisdiction is changed.
 * The two one-way OSM carriageways and their separate outer footways support
 * estimating the paved envelope. The central divider is documented, but its
 * width and exact openings are not surveyed; retain a narrow illustrative gap.
 */
import {lines} from "../geography.mjs";
import {roadSpec} from "./road-spec.mjs";
import {densify} from "./roads.mjs";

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

/** General presentation policy for every road. RC7 is retained as a
 * source-specific qualification fixture, not a whitelist for this algorithm.
 * Opposing named/ref-matched one-way roads need sustained, same-grade
 * parallel evidence; independent nearby streets never imply a divider.
 * An ordinary road needs a sidewalk on BOTH sides before its envelope is
 * inferred from them. Unknown/ambiguous widths stay representative.
 */
export const ROAD_CORRIDOR_POLICY="cimumw60.road-corridor.v2";
const CELL=32,MAX_SEARCH=22,MAX_SEGMENTS=180000;
const aliases=t=>new Set(["name","name:en","alt_name","loc_name","official_name","ref"].flatMap(k=>String(t[k]||"").split(";").map(v=>v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()).filter(Boolean).map(v=>(k==="ref"?"ref:":"name:")+v)));
const shared=(a,b)=>[...a].some(v=>b.has(v));
const tags=f=>f.properties.tags||{};
const roadRow=f=>["road","footpath"].includes(f.properties.layer);
const dir=t=>t.oneway==="-1"?-1:1;
const grade=t=>String(t.layer??"0")+":"+(t.bridge&&t.bridge!=="no"?"bridge":t.tunnel&&t.tunnel!=="no"?"tunnel":"ground");
const eligibleRoad=(f,s)=>f.properties.layer==="road"&&!s.foot&&!s.underground&&!s.bridge&&!s.construction&&s.vehicle!=="non-vehicle";
const ordinary=s=>!s.kind.endsWith("_link")&&s.kind!=="service"&&s.kind!=="track"&&s.kind!=="raceway"&&s.kind!=="busway"&&s.kind!=="bus_guideway";
function segmentGrid(features,project){
    const cells=new Map(),rows=new Map();let count=0,overflow=false;
    for(const f of features){
        if(!roadRow(f))continue;
        const t=tags(f),spec=roadSpec(t,f.properties.layer);
        const row={f,t,spec,aliases:aliases(t),grade:grade(t),direction:dir(t),sidewalk:f.properties.layer==="footpath"&&
            (t.footway==="sidewalk"||t.path==="sidewalk"||t.sidewalk==="yes")&&t.footway!=="crossing"};
        rows.set(f,row);
        for(const line of lines(f.geometry)){
            const points=densify(line.map(project),24);
            for(let i=1;i<points.length;i++){
                const a=points[i-1],d=sub(points[i],a),length=norm(d);
                if(!Number.isFinite(length)||length<.01)continue;
                if(++count>MAX_SEGMENTS){overflow=true;break;}
                const s={...row,a,d,length};
                const b=points[i];
                for(let x=Math.floor(Math.min(a[0],b[0])/CELL);x<=Math.floor(Math.max(a[0],b[0])/CELL);x++)
                    for(let z=Math.floor(Math.min(a[1],b[1])/CELL);z<=Math.floor(Math.max(a[1],b[1])/CELL);z++){
                        const key=x+":"+z;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(s);
                    }
            }
            if(overflow)break;
        }
        if(overflow)break;
    }
    return {rows,overflow,near(p,r=MAX_SEARCH){
        const out=new Set();
        for(let x=Math.floor((p[0]-r)/CELL);x<=Math.floor((p[0]+r)/CELL);x++)
            for(let z=Math.floor((p[1]-r)/CELL);z<=Math.floor((p[1]+r)/CELL);z++)
                for(const s of cells.get(x+":"+z)||[])out.add(s);
        return [...out];
    }};
}
function crossHits(p,n,tangent,segments,min,max,filter){
    const out=[];
    for(const s of segments){
        if(!filter(s))continue;
        const alignment=dot(tangent,s.d)/s.length,det=cross(n,s.d);
        if(Math.abs(alignment)<.86||Math.abs(det)<1e-8)continue;
        const q=sub(s.a,p),distance=cross(q,s.d)/det,u=cross(q,n)/det;
        if(u<-.000001||u>1.000001||Math.abs(distance)<min||Math.abs(distance)>max)continue;
        out.push({s,distance,alignment});
    }
    return out.sort((a,b)=>Math.abs(a.distance)-Math.abs(b.distance)||String(a.s.f.id).localeCompare(String(b.s.f.id)));
}
export function roadNetworkProfiles(features,project){
    const market=marketRoadProfiles(features,project),profiles=new Map(market);
    for(const p of market.values())p.method="market-reviewed-reference";
    const grid=segmentGrid(features,project);
    if(grid.overflow)return profiles;
    for(const row of grid.rows.values()){
        const {f,t,spec}=row;
        if(profiles.has(f)||!eligibleRoad(f,spec)||spec.widthSource==="Mapped width"||t.junction==="roundabout"||t.junction==="circular")continue;
        const same=s=>s.f!==f&&s.grade===row.grade&&eligibleRoad(s.f,s.spec);
        const section=(p,n,tangent)=>{
            const near=grid.near(p);
            const neighbours=crossHits(p,n,tangent,near,1,MAX_SEARCH,same);
            // Pair only same-class, same-name/ref, opposite directions, at
            // equal lane count where both are known. Never use link/driveway geometry.
            const pairs=spec.oneWay&&ordinary(spec)&&row.aliases.size?neighbours.filter(h=>{
                const s=h.s;
                return s.spec.oneWay&&ordinary(s.spec)&&s.spec.kind===spec.kind&&
                    s.spec.widthSource!=="Mapped width"&&s.t.junction!=="roundabout"&&
                    shared(row.aliases,s.aliases)&&h.alignment*s.direction*row.direction<-.86&&
                    (!t.lanes||!s.t.lanes||String(t.lanes)===String(s.t.lanes))&&
                    Math.abs(h.distance)>=Math.max(3.5,spec.width*.65)&&Math.abs(h.distance)<=Math.min(18,spec.width+8);
            }):[];
            let pair=pairs[0];
            if(pair){
                // Require persistent alignment on the same side, not just a
                // fleeting intersection. Adjacent source way splits are allowed.
                const persistent=[-4,4].some(k=>{
                    const q=[p[0]+tangent[0]*k,p[1]+tangent[1]*k];
                    return crossHits(q,n,tangent,grid.near(q),3.5,18,s=>same(s)&&s.spec.oneWay&&s.spec.kind===spec.kind&&shared(row.aliases,s.aliases))
                        .some(h=>h.alignment*h.s.direction*row.direction<-.86&&Math.sign(h.distance)===Math.sign(pair.distance)&&Math.abs(h.distance-pair.distance)<2);
                });
                if(!persistent||neighbours.some(h=>h.s.f!==pair.s.f&&Math.sign(h.distance)===Math.sign(pair.distance)&&Math.abs(h.distance)<Math.abs(pair.distance)-.5))pair=null;
            }
            const sidewalkHits=crossHits(p,n,tangent,near,1.5,Math.min(12,spec.width/2+5),s=>s.sidewalk&&s.grade===row.grade&&!s.spec.underground&&!s.spec.bridge);
            const side=[1,-1].map(sign=>{
                const h=sidewalkHits.find(h=>Math.sign(h.distance)===sign&&!neighbours.some(r=>Math.sign(r.distance)===sign&&Math.abs(r.distance)<Math.abs(h.distance)));
                if(!h)return null;
                const edge=Math.abs(h.distance)-h.s.spec.width/2;
                return edge>=1.25&&edge<=Math.min(10,spec.width/2+3)?edge:null;
            });
            if(pair){
                const inside=pair.distance>0?0:1,outside=1-inside;
                const inner=clamp((Math.abs(pair.distance)-.75)/2,1.25,8.5);
                // Retain the central gap; infer only the outer pavement side.
                // With no sidewalk, bound expansion by the baseline and pair separation.
                const outer=side[outside]??clamp(Math.max(spec.width/2,inner),1.25,Math.min(8.5,spec.width/2+2));
                const widths=[];widths[inside]=inner;widths[outside]=outer;
                return widths;
            }
            if(side[0]!==null&&side[1]!==null&&side[0]+side[1]>=spec.width*.8)return side;
            return null;
        };
        // Keep the ordinary rounded-ribbon implementation if no actual cross
        // section qualifies. Sampling is capped per source feature.
        let qualified=false;
        for(const line of lines(f.geometry)){
            const p=densify(line.map(project),6);
            for(let i=1;i<p.length;i+=Math.max(1,Math.floor(p.length/96))){
                const d=sub(p[i],p[i-1]),l=norm(d);if(l<.01)continue;
                const tangent=d.map(v=>v/l),n=[-tangent[1],tangent[0]];
                if(section(p[i],n,tangent)){qualified=true;break;}
            }
            if(qualified)break;
        }
        if(qualified)profiles.set(f,{spacing:2,method:"geometry-estimate",section});
    }
    return profiles;
}
/** Audit catalogue is presentation-only; it is not a geographic release or
 * a set of training labels. Include every line/polygon, even unnamed roads. */
export function roadNetworkInventory(features,project){
    const profiles=roadNetworkProfiles(features,project);
    return features.filter(f=>roadRow(f)&&(lines(f.geometry).length||["Polygon","MultiPolygon"].includes(f.geometry.type))).map(f=>{
        const s=roadSpec(tags(f),f.properties.layer),profile=profiles.get(f);
        return {id:f.id,layer:f.properties.layer,geometry:f.geometry,tags:tags(f),context:!!f.properties.context,
            vehicle:s.vehicle,structure:s.underground?"tunnel":s.bridge?"bridge":"surface",
            width_m:s.width,width_evidence:s.widthSource,surface:s.surface.kind,surface_evidence:s.surface.evidence,
            presentation:profile?profile.method:["Polygon","MultiPolygon"].includes(f.geometry.type)?"source-polygon":"centreline-width",
            profile:!!profile,training_eligible:false};
    });
}
