  // Index tab: documents under the query box, as JSON (the default: they are documents) or Table; the mapping; the
  // settings. Run reads the first page again: GET orders/_search with the query, sort, _source and size, track_total_hits
  // off. The query is read here first, so broken JSON never reaches the server.
  const run = $("#run"), where = $("#where"), sort = $("#sort"), proj = $("#proj");
  const grow = (t) => { t.rows = Math.min(8, Math.max(1, t.value.split("\n").length)); };
  const boxes = [where, proj, sort];
  boxes.forEach((t) => { t.addEventListener("input", () => grow(t)); grow(t); });
  let view = "docs", state = "full", as = "json", from = 0;
  // Options (sort, _source, size) start folded; the count says how many are set while they are hidden
  const more = $("#mq-more"), optRows = [$("#mq-opts"), $("#mq-paging")];
  const setCount = () => [proj.value.trim(), sort.value.trim(), $("#limit").value.trim() !== "20"].filter(Boolean).length;
  function setOpts(open) {
    if (open !== undefined) { more.setAttribute("aria-expanded", String(open)); optRows.forEach((r) => { r.hidden = !open; }); if (open) boxes.forEach(grow); }
    const n = setCount(), badge = $("#mq-set");
    badge.textContent = n; badge.hidden = !n || more.getAttribute("aria-expanded") === "true";
    badge.title = `${n} option${n > 1 ? "s" : ""} set`;
  }
  more.addEventListener("click", () => { const open = more.getAttribute("aria-expanded") !== "true"; setOpts(open); if (open) sort.focus(); });
  [proj, sort, $("#limit")].forEach((f) => f.addEventListener("input", () => setOpts()));
  // The pager: "1 – 20 of N". With no query N is _cat's docs.count (~, nothing is counted). With a query N is unknown
  // until asked: "count" sends one _count with the query, and the number holds until the query changes.
  let counted = null, counting = false, countedFor = "";
  const noQuery = () => /^\s*(\{\s*"match_all"\s*:\s*\{\s*\}\s*\})?\s*$/.test(where.value);
  function pager() {
    const el = $("#t-pager"), range = `${from + 1} – ${from + 20} of `;
    if (state !== "full") { el.textContent = ""; return; }
    if (noQuery()) el.innerHTML = `${range}<span class="pager-est" title="docs.count from _cat/indices, not counted">~48,213</span>`;
    else if (counting) el.innerHTML = `${range}<span class="spinner spinner--sm" aria-label="Counting"></span>`;
    else if (counted !== null && countedFor === where.value) el.textContent = range + counted.toLocaleString("en-US");
    else el.innerHTML = `${range}<button type="button" class="link pager-count" title="Count the documents this query matches: one _count on logs_prod">count</button>`;
    $(".pager-count", el)?.addEventListener("click", () => {
      counting = true; pager();
      setTimeout(() => { counting = false; counted = 6312; countedFor = where.value; pager(); }, 600);
    });
    $("#t-prev").disabled = from === 0;
  }
  function render() {
    $$(".subtab[data-view]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.view === view)));
    $$(".response .state").forEach((s) => { s.hidden = view !== "docs" || s.dataset.when !== state; });
    $$("[data-view-of]").forEach((s) => { if (!s.classList.contains("state")) s.hidden = s.dataset.viewOf !== view; });
    $$(".as-pane").forEach((p) => { p.hidden = p.dataset.as !== as; });
    $$(".seg [data-as]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.as === as)));
    $$('.res-actions [data-menu$="-cols"]').forEach((b) => { b.closest(".menu-anchor").hidden = as !== "table"; });
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy || view !== "docs";
    state === "bad" ? where.setAttribute("aria-invalid", "true") : where.removeAttribute("aria-invalid");
    $("#t-n").textContent = state === "empty" ? "0" : "~48k";
    $("#t-ms").textContent = busy ? "reading" : "9 ms";
    pager();
    $("#t-refresh").disabled = busy;
  }
  $$(".subtab[data-view]").forEach((s) => s.addEventListener("click", () => { view = s.dataset.view; if (state === "loading") state = "full"; render(); }));
  $$(".seg [data-as]").forEach((b) => b.addEventListener("click", () => { as = b.dataset.as; render(); }));
  // a stand-in for the app's parser: brackets must pair, and a key needs a colon before its value
  const valid = (v) => { let d = 0; for (const ch of v.replace(/"(?:[^"\\]|\\.)*"/g, '""')) { d += "{[".includes(ch) ? 1 : "}]".includes(ch) ? -1 : 0; if (d < 0) return false; } return d === 0 && !/"\s+"/.test(v); };
  function reload(at = 0) {
    if (state === "loading") return;
    view = "docs";
    if (!valid(where.value) || (sort.value && !valid(sort.value)) || (proj.value && !valid(proj.value))) { state = "bad"; render(); return; }
    // from + size past index.max_result_window: Elasticsearch would refuse it, so ypacapy says so without sending
    if (at + 20 > 10000 && !sort.value.trim()) { from = at; state = "deep"; render(); return; }
    from = at; state = "loading"; render();
    setTimeout(() => { state = /"lost"/.test(where.value) ? "empty" : /"lots"/.test(where.value) ? "server" : "full"; render(); }, 500);
  }
  run.addEventListener("click", () => reload());
  $("#t-refresh").addEventListener("click", () => reload(from));
  $("#t-next").addEventListener("click", () => reload(from + 20));
  $("#t-prev").addEventListener("click", () => reload(Math.max(0, from - 20)));
  $$("[data-row-pick]").forEach((x) => x.addEventListener("change", () => { $("[data-row-face]", x.parentElement).textContent = Number(x.value).toLocaleString("en-US"); reload(); }));
  $("#limit").addEventListener("keydown", (e) => { if (e.key === "Enter") reload(); });
  $("#mq-reset").addEventListener("click", () => { where.value = ""; proj.value = sort.value = ""; $("#limit").value = "20"; boxes.forEach(grow); setOpts(); reload(); });
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); reload(); } });
  $("#t-clear").addEventListener("click", () => { where.value = ""; grow(where); reload(); where.focus(); });
  $("#t-add-sort").addEventListener("click", () => { setOpts(true); sort.value = '[{ "created_at": "desc" }, { "order_id": "asc" }]'; grow(sort); setOpts(); sort.focus(); });
  $("#set-refresh").addEventListener("click", () => {});

  window.pvShow = (k) => {
    view = ["mapping", "settings"].includes(k) ? k : "docs";
    as = k === "table" ? "table" : "json";
    if ($("#guard-btn")?.dataset.level !== "low") $('[data-guard="low"]')?.click();
    where.value = k === "query" ? '{ "term": { "status": "paid" } }' : k === "no-match" ? '{ "term": { "status": "Paid" } }'
      : k === "bad-query" ? '{ "term": { "status" "paid" } }' : k === "server-error" ? '{ "range": { "total": { "gte": "lots" } } }'
      : k === "options" ? '{\n  "bool": {\n    "filter": [\n      { "term": { "status": "shipped" } },\n      { "range": { "created_at": { "gte": "now-7d/d" } } }\n    ]\n  }\n}' : "";
    sort.value = k === "options" ? '[{ "created_at": "desc" }]' : "";
    proj.value = k === "options" ? '["order_id", "status", "total", "customer.email"]' : "";
    boxes.forEach(grow);
    setOpts(k === "options");
    from = k === "deep" ? 10000 : 0;
    state = { "no-match": "empty", loading: "loading", "bad-query": "bad", "server-error": "server", deep: "deep" }[k] || "full";
    counting = false; counted = k === "query" ? 6312 : null; countedFor = where.value;
    render();
  };
