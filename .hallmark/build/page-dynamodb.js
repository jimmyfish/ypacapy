  // DynamoDB (proposed): Query 1 to 5 are tabs on this page; orders is a table tab on dyntable.html. The same query tab
  // as PostgreSQL, in PartiQL. What differs: read units in the meta, a scan said to be one before it runs (status isn't
  // a key) and after (how many items it read to find these), pages by LastEvaluatedKey where the row limit counts items
  // read, not found, the index that would make it a Query offered as a button (never applied on its own), throttling,
  // an expired SSO sign-in, PartiQL's one-item DELETE, and an INSERT that never overwrites.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", ix = false, strong = false;
  const off = { q2: 0 };
  // q2 pages: 7 found in the first 100 read, 3 in the next (the end of the table)
  const PAGES = { 0: 7, 100: 3 };
  const NAMES = { q1: ["Orders for one customer", "Saved queries / Orders"], q2: ["Query 2", "Not saved"], q3: ["Query 3", "Not saved"], q4: ["Query 4", "Not saved"], q5: ["Query 5", "Not saved"] };
  const FROM = () => `from shop_dynamo (DynamoDB, ap-southeast-1), ${strong ? "strongly" : "eventually"} consistent`;
  const RU = () => ({ q1: strong ? "3 RCU" : "1.5 RCU", q2: ix ? "1 RCU" : off.q2 ? "12.5 RCU" : "12.5 RCU", q3: "1 WCU", q5: "1 WCU" }[tab] || "");
  const MS = () => ({ q1: "18 ms", q2: ix ? "11 ms" : "142 ms", q3: "9 ms", q4: "6 ms", q5: "8 ms" }[tab]);
  // [kind, text]: info is what DynamoDB says, note is ypacapy's, err an error
  const MSGS = {
    q1: () => [["note", `12 items in 18 ms, ${FROM()}`], ["note", `A Query: customer_id is the partition key, so DynamoDB read this customer's items only. Consumed ${RU()}.`], ["note", "No item carries every attribute: an empty, hatched cell is one the item doesn't have. NULL is a value of its own."]],
    q2: () => (ix
      ? [["note", `10 items in 11 ms, from shop_dynamo (DynamoDB, ap-southeast-1), on the index by_status`], ["note", "A Query on by_status. Consumed 1 RCU. A global index is always read eventually consistent, whatever the query line says."]]
      : [["note", `${PAGES[off.q2]} items in 142 ms, ${FROM()}`], ["info", `ScannedCount: 100, Count: ${PAGES[off.q2]}, ConsumedCapacity: 12.5 RCU`], ["note", off.q2 ? "Page 2, from page 1's LastEvaluatedKey. DynamoDB sent none back this time: that's the end of orders." : "A scan. The row limit (100) is how many items DynamoDB reads per page, not how many it returns, so a filtered page can come back short. Next page sends LastEvaluatedKey back and reads on."]]),
    q3: () => [["note", `Updated 1 item in 9 ms, ${FROM()}. Consumed 1 WCU.`]],
    q4: () => [["err", "ValidationException: Where clause does not contain a mandatory equality on all key attributes"], ["note", "Nothing was deleted."]],
    q5: () => (state === "duplicate" ? [["err", "DuplicateItemException: Duplicate primary key exists in table"], ["note", "Nothing was written."]] : [["note", `Inserted 1 item in 8 ms, ${FROM()}. Consumed 1 WCU.`]]),
  };
  const rest = (t) => (t === "q4" ? "keyneeded" : "full");
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3", "q4", "q5"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#dy-ix").hidden = !ix;
    // said before it runs: status isn't a key of orders. The index's own key is status, so it goes once ix is on
    $("#dy-scan-hint").hidden = tab !== "q2" || ix;
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab === "q1", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab) && (!s.dataset.page || Number(s.dataset.page) === off.q2) && (!s.dataset.ix || s.dataset.ix === (ix ? "1" : "0")));
    });
    const shows = state === "full";
    const rows = shows ? { q1: 12, q2: ix ? 10 : PAGES[off.q2] }[tab] || 0 : 0;
    $(".res-tools").hidden = sub === "messages" || !rows;
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const meta = { full: ["ok", "OK", MS()], keyneeded: ["fail", "ValidationException", "6 ms"], duplicate: ["fail", "DuplicateItemException", "7 ms"], throttled: ["fail", "Throttled", "1.9 s"], expired: ["fail", "Signed out", "2 ms"], loading: ["dim", "Running", ""], cancelled: ["dim", "Stopped", ""], idle: ["dim", "Not run", ""] }[state];
    const extra = shows && RU() ? [RU()] : [];
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${extra.map((x) => `<span class="dim">${x}</span>`).join("")}`;
    $("#r-n").textContent = rows ? String(rows) : "";
    $("#r-n").hidden = !rows;
    const pg = $("#q-pager"), paged = tab === "q2" && !ix && shows;
    pg.hidden = !paged || sub !== "results";
    $("#q-refresh").hidden = !paged;
    if (!pg.hidden) {
      // no total and no "1 – 100": the range is what came back; the hint says how many were read for it
      $("#q-range").textContent = off.q2 ? `${PAGES[0] + 1} – ${PAGES[0] + PAGES[100]}` : `1 – ${PAGES[0]}`;
      $("#q-hint").hidden = false; $("#q-hint").textContent = off.q2 ? "200 read" : "100 read";
      $("#q-prev").disabled = off.q2 === 0;
      $("#q-next").disabled = off.q2 !== 0;
      $("#q-next").title = off.q2 === 0 ? "Next page: sends LastEvaluatedKey back and reads on" : "That's the end of orders";
    }
    $("#dy-run-line").textContent = tab === "q2" && ix ? "ap-southeast-1, Query on by_status" : `ap-southeast-1, ${strong ? "strongly" : "eventually"} consistent`;
    $("#dy-msgs").innerHTML = MSGS[tab]().map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  let timer;
  function go(next, ms = 700) {
    if (state === "loading") return;
    sub = "results"; state = "loading"; render();
    timer = setTimeout(() => { state = next(); render(); }, ms);
  }
  function runQuery() { if (tab === "q2") off.q2 = 0; go(() => rest(tab), tab === "q2" && !ix ? 1100 : 600); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { if (b.dataset.href && !b.closest(".tab").dataset.tab.startsWith("q")) return; clearTimeout(timer); tab = b.closest(".tab").dataset.tab; state = rest(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  $("#q-next").addEventListener("click", () => { off.q2 = 100; go(() => "full", 500); });
  $("#q-prev").addEventListener("click", () => { off.q2 = 0; go(() => "full", 500); });
  $("#q-refresh").addEventListener("click", () => go(() => "full", 500));
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = "cancelled"; render(); });
  $$("[data-rerun]").forEach((b) => b.addEventListener("click", runQuery));
  // the index is yours to pick: the button writes ."by_status" into the query, then runs it
  $("#dy-use-ix").addEventListener("click", () => { ix = true; runQuery(); });
  $("#dy-copy-login").addEventListener("click", (e) => { navigator.clipboard?.writeText("aws sso login --profile shop-prod"); e.currentTarget.lastChild.textContent = "Copied"; });
  // the query line's Reads: strongly consistent costs twice the read units
  $('.ctx select[aria-label="Reads"]').addEventListener("change", (e) => { strong = e.target.selectedIndex === 1; render(); });
  $$("[data-guard-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; }));
  $$("#guard-confirm-dlg form, #guard-pass-dlg form").forEach((f) => f.addEventListener("submit", (e) => { e.preventDefault(); f.closest(".backdrop").hidden = true; runQuery(); }));

  window.pvShow = (k) => {
    clearTimeout(timer);
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { scan: "q2", "scan-paged": "q2", "scan-index": "q2", throttled: "q2", "guard-confirm": "q3", updated: "q3", "key-needed": "q4", "guard-pass": "q5", duplicate: "q5" }[k] || "q1";
    ix = k === "scan-index";
    off.q2 = k === "scan-paged" ? 100 : 0;
    sub = k === "messages" ? "messages" : "results";
    // a guard ask comes before the run, so nothing shows under it yet
    state = { running: "loading", cancelled: "cancelled", throttled: "throttled", expired: "expired", "key-needed": "keyneeded", duplicate: "duplicate", "guard-confirm": "idle", "guard-pass": "idle" }[k] || "full";
    const dlg = { "guard-confirm": "guard-confirm-dlg", "guard-pass": "guard-pass-dlg" }[k];
    $$("#guard-confirm-dlg, #guard-pass-dlg").forEach((d) => { d.hidden = d.id !== dlg; });
    render();
  };
