// Schema compare (proposal, T34). From and To are a connection / database / schema each; Compare reads both catalogs
// and lists what's only on one side, what changed and what's the same. Each change has a tick; the script under the
// detail is put together live from the ticked ones, in the order it runs. Drops start unticked. Nothing runs from
// here: Copy, Save as .sql…, Open in a console (a query tab on the To connection).
{
  const body = $(".cmp-body"), toast = $("#cmp-toast"), say = $("#cmp-say");
  let state = "full", dialect = "pg", picked = "orders", toastT = 0, copyT = 0, loadT = [];
  const main = () => $(`.cmp-main[data-dialect="${dialect}"]`);
  const pick = () => $(`.cmp-pick[data-pick-of="${dialect}"]`);
  const changes = (m = main()) => JSON.parse($("[data-changes]", m).textContent);
  const fromSel = () => $('[data-conn="from"]', pick()), toSel = () => $('[data-conn="to"]', pick());
  const note = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 2600); };
  const escH = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const cmt = (s) => `<span class="q-c">${escH(s)}</span>`;
  const kw = (s) => `<span class="q-k">${s.slice(0, -1)}</span>;`;

  // ---------- ticks: a change's own, its object's (all, some, none), and what a change needs ----------
  const box = (id, m = main()) => $(`[data-ch="${id}"]`, m);
  function setTick(id, on) {
    const m = main(), all = changes(m), c = all.find((x) => x.id === id);
    box(id, m).checked = on;
    if (on && c.needs) box(c.needs, m).checked = true;
    if (!on) all.filter((x) => x.needs === id).forEach((x) => { box(x.id, m).checked = false; });
  }
  function syncObjs() {
    const m = main(), all = changes(m);
    $$("[data-obj-tick]", m).forEach((t) => {
      const mine = all.filter((c) => c.obj === t.dataset.objTick), on = mine.filter((c) => box(c.id, m).checked).length;
      t.checked = on === mine.length; t.indeterminate = on > 0 && on < mine.length;
    });
  }

  // ---------- the script, for the ticked changes ----------
  const SECS = [["table", "New tables"], ["col", "Columns"], ["idx", "Indexes"], ["fk", "Foreign keys"], ["view", "Views"], ["cmt", "Comments"], ["drop", "Drops: these take their data with them"]];
  function script() {
    const m = main(), all = changes(m).filter((c) => box(c.id, m).checked);
    const F = fromSel().value, T = toSel().value, sch = dialect === "pg" ? "shop / public" : "cms / cms";
    const out = [[cmt(`-- Makes ${T} / ${sch} match ${F} / ${sch}`)], [cmt("-- Compared at 14:02. Nothing here has run.")]];
    const push = (html, k = "") => out.push([html, k]);
    const lines = (sec) => all.flatMap((c) => c.parts.filter(([s]) => s === sec).flatMap(([, , hl]) => [...(c.warn && sec === "col" ? [cmt(`-- Can fail on existing rows: see ${c.obj} in the list`)] : []), ...hl].map((h) => [h, c.drop ? "drop" : c.warn ? "warn" : ""])));
    if (!all.length) { push(""); push(cmt("-- Nothing ticked yet.")); return out; }
    if (dialect === "pg") {
      const ty = lines("type");
      if (ty.length) { push(""); push(cmt("-- Runs on its own first: Postgres can't use a new enum value in the transaction that adds it")); ty.forEach(([h, k]) => push(h, k)); }
      push(""); push(kw("begin;"));
    } else { push(cmt("-- MySQL commits each statement as it runs: if one fails, the ones above it stay done.")); }
    for (const [sec, title] of SECS) {
      const ls = lines(sec); if (!ls.length) continue;
      push(""); push(cmt(`-- ${title}`), sec === "drop" ? "drop" : ""); ls.forEach(([h, k]) => push(h, k));
    }
    if (dialect === "pg") { push(""); push(kw("commit;")); }
    return out;
  }
  function renderScript() {
    const m = main(), out = script(), pre = $("[data-script]", m);
    pre.innerHTML = out.map(([h, k]) => `<span class="l"${k ? ` data-k="${k}"` : ""}>${h || " "}</span>`).join("");
    const all = changes(m), on = all.filter((c) => box(c.id, m).checked);
    const n = on.reduce((a, c) => a + c.parts.reduce((b, [, ls]) => b + ls.filter((l) => l.trim().endsWith(";")).length, 0), 0);
    $("[data-count]", m).textContent = n ? `${n} statement${n === 1 ? "" : "s"}` : "";
    $$("[data-cmp-copy], [data-cmp-save], [data-cmp-console]", m).forEach((b) => { b.disabled = !n; });
    const drops = all.filter((c) => c.drop), dIn = drops.filter((c) => box(c.id, m).checked).length, dp = $("[data-drops]", m);
    dp.dataset.in = dIn ? "1" : "";
    $("span", dp).textContent = dIn ? `${dIn} drop${dIn > 1 ? "s" : ""} in. Running this deletes data on ${toSel().value}.` : `${drops.length} drops left out: they'd delete data. Tick them in the list to add them.`;
    syncObjs();
  }

  // ---------- views ----------
  function pickObj(name) {
    picked = name;
    const m = main();
    $$(".cmp-item", m).forEach((i) => i.toggleAttribute("aria-current", i.dataset.obj === name));
    $$(".cmp-det", m).forEach((d) => { d.hidden = d.dataset.det !== name; });
    $(".cmp-detail", m).scrollTop = 0;
  }
  function names() {
    $("[data-from-name]", say).textContent = fromSel().value || "From";
    $("[data-to-name]", say).textContent = toSel().value;
  }
  function render() {
    $$(".cmp-body > .state").forEach((s) => { s.hidden = s.dataset.when !== state; });
    $$(".cmp-pick").forEach((p) => { p.hidden = p.dataset.pickOf !== dialect; });
    $$(".cmp-main").forEach((m) => { m.hidden = m.dataset.dialect !== dialect; });
    const f = fromSel().value, bad = !f || f === toSel().value;
    $("#cmp-run").disabled = bad || state === "loading";
    say.hidden = !f;
    names();
    $(".tab[data-tab='cmp'] .name").textContent = dialect === "pg" ? "Compare public" : "Compare cms";
    renderScript();
  }
  function compare() {
    loadT.forEach(clearTimeout);
    state = "loading"; render();
    const L = $(".cmp-loading");
    $$("p", L).forEach((p) => { p.removeAttribute("data-done"); $("strong", p).textContent = p.dataset.l === "from" ? fromSel().value : toSel().value; });
    loadT = [setTimeout(() => $('[data-l="to"]', L).setAttribute("data-done", ""), 450), setTimeout(() => $('[data-l="from"]', L).setAttribute("data-done", ""), 800), setTimeout(() => { state = "full"; render(); pickObj(picked); }, 1000)];
  }

  // ---------- wiring ----------
  $$(".cmp-main").forEach((m) => {
    m.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.ch) { setTick(t.dataset.ch, t.checked); renderScript(); }
      else if (t.dataset.objTick) { changes(m).filter((c) => c.obj === t.dataset.objTick).forEach((c) => setTick(c.id, t.checked)); renderScript(); }
    });
    m.addEventListener("click", (e) => {
      const p = e.target.closest("[data-pick]"); if (p) pickObj(p.dataset.pick);
      const f = e.target.closest("[data-fold-same]");
      if (f) { const open = f.getAttribute("aria-expanded") !== "true"; f.setAttribute("aria-expanded", String(open)); f.closest("section").querySelector(".cmp-same").hidden = !open; }
    });
    const cp = $("[data-cmp-copy]", m), rest = cp.innerHTML;
    cp.addEventListener("click", () => copied(m, true));
    $("[data-cmp-save]", m).addEventListener("click", () => note(`Saved ${toSel().value}-${dialect === "pg" ? "public" : "cms"}-changes.sql in Downloads.`));
    $("[data-cmp-console]", m).addEventListener("click", () => note(`Opened in Query 6 on ${toSel().value}. Nothing runs until you hit Run.`));
    m._cpRest = rest;
  });
  function copied(m, on) {
    const cp = $("[data-cmp-copy]", m);
    clearTimeout(copyT); cp.innerHTML = m._cpRest; cp.removeAttribute("data-copied");
    if (!on) return;
    $("use", cp).setAttribute("href", "#i-check"); $("[data-cp-w]", cp).textContent = "Copied"; cp.setAttribute("data-copied", "");
    copyT = setTimeout(() => copied(m, false), 1200);
  }
  $$('[data-conn="from"]').forEach((s) => s.addEventListener("change", () => { state = "pick"; render(); }));
  $$("#cmp-opts [data-opt]:not([aria-disabled])").forEach((b) => b.addEventListener("click", () => { fromSel().value = b.dataset.opt; $("#cmp-opts").hidden = true; state = "pick"; render(); }));
  $("#cmp-run").addEventListener("click", compare);
  $("#cmp-retry").addEventListener("click", compare);
  $("#cmp-swap").addEventListener("click", () => {
    const f = fromSel(), t = toSel(), a = f.value, b = t.value;
    if (!a) return;
    // the To list holds the same engine's connections; swapping makes the new From the old To
    f.value = b; t.value = a;
    state = "pick"; render();
    note(`Swapped. Compare again: the script would now change ${a}.`);
  });
  body.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter" && !$("#cmp-run").disabled) { e.preventDefault(); compare(); } });
  // the tree's Compare with… on this page: back to picking From
  $$("[data-cmp-open]").forEach((b) => { b.removeAttribute("data-href"); b.addEventListener("click", () => { b.closest(".menu").hidden = true; $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open")); window.pvShow("pick"); }); });

  window.pvShow = (k) => {
    loadT.forEach(clearTimeout);
    $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
    $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open"));
    toast.hidden = true;
    dialect = k === "mysql" ? "my" : "pg";
    // back to how a fresh compare starts: drops unticked, everything else ticked, Same folded
    $$("[data-ch]").forEach((b) => { b.checked = b.defaultChecked; });
    $$("[data-fold-same]").forEach((f) => { f.setAttribute("aria-expanded", "false"); f.closest("section").querySelector(".cmp-same").hidden = true; });
    $$('[data-conn="from"]').forEach((s) => { s.value = s.querySelector("option[selected]")?.value ?? s.options[0].value; });
    $$('[data-conn="to"]').forEach((s) => { s.value = s.querySelector("option[selected]").value; });
    $$(".cmp-pick").forEach((p) => $$("[data-eng]", p).forEach((x) => { x.hidden = x.dataset.eng !== (p.dataset.pickOf === "my" ? "mysql" : "postgres"); }));
    $$(".cmp-main").forEach((m) => copied(m, false));
    state = { pick: "pick", menu: "pick", dropdown: "pick", loading: "loading", same: "same", error: "error" }[k] || "full";
    if (k === "pick" || k === "menu" || k === "dropdown") fromSel().value = "";
    // the From dropdown open: a native select can't be opened from script, so the preview lists its options beside it
    $("#cmp-opts").hidden = k !== "dropdown";
    if (k === "dep") setTick("o-coupon", false);
    if (k === "drops") { setTick("o-meta", true); setTick("x-tmp", true); }
    render();
    if (k === "loading") { compare(); loadT.forEach(clearTimeout); loadT = [setTimeout(() => $('[data-l="to"]').setAttribute("data-done", ""), 0)]; }
    pickObj({ warn: "customers", new: "gift_cards", enum: "order_status", view: "daily_revenue", extra: "tmp_import_2026", drops: "tmp_import_2026" }[k] || "orders");
    if (k === "copied") copied(main(), true);
    if (k === "saved") $("[data-cmp-save]", main()).click();
    if (k === "console") $("[data-cmp-console]", main()).click();
    if (k === "drops") $("[data-script]", main()).scrollTop = 1e4;
    if (k === "menu") setTimeout(() => $('.row[data-row-menu="schema-menu"] .row-more')?.click(), 0);
  };
}
