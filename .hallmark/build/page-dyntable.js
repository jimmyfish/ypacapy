  // DynamoDB table tab (proposed): a Scan's first page of orders, a where sent as a PartiQL filter, the keys and indexes
  // from DescribeTable, and the grid's own editing. The edits are drawn as states: changed cells green, an attribute
  // added or removed on one item, an item marked to delete, a new item with both keys. Save asks first (Low), then
  // writes everything in one transaction; an item someone changed since the page was read fails the whole save.
  const run = $("#run"), where = $("#where");
  let view = "items", state = "items";
  const EDITING = ["edit", "key", "fail"];
  function render() {
    $$(".subtab[data-view]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.view === view)));
    $$(".response .state").forEach((s) => { s.hidden = s.dataset.viewOf !== view || (view === "items" && s.dataset.when !== state); });
    const rows = view === "items" && ["items", ...EDITING].includes(state);
    $("#t-tools").hidden = !rows && state !== "nomatch";
    $("#dt-bar").hidden = !["edit", "key"].includes(state);
    $("#dt-fail-bar").hidden = state !== "fail";
    $(".q-pager", $("#t-tools")).hidden = EDITING.includes(state);
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy || view !== "items";
    $("#t-refresh").disabled = busy || view !== "items";
    // a where on the partition key makes it a Query; anything else stays a Scan, said under the name
    const q = where.value.trim(), byKey = /\bcustomer_id\s*=/.test(q);
    $("#dt-scan-l").textContent = byKey ? "A Query on customer_id" : q ? "A scan, filtered: 20 items read a page" : "A scan, 20 items a page";
    $("#t-ms").textContent = busy ? "reading" : byKey ? "9 ms" : "24 ms";
    $("#t-ru").textContent = byKey ? "1 RCU" : "2.5 RCU";
    $("#t-ru").hidden = busy;
  }
  $$(".subtab[data-view]").forEach((s) => s.addEventListener("click", () => { view = s.dataset.view; if (state === "loading") state = "items"; render(); }));
  function reload() {
    if (EDITING.includes(state)) return;
    view = "items"; state = "loading"; render();
    setTimeout(() => { state = /'lost'/.test(where.value) ? "nomatch" : "items"; render(); }, 500);
  }
  run.addEventListener("click", reload);
  $("#t-refresh").addEventListener("click", reload);
  where.addEventListener("keydown", (e) => { if (e.key === "Enter") reload(); });
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); reload(); } });
  $$("[data-row-pick]").forEach((s) => s.addEventListener("change", () => { $("[data-row-face]", s.parentElement).textContent = Number(s.value).toLocaleString("en-US"); reload(); }));
  $("#dt-next").addEventListener("click", () => { where.value = ""; reload(); });
  // Discard and Revert drop the edits and show the page as read
  [$("#dt-discard"), $("#dt-revert")].forEach((b) => b.addEventListener("click", () => { state = "items"; render(); }));
  $("#dt-save").addEventListener("click", () => { $("#guard-confirm-dlg").hidden = false; });
  $("#dt-fail-go").addEventListener("click", () => $(".state[data-when='fail'] tr.row-fail")?.scrollIntoView({ block: "nearest" }));
  const more = $("#dt-fail-more");
  more.addEventListener("click", () => { const open = more.getAttribute("aria-expanded") !== "true"; more.setAttribute("aria-expanded", String(open)); $("#dt-fail-says").hidden = !open; more.textContent = open ? "Hide" : "Details"; });
  const toast = $("#dt-toast");
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $("#guard-confirm-dlg form").addEventListener("submit", (e) => {
    e.preventDefault(); $("#guard-confirm-dlg").hidden = true;
    state = "items"; render();
    toast.textContent = "Saved 5 changes to orders in one transaction, for 10 write units"; toast.hidden = false;
    setTimeout(() => { toast.hidden = true; }, 3200);
  });

  window.pvShow = (k) => {
    $(`.rail-item[data-rail="schema"]`).click();
    view = k === "indexes" ? "indexes" : "items";
    state = { edit: "edit", key: "key", "save-ask": "edit", fail: "fail", "fail-open": "fail", nomatch: "nomatch", loading: "loading" }[k] || "items";
    where.value = k === "nomatch" ? "status = 'lost'" : "";
    $("#guard-confirm-dlg").hidden = k !== "save-ask";
    toast.hidden = k !== "saved";
    if (k === "saved") toast.textContent = "Saved 5 changes to orders in one transaction, for 10 write units";
    const open = k === "fail-open";
    more.setAttribute("aria-expanded", String(open)); $("#dt-fail-says").hidden = !open; more.textContent = open ? "Hide" : "Details";
    render();
  };
