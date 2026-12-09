// Build-time: Cassandra's preview page (cassandra.html), assembled with kit.mjs; build.mjs writes it. Its browser script is page-cassandra.js.
import { ic, tr, esc, kb, ob, es, esHist, c, TYPE_ICON, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, qPager, refreshBtn, runGroup, app, sel, bar, page, js, K, TB, S, MN, MC, IND, aGuard } from "./kit.mjs";
import { CACONN, CACUST, CAROWS, CACOLS, caTimeuuid, caTs } from "./cassandra-data.mjs";

export const pages = {};

// ---------- Cassandra (proposed) ----------
// Over CQL's native protocol (9042) with ScyllaDB's Rust driver, which speaks to Cassandra 4 and 5 (and ScyllaDB). The query
// tab is PostgreSQL's; what is Cassandra's own: keyspaces instead of databases and schemas, the partition and clustering
// keys marked in the heads, pages read with Cassandra's paging state (not an offset), the ALLOW FILTERING error with the
// choice left to you, consistency per connection, Unavailable and read timeouts, a lightweight transaction's [applied], the
// server's warnings in Messages, Cancel that only stops waiting (Cassandra can't stop a request), and the guard reading
// inside a BATCH. No row counts in the tree: Cassandra has no cheap count, and size_estimates counts partitions on one node.
const CACONNS = [CONNS[0], [CACONN, "server", 5, "cassandra"]];
const CATABS = [["q1", "square-code", "Query 1", "./cassandra.html"], ["q2", "square-code", "Query 2", "./cassandra.html?show=filtering"], ["q3", "square-code", "Query 3", "./cassandra.html?show=lwt"], ["q4", "square-code", "Query 4", "./cassandra.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./cassandra.html?show=guard-pass"]];
const catabs = (active, local) => tabsbar(active, local, { tabs: CATABS, pinned: [], conn: CACONN });
const caCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="CQL editor, ${CATABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const CAQ = {
  q1: [MC("-- Every order of one customer, newest first"), `${K("select")} * ${K("from")} ${TB("orders_by_customer")}`, `${K("where")} customer_id = ${MN(CACUST)};`],
  q2: [MC("-- Unpaid orders, any customer"), `${K("select")} customer_id, order_id, total ${K("from")} ${TB("orders_by_customer")}`, `${K("where")} status = ${S("unpaid")}<span id="ca-af" hidden> ${K("allow filtering")}</span>;`],
  q3: [MC("-- Place an order, only if that id is new"), `${K("insert into")} ${TB("orders_by_customer")} (customer_id, order_id, status, total, currency)`, `${K("values")} (${MN(CACUST)}, ${MN(caTimeuuid(0))},`, `${IND(8)}${S("unpaid")}, ${MN("24.90")}, ${S("USD")}) ${K("if not exists")};`],
  q4: [`${K("truncate")} ${TB("cart_items")};`],
  q5: [`${K("begin batch")}`, `${IND(2)}${K("delete from")} ${TB("orders_by_customer")} ${K("where")} customer_id = ${MN(CACUST)} ${K("and")} order_id = ${MN(caTimeuuid(7))};`, `${IND(2)}${K("update")} ${TB("customers")} ${K("set")} order_count = order_count - ${MN("1")} ${K("where")} id = ${MN(CACUST)};`, `${K("apply batch")};`],
};
// CQL types read as the other engines' do: uuids get the id card, collections brackets, maps and user types braces
const caIcon = (t) => (/^(time)?uuid$/.test(t) ? "id-card" : /^(map|frozen|tuple)</.test(t) ? "braces" : /^(set|list)</.test(t) ? "brackets" : /^(timestamp|date|time)$/.test(t) ? "calendar-clock" : /^(tinyint|smallint|int|bigint|varint|decimal|float|double|counter)$/.test(t) ? "hash" : t === "boolean" ? "toggle-left" : "type");
const caNum = (t) => /^(tinyint|smallint|int|bigint|varint|decimal|float|double|counter)$/.test(t);
// the key marks: the partition key (the key glyph) and clustering columns (their order); from system_schema.columns
const caTh = ([n, t, key]) => th(n, t, { num: caNum(t), key }).replace(ic(TYPE_ICON(t), "t-ico"), ic(caIcon(t), "t-ico")).replace(ic("link", "k-ico"), ic(key && key.startsWith("Partition") ? "key-round" : "arrow-down", "k-ico"));
const caHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(caTh).join("")}</tr></thead>`;
const caGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${caHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const caSet = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">${a.length ? `[ ${a.map((v) => `<span class="js">"${esc(v)}"</span>`).join(", ")} ]` : "[ ]"}</td>`;
const caRow = (r, i, sel) => tr(i, [`<td class="mono">${r[0]}</td>`, `<td class="mono">${r[1]}</td>`, c.ts(r[2]), c.text(r[3]), `<td class="num">${r[4]}</td>`, c.text(r[5]), c.json(r[6]), caSet(r[7]), c.json(r[8])], sel);
const CA_UNPAID = [[CACUST, caTimeuuid(0), "24.90"], ["0f7e2a91-6c44-4d1b-9e3a-2b8d5c7f1a06", "e3f1a2c0-b2c1-11f1-9b02-024bac120011", "58.00"], ["a41c9d27-58e3-4b6f-8c12-7e9f0d3b2a54", "e3b7d410-b2c1-11f1-a6d7-0242ac120012", "12.40"], ["c8d05e13-2f7a-4e91-b6c4-1a3e9f8d7b20", "e2ff09a8-b2c1-11f1-8f3a-0242ac120010", "31.50"]];
const CA_LWT_COLS = [["[applied]", "boolean"], ["customer_id", "uuid", "Partition key"], ["order_id", "timeuuid", "Clustering key, newest first"], ["placed_at", "timestamp"], ["status", "text"], ["total", "decimal"]];
const caWork = `${catabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-cassandra">CA</span><strong>${CACONN}</strong><span class="sep">/</span>${sel("Keyspace", ["shop", "metrics", "system"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Orders for one customer</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(CAQ).map(([q, l]) => caCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">9&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-page="0">${caGrid("Results of Query 1, rows 1 to 20", CACOLS, CAROWS.slice(0, 20).map((r, i) => caRow(r, i + 1, i === 1)).join("\n"), inspector("ship_to", "frozen&lt;address&gt;", 2, `<span class="mono">${esc(JSON.stringify(CAROWS[1][8]))}</span>`))}
          </div>
          <div class="state" data-when="full" data-for="q1" data-page="20" hidden>${caGrid("Results of Query 1, rows 21 to 29", CACOLS, CAROWS.slice(20).map((r, i) => caRow(r, i + 21)).join("\n"))}
          </div>
${STATE("full", `<p class="el-from">Cassandra read every partition on every node to find these. On a big table that's slow and can time out.</p>${caGrid("Results of Query 2", [["customer_id", "uuid", "Partition key"], ["order_id", "timeuuid", "Clustering key, newest first"], ["total", "decimal"]], CA_UNPAID.map((r, i) => tr(i + 1, [`<td class="mono">${r[0]}</td>`, `<td class="mono">${r[1]}</td>`, `<td class="num">${r[2]}</td>`])).join("\n"))}`, ' data-for="q2"')}
${STATE("full", `<p class="el-from">Not applied: an order with this id is already there. Cassandra sent the row it found, and changed nothing.</p>${caGrid("Results of Query 3", CA_LWT_COLS, tr(1, [c.bool(false), `<td class="mono">${CACUST}</td>`, `<td class="mono">${caTimeuuid(0)}</td>`, c.ts(caTs(0)), c.text("unpaid"), `<td class="num">24.90</td>`]))}`, ' data-for="q3"')}
${STATE("full", es({ tone: "done", icon: "eraser", title: `Truncated ${ob("cart_items")}`, line: "Every node dropped its data for the table. Each one kept a snapshot first, as auto_snapshot is on: nodetool clearsnapshot frees that disk." }), ' data-for="q4"')}
${STATE("full", es({ tone: "done", icon: "circle-check", title: "Batch applied", line: "Both statements went as one logged batch: Cassandra applies all of them or, if a node fails mid-way, replays the rest later. They aren't isolated from other reads." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${CACONN}</strong><span>Coordinator 10.0.4.31, at LOCAL_ONE</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped waiting", line: "Cassandra has no way to stop a request it started, so ypacapy stopped waiting for this one. The coordinator may still finish it. A select leaves nothing behind, but a write you stop can still land.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="filtering" hidden><div class="error-box">
            <strong>Cassandra won't filter on status without asking</strong>
            <span class="hint-line">status isn't in the partition key, so finding these rows means reading every partition on every node. Filter on customer_id instead, or add allow filtering yourself if the table is small. ypacapy never adds it for you.</span>
<pre class="db-says"><span class="bad">InvalidRequest: Error from server: code=2200 [Invalid query]</span>
message="Cannot execute this query as it might involve data filtering and thus may have unpredictable
performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING"</pre>
            <div class="actions"><button type="button" class="btn" id="q2-fix">Add allow filtering and run</button></div>
          </div></div>
          <div class="state" data-when="unavailable" hidden><div class="error-box">
            <strong>Not enough replicas up for LOCAL_QUORUM</strong>
            <span class="hint-line">This read needs 2 of the 3 replicas in ap-southeast-1, and only 1 answered. Nothing was read. Run it at LOCAL_ONE from this connection's Options, or wait for the nodes to come back.</span>
<pre class="db-says"><span class="bad">Unavailable: Error from server: code=1000 [Unavailable exception]</span>
message="Cannot achieve consistency level LOCAL_QUORUM" info={'consistency': 'LOCAL_QUORUM', 'required_replicas': 2, 'alive_replicas': 1}</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="readtimeout" hidden><div class="error-box">
            <strong>Cassandra gave up on the read</strong>
            <span class="hint-line">The replicas didn't answer within the server's read timeout (5 s here), so the coordinator stopped. This is Cassandra's own limit, not ypacapy's. A narrower where, or fewer partitions at once, usually fixes it.</span>
<pre class="db-says"><span class="bad">ReadTimeout: Error from server: code=1200 [Coordinator node timed out waiting for replica nodes' responses]</span>
message="Operation timed out - received only 0 responses." info={'consistency': 'LOCAL_ONE', 'required_responses': 1, 'received_responses': 0}</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${CACONN}</strong>
            <span class="msg">All nodes were tried and none answered</span>
            <span class="hint-line">10.0.4.31, 10.0.4.32 and 10.0.4.33 on 9042 stopped answering. A write sent before that may still have landed.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="ca-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// keyspaces at the top, no schemas; no row counts (Cassandra has no cheap one); system keyspaces folded into one group
const CA_TREE = `
${schemaRow("shop", "shop", 8, 0, true, false)}
${group("shop/tables", "Tables", 5, 16, true)}
${["orders_by_customer", "customers", "orders_by_day", "products", "cart_items"].map((n) => item(`shop/tables/${n}`, "table-2", n, "", false, "")).join("\n")}
${group("shop/mviews", "Materialized views", 1, 16, false)}
${["orders_by_status"].map((n) => item(`shop/mviews/${n}`, "layers", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("shop/types", "User types", 2, 16, false)}
${["address", "line_item"].map((n) => item(`shop/types/${n}`, "braces", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("metrics", "metrics", 3, 0, false, false)}
${group("system-ks", "System keyspaces", 7, 0, false)}
`;
// no foreign keys in Cassandra, so no Show diagram in its menus
const caSide = schemaSide("", {
  tree: CA_TREE, erd: false, title: "Keyspaces", refresh: "Refresh keyspaces", refreshItem: "Refresh keyspace", menuLabel: "Keyspace actions",
  filterLabel: "Filter tables, views and types", searchHelp: "Searches table, view and type names in the keyspaces loaded so far.",
});
const cahrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${CACONN} / ${db || "shop"}`);
const caHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${CACONN} history" aria-label="Search ${CACONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${cahrow(`select * from orders_by_customer where customer_id = ${CACUST}`, "14:08", "20", "rows")}
${cahrow("select customer_id, order_id, total from orders_by_customer where status = 'unpaid'", "14:02", "error", "fail")}
${cahrow(`insert into orders_by_customer (customer_id, order_id, status, total, currency) values (${CACUST}, ${caTimeuuid(0)}, 'unpaid', 24.90, 'USD') if not exists`, "13:47", "not applied", "rows")}
${cahrow("select peer, data_center, rack, release_version from peers", "13:30", "2", "rows", "system")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(CACONN)}
      </div>
    </aside>`;
const CA_TRUNCATE = { sub: "TRUNCATE removes every row of cart_items on every node. Cassandra needs all of them up to do it.", kinds: ["TRUNCATE"], cmd: "truncate cart_items;", tone: "danger", icon: "shredder", final: true };
const CA_BATCH = { sub: "A batch runs its statements as one. ypacapy reads inside it: it holds a DELETE and an UPDATE.", kinds: ["DELETE", "UPDATE"], cmd: `begin batch\n  delete from orders_by_customer where customer_id = ${CACUST} and order_id = ${caTimeuuid(7)};\n  update customers set order_count = order_count - 1 where id = ${CACUST};\napply batch;`, tone: "danger", icon: "shredder", final: true };
const caAsk = (id, o) => aGuard({ conn: CACONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const caGuardDialogs = caAsk("guard-confirm-dlg", CA_TRUNCATE) + caAsk("guard-pass-dlg", { verify: true, touch: true, ...CA_BATCH });
pages["cassandra.html"] = page({
  title: "ypacapy preview, Cassandra",
  desc: "Design preview of an Apache Cassandra connection in ypacapy: CQL in PostgreSQL's query tab, keyspaces, partition and clustering keys in the heads, pages by paging state, the ALLOW FILTERING error, consistency, lightweight transactions, server warnings, and the guard reading inside a BATCH.",
  barHtml: bar("cassandra", [["results", "Results, one partition"], ["paged", "Page 2 (paging state)"], ["messages", "Messages, server warning"], ["filtering", "ALLOW FILTERING error"], ["filtering-run", "Run with allow filtering"], ["lwt", "IF NOT EXISTS, not applied"], ["running", "Running"], ["cancelled", "Cancelled"], ["unavailable", "Unavailable (LOCAL_QUORUM)"], ["readtimeout", "Read timeout"], ["lost", "Connection lost"], ["guard-confirm", "Low: TRUNCATE"], ["guard-pass", "Strict: BATCH"], ["history", "History"]]),
  body: app({ current: CACONN, conns: CACONNS, side: caSide + caHistory + savedSide, work: caWork, overlay: caGuardDialogs }),
  script: js("page-cassandra.js"),
});
