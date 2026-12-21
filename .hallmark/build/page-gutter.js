// Run from the gutter (proposal). A play on each statement's first line runs it; Run all on the query line runs the
// whole editor. Hover marks what would go (the statement's lines,
// or every statement); a run turns its own button and turns every other one off until it's back.
{
  let k = "rest";
  let timer = 0;
  const which = () => ({ long: "long", l3: "l3", l4: "l4", mongo: "mongo", redis: "redis", elastic: "elastic" })[k] ?? "sql";
  const ed = () => $(`#rg-code-${which()}`);
  const lines = (st) => $$(st === "all" ? ".l[data-st]" : `.l[data-st="${st}"]`, ed());
  function band(st) {
    $$(".l.rg-band").forEach((l) => l.classList.remove("rg-band"));
    if (st !== null && st !== undefined) lines(st).forEach((l) => l.classList.add("rg-band"));
  }
  // the caret's statement: its play in the accent
  function here() {
    $$(".rg-play.rg-here").forEach((b) => b.classList.remove("rg-here"));
    $$(".rg-code").forEach((p) => {
      const st = $(".l.cur", p)?.dataset.st;
      if (st !== undefined) $(`.rg-play[data-play="${st}"]`, p)?.classList.add("rg-here");
    });
  }
  // one run per tab: while one is out every run button is off; the one that started it turns
  function busy(st) {
    const on = st !== null;
    $$(".rg-play").forEach((b) => { b.disabled = on; b.removeAttribute("aria-busy"); });
    const run = $("#run");
    run.disabled = on;
    run.toggleAttribute("aria-busy", st === "all");
    if (on && st !== "all") $(`.rg-play[data-play="${st}"]`, ed()).setAttribute("aria-busy", "true");
  }
  function result(when, meta) {
    $$(".response > .state").forEach((s) => { s.hidden = s.dataset.when !== when; });
    $("#r-meta").innerHTML = meta;
  }
  function start(st) {
    clearTimeout(timer);
    busy(st); band(st);
    result("running", '<span class="dim">Running</span>');
  }
  // what came back, per editor and statement; Run all: the last statement's answer
  const SAID = {
    sql: ["3 rows", "1 row updated", "1 row"],
    long: [],
    l3: ["3 rows", "1 row updated", "1 row"],
    l4: ["3 rows", "1 row updated", "1 row"],
    mongo: ["20 documents", "1 document updated", "1 result"],
    redis: ["1 value", "8 fields", "100 keys", "1 value"],
    elastic: ["20 hits", "1 document updated", "12 indices"],
  };
  const lineNo = (l) => $$(".l", ed()).indexOf(l) + 1;
  function done(st) {
    busy(null); band(null);
    const box = $('.response > .state[data-when="ran"]');
    let t, line;
    if (st === "all") {
      t = `${$$(".rg-play", ed()).length} statements ran`;
      line = "The whole editor went, top to bottom. The last one's answer shows here.";
    } else {
      const ls = lines(st);
      const a = lineNo(ls[0]), b = lineNo(ls[ls.length - 1]);
      t = SAID[which()][st] ?? "4 rows";
      line = `Only ${a === b ? `line ${a}` : `lines ${a} to ${b}`} went. The rest of the editor didn't run.`;
    }
    $(".es-title", box).textContent = t;
    $(".es-line", box).textContent = line;
    result("ran", `<span class="dim">${t}</span><span class="dim">12 ms</span>`);
  }
  function render() {
    clearTimeout(timer);
    $$(".rg-code").forEach((p) => { p.hidden = p !== ed(); });
    $("#rg-ctx").innerHTML = ed().dataset.ctx;
    $$(".rg-hover").forEach((b) => b.classList.remove("rg-hover"));
    busy(null); band(null); here();
    result("idle", '<span class="dim">Not run</span>');
    if (k === "hover") { band(1); $('.rg-play[data-play="1"]', ed()).classList.add("rg-hover"); }
    if (k === "all-hover") { band("all"); $("#run").classList.add("rg-hover"); }
    if (k === "running") start(1);
    if (k === "all-running") start("all");
    if (k === "ran") done(1);
    if (k === "long") ed().scrollTop = 9999;
  }
  // live: hover bands, a click runs for a moment and comes back
  const target = (e) => e.target.closest(".rg-play, #run");
  const stOf = (b) => (b.classList.contains("rg-play") ? b.dataset.play : "all");
  document.addEventListener("mouseover", (e) => {
    const b = target(e);
    if (b && !b.disabled) band(stOf(b));
  });
  document.addEventListener("mouseout", (e) => {
    const b = target(e);
    if (b && !b.disabled && !b.contains(e.relatedTarget)) band(null);
  });
  document.addEventListener("click", (e) => {
    const b = target(e);
    if (!b || b.disabled) return;
    const st = stOf(b);
    start(st);
    timer = setTimeout(() => done(st), 1200);
  });
  window.pvShow = (s) => { k = s; render(); };
}
