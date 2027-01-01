/** The board and map share one strictly validated, static public snapshot. */
import { validatePublication, metrics, openCase } from "./publication.mjs";
import { CAT } from "./taxonomy.mjs";

const $ = id => document.getElementById(id);
const node = (tag,text,cls) => {
    const element=document.createElement(tag);
    if(text!==undefined)element.textContent=text;
    if(cls)element.className=cls;
    return element;
};

function filters(rows) {
    const options=[
        ["board-category",[...new Set(rows.map(row=>row.category))].map(id=>[id,CAT[id].name])],
        ["board-office",[...new Set(rows.map(row=>row.office))].map(value=>[value,value])]
    ];
    for(const [id,values] of options) {
        const select=$(id), previous=select.value;
        select.replaceChildren(new Option(id==="board-office"?"All offices":"All problems",""));
        for(const [value,text] of values)select.add(new Option(text,value));
        if(values.some(([value])=>value===previous))select.value=previous;
    }
}
function elapsed(row) {
    if(row.resolution_days!==null)return row.resolution_days.toFixed(1)+" days to verified fix";
    if(!openCase(row)||!row.sent_on)return "—";
    // Dates are IST calendar dates, not exact dispatch timestamps.
    const today = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"})
        .formatToParts(new Date());
    const parts=Object.fromEntries(today.map(item=>[item.type,item.value]));
    const current=Date.parse(parts.year+"-"+parts.month+"-"+parts.day+"T00:00:00Z");
    return Math.max(0,Math.floor((current-Date.parse(row.sent_on+"T00:00:00Z"))/86400000))+" calendar days since dispatch";
}
export function createPublicBoard(onHotspots,onLocate=()=>{}) {
    let snapshot=null;
    function render() {
        if(!snapshot)return;
        const counts=metrics(snapshot);
        document.querySelectorAll(".board-metrics strong").forEach((item,index)=>item.textContent=String(counts[index]));
        const rows=snapshot.observations;
        $("publication-cases").hidden=snapshot.state!=="published";
        $("board-heading").textContent=snapshot.state==="published"?"Reviewed evaluation cases":"No observations published";
        $("board-note").textContent=snapshot.state==="published"?
            "Updated · "+new Date(snapshot.updated_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})+" IST":
            "No approved real evaluation cases have been published.";
        $("publication-data-state").textContent=snapshot.state==="published"?"Reviewed reports available":"No reports published yet";
        const status=$("board-filter").value,category=$("board-category").value,office=$("board-office").value;
        const query=$("board-search").value.trim().toLowerCase();
        const shown=rows.filter(row=>(!status||(status==="open"?openCase(row):row.status===status))&&
            (!category||row.category===category)&&(!office||row.office===office)&&
            (row.case_id+" "+CAT[row.category].name+" "+row.place+" "+row.office).toLowerCase().includes(query));
        $("board-table").replaceChildren();
        if(!shown.length){$("board-table").append(node("p","No matching published cases"));return;}
        const wrap=node("div",undefined,"board-table-scroll"),table=node("table",undefined,"board-table");
        const head=node("thead"),tr=node("tr");
        for(const name of ["Case","Problem","Place","Office","Time open / fix","Status"]){const th=node("th",name);th.scope="col";tr.append(th);}
        head.append(tr);const body=node("tbody");
        for(const row of shown){
            const tr=node("tr");
            const values=[row.case_id,CAT[row.category].name,row.place,row.office,elapsed(row),row.status.replaceAll("_"," ")+(row.closure_reason?" · "+row.closure_reason:"")];
            const labels=["Case","Issue","Place","Office","Time","Status"];
            values.forEach((text,index)=>{const td=node("td");td.dataset.label=labels[index];if(index===2){const button=node("button",text,"text-button case-place");button.type="button";button.title="Locate mapped public landmark (if available)";button.onclick=()=>onLocate(row);td.append(button);}else td.textContent=text;tr.append(td);});
            body.append(tr);
        }
        table.append(head,body);wrap.append(table);$("board-table").append(wrap);
    }
    let loading=false;
    async function load() {
        if(loading)return;loading=true;$("refresh-board").disabled=true;
        try {
            const response=await fetch("./data/publication.json",{cache:"no-cache",credentials:"same-origin"});
            if(!response.ok)throw Error("Publication unavailable");
            snapshot=validatePublication(await response.json());
            filters(snapshot.observations);render();
            onHotspots(snapshot.hotspots,snapshot.state);
        }catch {
            snapshot=null;
            $("publication-data-state").textContent="Publication temporarily unavailable";
            $("board-heading").textContent="Publication unavailable";
            $("board-note").textContent="The reviewed snapshot could not be loaded. No counts are assumed.";
            $("publication-cases").hidden=true;
            document.querySelectorAll(".board-metrics strong").forEach(item=>item.textContent="—");
            onHotspots([],"unavailable");
        }finally{loading=false;$("refresh-board").disabled=false;}
    }
    for(const id of ["board-filter","board-category","board-office"])$(id).onchange=render;
    $("board-search").oninput=render;
    return {load};
}
