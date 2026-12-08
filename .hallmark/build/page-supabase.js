  // Supabase (proposed): Query 1 to 3 are tabs on this page. The same query tab as PostgreSQL (Supabase is PostgreSQL);
  // what differs is the pooler the connection goes through, named on the query line, and the tree, where the schemas
  // Supabase makes sit folded in one Supabase group under the project's own.
  const run = $("#run");
  let tab = "q1", state = "full", sub = "results", tx = false, qualified = false;
  const NAMES = { q1: ["Last day's orders", "Saved queries / Orders"], q2: ["Query 2", "Not saved"], q3: ["Query 3", "Not saved"] };
  const MS = { q1: "38 ms", q2: "31 ms", q3: "29 ms" };
  const rows = (t) => ({ q1: "20", q2: "8", q3: qualified ? "5" : "" })[t];
  const from = () => `from shop_supabase (PostgreSQL 17.6 on Supabase), database postgres, through the ${tx ? "Transaction pooler, aws-0-ap-southeast-1.pooler.supabase.com:6543" : "Session pooler, aws-0-ap-southeast-1.pooler.supabase.com:5432"}`;
  // [kind, text]: info is what PostgreSQL says, note is ypacapy's, err an error
  const MSGS = {
    q1: () => [["note", `20 rows in 38 ms, ${from()}`], ["note", "No limit of its own, so ypacapy added limit 20."], ...(tx ? [["note", "Sent without a prepared statement: the Transaction pooler can't keep one between runs."]] : [])],
    q2: () => [["note", `8 rows in 31 ms, ${from()}`], ["note", "No limit of its own, so ypacapy added limit 20."]],
    q3: () => (qualified
      ? [["note", `5 rows in 27 ms, ${from()}`], ["note", "No limit of its own, so ypacapy added limit 20."]]
      : [["err", 'ERROR: relation "objects" does not exist'], ["err", "SQLSTATE: 42P01"], ["note", `In 29 ms, ${from()}`], ["note", "The run before set search_path to storage. On the Transaction pooler that ended with its run."]]),
  };
  const rest = (t) => (t === "q3" && !qualified ? "txset" : t === "q3" ? "objects" : "full");
  function render() {
    $$(".tab[data-tab]").forEach((t) => (t.dataset.tab === tab ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
    ["q1", "q2", "q3"].forEach((q) => { $(`#code-${q}`).hidden = tab !== q; });
    $("#q-name").textContent = NAMES[tab][0]; $("#q-path").textContent = NAMES[tab][1];
    { const saved = tab === "q1", sv = $("#save"); sv.disabled = saved; sv.dataset.saved = String(saved); $(".save-label", sv).textContent = saved ? "Saved" : "Save"; sv.title = saved ? "No changes since the last save" : "Save  ⌘S"; }
    const pool = $("#sb-pool");
    pool.textContent = tx ? "Transaction pooler" : "Session pooler";
    pool.title = `aws-0-ap-southeast-1.pooler.supabase.com:${tx ? "6543" : "5432"}`;
    const q3t = $$("#code-q3 .q-tb").find((x) => /objects$/.test(x.textContent)); if (q3t) q3t.textContent = qualified ? "storage.objects" : "objects";
    $$(".subtab[data-sub]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.sub === sub)));
    $$(".response .state").forEach((s) => {
      const w = s.dataset.when;
      s.hidden = sub === "messages" ? w !== "messages" : !(w === state && (!s.dataset.for || s.dataset.for === tab));
    });
    const ok = state === "full" || state === "objects";
    $(".res-tools").hidden = sub === "messages" || !ok || !rows(tab);
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy;
    const meta = ok ? ["ok", "OK", tab === "q3" ? "27 ms" : MS[tab]] : state === "txset" ? ["fail", "Error", MS.q3] : ["dim", "Running", ""];
    const lim = ok && rows(tab) ? "limit 20" : "";
    $("#r-meta").innerHTML = `<span class="${meta[0]}">${meta[1]}</span>${meta[2] ? `<span class="dim">${meta[2]}</span>` : ""}${lim ? `<span class="dim">${lim}</span>` : ""}`;
    $("#r-n").textContent = ok ? rows(tab) || "" : "";
    $("#r-n").hidden = !$("#r-n").textContent;
    $("#sb-msgs").innerHTML = MSGS[tab]().map(([k, t]) => `<span class="l msg-${k}">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`).join("");
  }
  let timer;
  function go(next, ms = 700) { if (state === "loading") return; sub = "results"; state = "loading"; render(); timer = setTimeout(() => { state = next(); render(); }, ms); }
  function runQuery() { go(() => rest(tab)); }
  run.addEventListener("click", runQuery);
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); runQuery(); } });
  $$(".tab[data-tab] .tab-main").forEach((b) => b.addEventListener("click", () => { tab = b.closest(".tab").dataset.tab; tx = tab === "q3"; state = rest(tab); render(); }));
  $$(".subtab[data-sub]").forEach((s) => s.addEventListener("click", () => { sub = s.dataset.sub; render(); }));
  $("#cancel").addEventListener("click", () => { clearTimeout(timer); state = rest(tab); render(); });
  // Use storage.objects: names the schema in the editor and runs it, so the run no longer leans on search_path
  $("#sb-qualify").addEventListener("click", () => { qualified = true; tab = "q3"; runQuery(); });

  // the tree: open or close a group by its path, as a click would
  const setOpen = (path, open) => {
    const g = $(`#tree [data-group="${path}"]`);
    if (g && (g.getAttribute("aria-expanded") === "true") !== open) g.click();
  };
  const treeFilter = (v) => { const f = $("#tree-filter"); f.value = v; f.dispatchEvent(new Event("input")); };

  window.pvShow = (k) => {
    clearTimeout(timer);
    $(`.rail-item[data-rail="${k === "history" ? "history" : "schema"}"]`).click();
    tab = { "auth-users": "q2", "tx-set": "q3", "tx-fixed": "q3" }[k] || "q1";
    tx = k.startsWith("tx-");
    qualified = k === "tx-fixed";
    sub = k === "messages" || k === "tx-messages" ? "messages" : "results";
    state = k === "running" ? "loading" : rest(tab);
    treeFilter(k === "filter" ? "users" : "");
    const internal = k === "internal" || k === "auth-users";
    setOpen("supabase", internal);
    setOpen("supabase/auth", internal);
    render();
  };
