// Sizes (T27): every table of public by what it takes on disk. Column heads sort (biggest first, again flips);
// a table's name opens it on its Size view. Read again re-reads the catalog (the preview replays the sample).
{
  const DATA = JSON.parse($("#sz-data").textContent);
  const KB = 1024, MB = KB * KB;
  const fmt = (b) => b >= MB ? `${(b / MB).toFixed(b >= 100 * MB ? 0 : 1)} MB` : `${Math.round(b / KB)} kB`;
  const rowsOf = (r) => Number.parseFloat(r) * (/k$/.test(r) ? 1000 : 1);
  const total = (d) => d.d + d.i + d.t;
  const KEY = { name: (d) => d.n, rows: (d) => rowsOf(d.r), data: (d) => d.d, idx: (d) => d.i, toast: (d) => d.t, total };
  const biggest = Math.max(...DATA.map(total));
  let by = "total", desc = true, state = "full";

  function draw() {
    const f = KEY[by];
    const list = [...DATA].sort((a, b) => { const x = f(a), y = f(b); const c = typeof x === "string" ? x.localeCompare(y) : x - y; return desc ? -c : c; });
    $("#sz-body").innerHTML = list.map((d) => `<tr><td><button type="button" class="sz-open" data-href="./table.html?show=size" title="Open ${d.n}">${d.n}</button></td><td class="num">~${d.r}</td><td class="num">${fmt(d.d)}</td><td class="num">${fmt(d.i)}</td><td class="num">${fmt(d.t)}</td><td class="num sz-sum">${fmt(total(d))}</td><td class="sz-share"><span class="sz-share-bar" style="--w: ${((total(d) / biggest) * 100).toFixed(1)}%"></span></td></tr>`).join("");
    $$("th[data-sz-k]").forEach((th) => {
      const on = th.dataset.szK === by;
      if (on) th.setAttribute("aria-sort", desc ? "descending" : "ascending"); else th.removeAttribute("aria-sort");
    });
  }
  function render() {
    $$(".sz-body > .state").forEach((s) => { s.hidden = s.dataset.when !== state; });
    $("#sz-refresh").disabled = state === "loading";
  }
  $$("th[data-sz-k] .sz-sort").forEach((b) => b.addEventListener("click", () => {
    const k = b.closest("th").dataset.szK;
    // names start a–z; numbers start biggest first
    if (k === by) desc = !desc; else { by = k; desc = k !== "name"; }
    draw();
  }));
  function reread() {
    state = "loading"; render();
    setTimeout(() => { state = "full"; render(); }, 600);
  }
  $("#sz-refresh").addEventListener("click", reread);
  $("#sz-retry").addEventListener("click", reread);

  window.pvShow = (k) => {
    $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
    $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open"));
    by = k === "by-idx" ? "idx" : "total"; desc = true;
    state = { loading: "loading", error: "error" }[k] || "full";
    draw(); render();
    if (k === "menu") setTimeout(() => $('.row[data-row-menu="schema-menu"] .row-more')?.click(), 0);
  };
}
