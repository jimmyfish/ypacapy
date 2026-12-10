// Schema DDL (T28): public's script, or the whole shop database's. The chips jump to a part of the listing; Copy answers
// with the check for 1.2 s (T01); Save as .sql goes through the Mac's save sheet (the preview says where it went);
// Open in a console opens a new query tab with the text, nothing run. Read again re-reads the catalog.
{
  let scope = "schema", state = "full", copyT, toastT;
  const toast = $("#ddl-toast");
  const say = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 2400); };
  const copy = $("#sd-copy"), copyRest = copy.innerHTML;
  const code = () => $(scope === "db" ? "#ddl-d" : "#ddl-s");

  function copied(on) {
    clearTimeout(copyT);
    copy.innerHTML = copyRest; copy.removeAttribute("data-copied"); copy.title = "Copy the DDL";
    if (!on) return;
    $("use", copy).setAttribute("href", "#i-check"); $("[data-cp-w]", copy).textContent = "Copied";
    copy.title = "Copied"; copy.setAttribute("data-copied", "");
  }
  function render() {
    const db = scope === "db";
    $$(".ddl-body > .state").forEach((s) => { s.hidden = s.dataset.when !== state; });
    $$(".ddl-scope [data-scope]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scope === scope)));
    $("#ddl-s").hidden = db; $("#ddl-d").hidden = !db;
    $("#ddl-jump-s").hidden = db; $("#ddl-jump-d").hidden = !db;
    $("#ddl-name").textContent = db ? "shop" : "public";
    $("#ddl-path").textContent = db ? "shop_prod / shop" : "shop_prod / shop / public";
    $("#ddl-loading-what").textContent = db ? "shop_prod, shop: 2 schemas, 9 tables, 2 views, 3 functions" : "shop_prod, public: 8 tables, 2 views, 3 functions";
    const tab = $(".tab[data-tab=\"ddl\"] .name");
    if (tab) tab.textContent = db ? "shop DDL" : "public DDL";
    $("#ddl-refresh").disabled = state === "loading";
    $$(".ddl-scope button").forEach((b) => { b.disabled = state === "loading"; });
  }
  function jump(k) {
    const pre = code(), line = $(`[data-mark="${k}"]`, pre);
    if (!line) return;
    pre.scrollTop = line.offsetTop - pre.offsetTop - 8;
    $$(".l.ddl-at", pre).forEach((l) => l.classList.remove("ddl-at"));
    line.classList.add("ddl-at");
  }
  function reread() {
    state = "loading"; copied(false); render();
    setTimeout(() => { state = "full"; render(); }, 700);
  }

  $$(".ddl-scope [data-scope]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.scope === scope) return;
    // another scope is another read: the whole database is read only when asked for
    scope = b.dataset.scope; reread();
  }));
  $$(".ddl-chip").forEach((b) => b.addEventListener("click", () => jump(b.dataset.jump)));
  copy.addEventListener("click", () => { copied(true); copyT = setTimeout(() => copied(false), 1200); });
  $("#sd-save").addEventListener("click", () => say(`Saved ${scope === "db" ? "shop" : "shop-public"}.sql in Downloads.`));
  $("#sd-console").addEventListener("click", () => say("Opened in Query 6. Nothing runs until you hit Run."));
  $("#ddl-refresh").addEventListener("click", reread);
  $("#ddl-retry").addEventListener("click", reread);

  // a view's or a function's DDL, from the tree's Show DDL: the code dialog over this page. On other pages the item goes
  // here (data-href); on this page it opens the dialog for the row whose menu it is.
  const OBJS = JSON.parse($("#ddl-objs").textContent);
  const dlg = $("#ddl-obj-dlg"), dCopy = $("#do-copy"), dCopyRest = dCopy.innerHTML;
  let dT;
  function dCopied(on) {
    clearTimeout(dT); dCopy.innerHTML = dCopyRest; dCopy.removeAttribute("data-copied");
    if (!on) return;
    $("use", dCopy).setAttribute("href", "#i-check"); $("[data-cp-w]", dCopy).textContent = "Copied"; dCopy.setAttribute("data-copied", "");
  }
  function openObj(name) {
    const fn = /order_total|touch_updated_at|refund_window/.test(name);
    $("#ddl-dlg-t").textContent = name;
    $("#ddl-dlg-sub").textContent = fn ? "A function in public, as pg_get_functiondef gives it." : "A view in public, as pg_get_viewdef gives it.";
    $("#ddl-dlg-ico use").setAttribute("href", fn ? "#i-square-function" : "#i-eye");
    $("#ddl-obj").innerHTML = OBJS[name].map((l) => `<span class="l">${l}</span>`).join("");
    dCopied(false); dlg.hidden = false; dCopy.focus();
  }
  const closeObj = () => { dlg.hidden = true; dCopied(false); };
  $$("[data-ddl-obj]").forEach((b) => {
    b.removeAttribute("data-href");
    b.addEventListener("click", () => {
      const name = b.closest(".row")?.dataset.path.split("/").pop() || "daily_revenue";
      b.closest(".menu").hidden = true; $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open"));
      openObj(name);
    });
  });
  $("[data-ddl-close]").addEventListener("click", closeObj);
  dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") closeObj(); });
  $("form", dlg).addEventListener("submit", (e) => { e.preventDefault(); dCopied(true); dT = setTimeout(() => dCopied(false), 1200); });
  $("#do-console").addEventListener("click", () => { closeObj(); say("Opened in Query 6. Nothing runs until you hit Run."); });
  const fnOpen = () => { const g = $('[data-group="public/functions"]'); if (g.getAttribute("aria-expanded") !== "true") g.click(); };

  window.pvShow = (k) => {
    closeObj();
    $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
    $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open"));
    toast.hidden = true;
    scope = k === "whole" ? "db" : "schema";
    state = { loading: "loading", error: "error" }[k] || "full";
    copied(k === "copied");
    render();
    for (const pre of $$(".ddl-code")) { pre.scrollTop = 0; $$(".l.ddl-at", pre).forEach((l) => l.classList.remove("ddl-at")); }
    if (k === "jump") setTimeout(() => jump("fk"), 0);
    if (k === "saved") say("Saved shop-public.sql in Downloads.");
    if (k === "console") say("Opened in Query 6. Nothing runs until you hit Run.");
    if (k === "menu") setTimeout(() => $('.row[data-row-menu="schema-menu"] .row-more')?.click(), 0);
    if (k === "view-menu") setTimeout(() => $('.row[data-path="public/views/daily_revenue"] .row-more').click(), 0);
    if (k === "view-ddl") openObj("daily_revenue");
    if (k === "fn-menu") { fnOpen(); setTimeout(() => $('.row[data-path="public/functions/order_total"] .row-more').click(), 0); }
    if (k === "fn-ddl") { fnOpen(); openObj("order_total"); }
  };
}
