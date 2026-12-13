// Console history: the bar at the foot of the work area. Closed it is one line (the count and the last statement);
// ⌘J or the chevron opens the log. Newest at the bottom, like a terminal; a row opens to its whole statement.
const ch = $("#ch"), body = $("#ch-body"), tools = $("#ch-tools"), peek = $("#ch-peek");
const lists = { pg: $("#ch-pg"), mongo: $("#ch-mongo"), redis: $("#ch-redis"), elastic: $("#ch-es") };
const filt = { who: "all", pings: false, errs: false, q: "" };
let engine = "pg", cleared = false, off = false, single = false;
const list = () => lists[engine];

// opening slides the log up from the bar, as a row's details unfold (.ch-x, grid rows 0fr to 1fr; 2026-12-11)
const fold = document.createElement("div"), foldIn = document.createElement("div");
fold.className = "ch-x ch-x--pane"; foldIn.className = "ch-x-in";
body.before(fold); fold.append(foldIn); foldIn.append(body); body.hidden = false;
function chOpen(open) {
  ch.dataset.open = String(open);
  fold.dataset.shown = String(open); fold.inert = !open; tools.hidden = !open; peek.hidden = open;
  $("#ch-toggle").setAttribute("aria-expanded", String(open));
  $("#ch-chev").setAttribute("aria-label", open ? "Close console history" : "Open console history");
  if (open) list().scrollTop = list().scrollHeight;
}
function chApply() {
  Object.entries(lists).forEach(([k, l]) => { l.hidden = k !== engine || cleared || off; });
  let shown = 0, total = 0;
  $$(".ch-row", list()).forEach((r) => {
    const ping = r.dataset.flag === "ping";
    if (!ping) total++;
    const ok = (filt.who === "all" || r.dataset.who === filt.who) && (filt.pings || !ping) && (!filt.errs || r.dataset.flag === "err")
      && (!filt.q || r.textContent.toLowerCase().includes(filt.q.toLowerCase()));
    r.hidden = !ok; if (ok) shown++;
  });
  $("#ch-n").textContent = cleared || off ? "0" : $("#ch-cap").hidden ? String(total) : "1000";
  $("#ch-none").hidden = !cleared || off;
  $("#ch-off").hidden = !off;
  $("#ch-nomatch").hidden = cleared || off || shown > 0;
  chFold();
  $$("[data-ch-who]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.chWho === filt.who)));
  $("#ch-pings").setAttribute("aria-pressed", String(filt.pings));
  $("#ch-errs").setAttribute("aria-pressed", String(filt.errs));
  $("#ch-q").value = filt.q;
  peek.style.visibility = cleared || off ? "hidden" : "";
}

$("#ch-toggle").addEventListener("click", () => chOpen(ch.dataset.open !== "true"));
$("#ch-chev").addEventListener("click", () => chOpen(ch.dataset.open !== "true"));
window.addEventListener("keydown", (e) => { if (e.metaKey && e.code === "KeyJ") { e.preventDefault(); chOpen(ch.dataset.open !== "true"); } });
$$("[data-ch-who]").forEach((b) => b.addEventListener("click", () => { filt.who = b.dataset.chWho; chApply(); }));
$("#ch-pings").addEventListener("click", () => { filt.pings = !filt.pings; chApply(); });
$("#ch-errs").addEventListener("click", () => { filt.errs = !filt.errs; chApply(); });
$("#ch-q").addEventListener("input", (e) => { filt.q = e.target.value; chApply(); });
$("#ch-clear").addEventListener("click", () => { cleared = true; chApply(); });
// Collapse all: closes every open row of the log; off while none is open
function setRow(line, open) {
  line.setAttribute("aria-expanded", String(open));
  // closed details stay in the DOM so they can fold away; inert keeps them out of focus and the a11y tree
  document.getElementById(line.getAttribute("aria-controls")).inert = !open;
  line.closest(".ch-row").dataset.open = String(open);
}
function chFold() { $("#ch-fold").disabled = cleared || off || !$('.ch-line[aria-expanded="true"]', list()); }
$("#ch-fold").addEventListener("click", () => { $$(".ch-line", list()).forEach((l) => setRow(l, false)); chFold(); });
body.addEventListener("click", (e) => {
  const line = e.target.closest(".ch-line"); if (!line) return;
  const open = line.getAttribute("aria-expanded") !== "true";
  // Settings > Open rows, one at a time: an accordion, so opening a row closes whichever row was open
  if (open && single) $$('.ch-line[aria-expanded="true"]', list()).forEach((l) => setRow(l, false));
  setRow(line, open);
  chFold();
});
// drag the top edge, as the query divider drags: the log follows the pointer between 120 px and most of the work
// area, with no slide while dragging (data-drag). Under 120 px it dims (data-snap); let go there and it closes, back
// at the height the drag began with. Closed, a drag up past 120 px opens it; a nudge that stays under leaves it closed.
// Keys: ↑ opens it or makes it taller, ↓ shorter, End closes it.
{
  const grip = $(".ch-grip"), MIN = 120;
  const maxH = () => Math.max(MIN, $(".work").getBoundingClientRect().height - 160);
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const open = ch.dataset.open === "true";
    const y0 = e.clientY, start = body.style.height, h0 = open ? body.getBoundingClientRect().height : 0, max = maxH();
    let shut = !open, snap = false;
    ch.dataset.drag = "";
    const move = (ev) => {
      const raw = h0 + y0 - ev.clientY;
      snap = raw < MIN;
      if (shut && snap) return;
      if (shut) { chOpen(true); shut = false; }
      if (snap) ch.dataset.snap = ""; else delete ch.dataset.snap;
      body.style.height = `${Math.max(MIN, Math.min(max, raw))}px`;
    };
    const up = (ev) => {
      grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up);
      delete ch.dataset.snap;
      // the drag is over: a close on release slides
      delete ch.dataset.drag;
      if (snap && !shut && ev.type === "pointerup") { body.style.height = start; chOpen(false); }
    };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
  });
  grip.addEventListener("keydown", (e) => {
    const open = ch.dataset.open === "true";
    if (e.key === "End") { e.preventDefault(); chOpen(false); return; }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    if (!open) { if (e.key === "ArrowUp") chOpen(true); return; }
    const h = body.getBoundingClientRect().height * (e.key === "ArrowUp" ? 1.1 : 0.9);
    body.style.height = `${Math.round(Math.max(MIN, Math.min(maxH(), h)))}px`;
  });
}

const CONN = { pg: ["shop_prod", "Nothing sent to shop_prod yet"], mongo: ["shop_docs", ""], redis: ["cache", ""], elastic: ["logs_prod", ""] };
window.pvShow = (k) => {
  Object.assign(filt, { who: "all", pings: false, errs: false, q: "" });
  cleared = k === "none"; off = k === "keep-none"; single = k === "one";
  $("#ch-cap").hidden = k !== "capped";
  engine = ["mongo", "redis", "elastic"].includes(k) ? k : "pg";
  $("#ch-conn strong").textContent = CONN[engine][0];
  if (k === "you" || k === "app") filt.who = k;
  if (k === "pings") filt.pings = true;
  if (k === "filter") filt.q = "orders";
  if (k === "nomatch") filt.q = "invoices";
  body.style.height = ["tall", "expand", "expand-ok", "fold", "one"].includes(k) ? "420px" : "";
  $$(".ch-line").forEach((l) => setRow(l, false));
  chApply();
  chOpen(k !== "closed");
  if (k === "fold") { const rows = $$(".ch-row:not([data-flag]) .ch-line", list()); setRow(rows[3], true); setRow(rows[5], true); chFold(); rows[5].scrollIntoView({ block: "center" }); }
  // one at a time: row 3 was open, opening row 5 closed it
  if (k === "one") { const rows = $$(".ch-row:not([data-flag]) .ch-line", list()); rows[3].click(); rows[5].click(); rows[5].scrollIntoView({ block: "center" }); }
  if (k === "expand" || k === "expand-ok") {
    const row = k === "expand" ? $('.ch-row[data-flag="err"] .ch-line', list()) : $$(".ch-row:not([data-flag]) .ch-line", list())[5];
    row.click(); row.scrollIntoView({ block: "center" });
  }
};
