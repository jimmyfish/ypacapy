// Delete every key in a Redis folder (proposal). The folder's menu asks, the guard asks, then SCAN MATCH finds the keys
// and UNLINK deletes each batch; the foot counts and offers Stop. The counts here are the preview's stand-ins.
{
  const { LEFT, PREFIX } = JSON.parse($("#rd-data").textContent);
  const target = $("#tree .row[data-target]"), cfg = $('#tree .row[data-path="db0/config:"]');
  const toast = $("#rd-toast"), dbsize = $("[data-dbsize]"), read = $("[data-read]");
  const n0 = new Map($$("#tree [data-n]").map((s) => [s, s.textContent]));
  const db0 = dbsize.textContent, read0 = read.textContent;
  const under = (row) => $$("#tree .row[data-path]").filter((r) => r.dataset.path.startsWith(row.dataset.path + "/"));
  const fmt = (n) => n.toLocaleString("en-US");
  let timer = 0;

  const reset = () => {
    clearInterval(timer);
    $$(".rd-bd").forEach((b) => { b.hidden = true; });
    $$("[data-foot]").forEach((f) => { f.hidden = f.dataset.foot !== "read"; });
    $$("#tree .rd-gone").forEach((r) => r.classList.remove("rd-gone"));
    n0.forEach((t, s) => { s.textContent = t; });
    $(".spinner", target).hidden = true;
    dbsize.textContent = db0; read.textContent = read0;
    toast.hidden = true;
    $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
    $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open"));
  };
  // after Stop or an error: each subfolder keeps what LEFT says, its other keys are gone from the tree
  const partly = () => {
    let left = 0;
    $$("#tree .row[data-sub]", target.parentNode).forEach((r) => {
      const n = LEFT.stopped[r.dataset.sub]; left += n;
      if (!n) { r.classList.add("rd-gone"); under(r).forEach((x) => x.classList.add("rd-gone")); return; }
      $("[data-n]", r).textContent = `(${fmt(n)})`;
      under(r).forEach((x, i) => x.classList.toggle("rd-gone", i >= n));
    });
    $("[data-n]", target).textContent = `(${fmt(left)})`;
    $("[data-n]", cfg).textContent = `(${fmt(left + 120)})`;
    dbsize.textContent = `(${fmt(1204331 - 312)})`;
    read.textContent = `${fmt(617 - 312)} of ${fmt(1204331 - 312)} keys read`;
  };

  window.pvShow = (k) => {
    reset();
    if (k === "menu") setTimeout(() => { const r = $(".row-main", target).getBoundingClientRect(); target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + 10 })); });
    if (k === "ask-all") { dbsize.textContent = "(617)"; read.textContent = "All 617 keys read"; }
    const dlg = $(`.rd-bd[data-rd="${k}"]`);
    if (dlg) { dlg.hidden = false; $("button", dlg)?.focus(); }
    if (k === "running") {
      $(".spinner", target).hidden = false;
      $$("[data-foot]").forEach((f) => { f.hidden = f.dataset.foot !== "running"; });
      let gone = 0, pct = 0;
      const tick = () => {
        gone = Math.min(1310, gone + 70 + Math.round(Math.random() * 90)); pct = Math.min(99, pct + 9);
        $("[data-gone]").textContent = fmt(gone); $("[data-pct]").textContent = pct;
        if (gone >= 1310) { clearInterval(timer); show("done"); }
      };
      $("[data-gone]").textContent = "0"; $("[data-pct]").textContent = "0";
      timer = setInterval(tick, 700);
    }
    if (k === "stopped" || k === "error") {
      partly();
      $$("[data-foot]").forEach((f) => { f.hidden = f.dataset.foot !== "read" && f.dataset.foot !== k; });
    }
    if (k === "done") {
      target.classList.add("rd-gone"); under(target).forEach((r) => r.classList.add("rd-gone"));
      $("[data-n]", cfg).textContent = "(120)";
      dbsize.textContent = `(${fmt(1204331 - 1310)})`;
      read.textContent = `125 of ${fmt(1204331 - 1310)} keys read`;
      toast.textContent = `Deleted 1,310 keys under ${PREFIX} (818 of them the tree hadn't read)`;
      toast.hidden = false;
    }
  };

  // the flow by hand: the menu item asks, the ask's action goes to the guard, the guard's to the run, Stop stops
  $("[data-rd-ask]").addEventListener("click", () => show("ask"));
  $$('.rd-bd[data-rd^="ask"] form').forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); show("guard"); }));
  $$('.rd-bd[data-rd="guard"] form, .rd-bd[data-rd="strict"] form').forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); show("running"); }));
  $$(".rd-bd .auth-actions .btn:not([type=submit])").forEach((b) => b.addEventListener("click", () => { b.closest(".rd-bd").hidden = true; }));
  $("[data-rd-stop]").addEventListener("click", () => show("stopped"));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $$(".rd-bd").forEach((b) => { b.hidden = true; }); });
}
