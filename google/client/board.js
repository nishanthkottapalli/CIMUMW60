/** Reviewed public snapshots only. Never read or display intake rows. */
(() => {
    const $ = id => document.getElementById(id);
    let snapshot = null;
    const node = (tag, text, className) => {
        const element = document.createElement(tag);
        element.textContent = text;
        if (className) element.className = className;
        return element;
    };

    function filterOptions() {
        for (const [id, values] of [
            ["problem-filter", [...new Set(snapshot.observations.map(item => item.category))]
                .map(value => [value, CATEGORY_NAMES[value] || value])],
            ["office-filter", [...new Set(snapshot.observations.map(item => item.office))]
                .map(value => [value, value])]
        ]) {
            const select = $(id);
            const previous = select.value;
            select.replaceChildren(new Option(id === "problem-filter" ? "All problems" : "All offices", ""));
            for (const [value, text] of values) select.append(new Option(text, value));
            if (values.some(([value]) => value === previous)) select.value = previous;
        }
    }

    function elapsed(item) {
        if (["resolved", "closed"].includes(item.status)) return "—";
        const start = Date.parse(item.reported_on + "T00:00:00Z");
        if (!Number.isFinite(start)) return "—";
        const days = Math.max(0, Math.floor((Date.now() - start) / 86400000));
        return days + (days === 1 ? " day" : " days") + " since report";
    }

    function render() {
        $("metrics").replaceChildren();
        $("case-list").replaceChildren();
        if (!snapshot) return;

        const all = snapshot.observations;
        const resolved = all.filter(item => item.status === "resolved").length;
        const open = all.filter(item => !["resolved", "closed"].includes(item.status)).length;
        const published = snapshot.state === "published";
        const metrics = [
            ["Reported", published ? all.length : "—"],
            ["Unresolved", published ? open : "—"],
            ["Resolved", published ? resolved : "—"],
            ["Typical time to fix", "—"]
        ];
        for (const [label, value] of metrics) {
            const item = node("div", "", "metric");
            item.append(node("strong", String(value)), node("span", label));
            $("metrics").append(item);
        }

        const filter = $("status-filter").value;
        const problem = $("problem-filter").value;
        const office = $("office-filter").value;
        const query = $("search").value.trim().toLowerCase();
        const matches = all.filter(item =>
            (!filter || (filter === "open" ? !["resolved", "closed"].includes(item.status) : item.status === filter)) &&
            (!problem || item.category === problem) && (!office || item.office === office) &&
            (item.case_id + " " + (CATEGORY_NAMES[item.category] || item.category) + " " +
             item.place + " " + item.office).toLowerCase().includes(query)
        );
        if (!matches.length) {
            $("case-list").append(node("p", all.length ? "No matching cases." :
                "No reviewed civic cases have been published.", "notice"));
            return;
        }

        const scroll = node("div", "", "board-table-scroll");
        const table = node("table", "", "board-table");
        const head = document.createElement("thead");
        const header = document.createElement("tr");
        for (const label of ["No.", "Problem", "Place", "With", "Office no.", "Time open", "Status"]) {
            const cell = node("th", label);
            cell.scope = "col";
            header.append(cell);
        }
        head.append(header);
        const body = document.createElement("tbody");
        for (const item of matches) {
            const row = document.createElement("tr");
            for (const value of [item.case_id, CATEGORY_NAMES[item.category] || item.category,
                item.place, item.office, "—", elapsed(item)]) row.append(node("td", value));
            row.append(node("td", item.status.replaceAll("_", " "), "case-status"));
            body.append(row);
        }
        table.append(head, body);
        scroll.append(table);
        $("case-list").append(scroll);
    }

    function refresh() {
        $("board-status").textContent = "Loading approved cases…";
        $("refresh").disabled = true;
        google.script.run.withSuccessHandler(result => {
            $("refresh").disabled = false;
            if (!result?.ok) {
                $("board-status").textContent = "Publication unavailable.";
                return;
            }
            snapshot = result.value;
            $("board-status").textContent = snapshot.state === "not_published" ?
                "No reviewed cases published." : "Reviewed publication · " + snapshot.updated_at;
            filterOptions();
            render();
        }).withFailureHandler(() => {
            $("refresh").disabled = false;
            $("board-status").textContent = "Publication unavailable.";
        }).getPublicBoard();
    }

    for (const id of ["status-filter", "problem-filter", "office-filter"]) $(id).onchange = render;
    $("search").oninput = render;
    $("refresh").onclick = refresh;
    refresh();
})();
