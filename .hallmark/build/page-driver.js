// DuckDB driver (proposal). DuckDB runs in a helper downloaded on first use. Install walks download, signature check,
// then the query runs; Settings > Drivers shows the same driver from the app side. Timings here are the preview's.
{
  const set = $("#drv-set"), toast = $("#drv-toast"), toggle = $("#drv-duck-t"), body = $("#drv-duck-body");
  // a driver's details fold under its row; the caret turns and the rows glide in (glide: common.js)
  const fold = (open, animate = true) => {
    const change = () => { toggle.setAttribute("aria-expanded", String(open)); body.hidden = !open; };
    animate ? window.glide([body], change) : change();
  };
  toggle.addEventListener("click", () => fold(toggle.getAttribute("aria-expanded") !== "true"));
  let timers = [], toastT = 0;
  const clear = () => { timers.forEach(clearTimeout); timers = []; };
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const note = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 2800); };
  const progTo = (id, p, read) => {
    const el = $(id); if (!el) return;
    el.style.setProperty("--p", p / 100); el.setAttribute("aria-valuenow", p);
    if (read) $(read).textContent = `${p}%, ${(p * 0.2).toFixed(1)} of 20 MB. Other connections keep working.`;
  };

  function render(k) {
    clear();
    const inSet = k.startsWith("set-");
    set.hidden = !inSet;
    // the DuckDB row: which summary and action show, and whether it has details to open
    const v = { "set-open": "installed" }[k] || k.replace("set-", "");
    $$("[data-set-drv]").forEach((r) => { r.hidden = r.dataset.setDrv !== v; });
    const has = v === "installed" || v === "update";
    toggle.classList.toggle("drv-toggle--none", !has);
    toggle.disabled = !has;
    fold(k === "set-open", false);
    if (k === "set-downloading") { progTo("#drv-set-dl", 42); $(".drv-pct").textContent = "42%"; }
    // the connection behind Settings: installed unless Settings says it isn't
    const conn = inSet ? (["set-installed", "set-open"].includes(k) ? "ready" : "missing") : k;
    $$(".response [data-drv]").forEach((s) => { s.hidden = s.dataset.drv !== conn; });
    const runs = conn === "ready";
    $("[data-drv-tree]").hidden = !(runs || conn === "crashed");
    $("[data-drv-notree]").hidden = runs || conn === "crashed";
    $("#drv-n").hidden = !runs; $("#drv-meta").hidden = !runs;
  }

  // Install: download, check the signature, start the helper, run the query
  function install() {
    window.pvShowState("downloading");
    let p = 42;
    const step = () => { p = Math.min(100, p + 9); progTo("#drv-dl", p, "#drv-dl-read"); if (p < 100) later(220, step); else later(300, () => { window.pvShowState("verifying"); later(900, () => { window.pvShowState("ready"); note(`DuckDB is installed. Every .duckdb connection uses it now.`); }); }); };
    later(220, step);
  }

  window.pvShow = (k) => render(k);
  // stepping through states from inside the page keeps the bar in step
  window.pvShowState = (k) => { const s = $("[data-pv-state]"); s.value = k; s.dispatchEvent(new Event("change")); };

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-drv-install], [data-drv-to], [data-drv-settings], [data-drv-close]");
    if (!b) return;
    if (b.matches("[data-drv-install]")) {
      if (!set.hidden) {
        window.pvShowState("set-downloading");
        let p = 42;
        const step = () => { p = Math.min(100, p + 9); progTo("#drv-set-dl", p); $(".drv-pct").textContent = `${p}%`; if (p < 100) later(160, step); else later(300, () => { window.pvShowState("set-installed"); note("DuckDB is installed."); }); };
        later(160, step);
      }
      else install();
    } else if (b.matches("[data-drv-to]")) window.pvShowState(b.dataset.drvTo);
    else if (b.matches("[data-drv-settings]")) window.pvShowState("set-none");
    else window.pvShowState(["set-none", "set-downloading", "set-update"].includes($("[data-pv-state]").value) ? "missing" : "ready");
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !set.hidden) $("[data-drv-close]").click(); });
  $("#run")?.addEventListener("click", () => { if (!$(".response [data-drv='missing']").hidden) note("Install DuckDB first."); });
}
