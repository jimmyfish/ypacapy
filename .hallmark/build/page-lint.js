// SQL mistakes before Run (proposal, T36). Each state is an editor with one mark; the tip opens under it (as the caret
// sits in it, or on hover) with the reason and, when one name is closest, the clover fix that puts it in.
{
  const tip = $("#lt-tip");
  let k = "keyword";
  const ed = () => $(`#lt-code-${k === "fixed" ? "keyword" : k}`);
  function showTip(bad) {
    if (!bad) { tip.hidden = true; return; }
    const srv = bad.classList.contains("lt-srv");
    $("#lt-why").innerHTML = srv ? "Postgres stopped here: <code>operator does not exist: numeric &gt;&gt; integer</code>." : bad.dataset.why;
    const fix = srv ? "" : bad.dataset.fix;
    $("#lt-fix").hidden = !fix; $("#lt-fix-to").textContent = fix;
    tip.hidden = false;
    const r = bad.getBoundingClientRect();
    tip.style.left = `${Math.round(r.left)}px`; tip.style.top = `${Math.round(r.bottom + 4)}px`;
    tip.dataset.for = k;
  }
  function render() {
    $$("pre[id^='lt-code-']").forEach((p) => { p.hidden = p !== ed(); });
    const bad = $(".q-err", ed());
    showTip(k === "fixed" || k === "unread" || (k === "server" && !srvShown) ? null : bad);
    const err = k === "server" && srvShown;
    $$(".response > .state").forEach((s) => { s.hidden = s.dataset.when !== (err ? "error" : "idle"); });
    $("#r-meta").innerHTML = err ? '<span class="fail">Error</span><span class="dim">2 ms</span>' : '<span class="dim">Not run</span>';
    $("#lt-srv")?.classList.toggle("q-err", srvShown);
  }
  let srvShown = false;
  // the clover: the closest name goes in, the mark and the tip go
  $("#lt-fix").addEventListener("click", () => {
    const bad = $(".q-err", ed()); if (!bad) return;
    bad.textContent = bad.dataset.fix; bad.classList.remove("q-err");
    bad.classList.add(/^(FROM|SELECT)$/.test(bad.dataset.fix) ? "q-k" : bad.dataset.fix === "orders" ? "q-tb" : "lt-ok");
    tip.hidden = true;
  });
  // hover a mark: its tip
  document.addEventListener("mouseover", (e) => { const b = e.target.closest(".q-err"); if (b) showTip(b); });
  $("#run").addEventListener("click", () => { if (k === "server") { srvShown = true; render(); } });
  window.addEventListener("resize", render);
  window.pvShow = (s) => {
    k = s; srvShown = s === "server";
    // each visit starts from the mistake: undo an earlier fix
    $$(".lt-bad").forEach((b) => { if (!b.classList.contains("q-err")) { b.className = "q-err lt-bad"; b.textContent = { FROM: "FRM", SELECT: "SLECT", orders: "oders", total: "totl" }[b.dataset.fix] ?? b.textContent; } });
    if (s === "fixed") { const b = $(".q-err", $("#lt-code-keyword")); b.textContent = "FROM"; b.className = "q-k lt-bad"; }
    render();
  };
}
