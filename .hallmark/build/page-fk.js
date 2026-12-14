// Follow a foreign key (proposal, T31). An FK cell's arrow (or ⌥↓ on the picked cell, the cell menu, the inspector's
// link) opens a peek of the row it points at: one select ... limit 1. A column of that row that's an FK follows on in
// the peek (trail, Back ⌥↑). Open in a tab (⌘↵, or ⌘-click an arrow) opens the referenced table filtered to the row.
{
  const grid = $("#fk-grid"), pk = $("#fk-peek"), toast = $("#fk-toast"), insFk = $("#ins-fk");
  const CUST = ["3397", "3390", "3412"];
  let stack = [], anchor = null, timer = 0, hideT = 0, force = null, edited = false;
  const cur = () => stack[stack.length - 1];
  const picked = () => $("td.cell-sel", grid);
  const fkOf = (td) => (td && td.classList.contains("fk") ? td.dataset.ref : null);

  function fkRender(loading) {
    const id = cur();
    $("#fk-where").textContent = `id = ${id}`;
    $("#fk-sql").textContent = `select * from "public"."customers" where "id" = '${id}' limit 1`;
    $("#fk-reading").textContent = id;
    $("#fk-back").hidden = stack.length < 2;
    $("#fk-tab").disabled = !!loading || id === "9999" || force === "error";
    $("#fk-edited").hidden = !(edited && stack.length === 1 && id === "3412");
    const tr = $("#fk-trail");
    tr.hidden = stack.length < 2;
    // the trail: where it started (the order), then each row followed; a crumb goes back to that row
    tr.innerHTML = [`<span class="fk-crumb fk-crumb--from">orders ${anchor?.parentElement.cells[0].textContent ?? ""}</span>`, ...stack.map((s, i) => i === stack.length - 1 ? `<span class="fk-crumb" aria-current="true">customers ${s}</span>` : `<button type="button" class="fk-crumb link" data-to="${i}">customers ${s}</button>`)].join('<svg aria-hidden="true" class="ico fk-sep"><use href="#i-chevron-right"/></svg>');
    const pane = loading ? "loading" : force === "error" ? "error" : CUST.includes(id) ? `row-${id}` : "orphan";
    $$(".fk-pane", pk).forEach((p) => { p.hidden = p.dataset.fk !== pane; });
    $(".fk-body", pk).scrollTop = 0;
  }
  function fkPlace() {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect(), w = pk.offsetWidth, h = pk.offsetHeight, gap = 4;
    const below = innerHeight - r.bottom - 8, above = r.top - 8;
    const up = h > below && above > below;
    pk.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
    pk.style.top = `${up ? Math.max(8, r.top - gap - h) : r.bottom + gap}px`;
    pk.style.setProperty("--fk-max", `${Math.max(220, (up ? above : below) - gap)}px`);
  }
  function fkOpen(id, { instant = false, keep = false } = {}) {
    clearTimeout(timer); clearTimeout(hideT);
    stack = keep ? [...stack, id] : [id];
    pk.hidden = false; fkRender(!instant); fkPlace();
    pk.removeAttribute("data-closing");
    if (!instant) timer = setTimeout(() => { fkRender(false); fkPlace(); $("#fk-close").focus({ preventScroll: true }); }, keep ? 320 : 520);
    else $("#fk-close").focus({ preventScroll: true });
  }
  function fkClose(focusCell = true) {
    clearTimeout(timer);
    if (pk.hidden) return;
    pk.setAttribute("data-closing", "");
    hideT = setTimeout(() => { pk.hidden = true; }, 160);
    if (focusCell) grid.focus({ preventScroll: true });
  }
  function fkBack(to = stack.length - 2) { if (to < 0) return; stack = stack.slice(0, to + 1); fkRender(false); }
  function fkTab() {
    fkClose(false);
    $('.tab[data-tab="customers"]').hidden = false;
    $$(".tab[data-tab]").forEach((t) => t.dataset.tab === "customers" ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current"));
    $$(".fk-work").forEach((w) => { w.hidden = w.dataset.work !== "customers"; });
  }
  function fkOrders() {
    $$(".tab[data-tab]").forEach((t) => t.dataset.tab === "orders" ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current"));
    $$(".fk-work").forEach((w) => { w.hidden = w.dataset.work !== "orders"; });
  }
  function fkSyncIns() { const id = fkOf(picked()); insFk.hidden = !id; }

  // the grid: the arrow opens; ⌘-click goes straight to the tab. common.js has picked the cell by now
  grid.addEventListener("click", (e) => {
    fkSyncIns();
    const go = e.target.closest(".fk-go"); if (!go) return;
    anchor = go.closest("td");
    if (e.metaKey) { stack = [anchor.dataset.ref]; fkTab(); return; }
    fkOpen(anchor.dataset.ref);
  });
  grid.addEventListener("keydown", (e) => {
    fkSyncIns();
    if (e.altKey && e.key === "ArrowDown" && fkOf(picked())) { e.preventDefault(); anchor = picked(); fkOpen(anchor.dataset.ref); }
  });
  insFk.addEventListener("click", () => { anchor = picked(); if (fkOf(anchor)) fkOpen(anchor.dataset.ref); });
  // the cell menu (common.js builds it): an FK cell's menu starts with Open customers n
  grid.addEventListener("contextmenu", () => {
    const m = $("#cell-menu"), td = picked(), id = fkOf(td);
    $$(".fk-ctx", m).forEach((x) => x.remove());
    fkSyncIns();
    if (!id) return;
    m.insertAdjacentHTML("afterbegin", `<button type="button" role="menuitem" class="fk-ctx" data-fk-open>Open customers ${id}<kbd>⌥↓</kbd></button><hr class="fk-ctx">`);
    $("[data-fk-open]", m).addEventListener("click", () => { m.hidden = true; anchor = td; fkOpen(id); });
    $("[data-fk-open]", m).focus();
  });

  // the peek
  pk.addEventListener("click", (e) => {
    const f = e.target.closest("[data-follow]");
    if (f) { if (e.metaKey) fkTab(); else fkOpen(f.dataset.follow, { keep: true }); return; }
    const c = e.target.closest("[data-to]"); if (c) fkBack(Number(c.dataset.to));
  });
  pk.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); fkClose(); }
    else if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); fkBack(); }
    else if (e.metaKey && e.key === "Enter" && !$("#fk-tab").disabled) { e.preventDefault(); fkTab(); }
    else if (e.altKey && e.key === "ArrowDown") { const f = document.activeElement.closest(".fk-kv")?.querySelector("[data-follow]"); if (f) { e.preventDefault(); fkOpen(f.dataset.follow, { keep: true }); } }
  });
  $("#fk-close").addEventListener("click", () => fkClose());
  // Copy the query: the Copy icon turns into the green check for 1.2 s, as every copy button does (T01)
  const cpB = $("#fk-copy"); let cpT = 0;
  const fkCopied = (on) => { $("use", cpB).setAttribute("href", on ? "#i-check" : "#i-copy"); cpB.title = on ? "Copied" : "Copy the query"; cpB.toggleAttribute("data-copied", on); };
  cpB.addEventListener("click", () => {
    navigator.clipboard?.writeText($("#fk-sql").textContent).catch(() => {});
    clearTimeout(cpT); fkCopied(true); cpT = setTimeout(() => fkCopied(false), 1200);
  });
  $("#fk-back").addEventListener("click", () => fkBack());
  $("#fk-tab").addEventListener("click", fkTab);
  document.addEventListener("mousedown", (e) => { if (!pk.hidden && !pk.contains(e.target) && !e.target.closest(".fk-go, #ins-fk, #cell-menu")) fkClose(false); });
  addEventListener("resize", fkPlace);
  $(".tab[data-tab='orders'] .tab-main").addEventListener("click", fkOrders);
  $(".tab[data-tab='customers'] .tab-main").addEventListener("click", fkTab);

  // the edited state: row 3's customer_id changed from 3288 to 3412, not saved
  function fkSetEdited(on) {
    edited = on;
    const td = $$("tbody tr", grid)[2].cells[1], v = on ? "3412" : "3288";
    td.classList.toggle("cell-edit", on); td.dataset.ref = v; td.dataset.full = v;
    $(".fk-v", td).textContent = v;
    const b = $(".fk-go", td); b.setAttribute("aria-label", `Open customers ${v}`); b.title = `Open customers ${v}  ⌥↓`;
  }
  const cell = (r, c = 1) => $$("tbody tr", grid)[r].cells[c];

  window.pvShow = (k) => {
    clearTimeout(timer); clearTimeout(hideT); pk.removeAttribute("data-closing"); pk.hidden = true; clearTimeout(cpT); fkCopied(false); $("#cell-menu").hidden = true; toast.hidden = true;
    force = k === "error" ? "error" : null;
    fkSetEdited(k === "edited");
    fkOrders(); $('.tab[data-tab="customers"]').hidden = k !== "tab";
    const row = { orphan: 7, null: 4, edited: 2 }[k] ?? 0;
    anchor = cell(row); anchor.click();
    if (k === "loading") { stack = ["3397"]; pk.hidden = false; fkRender(true); fkPlace(); }
    else if (["peek", "error", "orphan", "edited"].includes(k)) fkOpen(anchor.dataset.ref, { instant: true });
    else if (k === "chain") { fkOpen("3397", { instant: true }); stack.push("3390"); fkRender(false); }
    else if (k === "menu") { const r = anchor.getBoundingClientRect(); anchor.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.left + 24, clientY: r.top + r.height / 2 })); }
    else if (k === "tab") { stack = ["3397"]; fkTab(); }
    if (k === "null" || k === "rows") grid.focus({ preventScroll: true });
  };
}
