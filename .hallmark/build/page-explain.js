// EXPLAIN plan view (proposal, T30). Explain plans the statement at the cursor and the Plan tab draws it as a tree:
// each step's own cost (its total minus the steps under it) with its share of the plan, and the guessed rows. It
// opens on the costliest step, picked, its details on the right. Run with ANALYZE runs it to time each step: the
// tree then reads by time, and a row guess 5× off or more is flagged. A write's ANALYZE goes through the guard.
{
  const DATA = JSON.parse($("#xp-plans").textContent);
  const CONN = {
    pg: { conn: "shop_prod", e: "PG", ec: "postgres", engine: "Postgres", ver: "PostgreSQL 16.4", plan: "0.4 ms", exec: "9.4 ms" },
    my: { conn: "legacy_cms", e: "MY", ec: "mysql", engine: "MySQL", ver: "MySQL 8.0.36", plan: "1 ms", exec: "38 ms" },
    lite: { conn: "analytics.sqlite", e: "SQLITE", ec: "sqlite", engine: "SQLite", ver: "SQLite 3.46", plan: "under 1 ms" },
  };
  const TAB = { pg: ["Refunds by customer", "Saved queries / Reports"], del: ["Query 2", "Not saved"], idx: ["Query 3", "Not saved"], err: ["Query 4", "Not saved"], my: ["Query 1", "Not saved"], lite: ["Query 1", "Not saved"] };
  const NOTE = {
    pg: "Plain EXPLAIN: Postgres planned it. Nothing ran and no row was read. Costs are the planner's own units, not ms.",
    pgA: "EXPLAIN ANALYZE ran the query to time each step. Its rows weren't kept. A step's time is its own, the steps under it left out.",
    del: "Plain EXPLAIN: the DELETE was planned, not run. Nothing was deleted, so the guard didn't ask. Run with ANALYZE asks, times it and rolls it back.",
    delA: "EXPLAIN ANALYZE ran the DELETE inside a transaction and rolled it back. It would have deleted 1,204 rows of orders; none are gone.",
    my: "MySQL's tree, from EXPLAIN FORMAT=TREE (MySQL 8.0.16 or later). A step under a nested loop runs once per outer row; its cost here is for all of them.",
    lite: "SQLite's EXPLAIN QUERY PLAN says what it does, with no costs or row guesses. SCAN reads every row; SEARCH goes through an index.",
  };
  const FULL = /^(Seq Scan|Table scan|SCAN)$/;
  let plan = "pg", analyze = false, sub = "plan", state = "plan", as = "tree", picked = null, stale = false, timer, toastT;
  const folded = new Set();
  const eng = () => (plan === "del" || plan === "idx" || plan === "err" ? "pg" : plan);
  // the DELETE times faster than the refunds query; every other figure is the connection's
  const C = () => (plan === "del" ? { ...CONN.pg, exec: "7.6 ms", plan: "0.2 ms" } : CONN[eng()]);

  // the steps, flattened in order, with their own cost and time
  function steps() {
    const out = [];
    const walk = (nd, id, depth) => {
      const kidsTotal = nd.kids.reduce((a, k) => a + (k.cost ? k.cost[1] : 0), 0);
      out.push({ id, depth, nd, self: nd.cost ? Math.max(0, nd.cost[1] - kidsTotal) : null, ms: nd.a ? nd.a[0] : null, kids: nd.kids.length });
      nd.kids.forEach((k, i) => walk(k, `${id}.${i}`, depth + 1));
    };
    const root = DATA.plans[eng() === "pg" ? plan : eng()];
    // SQLite's plan has no root step of its own: its steps start at the top
    if (root.op === "QUERY PLAN") root.kids.forEach((k, i) => walk(k, String(i), 0)); else walk(root, "0", 0);
    return out;
  }
  const by = () => (analyze ? "ms" : "self");
  const top = (list) => (list[0].self === null && !analyze ? null : list.reduce((a, s) => (s[by()] > a[by()] ? s : a)));
  const f1 = (v) => (v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(1));
  const rows = (v) => (v === null ? "" : v === 0 ? "0" : `~${v < 10 ? v : Math.round(v).toLocaleString("en-US")}`);
  const off = (s) => { if (!analyze || !s.nd.a) return 0; const g = s.nd.rows, r = s.nd.a[1]; const x = r / Math.max(g, 1); return x >= 5 || x <= 0.2 ? x : 0; };
  const hiddenBy = (id) => [...folded].some((f) => id.startsWith(`${f}.`));
  const name = (nd) => `${esc(nd.op)}${nd.on ? ` <span class="xp-on">${esc(nd.on)}</span>` : ""}`;

  function head(list) {
    const c = C(), t = top(list);
    if (!t) {
      const scan = list.find((s) => FULL.test(s.nd.op));
      return `<p class="xp-top">${scan ? `<span class="xp-top-k">Full scan</span><button type="button" class="xp-top-name" data-xp-go="${scan.id}">${name(scan.nd)}</button><span class="xp-top-v">reads every row. SQLite gives no costs</span>` : '<span class="xp-top-k">No full scan. SQLite gives no costs</span>'}</p>`;
    }
    const sum = list.reduce((a, s) => a + (s[by()] ?? 0), 0);
    const pct = Math.round((t[by()] / sum) * 100);
    const figs = analyze
      ? [["Execution", c.exec], ["Planning", c.plan], ["Rows", (list[0].nd.a[1]).toLocaleString("en-US")]]
      : [["Total cost", f1(list[0].nd.cost[1])], ["Rows, guessed", rows(list[0].nd.rows) || "0"], ...(plan === "my" ? [] : [["Planning", c.plan]])];
    return `<p class="xp-top"><span class="xp-top-k">${analyze ? "Slowest step" : "Costliest step"}</span><button type="button" class="xp-top-name" data-xp-go="${t.id}">${name(t.nd)}</button><span class="xp-top-v"><strong>${pct}%</strong> of the ${analyze ? "time" : "cost"}</span></p>
      <dl class="sz-legend xp-figs">${figs.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  }
  function table(list) {
    const t = top(list), sum = list.reduce((a, s) => a + (s[by()] ?? 0), 0), costs = list[0].self !== null;
    const cols = analyze ? ["Rows, guessed", "Rows", "Loops", "Time"] : costs ? ["Rows, guessed", "Cost"] : [];
    $("#xp-thead").innerHTML = `<tr><th scope="col">Step</th>${cols.map((c) => `<th scope="col" class="num">${c}</th>`).join("")}${costs ? `<th scope="col" class="xp-share-h"><span class="sr-only">Share of the ${analyze ? "time" : "cost"}</span></th>` : ""}</tr>`;
    return list.filter((s) => !hiddenBy(s.id)).map((s) => {
      const nd = s.nd, x = off(s), v = s[by()] ?? 0, open = !folded.has(s.id);
      const caret = s.kids ? `<button type="button" class="xp-caret" aria-expanded="${open}" aria-label="${open ? "Fold" : "Unfold"} ${esc(nd.op)}" data-xp-fold="${s.id}">${ico("chevron-right")}</button>` : `<span class="xp-caret" aria-hidden="true"></span>`;
      const tags = `${t && t.id === s.id ? `<span class="xp-tag xp-tag--top">${analyze ? "slowest" : "costliest"}</span>` : ""}${FULL.test(nd.op) ? '<span class="xp-tag xp-tag--scan">full scan</span>' : ""}${!open ? `<span class="xp-tag">${s.kids} under it</span>` : ""}`;
      const cells = analyze
        ? [rows(nd.rows), `${nd.a[1].toLocaleString("en-US")}${x ? `<span class="xp-off" title="The planner guessed ${rows(nd.rows)}">${x >= 1 ? `×${Math.round(x)}` : `÷${Math.round(1 / x)}`}</span>` : ""}`, nd.a[2], `${nd.a[0].toFixed(1)} ms`]
        : costs ? [rows(nd.rows), f1(s.self)] : [];
      return `<tr data-id="${s.id}"${picked === s.id ? ' aria-selected="true"' : ""}><td class="xp-step"><span class="xp-in" style="--d:${s.depth}">${caret}<button type="button" class="xp-name" data-xp-pick="${s.id}">${name(nd)}</button>${tags}</span></td>${cells.map((c) => `<td class="num">${c}</td>`).join("")}${costs ? `<td class="xp-share"><span class="xp-bar${t && t.id === s.id ? " xp-bar--top" : ""}" style="--w:${sum ? ((v / sum) * 100).toFixed(1) : 0}%"></span></td>` : ""}</tr>`;
    }).join("");
  }
  function detail(list) {
    const s = list.find((x) => x.id === picked) ?? list[0], nd = s.nd;
    const kv = [];
    if (nd.cost) kv.push(["Cost of this step", f1(s.self)], ["With the steps under it", f1(nd.cost[1])], ["Rows, guessed", rows(nd.rows) || "0"]);
    if (analyze && nd.a) { kv.push(["Time", `${nd.a[0].toFixed(1)} ms`], ["Rows", nd.a[1].toLocaleString("en-US")], ["Loops", nd.a[2]]); if (nd.a[3]) kv.push(nd.a[3]); }
    const props = nd.props.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd><code>${esc(v)}</code></dd></div>`).join("");
    const x = off(s);
    return `<h3 class="xp-d-title">${name(nd)}</h3>${x ? `<p class="xp-d-warn">${ico("triangle-alert")}<span>Postgres guessed ${rows(nd.rows)} rows and got ${nd.a[1].toLocaleString("en-US")}. A plan built on a guess that far off can pick the wrong join. Running ANALYZE on the table refreshes the stats it guesses from.</span></p>` : ""}
      <dl class="xp-d">${kv.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}${props}</dl>`;
  }

  function render(moved) {
    const c = C(), planned = state === "plan";
    // the connection on the strip and the query line
    $$(".ptab--project").forEach((t) => { t.toggleAttribute("aria-current", t.textContent.includes(c.conn)); if (t.hasAttribute("aria-current")) t.setAttribute("aria-current", "page"); });
    const e = $("#xp-e"); e.textContent = c.e; e.className = `e e-${c.ec}`; $("#xp-conn").textContent = c.conn;
    $$("[data-xp-db]").forEach((x) => { x.hidden = eng() !== "pg"; });
    $$("pre[id^='xp-code-']").forEach((p) => { p.hidden = p.id !== `xp-code-${plan}`; });
    $("#q-name").textContent = TAB[plan][0]; $("#q-path").textContent = TAB[plan][1];
    $(".tab[data-tab='x1'] .name").textContent = TAB[plan][0];
    // tabs and states
    $$(".subtab[data-sub]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sub === sub)));
    const when = sub === "plan" ? (state === "analyzing" ? "explaining" : state) : sub;
    $$(".response > .state").forEach((x) => { x.hidden = x.dataset.when !== when; });
    $("#xp-tools").hidden = sub !== "plan" || !planned;
    // SQLite has no EXPLAIN ANALYZE; MySQL's (8.0.18+) reads the same, the preview only times Postgres
    $("#xp-analyze").hidden = eng() !== "pg";
    $("#xp-analyze").disabled = analyze;
    $$("[data-xp-as]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.xpAs === as)));
    const busy = state === "explaining" || state === "analyzing";
    $("#explain").toggleAttribute("aria-busy", state === "explaining"); $("#explain").disabled = busy; $("#run").disabled = busy;
    $("#xp-wait-t").textContent = state === "analyzing" ? `Running it on ${c.conn} to time each step` : `Planning on ${c.conn}`;
    $("#xp-wait-l").textContent = state === "analyzing" ? "Started 0.6 s ago. Its rows aren't kept" : "Only EXPLAIN. Nothing runs";
    $("#xp-cancel").hidden = state !== "analyzing";
    const meta = { plan: analyze ? ["ok", "OK", c.exec] : ["ok", "Planned", c.plan], explaining: ["dim", "Planning", ""], analyzing: ["dim", "Running", ""], error: ["fail", "Error", "2 ms"], "not-plannable": ["dim", "Not planned", ""] }[state];
    $("#r-meta").innerHTML = sub === "results" ? '<span class="dim">Not run</span>' : `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}`;
    $("#xp-msg").textContent = analyze ? `Ran in ${c.exec} on ${c.conn} (${c.ver}), with EXPLAIN ANALYZE. ${plan === "del" ? "Rolled back: nothing changed." : "Its rows weren't kept."}` : `Planned in ${c.plan} on ${c.conn} (${c.ver}). EXPLAIN only, nothing ran.`;
    if (!planned) return;
    const list = steps();
    if (!picked || !list.some((s) => s.id === picked)) picked = (top(list) ?? list.find((s) => FULL.test(s.nd.op)) ?? list[0]).id;
    $("#xp-stale").hidden = !stale;
    $("#xp-head").innerHTML = head(list);
    $("#xp-tree-view").hidden = as !== "tree";
    $("#xp-raw").hidden = as !== "raw";
    $("#xp-raw").textContent = DATA.raw[plan] ?? DATA.raw.pg;
    $("#xp-tree-view").classList.toggle("xp-split--nocost", list[0].self === null);
    const draw = () => { $("#xp-body").innerHTML = table(list); $("#xp-detail").innerHTML = detail(list); };
    // folding glides the rows under it, as the sidebar tree does
    if (moved) window.glide($$("#xp-body tr"), draw); else draw();
    $(".xp-note span").textContent = NOTE[`${plan === "del" ? "del" : eng()}${analyze && NOTE[`${plan === "del" ? "del" : eng()}A`] ? "A" : ""}`];
  }

  // picking a step, folding one, the keys
  $("#xp-body").addEventListener("click", (e) => {
    const f = e.target.closest("[data-xp-fold]"), p = e.target.closest("[data-xp-pick]");
    if (f) { const id = f.dataset.xpFold; folded.has(id) ? folded.delete(id) : folded.add(id); if (picked.startsWith(`${id}.`)) picked = id; render(true); $(`[data-xp-fold="${id}"]`)?.focus(); }
    else if (p) { picked = p.dataset.xpPick; render(); $(`[data-xp-pick="${picked}"]`)?.focus(); }
  });
  $("#xp-head").addEventListener("click", (e) => {
    const g = e.target.closest("[data-xp-go]"); if (!g) return;
    picked = g.dataset.xpGo; [...folded].forEach((f) => { if (picked.startsWith(`${f}.`)) folded.delete(f); });
    render(true); $(`[data-xp-pick="${picked}"]`)?.focus();
  });
  $("#xp-body").addEventListener("keydown", (e) => {
    const vis = $$("#xp-body tr").map((r) => r.dataset.id), i = vis.indexOf(picked);
    const go = (id) => { e.preventDefault(); picked = id; render(); $(`[data-xp-pick="${id}"]`)?.focus(); };
    if (e.key === "ArrowDown" && i < vis.length - 1) go(vis[i + 1]);
    else if (e.key === "ArrowUp" && i > 0) go(vis[i - 1]);
    else if (e.key === "ArrowLeft") { const has = $(`[data-xp-fold="${picked}"]`); if (has && !folded.has(picked)) { e.preventDefault(); folded.add(picked); render(true); $(`[data-xp-pick="${picked}"]`)?.focus(); } else if (picked.includes(".")) go(picked.replace(/\.\d+$/, "")); }
    else if (e.key === "ArrowRight" && folded.has(picked)) { e.preventDefault(); folded.delete(picked); render(true); $(`[data-xp-pick="${picked}"]`)?.focus(); }
  });

  // Explain, ANALYZE, the guard, copy, the Tree | Raw switch
  function explain() {
    clearTimeout(timer); sub = "plan"; analyze = false; stale = false; state = "explaining"; render();
    timer = setTimeout(() => { state = plan === "idx" ? "not-plannable" : plan === "err" ? "error" : "plan"; picked = null; render(); }, 600);
  }
  function runAnalyze() {
    clearTimeout(timer); state = "analyzing"; render();
    timer = setTimeout(() => { analyze = true; state = "plan"; picked = null; render(); }, 1100);
  }
  $("#explain").addEventListener("click", explain);
  $("#xp-again").addEventListener("click", explain);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.shiftKey && e.key.toLowerCase() === "e") { e.preventDefault(); explain(); } });
  $("#xp-analyze").addEventListener("click", () => { if (plan === "del") $("#xp-guard").hidden = false; else runAnalyze(); });
  $("#xp-cancel").addEventListener("click", () => { clearTimeout(timer); state = "plan"; render(); });
  const guard = $("#xp-guard");
  $$("#xp-guard .auth-actions .btn:not([type='submit'])").forEach((b) => b.addEventListener("click", () => { guard.hidden = true; }));
  $("#xp-guard form").addEventListener("submit", (e) => { e.preventDefault(); guard.hidden = true; runAnalyze(); });
  $("#run").addEventListener("click", () => { sub = "results"; render(); });
  $$(".subtab[data-sub]").forEach((b) => b.addEventListener("click", () => { sub = b.dataset.sub; render(); }));
  $$("[data-xp-as]").forEach((b) => b.addEventListener("click", () => { as = b.dataset.xpAs; render(); }));
  const toast = $("#xp-toast");
  const say = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 2400); };
  $("#xp-copy").addEventListener("click", () => say(`Copied the plan as ${C().engine} sent it${eng() === "pg" ? " (JSON)" : ""}`));

  window.pvShow = (k) => {
    clearTimeout(timer); clearTimeout(toastT); toast.hidden = true; guard.hidden = true; folded.clear();
    plan = { delete: "del", "delete-guard": "del", "delete-analyzed": "del", "not-plannable": "idx", error: "err", mysql: "my", sqlite: "lite" }[k] ?? "pg";
    analyze = k === "analyze" || k === "delete-analyzed"; sub = "plan"; as = k === "plan-raw" ? "raw" : "tree"; stale = k === "stale"; picked = null;
    state = { explaining: "explaining", "analyze-running": "analyzing", "not-plannable": "not-plannable", error: "error" }[k] ?? "plan";
    if (k === "plan-pick") picked = "0.0.0.0";
    if (k === "plan-fold") folded.add("0.0.0.0.1");
    render();
    if (k === "delete-guard") guard.hidden = false;
    if (k === "copied") say("Copied the plan as Postgres sent it (JSON)");
  };
}
