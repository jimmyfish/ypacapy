// Build-time: ClickHouse's preview page (clickhouse.html), assembled with kit.mjs; build.mjs writes it. Its browser script is page-clickhouse.js.
import { ic, tr, esc, kb, ob, es, esHist, c, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, runGroup, app, sel, bar, page, js, K, TB, S, MF, MN, MC, IND, aGuard } from "./kit.mjs";
import { CHCONN, CHPATHS, CHTOP, CHTOP_COLS, CHEV, CHTAGS, CHPROPS, CHUID, chTs, CHEV_COLS } from "./clickhouse-data.mjs";
import { CRUUID } from "./cockroach-pages.mjs";

export const pages = {};

// ---------- ClickHouse (proposed) ----------
// Over ClickHouse's HTTP interface (8123, or 8443 with TLS), so ClickHouse Cloud and a local server work the same way. The
// query tab is PostgreSQL's; what is ClickHouse's own: how much it read to answer (rows and bytes, from the response's
// statistics), progress while it runs (read rows of the rows it expects to read), Cancel as KILL QUERY on the query's id
// from a second request, ALTER TABLE … DELETE/UPDATE as a mutation that runs in the background, UInt64 kept to the digit,
// Array and Map cells, databases without schemas, row counts from system.tables, and OPTIMIZE and SYSTEM as guard kinds.
const CHCONNS = [CONNS[0], [CHCONN, "server", 3, "clickhouse"]];
const CHTABS = [["q1", "square-code", "Query 1", "./clickhouse.html"], ["q2", "square-code", "Query 2", "./clickhouse.html?show=types"], ["q3", "square-code", "Query 3", "./clickhouse.html?show=mutation"], ["q4", "square-code", "Query 4", "./clickhouse.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./clickhouse.html?show=guard-pass"]];
const chtabs = (active, local) => tabsbar(active, local, { tabs: CHTABS, pinned: [], conn: CHCONN });
const chCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${CHTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const CHQ = {
  q1: [MC("-- Most viewed pages in the last 7 days"), `${K("select")} path, ${MF("count")}() ${K("as")} views, ${MF("uniq")}(user_id) ${K("as")} visitors,`, `${IND(7)}${MF("quantile")}(${MN("0.95")})(load_ms) ${K("as")} p95_ms`, `${K("from")} ${TB("events")}`, `${K("where")} event_date &gt;= ${MF("today")}() - ${MN("7")} ${K("and")} event = ${S("page_view")}`, `${K("group by")} path`, `${K("order by")} views ${K("desc")};`],
  q2: [MC("-- Today's events, newest first"), `${K("select")} event_time, user_id, session_id, event, path, tags, props`, `${K("from")} ${TB("events")}`, `${K("where")} event_date = ${MF("today")}()`, `${K("order by")} event_time ${K("desc")}`, `${K("limit")} ${MN("20")};`],
  q3: [MC("-- Privacy request: remove one user's events"), `${K("alter table")} ${TB("events")} ${K("delete where")} user_id = ${MN("14613752098331207719")};`],
  q4: [`${K("optimize table")} ${TB("events")} ${K("final")};`],
  q5: [`${K("system stop merges")} ${TB("events")};`],
};
const CHEVROWS = Array.from({ length: 20 }, (_, i) => [chTs(i), CHUID(i), CRUUID(i + 40), CHEV[i % 8], CHPATHS[(i * 3) % 20], CHTAGS[i % 8], CHPROPS[i % 8]]);
const chNum = (t) => /^(U?Int\d|Float|Decimal)/.test(t);
const chHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: chNum(t) })).join("")}</tr></thead>`;
const chGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${chHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const chArr = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">[ ${a.map((v) => `<span class="js">"${esc(v)}"</span>`).join(", ")} ]</td>`;
const chTopRow = (r, i) => tr(i, [c.text(r[0]), c.num(r[1]), c.num(r[2]), `<td class="num">${r[3].toFixed(1)}</td>`], i === 1);
const chEvRow = (r, i) => tr(i, [c.ts(r[0]), c.id(r[1]), `<td class="mono">${r[2]}</td>`, c.text(r[3]), c.text(r[4]), chArr(r[5]), c.json(r[6])], i === 3);
const chWork = `${chtabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-clickhouse">CH</span><strong>${CHCONN}</strong><span class="sep">/</span>${sel("Database", ["analytics", "default", "system"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Top pages, last 7 days</button><span class="path" id="q-path">Saved queries / Traffic</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(CHQ).map(([q, l]) => chCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">412&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${STATE("full", chGrid("Results of Query 1", CHTOP_COLS, CHTOP.map((r, i) => chTopRow(r, i + 1)).join("\n"), inspector("views", "UInt64", 2, CHTOP[1][1].toLocaleString("en-US"))), ' data-for="q1"')}
${STATE("full", chGrid("Results of Query 2", CHEV_COLS, CHEVROWS.map((r, i) => chEvRow(r, i + 1)).join("\n"), inspector("user_id", "UInt64", 4, CHEVROWS[3][1])), ' data-for="q2"')}
${STATE("full", es({ tone: "done", icon: "hourglass", title: "Mutation started", line: "ClickHouse took the delete and rewrites the parts that hold those rows in the background. Until it's done, the rows can still show up in a select. system.mutations says when it's finished." }), ' data-for="q3"')}
${STATE("full", es({ tone: "done", icon: "merge", title: "Merged", line: "Every part of events is now one part per partition." }), ' data-for="q4"')}
${STATE("full", es({ tone: "done", icon: "circle-pause", title: `Merges stopped on ${ob("events")}`, line: "On this server only, until system start merges events or a restart." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${CHCONN}</strong><span class="ch-read" id="ch-read">Read 48.2M of 182.3M rows, 612 MB</span><span class="ch-prog" role="progressbar" aria-label="Rows read" aria-valuemin="0" aria-valuemax="100" aria-valuenow="26" id="ch-prog" style="--p: 0.26"><i></i></span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent KILL QUERY for this query's id on a second request, and ClickHouse stopped it after reading 61.0M rows. A select leaves nothing behind. A stopped insert may have written part of its rows: ClickHouse has no transactions.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="memory" hidden><div class="error-box">
            <strong>Not enough memory for this query</strong>
            <span class="hint-line">ClickHouse stopped it at this user's memory cap. Narrow the date range, or let the group by spill to disk: end the query with settings max_bytes_before_external_group_by = '4G'.</span>
<pre class="db-says"><span class="bad">Code: 241. DB::Exception: Memory limit (for query) exceeded: would use 9.32 GiB</span>
(attempt to allocate chunk of 4194304 bytes), maximum: 9.31 GiB.
: While executing AggregatingTransform. (MEMORY_LIMIT_EXCEEDED) (version 25.8.9.20 (official build))</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="timeout" hidden><div class="error-box">
            <strong>Stopped at the 30 s statement timeout</strong>
            <span class="hint-line">ypacapy sends the timeout as max_execution_time, so ClickHouse stops the query itself. Raise it in this connection's Options, or read less.</span>
<pre class="db-says"><span class="bad">Code: 159. DB::Exception: Timeout exceeded: elapsed 30.001 seconds, maximum: 30.</span>
(TIMEOUT_EXCEEDED) (version 25.8.9.20 (official build))</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${CHCONN}</strong>
            <span class="msg">connection closed before the response was complete</span>
            <span class="hint-line">kq8r2m4x1z.ap-southeast-1.aws.clickhouse.cloud:8443 stopped answering while the query ran. It may still finish there. A select leaves nothing behind.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="ch-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// databases at the top, no schemas; row counts come from system.tables (the table's parts), never count()
const chItem = (key, icon, name, est, current, href) => item(key, icon, name, est, current, href, "From system.tables: the rows in the table's parts");
const CH_TREE = `
${schemaRow("analytics", "analytics", 8, 0, true, false)}
${group("analytics/tables", "Tables", 5, 16, true)}
${[["events", "4.1B"], ["sessions", "612M"], ["page_views_daily", "18M"], ["users", "9.4M"], ["events_buffer", ""]].map(([n, e]) => chItem(`analytics/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("analytics/mviews", "Materialized views", 2, 16, false)}
${["mv_page_views_daily", "mv_sessions"].map((n) => item(`analytics/mviews/${n}`, "layers", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("analytics/dicts", "Dictionaries", 1, 16, false)}
${["countries"].map((n) => item(`analytics/dicts/${n}`, "book-open", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("default", "default", 0, 0, false, false)}
${schemaRow("system", "system", 104, 0, false, false)}
`;
// no foreign keys in ClickHouse, so no Show diagram in its menus
const chSide = schemaSide("", {
  tree: CH_TREE, erd: false, title: "Databases", refresh: "Refresh databases", refreshItem: "Refresh database", menuLabel: "Database actions",
  filterLabel: "Filter tables, views and dictionaries", searchHelp: "Searches table, view and dictionary names in the databases loaded so far.",
});
const chhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${CHCONN} / ${db || "analytics"}`);
const chHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${CHCONN} history" aria-label="Search ${CHCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${chhrow("select path, count() as views, uniq(user_id) as visitors, quantile(0.95)(load_ms) as p95_ms from events where event_date >= today() - 7 and event = 'page_view' group by path order by views desc", "14:08", "20", "rows")}
${chhrow("select path, uniqExact(session_id) from events group by path", "13:55", "241", "fail")}
${chhrow("alter table events delete where user_id = 14613752098331207719", "13:40", "OK", "rows")}
${chhrow("select table, mutation_id, parts_to_do, is_done from mutations where not is_done", "13:41", "1", "rows", "system")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(CHCONN)}
      </div>
    </aside>`;
const CH_OPTIMIZE = { sub: "OPTIMIZE … FINAL merges every part of the table into one per partition. On a big table that's hours of disk and CPU.", kinds: ["OPTIMIZE"], cmd: "optimize table events final;", icon: "circle-alert" };
const CH_SYSTEM = { sub: "SYSTEM statements run the server itself: merges, caches, replication.", kinds: ["SYSTEM"], cmd: "system stop merges events;", icon: "circle-alert" };
const chAsk = (id, o) => aGuard({ conn: CHCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const chGuardDialogs = chAsk("guard-confirm-dlg", CH_OPTIMIZE) + chAsk("guard-pass-dlg", { verify: true, touch: true, ...CH_SYSTEM });
pages["clickhouse.html"] = page({
  title: "ypacapy preview, ClickHouse",
  desc: "Design preview of a ClickHouse connection in ypacapy: PostgreSQL's query tab over ClickHouse's HTTP interface, rows read per query, read progress while it runs, Cancel as KILL QUERY, mutations, UInt64 kept to the digit, and the guard on OPTIMIZE and SYSTEM.",
  barHtml: bar("clickhouse", [["results", "Results, limit added"], ["messages", "Messages"], ["types", "UInt64, Array, Map"], ["running", "Running, with progress"], ["cancelled", "Cancelled"], ["memory", "Memory limit"], ["timeout", "Statement timeout"], ["lost", "Connection lost"], ["mutation", "ALTER … DELETE: mutation"], ["guard-confirm", "Low: OPTIMIZE"], ["guard-pass", "Strict: SYSTEM"], ["history", "History"]]),
  body: app({ current: CHCONN, conns: CHCONNS, side: chSide + chHistory + savedSide, work: chWork, overlay: chGuardDialogs }),
  script: js("page-clickhouse.js"),
});
