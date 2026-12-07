  // ClickHouse (proposed): Query 1 to 5 are tabs on this page. The same query tab as PostgreSQL, over ClickHouse's HTTP
  // interface. What differs: the meta line says how much ClickHouse read to answer, Running shows read progress (rows read
  // of the rows it expects to read), Cancel is KILL QUERY on the query's id from a second request, ALTER … DELETE is a
  // mutation that finishes in the background, and the guard asks about OPTIMIZE and SYSTEM.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results";
  const NAMES = { q1: ["Top pages, last 7 days", "Saved queries / Traffic"], q2: ["Today's events", "Saved queries / Traffic"], q3: ["Query 3", "Not saved"], q4: ["Query 4", "Not saved"], q5: ["Query 5", "Not saved"] };
  const MS = { q1: "412 ms", q2: "86 ms", q3: "14 ms", q4: "3 min 12 s", q5: "4 ms" };
  const ROWS = { q1: "20", q2: "20" };
  // how much ClickHouse read to answer, from the response's statistics; a mutation or a SYSTEM statement reads nothing up front
  const READ = { q1: "read 182.3M rows", q2: "read 1.1M rows" };
  const FROM = "from clicks_prod (ClickHouse 25.8.9.20), database analytics";
  // [kind, text]: info is what ClickHouse says, note is ypacapy's, err an error
  const MSGS = {
    q1: () => [["note", `20 rows in 412 ms, ${FROM}`], ["info", "Read 182,340,112 rows, 2.31 GB"], ["note", "No limit of its own, so ypacapy added limit 20."]],
    q2: () => [["note", `20 rows in 86 ms, ${FROM}`], ["info", "Read 1,104,880 rows, 96.4 MB"], ["note", "user_id is UInt64. ClickHouse sends it as text, so every digit is kept."]],
    q3: () => [["info", "Ok."], ["note", `Mutation started in 14 ms, ${FROM}`], ["note", "ClickHouse finishes a mutation in the background. select * from system.mutations where not is_done shows it until it's done."]],
    q4: () => [["info", "Ok."], ["note", `Done in 3 min 12 s, ${FROM}`]],
    q5: () => [["info", "Ok."], ["note", `Done in 4 ms, ${FROM}`]],
  };
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3", "q4", "q5"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab === "q1" || tab === "q2", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab));
    });
    $(".res-tools").hidden = sub === "messages" || state !== "full" || !ROWS[tab];
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const meta = { full: ["ok", "OK", MS[tab]], memory: ["fail", "241", "2.8 s"], timeout: ["fail", "159", "30.0 s"], lost: ["fail", "Disconnected", "12.4 s"], loading: ["dim", "Running", ""], idle: ["dim", "Not run yet", ""], cancelled: ["dim", "Stopped", "6.1 s"] }[state];
    const extra = state === "full" ? [tab === "q1" ? "limit 20" : "", READ[tab] || ""].filter(Boolean) : [];
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${extra.map((x) => `<span class="dim">${x}</span>`).join("")}`;
    $("#r-n").textContent = state === "full" ? ROWS[tab] || "" : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    $("#ch-msgs").innerHTML = MSGS[tab]().map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  // read progress: ClickHouse reports rows read and the rows it expects to read; the bar is the share of those
  const TOTAL = 182.3;
  function progress(p) {
    const bar = $("#ch-prog"), done = TOTAL * p;
    bar.style.setProperty("--p", p.toFixed(3)); bar.setAttribute("aria-valuenow", String(Math.round(p * 100)));
    $("#ch-read").textContent = `Read ${done.toFixed(1)}M of ${TOTAL}M rows, ${Math.round(done * 12.7)} MB`;
  }
  let timer, tick;
  function stopTimers() { clearTimeout(timer); clearInterval(tick); }
  function go(next, ms = 1800) {
    if (state === "loading") return;
    sub = "results"; state = "loading"; render();
    let p = 0.04; progress(p);
    tick = setInterval(() => { p = Math.min(p + 0.11, 0.97); progress(p); }, 200);
    timer = setTimeout(() => { clearInterval(tick); state = next(); render(); }, ms);
  }
  function runQuery() { go(() => "full", tab === "q1" ? 1800 : 600); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { stopTimers(); tab = b.closest(".tab").dataset.tab; state = "full"; render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  $("#cancel").addEventListener("click", () => { stopTimers(); state = "cancelled"; render(); });
  $$("[data-rerun]").forEach((b) => b.addEventListener("click", runQuery));
  $("#reconnect").addEventListener("click", runQuery);
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(); }));

  window.pvShow = (k) => {
    stopTimers();
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { types: "q2", mutation: "q3", "guard-confirm": "q4", "guard-pass": "q5" }[k] || "q1";
    sub = k === "messages" ? "messages" : "results";
    // a guard ask comes before the run, so nothing shows under it yet
    state = { running: "loading", cancelled: "cancelled", memory: "memory", timeout: "timeout", lost: "lost", "guard-confirm": "idle", "guard-pass": "idle" }[k] || "full";
    const dlg = { "guard-confirm": "guard-confirm-dlg", "guard-pass": "guard-pass-dlg" }[k];
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = d.id !== dlg; });
    render();
    if (state === "loading") progress(0.26);
  };
