  // Oracle (proposed): Query 1 to 5 are tabs on this page. Same query tab as PostgreSQL and SQL Server; what differs is
  // the row limit (fetch first on the first page, offset … fetch next after it, after the query's own order by), a
  // script split at / with DBMS_OUTPUT in Messages, quoted names keeping their case, Oracle's types (DATE with a time,
  // CLOB, RAW, NUMBER to the digit) and Cancel (alter system cancel sql from a second session, or closing the query's
  // connection when the user can't run it).
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", q3Fixed = false, noPriv = false;
  const LIMIT = 20;
  const off = { q1: 0 };
  const PAGED = { q1: { pages: { 0: 20, 20: 14 } } };
  const NAMES = { q1: ["Open invoices", "Saved queries / Finance"], q2: ["Month-end preview", "Saved queries / Finance"], q3: ["Query 3", "Not saved"], q4: ["Balances since 2020", "Saved queries / Finance"], q5: ["Query 5", "Not saved"] };
  const ROWS = { q2: 6, q3: 3, q4: 8, q5: 5 };
  const MS = { q1: "24 ms", q2: "42 ms", q3: "6 ms", q4: "3.4 s", q5: "11 ms" };
  const FROM = "from erp_oracle (Oracle Database 19c, 19.27), service ERPPDB1, schema FINANCE";
  const ADDED = "No fetch first or offset of its own, so ypacapy added fetch first 20 rows only.";
  // [kind, text]: print is DBMS_OUTPUT, info is what Oracle says, note is ypacapy's, err an error
  const MSGS = {
    q1: () => off.q1 === 0
      ? [["note", `20 rows in 24 ms, ${FROM}`], ["note", ADDED]]
      : [["note", `14 rows in 27 ms, ${FROM}`], ["note", `Page 2: ypacapy ran it again with offset ${off.q1} rows fetch next 20 rows only, after your order by.`]],
    q2: () => [["note", "Split at / into 2 statements. A ; inside begin … end doesn't split."], ["note", "Statement 1 of 2: a PL/SQL block"], ["print", "Period 2026-11, as of 2026-12-08 10:06"], ["print", "Posting preview: 6 accounts, 0 warnings"], ["info", "PL/SQL procedure successfully completed."], ["note", "Statement 2 of 2"], ["note", `6 rows in 42 ms, ${FROM}`], ["note", ADDED], ["note", "ypacapy turns DBMS_OUTPUT on for every run and reads it back after each block."]],
    q3: () => (q3Fixed ? [["note", `3 rows in 6 ms, ${FROM}`], ["note", ADDED]] : [["err", "ORA-00942: table or view does not exist"], ["note", `At line 2, column 6. In 5 ms, ${FROM}`]]),
    q4: () => (state === "cancelled" ? [["info", "ORA-01013: user requested cancel of current operation"], ["note", "ypacapy sent alter system cancel sql '412, 38117' from a second session."]]
      : state === "closed" ? [["err", "ORA-01031: insufficient privileges"], ["note", "That was the cancel: this user can't run alter system cancel sql. ypacapy closed the query's connection instead."]]
      : state === "lost" ? [["err", "ORA-03113: end-of-file on communication channel"]]
      : [["note", `8 rows in 3.4 s, ${FROM}`], ["note", ADDED]]),
    q5: () => [["note", `5 rows in 11 ms, ${FROM}`], ["note", "It has a fetch first of its own, so ypacapy sent it as written."], ["note", "NOTE is a CLOB: a cell reads up to 1 MB of it, and the inspector says when there's more. NUMBER values show to the digit, never through a float."]],
  };
  const rest = (t) => (t === "q3" && !q3Fixed ? "error" : "full");
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3", "q4", "q5"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab !== "q3" && tab !== "q5", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab) && (!s.dataset.page || Number(s.dataset.page) === (off[tab] ?? 0)));
    });
    const shows = state === "full";
    $(".res-tools").hidden = sub === "messages" || !shows;
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const p = PAGED[tab], rows = p && shows ? p.pages[off[tab] ?? 0] ?? 0 : ROWS[tab] ?? 0;
    const meta = { full: ["ok", "OK", tab === "q1" && off.q1 ? "27 ms" : MS[tab]], error: ["fail", "Error", "5 ms"], lost: ["fail", "Disconnected", "12.8 s"], loading: ["dim", "Running", ""], cancelled: ["dim", "Stopped", "6.4 s"], closed: ["dim", "Stopped", "6.2 s"] }[state];
    const lim = shows && tab !== "q5" ? (p && off[tab] ? `offset ${off[tab]}` : `fetch first ${LIMIT}`) : "";
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${lim ? `<span class="dim">${lim}</span>` : ""}`;
    $("#r-n").textContent = shows ? String(rows) : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    const pg = $("#q-pager");
    pg.hidden = !p || sub !== "results" || !shows;
    $("#q-refresh").hidden = !p || !shows;
    if (!pg.hidden) {
      const o = off[tab] ?? 0;
      $("#q-range").textContent = rows ? `${o + 1} – ${o + rows}` : "No more rows";
      $("#q-hint").hidden = true;
      $("#q-prev").disabled = o === 0;
      $("#q-next").disabled = rows < LIMIT;
    }
    $("#or-msgs").innerHTML = MSGS[tab]().map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  let timer;
  function go(next, ms = 700) { if (state === "loading") return; sub = "results"; state = "loading"; render(); timer = setTimeout(() => { state = next(); render(); }, ms); }
  function page(o) { off.q1 = Math.max(0, o); go(() => "full", 500); }
  $("#q-prev").addEventListener("click", () => page(off.q1 - LIMIT));
  $("#q-next").addEventListener("click", () => page(off.q1 + LIMIT));
  $("#q-refresh").addEventListener("click", () => page(off.q1));
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { tab = b.closest(".tab").dataset.tab; state = rest(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  // the PL/SQL block in Query 2 is a guard kind: with a Security level set it asks first (see the bar's Low and Strict)
  function runQuery() { if (tab === "q1") off.q1 = 0; go(() => rest(tab), tab === "q4" ? 1600 : 700); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = noPriv ? "closed" : "cancelled"; render(); });
  $$("[data-rerun]").forEach((b) => b.addEventListener("click", runQuery));
  $("#reconnect").addEventListener("click", runQuery);
  // Drop the quotes: "invoices" becomes invoices, which Oracle reads as INVOICES
  $("#q3-fix").addEventListener("click", () => { const t = $("#q3-tb"); t.textContent = "invoices"; t.className = "q-tb"; q3Fixed = true; runQuery(); });
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(); }));

  // the tree: open or close a group by its path, as a click would
  const setOpen = (path, open) => {
    const g = $(`#tree [data-group="${path}"]`);
    if (g && (g.getAttribute("aria-expanded") === "true") !== open) g.click();
  };

  window.pvShow = (k) => {
    clearTimeout(timer);
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { script: "q2", messages: "q2", "guard-confirm": "q2", "guard-pass": "q2", error: "q3", types: "q5", running: "q4", cancelled: "q4", "cancel-closed": "q4", lost: "q4" }[k] || "q1";
    off.q1 = k === "paged" ? 20 : 0;
    sub = k === "messages" ? "messages" : "results";
    noPriv = k === "cancel-closed";
    if (k === "error") { q3Fixed = false; const t = $("#q3-tb"); t.textContent = '"invoices"'; t.className = "q-err"; }
    state = { running: "loading", cancelled: "cancelled", "cancel-closed": "closed", lost: "lost" }[k] || rest(tab);
    const dlg = { "guard-confirm": "guard-confirm-dlg", "guard-pass": "guard-pass-dlg" }[k];
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = d.id !== dlg; });
    setOpen("oracle", k === "system");
    render();
  };
