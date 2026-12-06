  // DuckDB (proposed): Query 1 to 6 are tabs on this page. The same query tab as PostgreSQL, on a .duckdb file opened
  // in-process. What differs: DuckDB's types (HUGEINT, DECIMAL, lists, structs) as DuckDB sends them, queries straight over
  // Parquet files, progress while it runs (DuckDB's own estimate), Cancel as an interrupt, the read-only open, extensions
  // never downloaded on their own, and the guard asking about COPY … TO and INSTALL/LOAD.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", ro = false, installed = false;
  const NAMES = { q1: ["Last week by country", "Saved queries / Traffic"], q2: ["December events", "Saved queries / Traffic"], q3: ["Query 3", "Not saved"], q4: ["Query 4", "Not saved"], q5: ["Query 5", "Not saved"], q6: ["Query 6", "Not saved"] };
  const MS = { q1: "38 ms", q2: "1.4 s", q3: "22 ms", q4: "2.1 s", q5: "1 ms", q6: "640 ms" };
  const ROWS = { q1: "20", q2: "8" };
  const FROM = "from funnels.duckdb (DuckDB v2.0.1), schema main";
  // [kind, text]: info is what DuckDB says, note is ypacapy's, err an error
  const MSGS = {
    q1: () => [["note", `20 rows in 38 ms, ${FROM}`], ["note", "No limit of its own, so ypacapy added limit 20."], ["note", "sessions is HUGEINT (sum of a BIGINT). It comes through as text, so every digit is kept."]],
    q2: () => [["note", `8 rows in 1.4 s, ${FROM}`], ["note", "A group by returns 8 rows here, so the limit ypacapy added changed nothing."]],
    q3: () => [["info", "186 rows copied"], ["note", `Done in 22 ms, ${FROM}`], ["note", "Wrote ~/Desktop/dec_traffic.csv."]],
    q4: () => [["info", "httpfs installed from extensions.duckdb.org (v2.0.1, signed)"], ["info", "httpfs loaded"], ["note", `Done in 2.1 s, ${FROM}`]],
    q5: () => [["err", 'Invalid Input Error: Cannot execute statement of type "UPDATE" on database "funnels" which is attached in read-only mode!'], ["note", "This connection opens the file read only."]],
    q6: () => (installed
      ? [["note", `100 rows in 640 ms, ${FROM}`], ["info", "Read over https with httpfs"]]
      : [["err", "Missing Extension Error: File https://data.capy.id/exports/signups.parquet requires the extension httpfs to be loaded"], ["note", "Extensions aren't installed on their own on this connection."]]),
  };
  const rest = (t) => (t === "q5" ? "readonly" : t === "q6" && !installed ? "extension" : "full");
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3", "q4", "q5", "q6"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab === "q1" || tab === "q2", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $("#dk-ro").hidden = !ro;
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab));
    });
    $(".res-tools").hidden = sub === "messages" || state !== "full" || !ROWS[tab];
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const meta = { full: ["ok", "OK", MS[tab]], readonly: ["fail", "Read only", "1 ms"], extension: ["fail", "Extension", "4 ms"], loading: ["dim", "Running", ""], idle: ["dim", "Not run yet", ""], cancelled: ["dim", "Stopped", "3.2 s"] }[state];
    const lim = (tab === "q1" || tab === "q2") && state === "full" ? "limit 20" : "";
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${lim ? `<span class="dim">${lim}</span>` : ""}`;
    $("#r-n").textContent = state === "full" ? ROWS[tab] || "" : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    $("#dk-msgs").innerHTML = MSGS[tab]().map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  // progress is DuckDB's own estimate, read about every 100 ms while the query runs; it can stall, so it's never a timer
  let timer, tick;
  const prog = $("#dk-prog"), read = $("#dk-read");
  function setProg(p) { prog.style.setProperty("--p", String(p / 100)); prog.setAttribute("aria-valuenow", String(p)); read.textContent = `${p}% done, by DuckDB's own estimate`; }
  function go(next, ms = 1600) {
    if (state === "loading") return;
    sub = "results"; state = "loading"; render();
    let p = 0; setProg(0); clearInterval(tick);
    tick = setInterval(() => { p = Math.min(96, p + 7); setProg(p); }, 110);
    timer = setTimeout(() => { clearInterval(tick); state = next(); render(); }, ms);
  }
  function runQuery() { go(() => rest(tab)); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { tab = b.closest(".tab").dataset.tab; ro = tab === "q5"; state = rest(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  // Cancel: an interrupt on the connection; DuckDB checks it between chunks, so it stops within milliseconds
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); clearInterval(tick); state = "cancelled"; render(); });
  $$("[data-rerun]").forEach((b) => b.addEventListener("click", runQuery));
  // Install httpfs from the error: it goes through the guard like a typed INSTALL
  $("#dk-install").addEventListener("click", () => { $("#guard-pass-dlg").hidden = false; });
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault(); f.closest(".backdrop").hidden = true;
    if (f.closest("#guard-pass-dlg") && tab === "q6") { installed = true; state = "idle"; render(); return; }
    runQuery();
  }));

  window.pvShow = (k) => {
    clearTimeout(timer); clearInterval(tick);
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { parquet: "q2", "guard-confirm": "q3", "guard-pass": "q4", readonly: "q5", extension: "q6" }[k] || "q1";
    ro = k === "readonly"; installed = false;
    sub = k === "messages" ? "messages" : "results";
    // a guard ask comes before the run, so nothing shows under it yet
    state = { running: "loading", cancelled: "cancelled", readonly: "readonly", extension: "extension", "guard-confirm": "idle", "guard-pass": "idle" }[k] || "full";
    const dlg = { "guard-confirm": "guard-confirm-dlg", "guard-pass": "guard-pass-dlg" }[k];
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = d.id !== dlg; });
    render();
    if (k === "running") setProg(38);
  };
