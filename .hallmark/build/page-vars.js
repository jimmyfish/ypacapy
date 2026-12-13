// Query variables (proposal, T33). Run on a statement with :name or ${name} opens the values form under Run; each
// field says how its value goes in as you type. ↵ (or Run) fills them in and runs; Esc or Cancel closes it.
// :name: a plain number as is, null as NULL, else quoted. Its switch puts it in as typed. ${name}: always as typed.
{
  const TAB = { orders: ["v1", "Orders for a customer", "Saved queries / Support"], del: ["v2", "Query 2", "Not saved"], plain: ["v3", "Query 3", "Not saved"], many: ["v4", "Sales report", "Saved queries / Reports"] };
  const NOTE = { orders: "The values stay with this saved query for next time.", del: "The values stay with this tab.", many: "The values stay with this saved query for next time." };
  const LAST = { customer_id: "4821", status: "refunded", since: "2026-11-01", order_by: "o.created_at desc", order_id: "90211",
    region: "APAC", country: "ID", city: "Jakarta", store_id: "12", channel: "online", category: "shoes", brand: "Capy", min_price: "10", max_price: "500", min_qty: "1", max_qty: "20",
    from: "2026-11-01", to: "2026-12-01", currency: "IDR", customer_tier: "gold", payment_method: "card", coupon: "null", warehouse: "3", courier: "jne", group_by: "s.city" };
  const LAST_MANY = { order_by: "revenue desc" };
  // past this many, the form packs its rows (name beside the field) and its list scrolls between the head and the buttons
  const MANY = 6;
  let q = "orders", sub = "results", shown = "idle", meta = null;
  const pop = $("#qv-pop"), runB = $("#run"), guard = $("#qv-guard");
  const rows = () => $$(`.qv-set[data-for="${q}"] .qv-row`);
  const input = (r) => $("input", r);
  const asTyped = (r) => r.hasAttribute("data-raw") || $(".qv-raw", r)?.getAttribute("aria-pressed") === "true";

  // how a value goes in: null when it can't (an empty :name)
  function goes(r) {
    const v = input(r).value;
    if (asTyped(r)) return v;
    if (v === "") return null;
    if (/^null$/i.test(v)) return "NULL";
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(v)) return v;
    return `'${v.replace(/'/g, "''")}'`;
  }
  function read(r, strict) {
    const g = goes(r), p = $(".qv-goes", r), bad = g === null && strict;
    r.toggleAttribute("data-bad", bad);
    input(r).setAttribute("aria-invalid", String(bad));
    const labels = ENUMS[r.dataset.enum], v = input(r).value;
    // while its list is open, a half-typed label is no mistake yet: the line waits until the list closes
    const off = labels && r !== eRow && g && g.startsWith("'") && !asTyped(r) && !labels.includes(v);
    const kind = asTyped(r) ? "code-xml" : g === null ? "braces" : g === "NULL" ? "circle-slash" : labels?.includes(v) ? "circle-dot" : g.startsWith("'") ? "type" : "hash";
    p.classList.toggle("qv-goes--warn", !!off);
    $(".qv-kind use", r).setAttribute("href", `#i-${kind}`);
    if (bad) p.innerHTML = "Needs a value. Type <code>null</code> for NULL";
    else if (g === null) p.textContent = "";
    else if (g === "") p.textContent = "Goes in as nothing";
    else if (off) p.innerHTML = `Goes in as <code>${esc(g)}</code>, not a value of ${esc(r.dataset.enum)}. Postgres will refuse it`;
    else p.innerHTML = `Goes in as <code>${esc(g)}${r.dataset.cast ? `<span class="qv-cast">::${r.dataset.cast}</span>` : ""}</code>${asTyped(r) && !r.hasAttribute("data-raw") ? ", as typed" : ""}`;
    return !bad;
  }

  function open(fill, focus = true) {
    $$(".qv-set").forEach((s) => { s.hidden = s.dataset.for !== q; });
    rows().forEach((r) => { input(r).value = fill ? LAST[r.dataset.v] : ""; const b = $(".qv-raw", r); if (b) b.setAttribute("aria-pressed", "false"); read(r, false); });
    $("#qv-note span").textContent = NOTE[q];
    pop.classList.toggle("qv-pop--many", rows().length > MANY);
    $("#qv-rows").scrollTop = 0;
    count();
    pop.hidden = false; runB.setAttribute("aria-expanded", "true");
    if (focus) { const first = rows().find((r) => !input(r).value) ?? rows()[0]; input(first).focus(); input(first).select(); }
  }
  // an enum's field: its labels under it as you focus or type (prefix matches first, then the rest that contain it, in
  // declared order). ↑↓ move, ↵ or a click picks, Esc closes the list only. Unlike the grid's enum cell, any text may stay:
  // null, as typed, or a label the type doesn't have (the line under the field says Postgres will refuse it)
  const ENUMS = { order_status: ["pending", "paid", "shipped", "refunded", "cancelled"] };
  const em = $("#qv-enum");
  let eRow = null, eAt = 0, eShown = [];
  function eDraw() {
    const vals = ENUMS[eRow.dataset.enum], v = input(eRow).value, s = v.trim().toLowerCase(), exact = vals.includes(v);
    const starts = s && !exact ? vals.filter((x) => x.toLowerCase().startsWith(s)) : vals;
    eShown = s && !exact ? [...starts, ...vals.filter((x) => !starts.includes(x) && x.toLowerCase().includes(s))] : vals;
    eAt = Math.min(eAt, Math.max(0, eShown.length - 1));
    $("#qv-enum-list").innerHTML = eShown.map((x, i) => `<button type="button" class="ac-item enum-item" role="option" id="qv-enum-${i}" data-v="${esc(x)}" tabindex="-1" aria-selected="${i === eAt}"${x === v ? ' aria-current="true"' : ""}><svg aria-hidden="true" class="ico enum-cur"><use href="#i-check"/></svg><span class="ac-name">${esc(x)}</span></button>`).join("");
    $("#qv-enum-count").textContent = s && !exact ? `${eShown.length} of ${vals.length}` : `${vals.length} values`;
    $("#qv-enum-none").hidden = eShown.length > 0;
    input(eRow).setAttribute("aria-activedescendant", eShown.length ? `qv-enum-${eAt}` : "");
    // under the field and as wide as it; the line under the field comes and goes, so it is placed on each draw
    const b = $(".qv-input", eRow).getBoundingClientRect();
    em.style.left = `${b.left}px`; em.style.top = `${b.bottom + 4}px`; em.style.width = `${b.width}px`;
  }
  function eOpen(r) {
    eRow = r; const v = input(r).value; eAt = Math.max(0, ENUMS[r.dataset.enum].indexOf(v));
    read(r, r.hasAttribute("data-bad")); eDraw(); em.hidden = false; input(r).setAttribute("aria-expanded", "true");
  }
  function eClose() { const r = eRow; if (!r) return; input(r).setAttribute("aria-expanded", "false"); em.hidden = true; eRow = null; read(r, r.hasAttribute("data-bad")); }
  function ePick(x) { const r = eRow; input(r).value = x; read(r, false); count(); eClose(); input(r).focus(); }
  $("#qv-rows").addEventListener("focusin", (e) => { const r = e.target.matches("input") && e.target.closest(".qv-row[data-enum]"); if (r && !asTyped(r)) eOpen(r); });
  $("#qv-rows").addEventListener("focusout", (e) => { if (eRow && e.target === input(eRow)) eClose(); });
  $("#qv-rows").addEventListener("scroll", eClose);
  em.addEventListener("mousedown", (e) => { const b = e.target.closest(".enum-item"); e.preventDefault(); if (b) ePick(b.dataset.v); });
  // ahead of the form's own ↵ (on to the next empty one): with the list open, the keys are the list's
  $("#qv-rows").addEventListener("keydown", (e) => {
    const r = e.target.closest(".qv-row[data-enum]"); if (!r || !e.target.matches("input") || asTyped(r)) return;
    if (!eRow && e.key === "ArrowDown") { e.preventDefault(); eOpen(r); return; }
    if (!eRow) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); eAt = Math.max(0, Math.min(eShown.length - 1, eAt + (e.key === "ArrowDown" ? 1 : -1))); eDraw(); $(`#qv-enum-${eAt}`)?.scrollIntoView({ block: "nearest" }); }
    else if (e.key === "Enter" && !e.metaKey && eShown.length && eShown[eAt] !== input(r).value) { e.preventDefault(); e.stopImmediatePropagation(); ePick(eShown[eAt]); }
    else if (e.key === "Escape") { e.stopPropagation(); eClose(); }
  }, true);

  // the head: how many it uses, how many still need a value, and what ↵ does now
  const empty = () => rows().filter((r) => goes(r) === null);
  function count() {
    const n = rows().length, e = empty().length, bad = rows().filter((r) => r.hasAttribute("data-bad")).length;
    const what = `${TAB[q][1]} uses ${n === 1 ? "one variable" : `${n} variables`}.`;
    $("#qv-sub").innerHTML = bad ? `${what} <span class="qv-left qv-left--bad">${bad} still need${bad === 1 ? "s" : ""} a value.</span>` : e ? `${what} <span class="qv-left">${e} still empty.</span> ↵ goes to the next one.` : `${what} ↵ runs it.`;
  }
  function close() { eClose(); pop.hidden = true; runB.setAttribute("aria-expanded", "false"); }

  // the filled SQL: what Messages shows, the values marked
  function filled() {
    const v = {}; rows().forEach((r) => { v[r.dataset.v] = goes(r); });
    const lines = $$(`#qv-code-${q} .l`).map((l) => l.innerHTML.replace(/<span class="q-v">(?::(\w+)|\$\{(\w+)\})<\/span>/g, (_, a, b) => `<span class="q-v q-v--in">${esc(v[a ?? b])}</span>`));
    return lines.map((l) => `<span class="l">${l}</span>`).join("");
  }
  function ran() {
    close();
    if (q === "many") { shown = "idle"; meta = ["ok", "OK", "212 ms"]; sub = "messages"; $("#qv-msg").innerHTML = `<span class="l">Ran in 212 ms on shop_prod. 1 row. Values filled in:</span><span class="l"> </span>${filled()}`; render(); return; }
    if (q === "del") { guard.hidden = false; $("#qv-guard .auth-btn--danger, #qv-guard .auth-btn--primary")?.focus(); return; }
    shown = q; meta = ["ok", "OK", q === "orders" ? "38 ms" : "4 ms"]; sub = "results";
    $("#qv-msg").innerHTML = `<span class="l">Ran in 38 ms on shop_prod. 3 rows. Values filled in:</span><span class="l"> </span>${filled()}<span class="l"> </span><span class="l q-c">History keeps it as it ran, values in.</span>`;
    render();
  }

  function render() {
    $$("pre[id^='qv-code-']").forEach((p) => { p.hidden = p.id !== `qv-code-${q}`; });
    $("#q-name").textContent = TAB[q][1]; $("#q-path").textContent = TAB[q][2];
    $$(".tab[data-tab^='v']").forEach((t) => { t.toggleAttribute("aria-current", t.dataset.tab === TAB[q][0]); if (t.hasAttribute("aria-current")) t.setAttribute("aria-current", "page"); });
    const n = (VARS_N[q] ?? 0);
    $("#qv-count").hidden = !n; $("#qv-count span").textContent = `${n} variable${n === 1 ? "" : "s"}`;
    $$(".subtab[data-sub]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sub === sub)));
    const when = sub === "messages" ? "messages" : shown;
    $$(".response > .state").forEach((x) => { x.hidden = x.dataset.when !== when; });
    $(".response .state[data-when='idle'] .es-line").textContent = n ? "This one has variables, so Run asks for their values first." : "Nothing to fill in here: Run runs it straight away.";
    const cnt = $("#r-n"); cnt.hidden = shown === "idle"; cnt.textContent = shown === "orders" ? "3" : "2";
    $("#r-meta").innerHTML = meta ? `<span class="${meta[0]}">${meta[1]}</span><span class="dim">${meta[2]}</span>` : '<span class="dim">Not run</span>';
    if (shown === "idle") $("#qv-msg").innerHTML = '<span class="l">Nothing ran yet.</span>';
  }
  const VARS_N = { orders: 4, del: 1, plain: 0, many: 22 };

  function run() {
    if (!pop.hidden) return $("#qv-form").requestSubmit();
    if (!VARS_N[q]) { shown = "plain"; meta = ["ok", "OK", "4 ms"]; sub = "results"; $("#qv-msg").innerHTML = '<span class="l">Ran in 4 ms on shop_prod. 2 rows. No variables in it, so nothing was asked.</span>'; render(); return; }
    open(shown !== "idle" || q === "del");
  }
  runB.addEventListener("click", run);
  $("#qv-count").addEventListener("click", () => (pop.hidden ? open(shown !== "idle") : close()));
  $("#qv-cancel").addEventListener("click", () => { close(); runB.focus(); });
  $("#qv-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const bad = rows().filter((r) => !read(r, true));
    count();
    if (bad.length) { bad[0].scrollIntoView({ block: "nearest" }); input(bad[0]).focus(); return; }
    ran();
  });
  $("#qv-rows").addEventListener("input", (e) => { const r = e.target.closest(".qv-row"); if (r) { read(r, r.hasAttribute("data-bad")); count(); if (r === eRow) { eAt = 0; eDraw(); } } });
  // ↵ in a field: on to the next empty one (after this one, then from the top); with none left, it runs. ⌘↵ always tries to run
  $("#qv-rows").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.metaKey || e.ctrlKey || !e.target.matches("input")) return;
    const all = rows(), here = all.indexOf(e.target.closest(".qv-row")), left = empty().filter((r) => r !== all[here]);
    if (!left.length) return;
    e.preventDefault();
    const next = left.find((r) => all.indexOf(r) > here) ?? left[0];
    next.scrollIntoView({ block: "nearest" }); input(next).focus();
  });
  $("#qv-rows").addEventListener("click", (e) => {
    const b = e.target.closest(".qv-raw"); if (!b) return;
    b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
    const r = b.closest(".qv-row"); read(r, r.hasAttribute("data-bad")); count(); input(r).focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !pop.hidden) { e.preventDefault(); close(); runB.focus(); }
    else if (e.metaKey && e.key === "Enter") { e.preventDefault(); run(); }
  });
  $$(".tab[data-tab^='v'] .tab-main").forEach((t) => t.addEventListener("click", () => { close(); q = Object.keys(TAB).find((k) => TAB[k][0] === t.closest(".tab").dataset.tab); shown = "idle"; meta = null; sub = "results"; render(); }));
  $$(".subtab[data-sub]").forEach((b) => b.addEventListener("click", () => { sub = b.dataset.sub; render(); }));
  $$("#qv-guard .auth-actions .btn:not([type='submit'])").forEach((b) => b.addEventListener("click", () => { guard.hidden = true; }));
  $("#qv-guard form").addEventListener("submit", (e) => {
    e.preventDefault(); guard.hidden = true;
    shown = "idle"; meta = ["ok", "OK", "3 ms"]; sub = "messages";
    $("#qv-msg").innerHTML = `<span class="l">DELETE 1 on shop_prod, 3 ms. Values filled in:</span><span class="l"> </span>${filled()}`;
    render();
  });

  window.pvShow = (k) => {
    close(); guard.hidden = true;
    q = k === "guard" ? "del" : k === "plain" ? "plain" : k.startsWith("many") ? "many" : "orders";
    shown = "idle"; meta = null; sub = "results"; render();
    if (k === "ask") open(false, false);
    if (k === "ask-filled" || k === "again") { if (k === "again") { shown = "orders"; meta = ["ok", "OK", "38 ms"]; render(); } open(true, false); }
    if (k === "ask-missing") { open(true, false); const r = $('.qv-row[data-v="status"]'); input(r).value = ""; read(r, true); }
    if (k === "as-typed") { open(true, false); const r = $('.qv-row[data-v="since"]'); input(r).value = "now() - interval '7 days'"; $(".qv-raw", r).setAttribute("aria-pressed", "true"); read(r, false); }
    if (k === "ran" || k === "ran-messages") { open(true, false); ran(); if (k === "ran-messages") { sub = "messages"; render(); } }
    if (k === "guard") { open(true, false); ran(); }
    if (k === "plain") run();
    const st = () => $('.qv-row[data-v="status"]');
    if (k === "enum") { open(true, false); eOpen(st()); }
    if (k === "enum-typed") { open(true, false); input(st()).value = "s"; read(st(), false); eOpen(st()); }
    if (k === "enum-off") { open(true, false); input(st()).value = "refundd"; read(st(), false); }
    const fillMany = (keep) => { open(false, false); rows().forEach((r) => { if (keep(r.dataset.v)) { input(r).value = LAST_MANY[r.dataset.v] ?? LAST[r.dataset.v]; read(r, false); } }); count(); };
    if (k === "many") fillMany((v) => ["group_by", "region", "country"].includes(v));
    if (k === "many-next") { fillMany((v) => !["city", "store_id", "brand", "min_qty", "currency", "courier"].includes(v) && !/^(max_|status|to$|order_by)/.test(v)); const r = $('.qv-row[data-v="channel"]'); r.scrollIntoView({ block: "nearest" }); input(r).focus(); }
    if (k === "many-missing") { fillMany((v) => !["min_qty", "customer_tier", "courier"].includes(v)); $("#qv-form").requestSubmit(); }
  };
}
