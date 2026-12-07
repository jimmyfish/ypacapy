  // Elasticsearch console: Query 1 to 5 are tabs on this page; orders opens the index tab.
  // A search's hits show as JSON (documents, as cards that fold) or Table; Response is the whole body as the server sent
  // it. An aggregation shows its buckets the same way; _cat shows as a table or as its own text. The pick is kept across
  // tabs, and falls back when a tab's response has no such view.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", as = "json", q3Fixed = false;
  const NAMES = { q1: ["Big orders", "Saved queries / Reports"], q2: ["Revenue per day", "Saved queries / Reports"], q3: ["Query 3", "Not saved"], q4: ["Old orders", "Saved queries / Ops"], q5: ["Query 5", "Not saved"] };
  // [status, took, what came back]
  const META = { q1: ["200 OK", "took 12 ms", "8 hits"], q2: ["200 OK", "took 31 ms", "10 buckets"], q4: ["200 OK", "took 842 ms", "3,120 deleted"], q5: ["200 OK", "4 ms", "6 indices"] };
  const VIEWS = { q1: ["json", "table", "raw"], q2: ["json", "table", "raw"], q5: ["table", "raw"] };
  const MSGS = {
    q1: ["200 OK, 8 hits in 12 ms, from logs_prod (Elasticsearch 8.15.1, cluster logs-prod)", "The request set its own size, so ypacapy sent it as written."],
    q2: ["200 OK, 10 buckets in 31 ms, from logs_prod (Elasticsearch 8.15.1, cluster logs-prod)", "size 0: the search returned buckets and no hits."],
    q5: ["200 OK in 4 ms, from logs_prod (Elasticsearch 8.15.1, cluster logs-prod)", "_cat answers in text. ?v added the header row the table reads its columns from."],
  };
  const restState = (t) => (t === "q3" && !q3Fixed ? "error" : t === "q4" ? "idle" : "full");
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
    // "Go to a column" only means something in Table
    $$('.res-actions [data-menu$="-cols"]').forEach((b) => { b.closest(".menu-anchor").hidden = v !== "table"; });
    $(".res-tools").hidden = sub === "messages" || state !== "full";
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const m = META[tab] || [];
    const meta = { full: ["ok", ...m], written: ["ok", ...m], empty: ["ok", "200 OK", "took 3 ms", "0 hits"], error: ["fail", "400 Bad Request", "took 2 ms"], lost: ["fail", "No answer", "30 s"], loading: ["dim", "Running"], idle: ["dim", "Not run"] }[state];
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta.slice(2).filter(Boolean).map((x) => `<span class="dim">${x}</span>`).join("")}`;
    $("#r-n").textContent = state === "full" ? count(tab) : state === "empty" ? "0" : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    const msg = MSGS[tab] || MSGS.q1;
    $("#msg-1").textContent = msg[0]; $("#msg-2").textContent = msg[1];
  }
  $$(".tab[data-tab] .tab-main:not([data-href])").forEach((b) => b.addEventListener("click", () => { tab = b.closest(".tab").dataset.tab; state = restState(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  $$(".seg [data-as]").forEach((b) => b.addEventListener("click", () => { as = b.dataset.as; render(); }));

  // Write guard: _delete_by_query (Query 4) deletes; at Low Run asks to confirm, at Strict for the passphrase.
  // A GET, and a POST to a read endpoint (_search, _count, _msearch…), is a read and runs.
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
    // the fixed Query 3 matches nothing in the preview: it shows the empty answer
    timer = setTimeout(() => { state = tab === "q3" ? (q3Fixed ? "empty" : "error") : tab === "q4" ? "written" : "full"; render(); }, 700);
  }
  run.addEventListener("click", () => runQuery());
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = restState(tab); render(); });
  $("#reconnect").addEventListener("click", () => runQuery());
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  // Query 3: take the server's suggestion and run again
  const swap = (fixed) => { const el = $("#code-q3"); el.innerHTML = fixed ? el.dataset.fixed : el.dataset.orig; };
  $("#q3-fix").addEventListener("click", () => { swap(true); q3Fixed = true; tab = "q3"; runQuery(); });
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(true); }));

  window.pvShow = (k) => {
    clearTimeout(timer); sub = k === "messages" ? "messages" : "results";
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = true; });
    setLevel(k === "guard-pass" ? "strict" : "low");
    q3Fixed = false; swap(false);
    tab = { aggs: "q2", error: "q3", empty: "q3", "guard-confirm": "q4", "guard-pass": "q4", written: "q4", cat: "q5", "cat-raw": "q5" }[k] || "q1";
    as = k === "table" || k === "cat" ? "table" : k === "raw" || k === "cat-raw" ? "raw" : "json";
    state = { running: "loading", empty: "empty", lost: "lost", written: "written" }[k] || restState(tab);
    if (k === "empty") { q3Fixed = true; swap(true); state = "empty"; }
    render();
    if (k === "guard-confirm" || k === "guard-pass") ask();
    // the tree: hidden indices, the daily indices folded open, the filter with no match, the row menu
    window.elHidden(k === "hidden");
    const logs = $('#tree [data-group="idx/logs"]');
    if ((logs.getAttribute("aria-expanded") === "true") !== (k === "logs-open")) logs.click();
    const f = $("#tree-filter"); f.value = k === "tree-empty" ? "invoices" : ""; f.dispatchEvent(new Event("input"));
    const at = (el, dx, dy) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + dx, clientY: r.top + dy })); };
    if (k === "row-menu") setTimeout(() => { const row = $$("#tree .row").find((r) => $(".row-more", r) && r.offsetParent && /customers/.test(r.textContent)); if (row) at(row, 60, 10); });
  };
