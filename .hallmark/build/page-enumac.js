// Enum values in autocomplete (proposal, T35). Each state is an editor with the caret placed; the list opens at the
// caret in the editor's values mode, the red underline's tip opens under the mistake. ↑↓ choose, ↵ or Tab insert.
{
  const VALUES = ["pending", "paid", "shipped", "refunded", "cancelled"];
  const menu = $("#ea-menu"), tip = $("#ea-tip");
  let k = "eq", sel = 0;
  // what the list shows in each state: the typed part (marked), the labels already in the in (…) list left out
  const LIST = { eq: { w: "", skip: [] }, typing: { w: "re", skip: [] }, in: { w: "", skip: ["paid"] } };
  const mark = (v, w) => (w && v.startsWith(w) ? `<b>${esc(w)}</b>${esc(v.slice(w.length))}` : esc(v));
  function items() {
    const { w, skip } = LIST[k];
    const left = VALUES.filter((v) => !skip.includes(v));
    const starts = left.filter((v) => v.startsWith(w));
    return w ? [...starts, ...left.filter((v) => !starts.includes(v) && v.includes(w))] : left;
  }
  function drawMenu() {
    const list = items(), w = LIST[k].w;
    menu.innerHTML = `<p class="menu-note ac-head"><span>Values of o.status</span><span class="ac-count">${list.length === VALUES.length ? "order_status" : `${list.length} of ${VALUES.length}`}</span></p>` +
      list.map((v, i) => `<button type="button" role="option" class="ac-item" data-v="${esc(v)}" tabindex="-1" aria-selected="${i === sel}">${ico("circle-dot")}<span class="ac-name ea-val">'${mark(v, w)}'</span></button>`).join("") +
      `<div class="ac-foot"><span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>↵</kbd> or <kbd>Tab</kbd> insert</span><span><kbd>esc</kbd> close</span></div>`;
  }
  // fixed, under the caret (or the mistake), as the editor's own list is placed
  const place = (el, at) => { const r = at.getBoundingClientRect(); el.style.left = `${Math.round(r.left)}px`; el.style.top = `${Math.round(r.bottom + 4)}px`; };
  function render() {
    $$("pre[id^='ea-code-']").forEach((p) => { p.hidden = p.id !== `ea-code-${k}`; });
    menu.hidden = !LIST[k];
    if (LIST[k]) { drawMenu(); place(menu, $(`#ea-code-${k} .ea-caret`)); }
    tip.hidden = k !== "wrong";
    if (k === "wrong") place(tip, $("#ea-code-wrong .ea-bad"));
    const err = k === "ran";
    $$(".response > .state").forEach((s) => { s.hidden = s.dataset.when !== (err ? "error" : "idle"); });
    $("#r-meta").innerHTML = err ? '<span class="fail">Error</span><span class="dim">3 ms</span>' : '<span class="dim">Not run</span>';
  }
  menu.addEventListener("mousedown", (e) => { e.preventDefault(); if (e.target.closest(".ac-item")) window.pvShow("picked"); });
  $("#ea-fix").addEventListener("click", () => window.pvShow("picked"));
  document.addEventListener("keydown", (e) => {
    if (menu.hidden || e.target.closest("select")) return;
    const n = items().length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n; drawMenu(); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); window.pvShow("picked"); }
    else if (e.key === "Escape") menu.hidden = true;
  });
  $("#run").addEventListener("click", () => { if (k === "wrong") window.pvShow("ran"); });
  window.addEventListener("resize", render);
  window.pvShow = (s) => { k = s; sel = 0; render(); };
}
