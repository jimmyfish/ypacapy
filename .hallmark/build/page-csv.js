// Import a CSV (proposal, T32). The dialog matches the file's columns to the table's by name, checks every row against
// each column's type before Import turns on, then the write guard asks and the rows go in one transaction: Stop or a
// failed row rolls all of it back. The checks here are the preview's stand-ins for the whole-file read.
{
  const { COLS, CSV } = JSON.parse($("#csv-data").textContent);
  const bd = $("#csv-bd"), rowsEl = $("#csv-rows"), toast = $("#csv-toast"), go = $("#csv-go");
  const ROWS = 12480, EMPTY = 214;
  const st = { map: [], header: true, issues: false, myisam: false, view: "map" };
  let runT = 0, toastT = 0;
  const fmt = (n) => n.toLocaleString("en-US");
  const escH = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const ico = (n) => `<svg aria-hidden="true" class="ico"><use href="#i-${n}"/></svg>`;
  const norm = (s) => s.toLowerCase().replace(/[\s_]/g, "");
  const head = (i) => (st.header ? CSV[i].h : `Column ${i + 1}`);
  const note = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 2800); };

  // by name, ignoring case, spaces and underscores; without a header, by position
  const autoMap = () => COLS.map((c, i) => (st.header ? CSV.findIndex((f) => norm(f.h) === norm(c.n)) : i < CSV.length ? i : -1));
  const ONE = { int: "a whole number", num: "a number", ts: "a date and time" };
  const KIND = { int: "whole numbers", num: "numbers", ts: "dates and times" };

  // one column's check: [tone, text]. ok, info (left out, fine), warn (fits, but read this), err (Import stays off)
  function check(c, ci) {
    if (ci < 0) {
      if (c.def) return ["info", `Left out: gets its default, <code>${escH(c.def)}</code>`];
      if (!c.nn) return ["info", "Left out: null in every row"];
      return ["err", "Needs a column: it's not null and has no default."];
    }
    const f = CSV[ci];
    if (!st.header && f.k !== "char3" && f.k !== "enum") return ["err", `Line 1 isn't ${ONE[c.k]}: <code>${escH(f.h)}</code>. Is it a header?`];
    if (!st.header && c.k === "char3") return ["err", `Line 1 is longer than 3 characters: <code>${escH(f.h)}</code>. Is it a header?`];
    if (!st.header && c.k === "enum") return ["err", `Line 1 isn't in order_status: <code>${escH(f.h)}</code>. Is it a header?`];
    const fits = c.k === f.k || (c.k === "num" && f.k === "int");
    if (!fits) {
      if (c.k === "enum") return ["err", `<code>${escH(f.v[0])}</code> isn't in order_status. ${fmt(ROWS)} rows, first on line 2.`];
      if (c.k === "char3") return ["err", `Longer than 3 characters. ${fmt(ROWS)} rows, first on line 2: <code>${escH(f.v[0])}</code>`];
      return ["err", `Not ${KIND[c.k]}. ${fmt(ROWS)} rows, first on line 2: <code>${escH(f.v[0])}</code>`];
    }
    if (st.issues && c.k === "num") return ["err", `3 rows aren't numbers. First on line 88: <code>1.299,00</code>`];
    if (st.issues && c.k === "enum") return ["err", `2 rows say <code>canceled</code>, which order_status doesn't have. It has <code>cancelled</code>. First on line 1,204.`];
    if (c.n === "id") return ["ok", "Fits. After the commit, <code>orders_id_seq</code> moves past the highest id."];
    if (f.v.includes("")) return ["ok", `Fits. ${fmt(EMPTY)} empty cells go in as null.`];
    return ["ok", `All ${fmt(ROWS)} rows fit.`];
  }
  const TONE_ICO = { ok: "circle-check", info: "circle-dot", warn: "triangle-alert", err: "circle-alert" };

  function render() {
    const rows = st.header ? ROWS : ROWS + 1;
    $("#csv-fmeta").textContent = `${fmt(rows)} rows, 284 KB`;
    let errs = 0;
    rowsEl.innerHTML = COLS.map((c, i) => {
      const ci = st.map[i], [tone, text] = check(c, ci);
      if (tone === "err") errs++;
      const key = c.key === "pk" ? `<span class="col-key" title="Primary key">${ico("key-round")}</span>` : c.key === "fk" ? `<span class="col-key" title="References customers.id">${ico("link")}</span>` : "";
      const meta = [c.t, c.nn ? "not null" : "", c.def ? `default ${c.def}` : ""].filter(Boolean).map(escH).join(", ");
      const vals = ci < 0 ? `<span class="csv-none">Nothing from the file</span>` : (st.header ? CSV[ci].v : [CSV[ci].h, ...CSV[ci].v.slice(0, 2)]).map((v) => (v === "" ? '<span class="null-pill">null</span>' : `<code class="csv-v">${escH(v)}</code>`)).join("");
      const opts = CSV.map((_, j) => `<option value="${j}"${j === ci ? " selected" : ""}>${escH(head(j))}</option>`).join("") + `<option value="-1"${ci < 0 ? " selected" : ""}>Leave out</option>`;
      return `<tr data-tone="${tone}"><th scope="row"><span class="csv-col">${escH(c.n)}${key}</span><span class="csv-type">${meta}</span></th>`
        + `<td><span class="select-wrap csv-pick"><select class="field" data-col="${i}" aria-label="File column for ${escH(c.n)}"${ci < 0 ? ' data-out=""' : ""}>${opts}</select>${ico("chevron-down").replace('class="ico"', 'class="ico select-chev"')}</span></td>`
        + `<td class="csv-vals">${vals}</td><td><div class="csv-chk">${ico(TONE_ICO[tone])}<span>${text}</span></div></td></tr>`;
    }).join("");
    const left = CSV.map((_, j) => j).filter((j) => !st.map.includes(j));
    $("#csv-left").hidden = !left.length;
    $("#csv-left").innerHTML = left.length ? `${ico("circle-slash")}<span>Not imported from the file: ${left.map((j) => `<code>${escH(head(j))}</code>`).join(", ")}</span>` : "";
    go.disabled = errs > 0;
    $("#csv-go-l").textContent = `Import ${fmt(rows)} rows`;
    const tx = $("#csv-tx");
    tx.dataset.tone = errs ? "err" : st.myisam ? "danger" : "";
    tx.innerHTML = errs
      ? `${ico("circle-alert")}<span>${errs === 1 ? "1 column won't" : `${errs} columns won't`} go in as is. Fix the file, pick another file column, or leave ${errs === 1 ? "it" : "them"} out.</span>`
      : st.myisam
        ? `${ico("triangle-alert")}<span>orders is MyISAM, so it can't roll back. Rows sent before a failure stay.</span>`
        : `${ico("layers")}<span>One transaction: if a row fails, none are kept.</span>`;
  }

  function view(v) {
    st.view = v;
    $$("[data-csv-view]", bd).forEach((x) => { x.hidden = x.dataset.csvView !== v; });
    const map = v === "map", run = v === "run", end = v === "failed" || v === "stopped";
    $("#csv-cancel").hidden = run; $("#csv-cancel").textContent = end ? "Close" : "Cancel";
    $("#csv-back").hidden = !end; $("#csv-stop").hidden = !run; go.hidden = !map;
    $("#csv-tx").hidden = !map;
    $$(".csv-x", bd).forEach((b) => { b.disabled = run; });
    $$("[data-csv-lock]", bd).forEach((b) => { b.disabled = !map; });
  }
  const open = () => { bd.hidden = false; view("map"); render(); };
  const close = () => { clearInterval(runT); bd.hidden = true; $$("[data-csv-guard]").forEach((g) => { g.hidden = true; }); };
  const guardOf = (k) => $(`[data-csv-guard="${k}"]`);

  function progress(n) {
    $("#csv-run-n").textContent = `Sending rows ${fmt(Math.max(1, n - 499))} – ${fmt(n)}`;
    $("#csv-bar").setAttribute("aria-valuenow", n);
    $("#csv-bar-fill").style.transform = `scaleX(${n / ROWS})`;
  }
  function run(animate = true, at = 500) {
    view("run"); progress(at);
    clearInterval(runT);
    if (!animate) return;
    let n = at;
    runT = setInterval(() => {
      n = Math.min(ROWS, n + 500); progress(n);
      if (n >= ROWS) { clearInterval(runT); setTimeout(() => { close(); note(`Imported ${fmt(ROWS)} rows into orders`); }, 260); }
    }, 70);
  }

  // ---------- wiring ----------
  rowsEl.addEventListener("change", (e) => {
    const s = e.target.closest("select[data-col]"); if (!s) return;
    st.map[Number(s.dataset.col)] = Number(s.value); render();
  });
  $("#csv-header").addEventListener("change", (e) => { st.header = e.target.checked; st.map = autoMap(); render(); });
  $("#csv-open").addEventListener("click", open);
  // the preview can't drop a file: a click on the drop target stands in for letting go
  $("#csv-drop").addEventListener("click", () => { $("#csv-drop").hidden = true; open(); });
  $$("[data-csv-cancel]", bd).forEach((b) => b.addEventListener("click", close));
  $("#csv-back").addEventListener("click", () => view("map"));
  $("#csv-stop").addEventListener("click", () => { clearInterval(runT); view("stopped"); });
  go.addEventListener("click", () => { guardOf(st.myisam ? "myisam" : "ask").hidden = false; });
  $$("[data-csv-guard]").forEach((g) => {
    $(".auth-actions .auth-btn:not([type=submit])", g).addEventListener("click", () => { g.hidden = true; });
    $("form", g).addEventListener("submit", (e) => { e.preventDefault(); g.hidden = true; run(); });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || bd.hidden) return;
    const g = $$("[data-csv-guard]").find((x) => !x.hidden);
    if (g) { g.hidden = true; return; }
    if (st.view !== "run") close();
  });

  window.pvShow = (k) => {
    close(); clearTimeout(toastT); toast.hidden = true;
    $("#csv-drop").hidden = k !== "drop";
    Object.assign(st, { header: k !== "noheader", issues: k === "issues", myisam: k === "myisam" || k === "guard-myisam" });
    $("#csv-header").checked = st.header;
    st.map = autoMap();
    if (!["map", "noheader"].includes(k)) st.map[5] = 5; // created_at from placed_at
    if (k === "required") st.map[3] = -1;
    if (k === "entry" || k === "drop") return;
    if (k === "done") { note(`Imported ${fmt(ROWS)} rows into orders`); clearTimeout(toastT); return; }
    open();
    if (k === "guard") guardOf("ask").hidden = false;
    if (k === "strict") guardOf("strict").hidden = false;
    if (k === "guard-myisam") guardOf("myisam").hidden = false;
    if (k === "running") run(false, 4500);
    if (k === "failed" || k === "stopped") view(k);
  };
}
