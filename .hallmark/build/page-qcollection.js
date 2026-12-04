  // Collection tab: points under the find bar, as cards (the default: a point is a payload and its vectors) or Table;
  // the collection's info; its payload indexes. Run reads the first page again. Browse is a scroll with the filter,
  // in id order. Similar to and Vector are one points/query: by a point's id (Qdrant uses that point's own vector) or
  // by a pasted vector, with the same filter, best first. The filter, the vector's length and the JSON are checked
  // here first, so a broken one never reaches the server.
  const run = $("#run"), where = $("#where"), proj = $("#proj"), order = $("#order"), thr = $("#thr"), point = $("#qd-point"), vec = $("#qd-vec"), using = $("#using");
  const grow = (t) => { t.rows = Math.min(t === vec ? 3 : 8, Math.max(1, t.value.split("\n").length)); };
  const boxes = [where, proj, order, vec];
  boxes.forEach((t) => { t.addEventListener("input", () => grow(t)); grow(t); });
  let view = "points", state = "full", as = "json", mode = "browse", pset = "browse", from = 0, indexed = false;
  const SIZE = { text: 768, image: 512 };

  // the mode: Browse has order_by; Similar to and Vector have the point or the vector, using, and a score floor
  function setMode(m) {
    mode = m;
    $$(".qd-mode [data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
    $("#qd-target").hidden = m === "browse";
    $$("[data-for-mode]").forEach((el) => { el.hidden = el.dataset.forMode !== m; });
    order.closest(".mq-field").hidden = m !== "browse";
    $(".qd-thr").hidden = m === "browse";
    setOpts();
  }
  $$(".qd-mode [data-mode]").forEach((b) => b.addEventListener("click", () => { setMode(b.dataset.mode); (mode === "similar" ? point : mode === "vector" ? vec : where).focus(); }));

  // Options start folded; the badge says how many are set while they are hidden
  const more = $("#mq-more"), optRows = [$("#mq-opts"), $("#mq-paging")];
  const setCount = () => [proj.value.trim(), mode === "browse" && order.value.trim(), mode !== "browse" && thr.value.trim(), $("#with-vec").checked, $("#limit").value.trim() !== "20"].filter(Boolean).length;
  function setOpts(open) {
    if (open !== undefined) { more.setAttribute("aria-expanded", String(open)); optRows.forEach((r) => { r.hidden = !open; }); if (open) boxes.forEach(grow); }
    const n = setCount(), badge = $("#mq-set");
    badge.textContent = n; badge.hidden = !n || more.getAttribute("aria-expanded") === "true";
    badge.title = `${n} option${n > 1 ? "s" : ""} set`;
  }
  more.addEventListener("click", () => { const open = more.getAttribute("aria-expanded") !== "true"; setOpts(open); if (open) proj.focus(); });
  [proj, order, thr, $("#limit")].forEach((f) => f.addEventListener("input", () => setOpts()));
  // vectors on: every page carries them, so every card shows them read
  $("#with-vec").addEventListener("change", () => { setOpts(); reload(); });

  // The pager. Browse with no filter: "of ~24,812", the collection's points_count. Browse with a filter: unknown until
  // asked; "count" sends one points/count with exact: false, so it reads the index, not every point, and says "~".
  // A page shorter than the limit is the last one: next_page_offset came back null. A search is best first.
  let counted = null, counting = false, countedFor = "";
  const noFilter = () => !where.value.trim();
  const pane = () => $(`.as-pane[data-set="${pset}"][data-as="${as}"]`);
  const shownN = () => { const p = pane(); return p ? $$(".jv-doc:not([hidden])", p).length || $$("tbody tr", p).length : 0; };
  function pager() {
    const el = $("#t-pager"), n = shownN(), range = `${from + 1} – ${from + n}`;
    $("#t-prev").disabled = from === 0;
    if (state !== "full") { el.textContent = ""; return; }
    const last = pset === "filter" || pset === "similar";
    $("#t-next").disabled = last;
    $("#t-next").title = mode === "browse" ? "Next page: the scroll from next_page_offset" : "Next page: the same search, offset by the limit";
    if (pset === "similar") { el.textContent = `${range}, best first`; el.title = thr.value.trim() ? `Every point scoring ${thr.value.trim()} or more` : ""; return; }
    el.title = "";
    if (noFilter()) el.innerHTML = `${range} of <span class="pager-est" title="points_count from GET collections/products. Qdrant calls it approximate">~24,812</span>`;
    else if (last) el.textContent = `${range}, every match`;
    else if (counting) el.innerHTML = `${range} of <span class="spinner spinner--sm" aria-label="Counting"></span>`;
    else if (counted !== null && countedFor === where.value) el.textContent = `${range} of ~${counted.toLocaleString("en-US")}`;
    else el.innerHTML = `${range} of <button type="button" class="link pager-count" title="Count the points this filter matches: one points/count on vectors_prod, exact: false">count</button>`;
    $(".pager-count", el)?.addEventListener("click", () => {
      counting = true; pager();
      setTimeout(() => { counting = false; counted = 3118; countedFor = where.value; pager(); }, 600);
    });
  }
  function render() {
    $$(".subtab[data-view]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.view === view)));
    $$(".response .state").forEach((s) => { s.hidden = view !== "points" || s.dataset.when !== state; });
    $$(".structure[data-view-of]").forEach((s) => { s.hidden = s.dataset.viewOf !== view; });
    $$(".as-pane").forEach((p) => { p.hidden = p.dataset.as !== as || p.dataset.set !== pset; });
    $$(".seg [data-as]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.as === as)));
    $$('.res-actions [data-menu$="-cols"]').forEach((b) => { b.closest(".menu-anchor").hidden = as !== "table"; });
    $$(".qd-point").forEach((p) => { if ($("#with-vec").checked) p.dataset.vread = "done"; });
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy || view !== "points";
    where.toggleAttribute("aria-invalid", state === "bad"); if (state === "bad") where.setAttribute("aria-invalid", "true");
    vec.toggleAttribute("aria-invalid", state === "dim"); if (state === "dim") vec.setAttribute("aria-invalid", "true");
    $("#t-n").textContent = state === "empty" ? "0" : "~24.8k";
    $("#t-ms").textContent = busy ? "reading" : pset === "similar" ? "17 ms" : "11 ms";
    $("#t-reading").textContent = `vectors_prod, POST collections/products/points/${mode === "browse" ? "scroll" : "query"}, limit ${$("#limit").value || 20}`;
    pager();
    $("#t-refresh").disabled = busy;
  }
  $$(".subtab[data-view]").forEach((s) => s.addEventListener("click", () => { view = s.dataset.view; if (state === "loading") state = "full"; render(); }));
  $$(".seg [data-as]").forEach((b) => b.addEventListener("click", () => { as = b.dataset.as; render(); }));
  // a stand-in for the app's parser: brackets must pair, and a key needs a colon before its value
  const valid = (v) => { let d = 0; for (const ch of v.replace(/"(?:[^"\\]|\\.)*"/g, '""')) { d += "{[".includes(ch) ? 1 : "}]".includes(ch) ? -1 : 0; if (d < 0) return false; } return d === 0 && !/"\s+"/.test(v); };
  const numbers = (v) => (v.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) || []).length;
  function reload(at = 0) {
    if (state === "loading") return;
    view = "points";
    if (!valid(where.value) || (proj.value && !valid(proj.value)) || (mode === "browse" && order.value && !valid(order.value))) { state = "bad"; render(); return; }
    if (mode === "similar" && !point.value.trim()) { point.setAttribute("aria-invalid", "true"); point.focus(); return; }
    point.removeAttribute("aria-invalid");
    // a dense vector's length is known from the collection's info: a wrong one never leaves the Mac
    if (mode === "vector" && SIZE[using.value] && numbers(vec.value) !== SIZE[using.value]) {
      const n = numbers(vec.value);
      $('.state[data-when="dim"] strong').textContent = `The vector has ${n.toLocaleString("en-US")} number${n === 1 ? "" : "s"}. ${using.value} takes ${SIZE[using.value]}`;
      state = "dim"; render(); return;
    }
    from = at; state = "loading"; render();
    setTimeout(() => {
      if (mode === "browse" && /"price"/.test(order.value) && !indexed) { state = "server"; render(); return; }
      pset = mode !== "browse" ? "similar" : noFilter() ? "browse" : "filter";
      state = mode === "browse" && /"Tees"/.test(where.value) ? "empty" : "full";
      render();
    }, 500);
  }
  run.addEventListener("click", () => reload());
  $("#t-refresh").addEventListener("click", () => reload(from));
  $("#t-next").addEventListener("click", () => reload(from + Number($("#limit").value || 20)));
  $("#t-prev").addEventListener("click", () => reload(Math.max(0, from - Number($("#limit").value || 20))));
  $$("[data-row-pick]").forEach((x) => x.addEventListener("change", () => { $("[data-row-face]", x.parentElement).textContent = Number(x.value).toLocaleString("en-US"); $("#limit").value = x.value; reload(); }));
  [$("#limit"), point, thr].forEach((x) => x.addEventListener("keydown", (e) => { if (e.key === "Enter") reload(); }));
  $("#mq-reset").addEventListener("click", () => { where.value = proj.value = order.value = vec.value = point.value = thr.value = ""; $("#with-vec").checked = false; $("#limit").value = "20"; boxes.forEach(grow); setMode("browse"); $$(".qd-point").forEach((p) => { delete p.dataset.vread; p.hidden = false; }); reload(); });
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); reload(); } });
  $("#t-clear").addEventListener("click", () => { where.value = ""; grow(where); reload(); where.focus(); });

  // a point's own actions: Read its vectors (one GET points/<id>), Copy one, Find similar (Similar to, by that
  // vector), Delete (points/delete on its id, through the write guard)
  const level = () => $("#guard-btn")?.dataset.level || "none";
  let doomed = null;
  const ask = (id) => { const dlg = $(id); dlg.hidden = false; $("input, button[type=submit]", dlg).focus(); };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-qd]"); if (!b) return;
    const card = b.closest(".qd-point");
    if (b.dataset.qd === "read") { card.dataset.vread = "busy"; setTimeout(() => { card.dataset.vread = "done"; }, 450); }
    if (b.dataset.qd === "copy-vec") { const t = b.textContent; b.textContent = "Copied"; setTimeout(() => { b.textContent = t; }, 900); }
    if (b.dataset.qd === "similar") { setMode("similar"); point.value = card.dataset.id; using.value = b.dataset.using || "text"; reload(); }
    if (b.dataset.qd === "delete") { doomed = card; if (level() === "none") card.hidden = true; else ask("#guard-point-dlg"); }
  });
  $("#t-make-index").addEventListener("click", () => ask("#guard-index-dlg"));
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $("#guard-point-dlg form").addEventListener("submit", (e) => { e.preventDefault(); e.target.closest(".backdrop").hidden = true; if (doomed) doomed.hidden = true; render(); });
  $("#guard-index-dlg form").addEventListener("submit", (e) => { e.preventDefault(); e.target.closest(".backdrop").hidden = true; indexed = true; reload(); });
  $("#set-refresh").addEventListener("click", () => {});

  window.pvShow = (k) => {
    view = ["info", "payload-index"].includes(k) ? k : "points";
    as = k === "table" ? "table" : "json";
    if ($("#guard-btn")?.dataset.level !== "low") $('[data-guard="low"]')?.click();
    $$("#guard-index-dlg, #guard-point-dlg").forEach((d) => { d.hidden = true; });
    $$(".qd-point").forEach((p) => { delete p.dataset.vread; p.hidden = false; });
    indexed = false;
    setMode(k === "similar" ? "similar" : k === "vector" || k === "bad-dim" ? "vector" : "browse");
    where.value = k === "filter" ? '{ "must": [{ "key": "in_stock", "match": { "value": false } }] }' : k === "no-match" ? '{ "must": [{ "key": "category", "match": { "value": "Tees" } }] }'
      : k === "bad-filter" ? '{ "must": [{ "key" "category", "match": { "value": "tees" } }] }' : "";
    point.value = k === "similar" ? window.QSEED : "";
    vec.value = k === "vector" ? `[${window.QPASTE}]` : k === "bad-dim" ? "[0.0213, -0.0871, 0.1442, 0.0057]" : "";
    using.value = "text";
    order.value = k === "server-error" || k === "guard-index" ? '{ "key": "price", "direction": "asc" }' : "";
    proj.value = k === "options" ? '["name", "price", "in_stock"]' : "";
    thr.value = k === "similar" ? "0.7" : "";
    $("#with-vec").checked = false; $("#limit").value = "20";
    boxes.forEach(grow);
    setOpts(k === "options" || k === "server-error" || k === "guard-index" || k === "similar");
    from = 0;
    pset = k === "similar" || k === "vector" ? "similar" : k === "filter" ? "filter" : "browse";
    state = { "no-match": "empty", loading: "loading", "bad-filter": "bad", "bad-dim": "dim", "server-error": "server", "guard-index": "server" }[k] || "full";
    if (k === "bad-dim") $('.state[data-when="dim"] strong').textContent = "The vector has 4 numbers. text takes 768";
    counting = false; counted = null; countedFor = where.value;
    render();
    if (k === "vec-read") { const c = $$(`.as-pane[data-set="browse"] .qd-point`)[0]; c.dataset.vread = "done"; }
    if (k === "guard-index") ask("#guard-index-dlg");
    if (k === "guard-point") { doomed = $$(`.as-pane[data-set="browse"] .qd-point`)[0]; ask("#guard-point-dlg"); }
  };
