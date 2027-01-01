import {createViewStatistics} from "./view-statistics.mjs";
import {createOverview} from "./overview.mjs";
import {TREE_LABELS} from "../geometry/tree-taxonomy.mjs";

/** Optional, debounced, local-only analytics; no computation while closed. */
export function createViewPanel(getState){
    const $=id=>document.getElementById(id);
    const button=$("map-view-intelligence"),panel=$("view-intelligence");
    let timer=null,worldRef=null,analysis=null,overview=null;
    const format=(v,digits=0)=>v===null?"—":v.toLocaleString("en-IN",{maximumFractionDigits:digits});
    const values=(data)=>[
        ["Ward in view",data?format(data.areaM2/1e6,3)+" km²":"—"],
        ["Building features",data?format(data.buildingFeatures):"—"],
        ["Mapped trees",data?format(data.mappedTrees):"—"],
        ["Mapped road length",data?format(data.roadMetres/1000,2)+" km":"—"],
        ["Mapped vegetation",data?data.vegetationM2===null?"—":format(data.vegetationM2/10000,2)+" ha":"—"],
        ["Published hotspot cells",data?format(data.publishedCells):"—"]
    ];
    function render(){
        timer=null;
        if(panel.hidden)return;
        const state=getState(),world=state.world;
        if(world!==worldRef){
            worldRef=world;analysis=null;overview=null;$("view-overview").replaceChildren();
            if(world?.ward&&world.wardClipped&&!world.boundaryOnly){
                analysis=createViewStatistics(world,globalThis.polygonClipping);
                if(analysis)overview=createOverview($("view-overview"),world);
            }
        }
        const footprint=state.map?.getViewFootprint?.();
        let data=null;
        if(analysis&&footprint)try{
            data=analysis.query(footprint,{hotspots:state.hotspots,publicationState:state.publicationState});
        }catch(error){console.warn("View intelligence:",error.message);}
        overview?.update(footprint);
        const grid=$("view-statistics");grid.replaceChildren();
        for(const [label,value] of values(data)){
            const cell=document.createElement("div"),strong=document.createElement("strong"),caption=document.createElement("span");
            strong.textContent=value;caption.textContent=label;cell.append(strong,caption);grid.append(cell);
        }
        if(data?.mappedTrees>0){
            const row=document.createElement("div");row.className="tree-type-summary";
            const label=document.createElement("span");label.textContent="Mapped tree types";row.append(label);
            for(const [group,count] of Object.entries(data.treeGroups))if(count){
                const item=document.createElement("span");item.className="tree-type-count";
                item.textContent=TREE_LABELS[group]+" · "+format(count);row.append(item);
            }
            grid.append(row);
        }
        const status=$("view-intelligence-status");
        status.textContent=!data?"Geographic inventory unavailable":data.areaM2<=0?"Outside Ward 60":
            format(data.wardPercent,1)+"% of approximate ward · "+(state.mode==="3d"?"reference-plane footprint":"2D extent")+(data.geometryWarnings?" · some features skipped":"");
        panel.dataset.state=data?"ready":"unavailable";
        panel.dataset.areaM2=data?String(data.areaM2):"";
        panel.dataset.buildings=data?String(data.buildingFeatures):"";
        panel.dataset.trees=data?String(data.mappedTrees):"";
        panel.dataset.hotspotCells=data?.publishedCells===null||!data?"":String(data.publishedCells);
        panel.dataset.mode=state.mode;
    }
    function schedule(){
        if(panel.hidden)return;
        clearTimeout(timer);timer=setTimeout(render,150);
    }
    button.onclick=()=>{
        panel.hidden=!panel.hidden;button.setAttribute("aria-expanded",String(!panel.hidden));
        if(panel.hidden){clearTimeout(timer);timer=null;}
        else render();
    };
    return {schedule,setAvailable(available){
        button.disabled=!available;
        if(!available){panel.hidden=true;button.setAttribute("aria-expanded","false");clearTimeout(timer);timer=null;}
        else schedule();
    }};
}
