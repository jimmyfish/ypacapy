  // Qdrant console: Query 1 to 5 are tabs on this page; products opens the collection tab.
  // A search's or a scroll's points show as cards (Points) or Table; Response is the whole body as Qdrant sent it.
  // Collection info (Query 5) has only Response. The pick is kept across tabs, and falls back when a tab has no such view.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", as = "json";
  const NAMES = { q1: ["Like the black tee", "Saved queries / Catalogue"], q2: ["Every tee", "Saved queries / Catalogue"], q3: ["Query 3", "Not saved"], q4: ["Socks clean-up", "Saved queries / Ops"], q5: ["Query 5", "Not saved"] };
  // [status, round trip, what came back]
  const META = { q1: ["200 OK", "38 ms", "10 points"], q2: ["200 OK", "29 ms", "6 points"], q4: ["200 OK", "61 ms", "completed"], q5: ["200 OK", "24 ms", ""] };
  const VIEWS = { q1: ["json", "table", "raw"], q2: ["json", "table", "raw"], q5: ["raw"] };
  const MSGS = {
    q1: ["200 OK, 10 points in 38 ms, from vectors_prod (Qdrant 1.16.2)", "Qdrant's own time was 4 ms; the rest is the trip to us-east4."],
    q2: ["200 OK, 6 points in 29 ms, from vectors_prod (Qdrant 1.16.2)", "next_page_offset is null, so the scroll is done."],
    q5: ["200 OK in 24 ms, from vectors_prod (Qdrant 1.16.2)", "points_count is approximate, as Qdrant says. Count with exact: true reads every point."],
  };
  const restState = (t) => (t === "q3" ? "error" : t === "q4" ? "idle" : "full");
  const viewOf = (t) => { const v = VIEWS[t]; return !v ? as : v.includes(as) ? as : v[0]; };
  const count = (t) => {
    const st = $$(`.state[data-for="${t}"][data-as="${viewOf(t)}"]`)[0]; if (!st) return "";
    return String($$(".jv-doc", st).length || $$("tbody tr", st).length || "");
  };
  function render() {
    $$(".tab[data-tab]").forEach((t) => t.toggleAttribute("aria-current", t.dataset.tab === tab) && t.setAttribute("aria-current", "page"));
    ["q1", "q2", "q3", "q4", "q5"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab !== "q3" && tab !== "q5", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    const v = viewOf(tab);
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab) && (!s.dataset.as || s.dataset.as === v));
    });
    $$(".seg [data-as]").forEach((b) => { b.setAttribute("aria-pressed", String(b.dataset.as === v)); b.hidden = !(VIEWS[tab] || []).includes(b.dataset.as); });
    $$('.res-actions [data-menu$="-cols"]').forEach((b) => { b.closest(".menu-anchor").hidden = v !== "table"; });
    $(".res-tools").hidden = sub === "messages" || state !== "full";
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const m = META[tab] || [];
    const meta = { full: ["ok", ...m], written: ["ok", ...m], empty: ["ok", "200 OK", "12 ms", "0 points"], error: ["fail", "400 Bad Request", "9 ms"], lost: ["fail", "No answer", "30 s"], loading: ["dim", "Running"], idle: ["dim", "Not run"] }[state];
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta.slice(2).filter(Boolean).map((x) => `<span class="dim">${x}</span>`).join("")}`;
    $("#r-n").textContent = state === "full" && tab !== "q5" ? count(tab) : state === "empty" ? "0" : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    const msg = MSGS[tab] || MSGS.q1;
    $("#msg-1").textContent = msg[0]; $("#msg-2").textContent = msg[1];
  }
  $$(".tab[data-tab] .tab-main:not([data-href])").forEach((b) => b.addEventListener("click", () => { tab = b.closest(".tab").dataset.tab; state = restState(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  $$(".seg [data-as]").forEach((b) => b.addEventListener("click", () => { as = b.dataset.as; render(); }));

  // Write guard: points/delete (Query 4) deletes; at Low Run asks to confirm, at Strict for the passphrase.
  // Every GET, and a POST to a read endpoint (points/query, search, scroll, count, recommend, facet…), is a read and runs.
  const level = () => $("#guard-btn").dataset.level;
  const setLevel = (lvl) => $(`[data-guard="${lvl}"]`).click();
  function ask() {
    const dlg = $(level() === "strict" ? "#guard-pass-dlg" : "#guard-confirm-dlg");
    dlg.dataset.final = "true";
    dlg.hidden = false; $("input, button[type=submit]", dlg).focus();
  }
  let timer;
  function runQuery(confirmed = false) {
    if (state === "loading") return;
    if (tab === "q4" && !confirmed && level() !== "none") { ask(); return; }
    sub = "results"; state = "loading"; render();
    timer = setTimeout(() => { state = tab === "q3" ? "error" : tab === "q4" ? "written" : "full"; render(); }, 700);
  }
  run.addEventListener("click", () => runQuery());
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = restState(tab); render(); });
  $("#reconnect").addEventListener("click", () => runQuery());
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(true); }));

  window.pvShow = (k) => {
    clearTimeout(timer); sub = k === "messages" ? "messages" : "results";
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = true; });
    setLevel(k === "guard-pass" ? "strict" : "low");
    tab = { scroll: "q2", error: "q3", "guard-confirm": "q4", "guard-pass": "q4", written: "q4", info: "q5" }[k] || "q1";
    as = k === "table" ? "table" : k === "raw" || k === "info" ? "raw" : "json";
    state = { running: "loading", lost: "lost", written: "written" }[k] || restState(tab);
    render();
    if (k === "guard-confirm" || k === "guard-pass") ask();
    const f = $("#tree-filter"); f.value = k === "tree-empty" ? "invoices" : ""; f.dispatchEvent(new Event("input"));
    const at = (el, dx, dy) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + dx, clientY: r.top + dy })); };
    if (k === "row-menu") setTimeout(() => { const row = $$("#tree .row").find((r) => $(".row-more", r) && r.offsetParent && /support_kb/.test(r.textContent)); if (row) at(row, 60, 10); });
  };
