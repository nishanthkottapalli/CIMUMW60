(() => {
    const $=id=>document.getElementById(id);
    let snapshot=null;
    const node=(tag,text,className)=>{const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;};
    function render(){
        $("metrics").replaceChildren();$("case-list").replaceChildren();
        if(!snapshot)return;
        const all=snapshot.observations, resolved=all.filter(x=>x.status==="resolved"),closed=all.filter(x=>x.status==="closed");
        const open=all.length-resolved.length-closed.length;
        for(const [label,value] of [["Published cases",all.length],["Open",open],["Verified resolutions",resolved.length],["Closed",closed.length]]){
            const item=node("div","","metric");item.append(node("strong",String(value)),node("span",label));$("metrics").append(item);
        }
        const filter=$("status-filter").value, query=$("search").value.trim().toLowerCase();
        const matches=all.filter(x=>(!filter||(filter==="open"?!["resolved","closed"].includes(x.status):x.status===filter))&&
            (x.category+" "+(CATEGORY_NAMES[x.category]||"")+" "+x.place+" "+x.office).toLowerCase().includes(query));
        if(!matches.length)$("case-list").append(node("p",all.length?"No matching cases.":"No reviewed civic cases have been published.","notice"));
        for(const item of matches){
            const row=node("article","","case");
            row.append(node("strong",item.case_id+" · "+(CATEGORY_NAMES[item.category]||item.category)),
                node("p",item.place+" · "+item.office),
                node("p",item.status.replaceAll("_"," ")),
                node("small","Reported "+item.reported_on+" · Updated "+item.updated_on));
            $("case-list").append(row);
        }
    }
    function refresh(){
        $("board-status").textContent="Loading approved cases…";$("refresh").disabled=true;
        google.script.run.withSuccessHandler(result=>{
            $("refresh").disabled=false;
            if(!result?.ok){$("board-status").textContent="Publication unavailable.";return;}
            snapshot=result.value;
            $("board-status").textContent=snapshot.state==="not_published"?"No reviewed cases published.":"Reviewed publication · "+snapshot.updated_at;
            render();
        }).withFailureHandler(()=>{$("refresh").disabled=false;$("board-status").textContent="Publication unavailable.";}).getPublicBoard();
    }
    $("status-filter").onchange=render;$("search").oninput=render;$("refresh").onclick=refresh;refresh();
})();
