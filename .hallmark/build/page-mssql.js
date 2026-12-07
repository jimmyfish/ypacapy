  // SQL Server (proposed): Query 1 to 5 are tabs on this page. Same query tab as PostgreSQL and MySQL; what differs is
  // the row limit (top on the first page, offset … fetch after it, which needs an order by), result sets (one run can
  // return several: a procedure, or a script with more than one select), Messages (PRINT lines, row counts, GO batches)
  // and Cancel (an attention signal on the query's own connection; if the server doesn't answer, the connection is closed).
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", rset = 0, q4Fixed = false;
  const LIMIT = 20;
  const off = { q1: 0 };
  const PAGED = { q1: { pages: { 0: 20, 20: 14 } }, q5: { pages: { 0: 20 }, stop: "No order by, so there's no next page: SQL Server pages with offset, which needs one" } };
  const NAMES = { q1: ["Open invoices", "Saved queries / Finance"], q2: ["Invoice summary", "Saved queries / Finance"], q3: ["Month-end checks", "Saved queries / Finance"], q4: ["Query 4", "Not saved"], q5: ["Query 5", "Not saved"] };
  const SETS = { q2: [1, 4, 2], q3: [1, 3] };
  const MS = { q1: "18 ms", q2: "31 ms", q3: "26 ms", q4: "6 ms", q5: "9 ms" };
  const FROM = "from erp_prod (SQL Server 2022, 16.0.4135.4), database erp";
  // [kind, text]: print is the batch's own PRINT, info is what SQL Server says, note is ypacapy's, err an error
  const MSGS = {
    q1: () => off.q1 === 0
      ? [["note", `20 rows in 18 ms, ${FROM}`], ["note", "No top or offset of its own, so ypacapy added top (20)."]]
      : [["note", `${off.q1 === 20 ? "14 rows" : "No rows"} in 21 ms, ${FROM}`], ["note", `Page ${off.q1 / LIMIT + 1}: ypacapy ran it again with offset ${off.q1} rows fetch next 20 rows only, after your order by.`]],
    q2: () => [["print", "Invoice 48213: 4 lines, 2 payments"], ["info", "(1 row affected)"], ["info", "(4 rows affected)"], ["info", "(2 rows affected)"], ["note", `3 result sets in 31 ms, ${FROM}`], ["note", "An exec runs as written: ypacapy adds no top to a procedure. It keeps up to 10,000 rows of each result set."]],
    q3: () => [["note", "Batch 1 of 2"], ["print", "Open invoices since 2026-11-01"], ["info", "(1 row affected)"], ["note", "Batch 2 of 2"], ["print", "Vendors without payment terms"], ["info", "(3 rows affected)"], ["note", `Split at go into 2 batches. 2 result sets in 26 ms, ${FROM}`]],
    q4: () => (q4Fixed ? [["info", "(6 rows affected)"], ["note", `6 rows in 6 ms, ${FROM}`], ["note", "It has a top of its own, so ypacapy sent it as written."]] : [["err", "Msg 208, Level 16, State 1, Line 2"], ["err", "Invalid object name 'dbo.invoice'."]]),
    q5: () => [["note", `20 rows in 9 ms, ${FROM}`], ["note", "No top or offset of its own, so ypacapy added top (20). There's no order by, so it can't page past these."]],
  };
  const rest = (t) => (t === "q4" && !q4Fixed ? "error" : "full");
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3", "q4", "q5"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab !== "q4" && tab !== "q5", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab) && (!s.dataset.set || Number(s.dataset.set) === rset) && (!s.dataset.page || Number(s.dataset.page) === (off[tab] ?? 0)));
    });
    const shows = state === "full" || state === "nomore";
    $(".res-tools").hidden = sub === "messages" || !shows;
    // result sets: one button per set, the row count beside each
    const seg = $("#ms-sets"), sets = SETS[tab];
    seg.hidden = !sets || state !== "full";
    seg.innerHTML = sets ? sets.map((_, i) => `<button type="button" data-set="${i}" aria-pressed="${i === rset}">Result ${i + 1}</button>`).join("") : "";
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const p = PAGED[tab], rows = p && state === "full" ? p.pages[off[tab] ?? 0] ?? 0 : 0;
    const meta = { full: ["ok", "OK", MS[tab]], nomore: ["ok", "OK", "21 ms"], error: ["fail", "Error", "6 ms"], lost: ["fail", "Disconnected", "30.0 s"], loading: ["dim", "Running", ""], cancelled: ["dim", "Stopped", "4.6 s"] }[state];
    const lim = p && shows ? ((off[tab] ?? 0) ? `offset ${off[tab]}` : `top ${LIMIT}`) : "";
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${lim ? `<span class="dim">${lim}</span>` : ""}`;
    $("#r-n").textContent = state === "full" ? (p ? String(rows) : sets ? String(sets[rset]) : tab === "q4" ? "6" : "") : state === "nomore" ? "0" : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    const pg = $("#q-pager");
    pg.hidden = !p || sub !== "results" || !shows;
    $("#q-refresh").hidden = !p || !shows;
    if (!pg.hidden) {
      const o = off[tab] ?? 0;
      $("#q-range").textContent = rows ? `${o + 1} – ${o + rows}` : "No more rows";
      $("#q-hint").textContent = $("#q-hint").title = p.stop || ""; $("#q-hint").hidden = !p.stop;
      $("#q-prev").disabled = o === 0;
      $("#q-next").disabled = rows === 0 || !!p.stop;
    }
    const lines = MSGS[tab]();
    $("#ms-msgs").innerHTML = lines.map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  let timer;
  function go(next, ms = 700) { if (state === "loading") return; sub = "results"; state = "loading"; render(); timer = setTimeout(() => { state = next(); render(); }, ms); }
  function page(o) { off.q1 = Math.max(0, o); go(() => (PAGED.q1.pages[off.q1] ? "full" : "nomore"), 500); }
  $("#q-prev").addEventListener("click", () => page(off.q1 - LIMIT));
  $("#q-next").addEventListener("click", () => page(off.q1 + LIMIT));
  $("#q-refresh").addEventListener("click", () => page(off.q1));
  $("#ms-sets").addEventListener("click", (e) => { const b = e.target.closest("[data-set]"); if (!b) return; rset = Number(b.dataset.set); render(); });
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { tab = b.closest(".tab").dataset.tab; rset = 0; state = rest(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  function runQuery() { if (tab === "q1") off.q1 = 0; rset = 0; go(() => rest(tab)); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = "cancelled"; render(); });
  $$("[data-rerun]").forEach((b) => b.addEventListener("click", runQuery));
  $("#reconnect").addEventListener("click", runQuery);
  $("#q4-fix").addEventListener("click", () => { const t = $("#q4-tb"); t.textContent = "dbo.invoices"; t.className = "q-tb"; q4Fixed = true; runQuery(); });
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(); }));

  window.pvShow = (k) => {
    clearTimeout(timer);
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { sets: "q2", "sets-2": "q2", "guard-confirm": "q2", "guard-pass": "q2", messages: "q3", error: "q4", "paged-noorder": "q5" }[k] || "q1";
    off.q1 = { paged: 20, "paged-none": 40 }[k] ?? 0;
    rset = k === "sets-2" ? 1 : 0;
    sub = k === "messages" ? "messages" : "results";
    if (k === "error") { q4Fixed = false; const t = $("#q4-tb"); t.textContent = "dbo.invoice"; t.className = "q-err"; }
    state = { running: "loading", cancelled: "cancelled", error: "error", lost: "lost", "paged-none": "nomore" }[k] || "full";
    const dlg = { "guard-confirm": "guard-confirm-dlg", "guard-pass": "guard-pass-dlg" }[k];
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = d.id !== dlg; });
    render();
  };
