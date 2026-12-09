// Build-time: DynamoDB's preview pages (dynamodb.html, dyntable.html), assembled with kit.mjs; build.mjs writes them. Their browser scripts are page-dynamodb.js and page-dyntable.js.
import { ic, tr, esc, kb, ob, es, esHist, NULLC, jsonHtml, c, TYPE_ICON, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, qPager, tPager, refreshBtn, runGroup, app, sel, bar, page, js, K, S, MN, MC, IND, aGuard } from "./kit.mjs";
import { DYCONN, DYREGION, DYPROFILE, DYCUST, DYROWS, DYCOLS, DYUNPAID, DYUNPAID2, DYTABLE, DYINDEXES, dyOrderId } from "./dynamodb-data.mjs";

export const pages = {};

// ---------- DynamoDB (proposed) ----------
// Over DynamoDB's HTTPS API in one region (the AWS SDK for Rust), signed by an AWS profile from ~/.aws (SSO and
// assume-role included) or by an access key kept in the keychain; an Endpoint field reaches DynamoDB Local or
// LocalStack. The query tab is PostgreSQL's, in PartiQL; what is DynamoDB's own: one region's tables (no schemas),
// items that don't all carry the same attributes (an attribute an item lacks is drawn apart from NULL), DynamoDB's
// types (S, N, BOOL, M, L, SS) in the heads, the partition and sort keys marked, read units in the meta, pages by
// LastEvaluatedKey where the row limit counts items read, not items found, a scan named as a scan with the index that
// would make it a Query offered (never applied on its own), throttling, an expired SSO sign-in, PartiQL's one-item
// UPDATE and DELETE, and a table tab whose grid edits items: each change an UpdateItem checked against what was read,
// all of a save in one transaction.
const DYCONNS = [CONNS[0], [DYCONN, "server", 4, "dynamodb"]];
const DYTABS = [["q1", "square-code", "Query 1", "./dynamodb.html"], ["q2", "square-code", "Query 2", "./dynamodb.html?show=scan"], ["q3", "square-code", "Query 3", "./dynamodb.html?show=guard-confirm"], ["q4", "square-code", "Query 4", "./dynamodb.html?show=key-needed"], ["q5", "square-code", "Query 5", "./dynamodb.html?show=guard-pass"], ["orders", "table-2", "orders", "./dyntable.html"]];
const dytabs = (active, local) => tabsbar(active, local, { tabs: DYTABS, pinned: [], conn: DYCONN });
const dyCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="PartiQL editor, ${DYTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const DQ = (t) => `<span class="q-tb">"${t}"</span>`;
const DYQ = {
  q1: [MC("-- Every order of one customer"), `${K("select")} * ${K("from")} ${DQ("orders")}`, `${K("where")} customer_id = ${S(DYCUST)};`],
  q2: [MC("-- Unpaid orders, any customer"), `${K("select")} customer_id, order_id, total ${K("from")} ${DQ("orders")}<span id="dy-ix" hidden>.${DQ("by_status")}</span>`, `${K("where")} status = ${S("unpaid")};`],
  q3: [`${K("update")} ${DQ("orders")} ${K("set")} status = ${S("shipped")}`, `${K("where")} customer_id = ${S(DYCUST)} ${K("and")} order_id = ${S(dyOrderId(0))};`],
  q4: [MC("-- Clear out cancelled orders"), `${K("delete from")} ${DQ("orders")} ${K("where")} status = ${S("cancelled")};`],
  q5: [`${K("insert into")} ${DQ("orders")} ${K("value")} {`, `${IND(2)}${S("customer_id")}: ${S(DYCUST)}, ${S("order_id")}: ${S("2026-12-08#10495")},`, `${IND(2)}${S("status")}: ${S("unpaid")}, ${S("total")}: ${MN("24.9")}, ${S("currency")}: ${S("USD")}`, `};`],
};
// DynamoDB's types read as the other engines' do: N a number, M braces, L and the sets brackets, BOOL the toggle
const dyIcon = (t) => (/^N\b/.test(t) ? "hash" : /^M\b/.test(t) ? "braces" : /^(L|SS|NS|BS)\b/.test(t) ? "brackets" : /^BOOL\b/.test(t) ? "toggle-left" : /^NULL\b/.test(t) ? "circle-slash" : "type");
const dyTh = ([n, t, key]) => th(n, t, { num: t === "N", key }).replace(ic(TYPE_ICON(t), "t-ico"), ic(dyIcon(t), "t-ico")).replace(ic("link", "k-ico"), ic(key && key.startsWith("Partition") ? "key-round" : "arrow-down", "k-ico"));
const dyHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(dyTh).join("")}</tr></thead>`;
const dyGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${dyHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
// an attribute this item doesn't have: no value at all, which isn't NULL (a NULL is an attribute whose type is NULL)
const DY_ABSENT = `<td class="dy-absent" title="Not on this item"><span class="sr-only">Not on this item</span></td>`;
const dyList = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">[ ${a.map((v) => (typeof v === "object" ? jsonHtml(v) : `<span class="js">"${esc(v)}"</span>`)).join(", ")} ]</td>`;
const dyCell = (t, v, cls = "") => {
  if (v === undefined) return cls ? `<td class="dy-absent ${cls}" title="Removed from this item"><span class="sr-only">Removed from this item</span></td>` : DY_ABSENT;
  const td = v === null ? NULLC() : t === "N" ? `<td class="num">${v}</td>` : t === "BOOL" ? c.bool(v) : t === "M" ? c.json(v) : t === "L" || t === "SS" ? dyList(v) : c.text(v);
  return cls ? td.replace(/^<td( class="([^"]*)")?/, (m, a, k) => `<td class="${k ? k + " " : ""}${cls}"`) : td;
};
const DYTYPES = ["S", "S", "S", "N", "S", "L", "M", "SS", "BOOL", "S"];
const dyRow = (r, i, sel, edits = {}) => tr(i, r.map((v, j) => dyCell(DYTYPES[j], v, edits[j] || "")), sel);
const DY_KEYCOLS = [["customer_id", "S", "Partition key"], ["order_id", "S", "Sort key"], ["total", "N"]];
const dyKeyRows = (rows) => rows.map((r, i) => tr(i + 1, [c.text(r[0]), c.text(r[1]), `<td class="num">${r[2]}</td>`])).join("\n");
const DY_BYSTATUS = [...DYUNPAID, ...DYUNPAID2].sort((a, b) => (a[1] < b[1] ? -1 : 1));
const dyWork = `${dytabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-dynamodb">DDB</span><strong>${DYCONN}</strong><span class="sep">/</span><span class="dy-region">${DYREGION}</span>${sel("Reads", ["Eventually consistent", "Strongly consistent"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Orders for one customer</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button><span class="dy-hint" id="dy-scan-hint" hidden title="status isn't a key of orders, so DynamoDB reads every item to find these">${ic("scan-search")}A scan: status isn't a key of orders</span></div>
${Object.entries(DYQ).map(([q, l]) => dyCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">12</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">18&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
${STATE("full", dyGrid("Results of Query 1, 12 items", DYCOLS, DYROWS.map((r, i) => dyRow(r, i + 1, i === 3)).join("\n"), inspector("gift", "BOOL", 4, "True")), ' data-for="q1"')}
${STATE("full", `<p class="el-from">A scan: status isn't a key of orders, so DynamoDB read 100 items to find these 7, for 12.5 read units. Next page reads on. by_status has status as its key, so a Query on it reads only the unpaid ones. <button type="button" class="link" id="dy-use-ix">Query by_status instead</button></p>${dyGrid("Results of Query 2, page 1", DY_KEYCOLS, dyKeyRows(DYUNPAID))}`, ' data-for="q2" data-page="0" data-ix="0"')}
${STATE("full", `<p class="el-from">Page 2: DynamoDB read the next 100 items from where page 1 stopped and found 3. That was the last of orders, so there's no Next page.</p>${dyGrid("Results of Query 2, page 2", DY_KEYCOLS, dyKeyRows(DYUNPAID2))}`, ' data-for="q2" data-page="100" data-ix="0"')}
${STATE("full", `<p class="el-from">A Query on the by_status index: DynamoDB read only the 10 unpaid orders, for 1 read unit. Global indexes are always eventually consistent, so a just-paid order can show here for a moment.</p>${dyGrid("Results of Query 2, on by_status", [["customer_id", "S"], ["order_id", "S", "Sort key"], ["total", "N"]], dyKeyRows(DY_BYSTATUS))}`, ' data-for="q2" data-page="0" data-ix="1"')}
${STATE("full", es({ tone: "done", icon: "circle-check", title: `Updated 1 item in ${ob("orders")}`, line: `status is shipped on ${DYCUST}, ${dyOrderId(0)}. A PartiQL update changes the one item its key names, for 1 write unit.` }), ' data-for="q3"')}
${STATE("full", es({ tone: "done", icon: "circle-check", title: `Inserted 1 item into ${ob("orders")}`, line: "A PartiQL insert never overwrites: had an item with this key been there, DynamoDB would have refused it. 1 write unit." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${DYCONN}</strong><span id="dy-run-line">${DYREGION}, eventually consistent</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "DynamoDB answers each page in one request, so ypacapy stopped before asking for the next one. A write that was already sent has landed.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="keyneeded" hidden><div class="error-box">
            <strong>A PartiQL delete takes one item, named by its whole key</strong>
            <span class="hint-line">The where has to give customer_id and order_id, each with =. To clear out every cancelled order, select their keys first (Query by_status on status = 'cancelled'), then delete them one by one. Nothing was deleted.</span>
<pre class="db-says"><span class="bad">ValidationException: Where clause does not contain a mandatory equality on all key attributes</span></pre>
          </div></div>
          <div class="state" data-when="duplicate" hidden><div class="error-box">
            <strong>There's already an item with this key</strong>
            <span class="hint-line">${DYCUST}, 2026-12-08#10495 is in orders, and a PartiQL insert never overwrites. Use update to change it. Nothing was written.</span>
<pre class="db-says"><span class="bad">DuplicateItemException: Duplicate primary key exists in table</span></pre>
          </div></div>
          <div class="state" data-when="throttled" hidden><div class="error-box">
            <strong>DynamoDB is throttling reads on orders</strong>
            <span class="hint-line">orders is provisioned at 25 read units a second, and this scan used them up. ypacapy tried again 3 times, waiting longer each time, then stopped. Run it again in a moment, or Query by a key so it reads less.</span>
<pre class="db-says"><span class="bad">ProvisionedThroughputExceededException: The level of configured provisioned throughput for the table was exceeded.</span>
Consider increasing your provisioning level with the UpdateTable API.</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="expired" hidden><div class="error-box">
            <strong>The SSO sign-in for ${DYPROFILE} has expired</strong>
            <span class="hint-line">Sign in again in a terminal, then run this again. ypacapy reads the profile from ~/.aws each time, so there's nothing to change here.</span>
<pre class="db-says">aws sso login --profile ${DYPROFILE}</pre>
            <div class="actions"><button type="button" class="btn" id="dy-copy-login">${ic("copy")}Copy the command</button><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="dy-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// one region, its tables; the item counts are DynamoDB's own (DescribeTable's ItemCount, refreshed about every six hours)
const DY_TABLES = [["audit_log", "6.4M"], ["carts", "910"], ["customers", "3.2k"], ["orders", "48k"], ["products", "640"], ["sessions", "1.2M"]];
const dyTree = (current) => `
${schemaRow(DYREGION, DYREGION, DY_TABLES.length, 0, true, false)}
${group(`${DYREGION}/tables`, "Tables", DY_TABLES.length, 16, true)}
${DY_TABLES.map(([n, e]) => item(`${DYREGION}/tables/${n}`, "table-2", n, e, n === current, n === "orders" ? "./dyntable.html" : "", "DynamoDB's own count, updated about every six hours")).join("\n")}
`;
// no foreign keys and no schemas: no Show diagram, and the tree's head says Tables
const dySide = (current = "") => schemaSide("", {
  tree: dyTree(current), erd: false, title: "Tables", refresh: "Refresh tables", refreshItem: "Refresh tables", menuLabel: "Region actions",
  filterLabel: "Filter tables", searchHelp: "Searches the table names in this region.",
});
const dyhrow = (sql, time, status, cls) => hrow(sql, time, status, cls).replace("shop_prod / shop", `${DYCONN} / ${DYREGION}`);
const dyHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${DYCONN} history" aria-label="Search ${DYCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${dyhrow(`select * from "orders" where customer_id = '${DYCUST}'`, "14:08", "12", "rows")}
${dyhrow(`select customer_id, order_id, total from "orders"."by_status" where status = 'unpaid'`, "14:03", "10", "rows")}
${dyhrow(`delete from "orders" where status = 'cancelled'`, "13:51", "error", "fail")}
${dyhrow(`update "orders" set status = 'shipped' where customer_id = '${DYCUST}' and order_id = '${dyOrderId(0)}'`, "13:40", "1", "rows")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(DYCONN)}
      </div>
    </aside>`;
const DY_UPDATE = { sub: "It changes the item it names in orders.", kinds: ["UPDATE"], cmd: `-- sent as one TransactWriteItems, each change checked first\nupdate "orders" set status = 'shipped'\nwhere customer_id = '${DYCUST}' and order_id = '${dyOrderId(0)}';` };
const DY_INSERT = { sub: "It adds an item to orders. A PartiQL insert never overwrites one that's there.", kinds: ["INSERT"], cmd: `insert into "orders" value {\n  'customer_id': '${DYCUST}', 'order_id': '2026-12-08#10495',\n  'status': 'unpaid', 'total': 24.9, 'currency': 'USD'\n};` };
const dyAsk = (id, o) => aGuard({ conn: DYCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const dyGuardDialogs = dyAsk("guard-confirm-dlg", DY_UPDATE) + dyAsk("guard-pass-dlg", { verify: true, touch: true, ...DY_INSERT });
pages["dynamodb.html"] = page({
  title: "ypacapy preview, DynamoDB",
  desc: "Design preview of an Amazon DynamoDB connection in ypacapy: PartiQL in PostgreSQL's query tab, one region's tables, items that don't share attributes, DynamoDB's types and keys in the heads, read units, pages by LastEvaluatedKey, a scan named as one with its index offered, throttling, an expired SSO sign-in, and the guard on PartiQL writes.",
  barHtml: bar("dynamodb", [["results", "Results, a Query by key"], ["messages", "Messages, read units"], ["scan", "A scan, 7 found in 100 read"], ["scan-paged", "A scan, page 2"], ["scan-index", "Query on the index instead"], ["running", "Running"], ["cancelled", "Cancelled"], ["throttled", "Throttled"], ["expired", "SSO sign-in expired"], ["guard-confirm", "Low: UPDATE"], ["updated", "UPDATE done"], ["key-needed", "DELETE without the whole key"], ["guard-pass", "Strict: INSERT"], ["duplicate", "INSERT, key already there"], ["history", "History"]]),
  body: app({ current: DYCONN, conns: DYCONNS, side: dySide() + dyHistory + savedSide, work: dyWork, overlay: dyGuardDialogs }),
  script: js("page-dynamodb.js"),
});

// The orders table tab: a Scan's first page (Limit = the rows per page; Next sends LastEvaluatedKey back), a where
// sent as a PartiQL filter, and the grid's own editing. A changed cell keeps its DynamoDB type; an attribute can be
// added to one item or removed from it; ⌘⌫ marks an item to delete; Add item needs both keys. Keys can't change in
// place. Save sends every change as one transaction (TransactWriteItems): each UpdateItem and DeleteItem carries a
// condition that the attributes it changes still hold what the page read, so an item changed by someone else since
// fails the whole save instead of being overwritten.
const DY_TCOLS = DYCOLS.map((col) => (col[0] === "coupon" ? ["coupon", "S"] : col));
const DY_EDITS = { 2: { 2: "cell-edit" }, 5: { 8: "cell-edit" }, 11: { 9: "cell-edit" } };
const dyTableRows = (mode) => DYTABLE.map((r0, i) => {
  const r = [...r0];
  if (mode !== "items") { if (i === 2) r[2] = "paid"; if (i === 5) r[8] = true; if (i === 11) r[9] = undefined; }
  const edits = mode === "items" ? {} : DY_EDITS[i] || {};
  let row = dyRow(r, i + 1, mode === "items" ? i === 0 : mode === "fail" ? i === 2 : i === 11, edits);
  if (mode !== "items" && i === 8) row = row.replace("<tr", '<tr class="row-del"');
  if (mode === "fail" && i === 2) row = row.replace("<tr", '<tr class="row-fail"');
  return row;
}).concat(mode === "items" ? [] : [`<tr class="row-edit row-new">${dyCell("S", "CUST#3107", "cell-edit")}${dyCell("S", "2026-12-08#10496", "cell-edit")}${dyCell("S", "unpaid", "cell-edit")}${dyCell("N", "12", "cell-edit")}${dyCell("S", "USD", "cell-edit")}${DY_ABSENT}${DY_ABSENT}${DY_ABSENT}${DY_ABSENT}${DY_ABSENT}</tr>`]).join("\n");
const dyEditBar = `<div class="edit-bar" role="group" aria-label="Unsaved changes" id="dt-bar" hidden><span class="edit-n">5 changes</span><button type="button" class="btn btn--primary" id="dt-save" title="Write every change in one transaction  ⌘S">Save</button><button type="button" class="btn" id="dt-discard" title="Discard the changes">Discard</button></div>`;
const dyFailBar = `<div class="edit-bar edit-bar--fail" role="group" aria-label="Unsaved changes" id="dt-fail-bar" hidden><button type="button" class="edit-fail" id="dt-fail-go" title="Go to the item that changed">${ic("circle-alert", "edit-fail-ico")}Save failed</button><button type="button" class="btn btn--primary" title="Write every change in one transaction  ⌘S">Save</button><button type="button" class="btn" id="dt-revert" title="Discard the changes">Revert</button></div>`;
const dyInsFail = `
              <div class="ins-fail">
                <p class="ins-fail-head">${ic("circle-alert", "ins-fail-ico")}<strong>Item 3 changed since this page was read.</strong> <span>Its status is refunded now, not delivered, so DynamoDB refused the change and nothing in this save was written: it all goes as one transaction. Read the page again to see it as it is.</span> <button type="button" class="link ins-fail-more" id="dt-fail-more" aria-expanded="false" aria-controls="dt-fail-says">Details</button></p>
                <pre class="db-says" id="dt-fail-says" hidden><span class="bad">TransactionCanceledException: Transaction cancelled, please refer cancellation reasons for specific reasons [None, ConditionalCheckFailed, None, None, None]</span>
change 2 of 5: set status = 'paid' on customer_id = '${DYTABLE[2][0]}', order_id = '${DYTABLE[2][1]}',
if status is still 'delivered'</pre>
              </div>`;
const dyKeyNote = `
              <p class="dy-key-note">${ic("lock")}<span>customer_id is the partition key. A key can't change in place: DynamoDB would need a new item. Duplicate the item with the new key, then delete this one.</span></p>`;
const dyInspect = (extra = "", col = "status", type = "S", row = 3, value = "paid") => inspector(col, type, row, value).replace(/<\/div>\s*$/, `${extra}\n            </div>`);
const dyTGrid = (mode, ins) => `
            <div class="grid-wrap" tabindex="0" aria-label="Items of orders${mode === "items" ? "" : ", edited"}">
              <table class="grid pin">${dyHead(DY_TCOLS)}<tbody>
${dyTableRows(mode)}
              </tbody></table>
            </div>${ins}${mode === "items" ? "" : `
            <div class="grid-foot"><button type="button" class="btn btn--quiet grid-add">${ic("plus")}Add item</button><span class="edit-what">status changed on item 3, gift added to item 6, coupon removed from item 12, item 9 deleted, 1 item added</span></div>`}`;
const DY_IDX_COLS = [["name", "S"], ["kind", "S"], ["partition key", "S"], ["sort key", "S"], ["attributes", "S"], ["items", "N"], ["status", "S"]];
const dyIndexes = `
          <div class="state" data-view-of="indexes" hidden>
            <p class="el-from">From DescribeTable: the table's own key first, then its indexes. orders is on demand: no read or write units set, it pays per request. TTL deletes an item when its expires_at passes.</p>
            <div class="grid-wrap" tabindex="0" aria-label="Keys and indexes of orders">
              <table class="grid"><thead><tr>${DY_IDX_COLS.map(([n]) => `<th scope="col"><span class="th-btn"><span class="col-name">${n}</span></span></th>`).join("")}</tr></thead><tbody>
${[["orders", "Table", "customer_id (S)", "order_id (S)", "All attributes", "~48k", "Active"], ...DYINDEXES].map((r, i) => tr(i + 1, r.map((v, j) => (j === 5 ? `<td class="num">${v}</td>` : c.text(v))))).join("\n")}
              </tbody></table>
            </div>
          </div>`;
const dtWork = `${dytabs("orders", ["orders"])}
      <div class="work-body">
        <div class="request-line">
          <div class="url-field"><span class="where-k">where</span><input class="where-in" id="where" aria-label="Where clause for orders, sent as a PartiQL filter" placeholder="customer_id = 'CUST#3107'" spellcheck="false" autocomplete="off"></div>${refreshBtn("t-refresh", "Read this page again")}${runGroup}
        </div>
        <div class="req-title"><span class="name name--static">orders</span><span class="path">${DYCONN} / ${DYREGION}</span><span class="dy-hint" id="dt-scan" title="Without a where on customer_id, the tab reads orders with a Scan, one page at a time">${ic("scan-search")}<span id="dt-scan-l">A scan, 20 items a page</span></span></div>
        <section class="response" aria-label="orders">
          <nav class="subtabs" aria-label="Table">
            <button type="button" class="subtab" data-view="items" aria-pressed="true">Items<span class="n" title="DynamoDB's own count, updated about every six hours">~48k</span></button>
            <button type="button" class="subtab" data-view="indexes" aria-pressed="false">Keys and indexes<span class="n">3</span></button>
            <span class="push meta"><span class="dim" id="t-ms">24&nbsp;ms</span><span class="dim" id="t-ru">2.5 RCU</span></span>
            <div class="res-tools sub-tools" id="t-tools">${dyEditBar}${dyFailBar}${tPager(20).replace('<span class="pager-n">1 – 20</span>', '<span class="pager-n" title="No total: a Scan doesn\'t count, it only says whether there\'s more">1 – 20</span>').replace('aria-label="Next page" title="Next page"', 'aria-label="Next page" title="Next page: sends LastEvaluatedKey back"')}${resActions("t")}</div>
          </nav>
          <div class="state" data-when="items" data-view-of="items">${dyTGrid("items", inspector("customer_id", "S", 1, DYTABLE[0][0]))}
          </div>
          <div class="state" data-when="edit" data-view-of="items" hidden>${dyTGrid("edit", dyInspect())}
          </div>
          <div class="state" data-when="key" data-view-of="items" hidden>${dyTGrid("edit", dyInspect(dyKeyNote, "customer_id", "S, partition key", 12, DYTABLE[11][0]))}
          </div>
          <div class="state" data-when="fail" data-view-of="items" hidden>${dyTGrid("fail", dyInspect(dyInsFail))}
          </div>
          <div class="state" data-when="loading" data-view-of="items" hidden><div class="empty"><span class="spinner"></span><strong>Reading orders</strong><span>${DYCONN}, ${DYREGION}</span></div></div>
          <div class="state" data-when="nomatch" data-view-of="items" hidden>${es({ tone: "match", icon: "search-x", title: "Nothing matched in this page", line: "DynamoDB read 20 items and none had status = 'lost'. That isn't the end of orders: Next page reads on.", actions: `<button type="button" class="btn" id="dt-next">${ic("chevron-right")}Read the next 20</button>` })}</div>${dyIndexes}
        </section>
      </div>`;
const DY_SAVE = { sub: "Save writes 5 changes to 5 items in orders, as one transaction: all of them land, or none. Each one first checks the item still holds what this page read.", kinds: ["UPDATE", "DELETE", "INSERT"], cmd: `update "orders" set status = 'paid' where customer_id = '${DYTABLE[2][0]}' and order_id = '${DYTABLE[2][1]}';\nupdate "orders" set gift = true where customer_id = '${DYTABLE[5][0]}' and order_id = '${DYTABLE[5][1]}';\nupdate "orders" remove coupon where customer_id = '${DYTABLE[11][0]}' and order_id = '${DYTABLE[11][1]}';\ndelete from "orders" where customer_id = '${DYTABLE[8][0]}' and order_id = '${DYTABLE[8][1]}';\ninsert into "orders" value { 'customer_id': 'CUST#3107', 'order_id': '2026-12-08#10496', 'status': 'unpaid', 'total': 12, 'currency': 'USD' };`, label: "Save", tone: "danger", icon: "shredder" };
const dtGuard = dyAsk("guard-confirm-dlg", DY_SAVE).replace(/>Run<\/button>/, ">Save</button>") + `<div class="toast" role="status" id="dt-toast" hidden></div>`;
pages["dyntable.html"] = page({
  title: "ypacapy preview, DynamoDB table",
  desc: "Design preview of a DynamoDB table tab in ypacapy: a Scan's pages by LastEvaluatedKey, a where sent as a PartiQL filter, items that don't share attributes, the keys and indexes from DescribeTable, and grid edits saved as one checked transaction.",
  barHtml: bar("dyntable", [["items", "Items, a scan's first page"], ["edit", "Editing items"], ["key", "A key can't change"], ["save-ask", "Save: Low asks"], ["saved", "Saved"], ["fail", "Save failed: item changed since"], ["fail-open", "Save failed, details"], ["nomatch", "Nothing matched in this page"], ["loading", "Loading"], ["indexes", "Keys and indexes"]]),
  body: app({ current: DYCONN, conns: DYCONNS, side: dySide("orders") + dyHistory + savedSide, work: dtWork, overlay: dtGuard }),
  script: js("page-dyntable.js"),
});
