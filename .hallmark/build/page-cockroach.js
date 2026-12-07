  // CockroachDB (proposed): Query 1 to 5 are tabs on this page. The same query tab as PostgreSQL (CockroachDB speaks its
  // wire protocol); what differs is the 40001 retry error, Cancel (CANCEL QUERY from a second connection, since there's
  // no pg_cancel_backend), SHOW statements sent as written, and the guard asking about UPSERT and SET CLUSTER SETTING.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", q2Retried = false;
  const NAMES = { q1: ["Last day's orders", "Saved queries / Orders"], q2: ["Restock plushies", "Saved queries / Inventory"], q3: ["Query 3", "Not saved"], q4: ["Query 4", "Not saved"], q5: ["Query 5", "Not saved"] };
  const MS = { q1: "12 ms", q2: "48 ms", q3: "21 ms", q4: "9 ms", q5: "31 ms" };
  const ROWS = { q1: "20", q3: "3" };
  const FROM = "from shop_crdb (CockroachDB v26.4.2), database shop";
  // [kind, text]: info is what CockroachDB says, note is ypacapy's, err an error
  const MSGS = {
    q1: () => [["note", `20 rows in 12 ms, ${FROM}`], ["note", "No limit of its own, so ypacapy added limit 20."], ["note", "customer_id is int8 from unique_rowid(). It comes through as text, so every digit is kept."]],
    q2: () => (q2Retried
      ? [["info", "BEGIN"], ["info", "UPDATE 1"], ["info", "INSERT 0 1"], ["info", "COMMIT"], ["note", `Committed in 48 ms, ${FROM}`]]
      : [["info", "BEGIN"], ["info", "UPDATE 1"], ["err", "ERROR: restart transaction: TransactionRetryWithProtoRefreshError: WriteTooOldError"], ["err", "SQLSTATE: 40001"], ["note", "ypacapy closed that connection, so the next run starts on a clean one."]]),
    q3: () => [["note", `3 rows in 21 ms, ${FROM}`], ["note", "A SHOW statement goes as written: ypacapy adds no limit to it."]],
    q4: () => [["info", "INSERT 0 1"], ["note", `1 row in 9 ms, ${FROM}`]],
    q5: () => [["info", "SET CLUSTER SETTING"], ["note", `Done in 31 ms, ${FROM}`]],
  };
  const rest = (t) => (t === "q2" && !q2Retried ? "retry" : "full");
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3", "q4", "q5"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab === "q1" || tab === "q2", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab));
    });
    $(".res-tools").hidden = sub === "messages" || state !== "full" || !ROWS[tab];
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const meta = { full: ["ok", "OK", MS[tab]], retry: ["fail", "Retry", "14 ms"], lost: ["fail", "Disconnected", "30.0 s"], loading: ["dim", "Running", ""], idle: ["dim", "Not run yet", ""], cancelled: ["dim", "Stopped", "4.6 s"] }[state];
    const lim = tab === "q1" && state === "full" ? "limit 20" : "";
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${lim ? `<span class="dim">${lim}</span>` : ""}`;
    $("#r-n").textContent = state === "full" ? ROWS[tab] || "" : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    $("#cr-msgs").innerHTML = MSGS[tab]().map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  let timer;
  function go(next, ms = 700) { if (state === "loading") return; sub = "results"; state = "loading"; render(); timer = setTimeout(() => { state = next(); render(); }, ms); }
  function runQuery() { go(() => rest(tab)); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { tab = b.closest(".tab").dataset.tab; state = rest(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = "cancelled"; render(); });
  // Run again after a 40001: the same text, sent again because you asked
  $$("[data-rerun]").forEach((b) => b.addEventListener("click", () => { if (tab === "q2") q2Retried = true; runQuery(); }));
  $("#reconnect").addEventListener("click", runQuery);
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(); }));

  window.pvShow = (k) => {
    clearTimeout(timer);
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { show: "q3", retry: "q2", retried: "q2", "guard-confirm": "q4", "guard-pass": "q5" }[k] || "q1";
    q2Retried = k === "retried";
    sub = k === "messages" ? "messages" : "results";
    // a guard ask comes before the run, so nothing shows under it yet
    state = { running: "loading", cancelled: "cancelled", retry: "retry", lost: "lost", "guard-confirm": "idle", "guard-pass": "idle" }[k] || "full";
    const dlg = { "guard-confirm": "guard-confirm-dlg", "guard-pass": "guard-pass-dlg" }[k];
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = d.id !== dlg; });
    render();
  };
