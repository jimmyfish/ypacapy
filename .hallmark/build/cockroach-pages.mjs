// Build-time: CockroachDB's preview page (cockroach.html), assembled with kit.mjs; build.mjs writes it. Its browser script is page-cockroach.js.
import { ic, tr, esc, kb, es, esHist, c, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, runGroup, app, sel, bar, page, js, K, TB, S, MF, MN, MC, IND, aGuard } from "./kit.mjs";

export const pages = {};

// ---------- CockroachDB (proposed) ----------
// PostgreSQL's wire protocol, so the same query tab, grid, limit, guard and history as PostgreSQL. What is CockroachDB's
// own: the 40001 retry error (another transaction wrote the same rows first; ypacapy offers Run again, never re-runs a
// write itself), Cancel as CANCEL QUERY from a second connection (CockroachDB has no pg_cancel_backend), SHOW statements
// sent as written, int8 ids from unique_rowid() kept to the digit, row estimates from SHOW TABLES (table statistics; none
// before they're collected),
// UPSERT asked about with INSERT, and SET CLUSTER SETTING as a guard kind of its own.
const CRCONN = "shop_crdb";
const CRCONNS = [CONNS[0], [CRCONN, "server", 4, "cockroach"]];
const CRVER = "CockroachDB v26.4.2";
const CRTABS = [["q1", "square-code", "Query 1", "./cockroach.html"], ["q2", "square-code", "Query 2", "./cockroach.html?show=retry"], ["q3", "square-code", "Query 3", "./cockroach.html?show=show"], ["q4", "square-code", "Query 4", "./cockroach.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./cockroach.html?show=guard-pass"]];
const crtabs = (active, local) => tabsbar(active, local, { tabs: CRTABS, pinned: [], conn: CRCONN });
const crCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${CRTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const CRQ = {
  q1: [MC("-- Orders from the last day, newest first"), `${K("select")} o.id, o.customer_id, o.status, o.total, o.items, o.ship_to, o.created_at`, `${K("from")} ${TB("orders")} o`, `${K("where")} o.created_at &gt; ${MF("now")}() - ${K("interval")} ${S("1 day")}`, `${K("order by")} o.created_at ${K("desc")};`],
  q2: [MC("-- Take two plushies off the shelf for one order"), `${K("begin")};`, `${K("update")} ${TB("products")} ${K("set")} stock = stock - ${MN("2")} ${K("where")} sku = ${S("CAPY-PLUSH-L")};`, `${K("insert into")} ${TB("order_items")} (order_id, sku, qty)`, `${IND(2)}${K("values")} (${S("7c1e9a40-3b2d-4f6e-9a18-5d0c2b7e4f13")}, ${S("CAPY-PLUSH-L")}, ${MN("2")});`, `${K("commit")};`],
  q3: [`${K("show ranges from table")} ${TB("orders")};`],
  q4: [MC("-- Fix a typo'd email; insert it if the customer isn't there"), `${K("upsert into")} ${TB("customers")} (id, email, name)`, `${IND(2)}${K("values")} (${MN("1031925417260302337")}, ${S("rina@capy.id")}, ${S("Rina Hartono")});`],
  q5: [`${K("set cluster setting")} sql.defaults.statement_timeout = ${S("30s")};`],
};
const CRSTAT = ["paid", "shipped", "packed", "paid", "delivered", "refunded", "paid", "shipped"];
const CRCITY = ["Jakarta", "Bandung", "Surabaya", "Yogyakarta", "Medan", "Denpasar", "Makassar", "Semarang"];
export const CRUUID = (i) => { const h = (n) => ((n * 2654435761) >>> 0).toString(16).padStart(8, "0"); return `${h(i + 7)}-${h(i + 11).slice(0, 4)}-4${h(i + 13).slice(0, 3)}-${["8", "9", "a", "b"][i % 4]}${h(i + 17).slice(0, 3)}-${h(i + 19)}${h(i + 23).slice(0, 4)}`; };
const crTs = (i) => `2026-12-05 ${String(14 - Math.floor(i / 3)).padStart(2, "0")}:${String((59 - i * 7 + 600) % 60).padStart(2, "0")}:${String((i * 23) % 60).padStart(2, "0")}.${String(100000 + i * 37241).slice(0, 6)}+07:00`;
// unique_rowid() ids pass 2^53: the grid shows what the server sent, every digit
const CRROWID = (i) => (1031925417260302337n + BigInt(i) * 3906250000013n).toString();
const CRORD = Array.from({ length: 20 }, (_, i) => [CRUUID(i), CRROWID(i * 5 % 17), CRSTAT[i % 8], [129000, 349000, 89900, 1249000, 45000, 219500, 680000, 99000][i % 8] * (1 + (i % 3)), 1 + (i % 4), { city: CRCITY[i % 8], zip: String(10110 + i * 431) }, crTs(i)]);
const CRORD_COLS = [["id", "uuid"], ["customer_id", "int8"], ["status", "text"], ["total", "numeric"], ["items", "int8"], ["ship_to", "jsonb"], ["created_at", "timestamptz"]];
const crHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: /^(int|numeric)/.test(t) })).join("")}</tr></thead>`;
const crGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${crHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const crOrdRow = (r, i) => tr(i, [`<td class="mono">${r[0]}</td>`, c.id(r[1]), c.text(r[2]), c.num(r[3], true), c.num(r[4]), c.json(r[5]), c.ts(r[6])], i === 3);
const CR_RANGES = [["&lt;before:/Table/112&gt;", '…/1/"3fd2a1c0-…"', 82, "{1,2,3}", '{"region=ap-southeast-1,az=a","region=ap-southeast-1,az=b","region=ap-southeast-1,az=c"}'], ['…/1/"3fd2a1c0-…"', '…/1/"a8e14b77-…"', 117, "{1,3,4}", '{"region=ap-southeast-1,az=a","region=ap-southeast-1,az=c","region=ap-southeast-1,az=a"}'], ['…/1/"a8e14b77-…"', "&lt;after:/Table/113&gt;", 140, "{2,3,4}", '{"region=ap-southeast-1,az=b","region=ap-southeast-1,az=c","region=ap-southeast-1,az=a"}']];
const crWork = `${crtabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-cockroach">CR</span><strong>${CRCONN}</strong><span class="sep">/</span>${sel("Database", ["shop", "defaultdb", "postgres"])}<span class="sep">/</span>${sel("Schema", ["public", "inventory"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Last day's orders</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(CRQ).map(([q, l]) => crCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">12&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${STATE("full", crGrid("Results of Query 1", CRORD_COLS, CRORD.map((r, i) => crOrdRow(r, i + 1)).join("\n"), inspector("customer_id", "int8", 3, CRORD[2][1])), ' data-for="q1"')}
${STATE("full", es({ tone: "done", icon: "git-commit-horizontal", title: "Committed", line: "2 statements in a transaction: 1 row updated, 1 row inserted." }), ' data-for="q2"')}
${STATE("full", crGrid("Results of Query 3", [["start_key", "text"], ["end_key", "text"], ["range_id", "int8"], ["replicas", "int8[]"], ["replica_localities", "text[]"]], CR_RANGES.map((r, i) => tr(i + 1, [`<td class="mono">${r[0]}</td>`, `<td class="mono">${r[1]}</td>`, c.id(r[2]), `<td class="mono">${r[3]}</td>`, `<td class="mono">${esc(r[4])}</td>`])).join("\n")), ' data-for="q3"')}
${STATE("full", es({ tone: "done", icon: "circle-check", title: "1 row written", line: "UPSERT inserted or replaced the row with that id." }), ' data-for="q4"')}
${STATE("full", es({ tone: "done", icon: "settings-2", title: "Cluster setting changed", line: "sql.defaults.statement_timeout is 30s for new sessions on every node." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${CRCONN}</strong><span>Session 187f3a2c91d04e6b, started 4.2&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent CANCEL QUERY for this session's statement from a second connection, and CockroachDB stopped it and rolled it back. Cancelling your own query needs no extra privilege.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="retry" hidden><div class="error-box">
            <strong>Another transaction got to these rows first</strong>
            <span class="hint-line">CockroachDB rolled this one back, so nothing from it was kept. Running it again usually goes through. ypacapy never re-runs a write on its own.</span>
<pre class="db-says"><span class="bad">ERROR: restart transaction: TransactionRetryWithProtoRefreshError: WriteTooOldError</span>
write for key /Table/114/1/"CAPY-PLUSH-L"/0 at timestamp 1764921842.118402000,0 too old;
must write at or above 1764921842.120511000,1
SQLSTATE: 40001</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${CRCONN}</strong>
            <span class="msg">server closed the connection unexpectedly</span>
            <span class="hint-line">shop-prod-8812…cockroachlabs.cloud:26257 stopped answering while the query ran. A transaction that didn't commit is rolled back by CockroachDB.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="cr-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
const CR_TREE = `
${schemaRow("public", "public", 9, 0, true, false)}
${group("public/tables", "Tables", 6, 16, true)}
${[["orders", "1.2M"], ["order_items", "3.4M"], ["customers", "210k"], ["products", "8.4k"], ["carts", "61k"], ["promo_codes", ""]].map(([n, e]) => item(`public/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("public/views", "Views", 2, 16, false)}
${["v_daily_sales", "v_low_stock"].map((n) => item(`public/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("public/functions", "Functions", 1, 16, false)}
${["order_total"].map((n) => item(`public/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("inventory", "inventory", 4, 0, false, false)}
`;
const crSide = schemaSide("", { tree: CR_TREE });
const crhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${CRCONN} / ${db || "shop"}`);
const crHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${CRCONN} history" aria-label="Search ${CRCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${crhrow("select o.id, o.customer_id, o.status, o.total from orders o where o.created_at > now() - interval '1 day' order by o.created_at desc", "14:08", "20", "rows")}
${crhrow("begin; update products set stock = stock - 2 where sku = 'CAPY-PLUSH-L'; …", "14:02", "40001", "fail")}
${crhrow("show ranges from table orders", "13:51", "3", "rows")}
${crhrow("select job_id, job_type, status, fraction_completed from [show jobs] where status = 'running'", "11:20", "2", "rows", "defaultdb")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(CRCONN)}
      </div>
    </aside>`;
const CR_UPSERT = { sub: "UPSERT writes rows, so it's asked about with INSERT.", kinds: ["INSERT"], cmd: "upsert into customers (id, email, name)\n  values (1031925417260302337, 'rina@capy.id', 'Rina Hartono');", icon: "circle-alert" };
const CR_CLUSTER = { sub: "It changes a setting for the whole cluster: every database, every user.", kinds: ["SET CLUSTER SETTING"], cmd: "set cluster setting sql.defaults.statement_timeout = '30s';", icon: "circle-alert" };
const crAsk = (id, o) => aGuard({ conn: CRCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const crGuardDialogs = crAsk("guard-confirm-dlg", CR_UPSERT) + crAsk("guard-pass-dlg", { verify: true, touch: true, ...CR_CLUSTER });
pages["cockroach.html"] = page({
  title: "ypacapy preview, CockroachDB",
  desc: "Design preview of a CockroachDB connection in ypacapy: PostgreSQL's query tab, the 40001 retry error, Cancel as CANCEL QUERY, SHOW statements as written, int8 ids kept to the digit, and the guard on UPSERT and SET CLUSTER SETTING.",
  barHtml: bar("cockroach", [["results", "Results, limit added"], ["messages", "Messages"], ["show", "SHOW RANGES"], ["running", "Running"], ["cancelled", "Cancelled"], ["retry", "40001: run again"], ["retried", "Run again: committed"], ["lost", "Connection lost"], ["guard-confirm", "Low: UPSERT"], ["guard-pass", "Strict: SET CLUSTER SETTING"], ["history", "History"]]),
  body: app({ current: CRCONN, conns: CRCONNS, side: crSide + crHistory + savedSide, work: crWork, overlay: crGuardDialogs }),
  script: js("page-cockroach.js"),
});
