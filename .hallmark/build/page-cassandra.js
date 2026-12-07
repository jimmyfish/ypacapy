  // Cassandra (proposed): Query 1 to 5 are tabs on this page. The same query tab as PostgreSQL, in CQL. What differs: pages
  // come from Cassandra's paging state (Next sends it back; Previous reruns from the states ypacapy kept), a filter off the
  // partition key fails until you add allow filtering yourself, an insert … if not exists answers [applied], Messages
  // carries the server's warnings, Cancel only stops waiting, and the guard reads the statements inside a batch.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", q2Filtered = false;
  const LIMIT = 20;
  const off = { q1: 0 };
  const PAGED = { q1: { pages: { 0: 20, 20: 9 } } };
  const NAMES = { q1: ["Orders for one customer", "Saved queries / Orders"], q2: ["Query 2", "Not saved"], q3: ["Query 3", "Not saved"], q4: ["Query 4", "Not saved"], q5: ["Query 5", "Not saved"] };
  const MS = { q1: "9 ms", q2: "1.84 s", q3: "6 ms", q4: "212 ms", q5: "5 ms" };
  const FROM = "from shop_cass (Cassandra 5.0.6), keyspace shop, at LOCAL_ONE";
  // [kind, text]: info is what Cassandra says (its warnings too), note is ypacapy's, err an error
  const MSGS = {
    q1: () => off.q1 === 0
      ? [["note", `20 rows in 9 ms, ${FROM}`], ["note", "No limit of its own, so ypacapy read one page of 20. Next page sends Cassandra's paging state back, not an offset."]]
      : [["note", `9 rows in 7 ms, ${FROM}`], ["note", "Page 2, from the paging state of page 1. That's the end of the partition."]],
    q2: () => (q2Filtered
      ? [["info", "Warning: Read 4 live rows and 18204 tombstone cells for query SELECT customer_id, order_id, total FROM shop.orders_by_customer WHERE status = 'unpaid' ALLOW FILTERING"], ["note", `4 rows in 1.84 s, ${FROM}`], ["note", "allow filtering was in the query you ran, so every node read the whole table."]]
      : [["err", "InvalidRequest: Error from server: code=2200 [Invalid query]"], ["err", "Cannot execute this query as it might involve data filtering and thus may have unpredictable performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING"]]),
    q3: () => [["note", `Not applied in 6 ms, ${FROM}`], ["note", "if not exists makes this a lightweight transaction: Cassandra checked at SERIAL first. [applied] is false, and the row is the one already there."]],
    q4: () => [["note", `Done in 212 ms, ${FROM}`]],
    q5: () => [["note", `Batch applied in 5 ms, ${FROM}`], ["note", "A logged batch: Cassandra writes it to its batch log first, so it all lands even if a node fails mid-way."]],
  };
  const rest = (t) => (t === "q2" && !q2Filtered ? "filtering" : "full");
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3", "q4", "q5"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#ca-af").hidden = !q2Filtered;
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab === "q1", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab) && (!s.dataset.page || Number(s.dataset.page) === (off[tab] ?? 0)));
    });
    const shows = state === "full";
    const ROWS = { q2: q2Filtered ? 4 : 0, q3: 1 };
    $(".res-tools").hidden = sub === "messages" || !shows || !(PAGED[tab] || ROWS[tab]);
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const p = PAGED[tab], rows = p && shows ? p.pages[off[tab] ?? 0] ?? 0 : ROWS[tab] || 0;
    const meta = { full: ["ok", "OK", MS[tab]], filtering: ["fail", "2200", "4 ms"], unavailable: ["fail", "1000", "3 ms"], readtimeout: ["fail", "1200", "5.0 s"], lost: ["fail", "Disconnected", "12.0 s"], loading: ["dim", "Running", ""], idle: ["dim", "Not run yet", ""], cancelled: ["dim", "Stopped waiting", "8.2 s"] }[state];
    const extra = shows && p ? [(off[tab] ?? 0) ? "page 2, paging state" : `page of ${LIMIT}`] : [];
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${extra.map((x) => `<span class="dim">${x}</span>`).join("")}`;
    $("#r-n").textContent = shows && rows ? String(rows) : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    const pg = $("#q-pager");
    pg.hidden = !p || sub !== "results" || !shows;
    $("#q-refresh").hidden = !p || !shows;
    if (!pg.hidden) {
      const o = off[tab] ?? 0;
      $("#q-range").textContent = `${o + 1} – ${o + rows}`;
      // no total: Cassandra doesn't say how many rows there are, only whether there's another page
      $("#q-hint").hidden = true;
      $("#q-prev").disabled = o === 0;
      $("#q-next").disabled = o !== 0;
      $("#q-next").title = o === 0 ? "Next page: sends the paging state back" : "That's the last page";
    }
    $("#ca-msgs").innerHTML = MSGS[tab]().map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  let timer;
  function go(next, ms = 900) {
    if (state === "loading") return;
    sub = "results"; state = "loading"; render();
    timer = setTimeout(() => { state = next(); render(); }, ms);
  }
  function runQuery() { if (tab === "q1") off.q1 = 0; go(() => rest(tab), tab === "q2" && q2Filtered ? 1800 : 700); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { clearTimeout(timer); tab = b.closest(".tab").dataset.tab; state = rest(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  $("#q-next").addEventListener("click", () => { off[tab] = (off[tab] ?? 0) + LIMIT; go(() => "full", 400); });
  $("#q-prev").addEventListener("click", () => { off[tab] = Math.max(0, (off[tab] ?? 0) - LIMIT); go(() => "full", 400); });
  $("#q-refresh").addEventListener("click", () => go(() => "full", 400));
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = "cancelled"; render(); });
  $$("[data-rerun]").forEach((b) => b.addEventListener("click", runQuery));
  $("#reconnect").addEventListener("click", runQuery);
  // the fix is yours to take: the button writes allow filtering into the query, then runs it
  $("#q2-fix").addEventListener("click", () => { q2Filtered = true; runQuery(); });
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(); }));

  window.pvShow = (k) => {
    clearTimeout(timer);
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { filtering: "q2", "filtering-run": "q2", lwt: "q3", "guard-confirm": "q4", "guard-pass": "q5" }[k] || "q1";
    q2Filtered = k === "filtering-run";
    off.q1 = k === "paged" ? 20 : 0;
    sub = k === "messages" ? "messages" : "results";
    if (k === "messages") { tab = "q2"; q2Filtered = true; }
    // a guard ask comes before the run, so nothing shows under it yet
    state = { running: "loading", cancelled: "cancelled", unavailable: "unavailable", readtimeout: "readtimeout", lost: "lost", filtering: "filtering", "guard-confirm": "idle", "guard-pass": "idle" }[k] || "full";
    const dlg = { "guard-confirm": "guard-confirm-dlg", "guard-pass": "guard-pass-dlg" }[k];
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = d.id !== dlg; });
    render();
  };
