// Build-time: DuckDB's preview page (duckdb.html), assembled with kit.mjs; build.mjs writes it. Its browser script is page-duckdb.js.
import { ic, tr, esc, kb, ob, es, esHist, c, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, runGroup, app, sel, bar, page, js, K, TB, S, MF, MN, MC, IND, aGuard } from "./kit.mjs";

export const pages = {};

// ---------- DuckDB (proposed) ----------
// A .duckdb file on this Mac, opened in-process (the duckdb crate, bundled), like SQLite. The query tab is PostgreSQL's;
// what is DuckDB's own: its types (HUGEINT from sum(), DECIMAL, lists, structs) kept as DuckDB sends them, queries
// straight over Parquet and CSV files, progress while it runs (DuckDB's own estimate, in percent), Cancel as an interrupt,
// the read-only open (the file's write lock is shared with nobody), extensions never downloaded on their own, and the
// guard asking about COPY … TO (it writes a file on this Mac) and INSTALL/LOAD (code from outside, run inside ypacapy).
const DKCONN = "funnels.duckdb";
const DKCONNS = [CONNS[0], [DKCONN, "hard-drive", 5, "duckdb"]];
const DKTABS = [["q1", "square-code", "Query 1", "./duckdb.html"], ["q2", "square-code", "Query 2", "./duckdb.html?show=parquet"], ["q3", "square-code", "Query 3", "./duckdb.html?show=guard-confirm"], ["q4", "square-code", "Query 4", "./duckdb.html?show=guard-pass"], ["q5", "square-code", "Query 5", "./duckdb.html?show=readonly"], ["q6", "square-code", "Query 6", "./duckdb.html?show=extension"]];
const dktabs = (active, local) => tabsbar(active, local, { tabs: DKTABS, pinned: [], conn: DKCONN });
const dkCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${DKTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const DKQ = {
  q1: [MC("-- Last week's traffic, by day and country"), `${K("select")} day, country, sum(sessions) ${K("as")} sessions, sum(revenue) ${K("as")} revenue,`, `${IND(2)}${MF("list")}(path ${K("order by")} views ${K("desc")})[${MN("1")}:${MN("3")}] ${K("as")} top_paths, ${MF("any_value")}(device) ${K("as")} device`, `${K("from")} ${TB("daily_traffic")}`, `${K("where")} day &gt;= ${MF("current_date")} - ${MN("7")}`, `${K("group by")} ${K("all")} ${K("order by")} day ${K("desc")}, sessions ${K("desc")};`],
  q2: [MC("-- Straight from the Parquet files, nothing imported"), `${K("select")} event, ${MF("count")}(*) ${K("as")} events, ${MF("count")}(${K("distinct")} user_id) ${K("as")} users`, `${K("from")} ${MF("read_parquet")}(${S("~/data/events/2026-12-*.parquet")})`, `${K("group by")} event ${K("order by")} events ${K("desc")};`],
  q3: [MC("-- December for the finance sheet"), `${K("copy")} (${K("select")} * ${K("from")} ${TB("daily_traffic")} ${K("where")} day &gt;= ${S("2026-12-01")})`, `${IND(2)}${K("to")} ${S("~/Desktop/dec_traffic.csv")} (${K("header")});`],
  q4: [`${K("install")} httpfs;`, `${K("load")} httpfs;`],
  q5: [`${K("update")} ${TB("users")} ${K("set")} plan = ${S("pro")} ${K("where")} id = ${MN("4182")};`],
  q6: [`${K("select")} * ${K("from")} ${S("https://data.capy.id/exports/signups.parquet")} ${K("limit")} ${MN("100")};`],
};
const DKC = ["ID", "SG", "MY", "TH", "VN", "PH"];
const DKPATHS = ["/", "/pricing", "/docs", "/signup", "/blog/capy-at-home", "/changelog", "/docs/install", "/login"];
const dkDay = (i) => `2026-12-${String(6 - Math.floor(i / 4)).padStart(2, "0")}`;
const DKROWS = Array.from({ length: 20 }, (_, i) => {
  const s = [48211, 12904, 9877, 6420][i % 4] - i * 311;
  return [dkDay(i), DKC[(i * 5) % 6], s, Math.round(s * [3.41, 5.92, 4.07, 2.66][i % 4] * 100) / 100, [DKPATHS[i % 8], DKPATHS[(i + 3) % 8], DKPATHS[(i + 5) % 8]], { mobile: Math.round(s * 0.71), desktop: s - Math.round(s * 0.71) }];
});
const DKCOLS = [["day", "date"], ["country", "varchar"], ["sessions", "hugeint"], ["revenue", "decimal(38,2)"], ["top_paths", "varchar[]"], ["device", "struct(mobile bigint, desktop bigint)"]];
const dkList = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">[ ${a.map((v) => `<span class="js">'${esc(v)}'</span>`).join(", ")} ]</td>`;
const dkRow = (r, i) => tr(i, [`<td class="ts" data-full="${r[0]}"><span class="d">${r[0]}</span></td>`, c.text(r[1]), c.num(r[2]), c.num(r[3], true), dkList(r[4]), c.json(r[5])], i === 2);
const DKEV = [["page_view", 18204511, 412880], ["click", 6120944, 301225], ["session_start", 2410377, 398112], ["search", 911204, 120554], ["add_to_cart", 402118, 88410], ["signup", 61207, 61207], ["checkout", 38411, 30122], ["refund", 1204, 1180]];
const dkHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: /^(hugeint|bigint|decimal|integer|double)/.test(t) })).join("")}</tr></thead>`;
const dkGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid">${dkHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const dkWork = `${dktabs("q1", ["q1", "q2", "q3", "q4", "q5", "q6"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-duckdb">DUCK</span><strong>${DKCONN}</strong><span class="tag" id="dk-ro" title="Opened read only: other programs can read the file too, and nothing here writes to it" hidden>Read only</span><span class="sep">/</span>${sel("Schema", ["main", "staging"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Last week by country</button><span class="path" id="q-path">Saved queries / Traffic</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(DKQ).map(([q, l]) => dkCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">38&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${STATE("full", dkGrid("Results of Query 1", DKCOLS, DKROWS.map((r, i) => dkRow(r, i + 1)).join("\n"), inspector("sessions", "hugeint", 2, DKROWS[1][2].toLocaleString("en-US"))), ' data-for="q1"')}
${STATE("full", dkGrid("Results of Query 2", [["event", "varchar"], ["events", "bigint"], ["users", "bigint"]], DKEV.map((r, i) => tr(i + 1, [c.text(r[0]), c.num(r[1]), c.num(r[2])])).join("\n")), ' data-for="q2"')}
${STATE("full", es({ tone: "done", icon: "file-down", title: `Wrote 186 rows to ${ob("~/Desktop/dec_traffic.csv")}`, line: "A CSV with a header line. funnels.duckdb didn't change." }), ' data-for="q3"')}
${STATE("full", es({ tone: "done", icon: "puzzle", title: `${ob("httpfs")} installed and loaded`, line: "Queries on this connection can read https:// and s3:// files now. It stays installed in ~/.duckdb/extensions." }), ' data-for="q4"')}
${STATE("full", es({ tone: "done", icon: "globe", title: "100 rows read over https", line: "httpfs is loaded, so this works now. The preview has no rows to show for it." }), ' data-for="q6"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${DKCONN}</strong><span class="ch-read" id="dk-read">38% done, by DuckDB's own estimate</span><span class="ch-prog" role="progressbar" aria-label="Done, by DuckDB's estimate" aria-valuemin="0" aria-valuemax="100" aria-valuenow="38" id="dk-prog" style="--p: 0.38"><i></i></span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy interrupted the query and DuckDB stopped it right away. Anything it had changed is rolled back.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="readonly" hidden><div class="error-box">
            <strong>This connection opens the file read only</strong>
            <span class="hint-line">So nothing here writes to funnels.duckdb. To change it, turn off Read only in the connection's settings. Other programs can't open the file while ypacapy writes to it.</span>
<pre class="db-says"><span class="bad">Invalid Input Error: Cannot execute statement of type "UPDATE" on database "funnels"</span>
which is attached in read-only mode!</pre>
            <div class="actions"><button type="button" class="btn">${ic("settings")}Edit connection</button></div>
          </div></div>
          <div class="state" data-when="extension" hidden><div class="error-box">
            <strong>This query needs the httpfs extension</strong>
            <span class="hint-line">ypacapy never downloads an extension on its own. Run install httpfs; once (the guard asks first), or let this connection install the ones a query needs, in its Advanced tab.</span>
<pre class="db-says"><span class="bad">Missing Extension Error: File https://data.capy.id/exports/signups.parquet requires the extension httpfs to be loaded</span></pre>
            <div class="actions"><button type="button" class="btn" id="dk-install">Install httpfs</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="dk-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
const DK_TREE = `
${schemaRow("main", "main", 9, 0, true, false)}
${group("main/tables", "Tables", 5, 16, true)}
${[["events", "12.4M"], ["sessions", "3.1M"], ["daily_traffic", "41k"], ["users", "210k"], ["countries", "250"]].map(([n, e]) => item(`main/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("main/views", "Views", 2, 16, false)}
${["v_funnel", "v_weekly"].map((n) => item(`main/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("main/macros", "Macros", 2, 16, false)}
${["revenue_idr", "week_of"].map((n) => item(`main/macros/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("staging", "staging", 3, 0, false, false)}
`;
const dkSide = schemaSide("", { tree: DK_TREE });
const dkhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${DKCONN} / ${db || "main"}`);
const dkHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${DKCONN} history" aria-label="Search ${DKCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${dkhrow("select day, country, sum(sessions) as sessions, sum(revenue) as revenue from daily_traffic where day >= current_date - 7 group by all", "16:12", "20", "rows")}
${dkhrow("select event, count(*) as events from read_parquet('~/data/events/2026-12-*.parquet') group by event", "16:04", "8", "rows")}
${dkhrow("copy (select * from daily_traffic where day >= '2026-12-01') to '~/Desktop/dec_traffic.csv' (header)", "15:40", "186", "rows")}
${dkhrow("summarize users", "11:02", "9", "rows", "staging")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(DKCONN)}
      </div>
    </aside>`;
const DK_COPY = { sub: "It writes a file on this Mac: ~/Desktop/dec_traffic.csv. A file already there is replaced.", kinds: ["COPY … TO"], cmd: "copy (select * from daily_traffic where day >= '2026-12-01')\n  to '~/Desktop/dec_traffic.csv' (header);", icon: "circle-alert" };
const DK_INSTALL = { sub: "It downloads httpfs from extensions.duckdb.org and loads it into ypacapy, where it runs with ypacapy's access to this Mac.", kinds: ["INSTALL", "LOAD"], cmd: "install httpfs;\nload httpfs;", icon: "circle-alert" };
const dkAsk = (id, o) => aGuard({ conn: DKCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const dkGuardDialogs = dkAsk("guard-confirm-dlg", DK_COPY) + dkAsk("guard-pass-dlg", { verify: true, touch: true, ...DK_INSTALL });
pages["duckdb.html"] = page({
  title: "ypacapy preview, DuckDB",
  desc: "Design preview of a DuckDB file in ypacapy: PostgreSQL's query tab on a .duckdb file, DuckDB's types kept as sent, queries straight over Parquet files, progress while it runs, Cancel as an interrupt, the read-only open, extensions never downloaded on their own, and the guard on COPY TO and INSTALL.",
  barHtml: bar("duckdb", [["results", "Results, limit added"], ["messages", "Messages"], ["parquet", "Query over Parquet files"], ["running", "Running, with progress"], ["cancelled", "Cancelled"], ["readonly", "Read only: UPDATE refused"], ["extension", "Needs an extension"], ["guard-confirm", "Low: COPY TO a file"], ["guard-pass", "Strict: INSTALL"], ["history", "History"]]),
  body: app({ current: DKCONN, conns: DKCONNS, side: dkSide + dkHistory + savedSide, work: dkWork, overlay: dkGuardDialogs }),
  script: js("page-duckdb.js"),
});
