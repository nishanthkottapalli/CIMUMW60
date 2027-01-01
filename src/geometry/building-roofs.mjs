/** Roof shapes preserve the source footprint. Unsupported or ambiguous shapes
 * use a flat cap at the total height, never a guessed complex roof.
 */
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const norm=v=>Math.hypot(...v);
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];

export function openRing(ring) {
    return ring.length>1&&norm(sub(ring[0],ring.at(-1)))<1e-7?ring.slice(0,-1):ring.slice();
}
function axes(points,orientation) {
    let longest=[1,0],length=0;
    for(let i=0;i<points.length;i++){
        const d=sub(points[(i+1)%points.length],points[i]),n=norm(d);
        if(n>length){longest=d;length=n;}
    }
    let ridge=length?[longest[0]/length,longest[1]/length]:[1,0];
    if(orientation==="across")ridge=[-ridge[1],ridge[0]];
    return {ridge,across:[-ridge[1],ridge[0]]};
}
function boundsOn(points,axis) {
    const values=points.map(p=>dot(p,axis));
    return [Math.min(...values),Math.max(...values)];
}
function rectangle(points) {
    if(points.length!==4)return false;
    const edges=points.map((p,i)=>sub(points[(i+1)%4],p));
    if(edges.some(e=>norm(e)<.2))return false;
    if(edges.some((e,i)=>Math.abs(dot(e,edges[(i+1)%4]))/(norm(e)*norm(edges[(i+1)%4]))>.035))return false;
    const turns=edges.map((e,i)=>cross(e,edges[(i+1)%4]));
    return turns.every(t=>t>0)||turns.every(t=>t<0);
}
function splitRing(points,signed) {
    const positive=[],negative=[],epsilon=1e-7;
    for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length],sa=signed(a),sb=signed(b);
        if(sa>=-epsilon)positive.push(a);
        if(sa<=epsilon)negative.push(a);
        if(sa*sb<0&&Math.abs(sa)>epsilon&&Math.abs(sb)>epsilon){
            const t=sa/(sa-sb),p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
            positive.push(p);negative.push(p);
        }
    }
    return [positive,negative].filter(r=>r.length>=3);
}
export function roofPlan(polygon,spec,tags={}) {
    const rings=polygon.map(openRing);
    const outer=rings[0],flat=()=>({kind:"flat",rings,patches:[rings],heightAt:()=>spec.total,
        requested:spec.requestedRoof,fallback:spec.requestedRoof!=="flat"});
    if(!outer||outer.length<3||spec.roofHeight<=0||spec.requestedRoof==="flat")return flat();
    const type=spec.requestedRoof;
    const {across}=axes(outer,tags["roof:orientation"]);
    let slope=across;
    if(type==="skillion"){
        // OSM direction is clockwise from north, toward the lower edge.
        const raw=tags["roof:direction"],names={N:0,NE:45,E:90,SE:135,S:180,SW:225,W:270,NW:315};
        const d=raw!==undefined?(Object.hasOwn(names,String(raw).toUpperCase())?names[String(raw).toUpperCase()]:Number(raw)):NaN;
        if(Number.isFinite(d)&&d>=0&&d<=360){const a=d*Math.PI/180;slope=[-Math.sin(a),Math.cos(a)];}
        const [lo,hi]=boundsOn(outer,slope);
        if(hi-lo<.2)return flat();
        return {kind:type,rings,patches:[rings],heightAt:p=>spec.eave+spec.roofHeight*Math.max(0,Math.min(1,(dot(p,slope)-lo)/(hi-lo))),requested:type,fallback:false};
    }
    if(rings.length!==1||!rectangle(outer))return flat();
    if(type==="gabled"){
        const [lo,hi]=boundsOn(outer,across),middle=(lo+hi)/2,half=(hi-lo)/2;
        if(half<.1)return flat();
        const signed=p=>dot(p,across)-middle;
        return {kind:type,rings,patches:splitRing(outer,signed).map(r=>[r]),ridge:signed,
            heightAt:p=>spec.eave+spec.roofHeight*Math.max(0,1-Math.abs(signed(p))/half),requested:type,fallback:false};
    }
    if(type==="pyramidal"){
        const centre=outer.reduce((p,q)=>[p[0]+q[0]/4,p[1]+q[1]/4],[0,0]);
        return {kind:type,rings,patches:outer.map((p,i)=>[[p,outer[(i+1)%4],centre]]),
            heightAt:p=>norm(sub(p,centre))<1e-6?spec.total:spec.eave,requested:type,fallback:false};
    }
    return flat();
}
/** Split wall edges at a gabled ridge, so the gable face meets the roof. */
export function wallRing(ring,plan) {
    if(!plan.ridge)return ring;
    const output=[];
    for(let i=0;i<ring.length;i++){
        const a=ring[i],b=ring[(i+1)%ring.length],sa=plan.ridge(a),sb=plan.ridge(b);
        output.push(a);
        if(sa*sb<0&&Math.abs(sa)>1e-7&&Math.abs(sb)>1e-7){
            const t=sa/(sa-sb);output.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
        }
    }
    return output;
}
