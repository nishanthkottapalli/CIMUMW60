/** Original procedural tree models, normalized to one crown diameter and
 * one total height. No imported Esri symbols or fabricated tree locations.
 * Opaque, double-sided leaf geometry avoids alpha-sorting artefacts.
 */
const TAU=Math.PI*2;
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,s)=>a.map(v=>v*s);
const length=a=>Math.hypot(...a);
const unit=a=>mul(a,1/Math.max(1e-9,length(a)));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function random(seed){
    let state=seed>>>0;
    return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
}
function writer(T){
    const positions=[],colours=[],uv=[];
    const palette=new Map();
    function triangle(a,b,c,hex){
        if(length(cross(sub(b,a),sub(c,a)))<1e-10)return;
        if(!palette.has(hex))palette.set(hex,new T.Color(hex));
        const colour=palette.get(hex);
        for(const p of [a,b,c]){
            positions.push(p[0],clamp(p[1],0,1),p[2]);colours.push(colour.r,colour.g,colour.b);uv.push(p[0],p[1]);
        }
    }
    function finish(){
        const g=new T.BufferGeometry();
        g.setAttribute("position",new T.Float32BufferAttribute(positions,3));
        g.setAttribute("color",new T.Float32BufferAttribute(colours,3));
        g.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
        g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();return g;
    }
    return {triangle,finish};
}
function tube(out,a,b,r0,r1,sides,colours){
    const axis=unit(sub(b,a)),u=unit(cross(axis,Math.abs(axis[1])>.9?[1,0,0]:[0,1,0])),v=cross(axis,u);
    const point=(p,r,i)=>add(p,add(mul(u,Math.cos(i*TAU/sides)*r),mul(v,Math.sin(i*TAU/sides)*r)));
    for(let i=0;i<sides;i++){
        const p=point(a,r0,i),q=point(a,r0,i+1),r=point(b,r1,i+1),s=point(b,r1,i);
        const colour=colours[i%colours.length];out.triangle(p,q,r,colour);out.triangle(p,r,s,colour);
    }
}
function leaf(out,centre,axis,wide,lengthScale,width,colour){
    const start=add(centre,mul(axis,-lengthScale*.5)),tip=add(centre,mul(axis,lengthScale*.5));
    const left=add(centre,mul(wide,width)),right=add(centre,mul(wide,-width));
    const ridge=add(centre,mul(unit(cross(axis,wide)),width*.28));
    out.triangle(start,left,ridge,colour);out.triangle(left,tip,ridge,colour);
    out.triangle(start,ridge,right,colour);out.triangle(right,ridge,tip,colour);
}
const BARK=["#65503a","#826748","#96795a","#574936"];
const PALM_BARK=["#8c8166","#a89c7e","#756d59","#9a8a6d"];
const GREEN=["#36552b","#4f7539","#669347","#809f50","#456437","#597e3f"];
const NEEDLE=["#244a39","#376344","#4a7650","#577d50"];
const PETALS=["#b47795","#d2a1b5","#935b83","#b08bba"];
function choose(values,rng){return values[Math.floor(rng()*values.length)];}
function broadleaf(bark,foliage,rng,detail,flowering){
    const sides=detail?7:4,branches=detail?9:5;
    const root=[0,0,0],fork=[.018,.32,-.015],top=[-.025,.67,.025];
    tube(bark,root,fork,.038,.022,sides,BARK);tube(bark,fork,top,.023,.007,sides,BARK);
    for(let i=0;i<branches;i++){
        const a=i*2.399963+rng()*.28,r=i===0?.04:.20+rng()*.13;
        const y=i===0?.81:.58+rng()*.23;
        const end=[Math.cos(a)*r,y,Math.sin(a)*r],middle=lerp(fork,end,.58);
        middle[1]+=.025;
        tube(bark,i%3===0?top:fork,middle,.012,.007,sides,BARK);
        tube(bark,middle,end,.007,.0025,sides,BARK);
        for(let j=0;j<(detail?3:1);j++){
            const t=a+(j-1)*.75;
            const twig=add(end,[Math.cos(t)*.075,.04,Math.sin(t)*.075]);
            tube(bark,lerp(middle,end,.65),twig,.004,.0015,4,BARK);
        }
        const count=detail?44:16;
        for(let j=0;j<count;j++){
            const theta=rng()*TAU,u=rng()*2-1,rr=Math.cbrt(rng()),horizontal=Math.sqrt(1-u*u);
            const p=add(end,[Math.cos(theta)*horizontal*rr*.19,u*rr*.14,Math.sin(theta)*horizontal*rr*.19]);
            const azimuth=rng()*TAU,axis=unit([Math.cos(azimuth),rng()*.75-.25,Math.sin(azimuth)]);
            const side=unit(cross(axis,[0,1,.2]));
            const bloom=flowering&&rng()>.79;
            const size=(detail?.065:.115)*(1+rng()*.7);
            leaf(foliage,p,axis,side,size,size*.32,bloom?choose(PETALS,rng):choose(GREEN,rng));
        }
    }
}
function palm(bark,foliage,rng,detail,fan){
    const sides=detail?8:5,segments=detail?9:4,fronds=detail?13:8;
    const crown=[.015,.83,-.018];
    let before=[0,0,0];
    for(let i=1;i<=segments;i++){
        const t=i/segments,p=[crown[0]*t*t,crown[1]*t,crown[2]*t*t];
        const radius=.032*(1-.20*t);
        tube(bark,before,p,radius*(i%2===0?1.08:1),radius*.95,sides,PALM_BARK);before=p;
    }
    for(let i=0;i<fronds;i++){
        const angle=i*2.399963,radial=[Math.cos(angle),0,Math.sin(angle)],side=[-radial[2],0,radial[0]];
        const reach=.39+rng()*.10;
        const curve=t=>add(crown,add(mul(radial,t*reach),[0,Math.sin(t*Math.PI*.92)*.145-.08*t*t,0]));
        if(fan){
            const centre=curve(.50);tube(bark,crown,centre,.008,.003,4,PALM_BARK);
            const blades=detail?13:7;
            for(let j=0;j<blades;j++){
                const a=angle-1.18+2.36*j/(blades-1),d=[Math.cos(a),0,Math.sin(a)],s=[-d[2],0,d[0]];
                const p=add(centre,add(mul(d,detail?.20:.22),[0,.02-rng()*.07,0]));
                const mid=lerp(centre,p,.70);
                foliage.triangle(centre,add(mid,mul(s,.022)),p,choose(GREEN,rng));
                foliage.triangle(centre,p,add(mid,mul(s,-.022)),choose(GREEN,rng));
            }
        }else{
            const n=detail?12:6;
            for(let j=1;j<=n;j++){
                const t=j/n,p=curve(t),q=curve((j-1)/n);
                tube(bark,q,p,.004*(1-t)+.001,.0025*(1-t)+.0006,3,PALM_BARK);
                if(j===n)continue;
                for(const sign of [-1,1]){
                    const reach=.105*Math.sin(Math.PI*t)*sign;
                    const tip=add(p,add(mul(side,reach),add(mul(radial,.07),[0,-.032,0])));
                    const axis=unit(sub(tip,p)),centre=lerp(p,tip,.5),width=detail?.013:.024;
                    leaf(foliage,centre,axis,unit(cross(axis,[0,1,0])),length(sub(tip,p)),width,choose(GREEN,rng));
                }
            }
        }
    }
}
function conifer(bark,foliage,rng,detail){
    const tiers=detail?7:4,branches=detail?7:4;
    tube(bark,[0,0,0],[0,.95,0],.035,.005,detail?7:4,BARK);
    for(let tier=0;tier<tiers;tier++){
        const y=.26+tier*.62/Math.max(1,tiers-1),r=.47*(1-y)*1.27;
        for(let i=0;i<branches;i++){
            const a=i*TAU/branches+tier*.6,radial=[Math.cos(a),0,Math.sin(a)];
            const end=[radial[0]*r,y-.07,radial[2]*r];
            tube(bark,[0,y,0],end,.009,.002,4,BARK);
            for(let j=1;j<=(detail?7:4);j++){
                const p=lerp([0,y,0],end,j/(detail?7:4));
                const side=[-radial[2],0,radial[0]];
                for(const sign of [-1,1]){
                    const d=unit(add(mul(side,sign),mul(radial,.6)));
                    leaf(foliage,add(p,mul(d,.025)),d,[0,1,0],detail?.095:.14,detail?.021:.036,choose(NEEDLE,rng));
                }
            }
        }
    }
}
export function makeBotanicalGeometry(T,family,detail="detailed",variant=0){
    const seeds={broadleaf:42,palm:102,"fan-palm":173,flowering:225,conifer:312};
    const rng=random((seeds[family]??42)+variant*1619),bark=writer(T),foliage=writer(T),near=detail==="detailed";
    if(family==="palm"||family==="fan-palm")palm(bark,foliage,rng,near,family==="fan-palm");
    else if(family==="conifer")conifer(bark,foliage,rng,near);
    else broadleaf(bark,foliage,rng,near,family==="flowering");
    return {bark:bark.finish(),foliage:foliage.finish()};
}
