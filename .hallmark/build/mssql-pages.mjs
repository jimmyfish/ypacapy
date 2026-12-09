// Build-time: SQL Server's preview page (mssql.html), assembled with kit.mjs; build.mjs writes it. Its browser script is page-mssql.js.
import { ic, tr, kb, es, esHist, NULLC, c, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, qPager, refreshBtn, runGroup, app, sel, bar, page, js, K, TB, S, MF, MN, MC, IND, aGuard } from "./kit.mjs";

export const pages = {};

// ---------- SQL Server (proposed) ----------
// A SQL engine like PostgreSQL and MySQL: the same query tab, grid, guard and history. What is SQL Server's own: T-SQL in
// the editor, the row limit as top (n) with later pages as offset … fetch (which needs an order by), more than one result
// set from one run, PRINT lines and GO batches in Messages, and Cancel as an attention signal on the query's own connection.
const MSCONN = "erp_prod";
const MSCONNS = [CONNS[0], [MSCONN, "server", 4, "mssql"]];
const MSVER = "SQL Server 2022, 16.0.4135.4";
const MSTABS = [["q1", "square-code", "Query 1", "./mssql.html"], ["q2", "square-code", "Query 2", "./mssql.html?show=sets"], ["q3", "square-code", "Query 3", "./mssql.html?show=messages"], ["q4", "square-code", "Query 4", "./mssql.html?show=error"], ["q5", "square-code", "Query 5", "./mssql.html?show=paged-noorder"]];
const mstabs = (active, local) => tabsbar(active, local, { tabs: MSTABS, pinned: [], conn: MSCONN });
const MV = (t) => `<span class="q-tb">${t}</span>`, MSN = (t) => `<span class="q-s">N'${t}'</span>`;
const msCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${MSTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const MSQ = {
  q1: [MC("-- Open invoices, newest first"), `${K("select")} i.id, i.number, v.name ${K("as")} vendor, i.amount, i.currency,`, `${IND(7)}i.issued_on, i.due_on, i.is_disputed, i.updated_at`, `${K("from")} ${TB("dbo.invoices")} i`, `${K("join")} ${TB("dbo.vendors")} v ${K("on")} v.id = i.vendor_id`, `${K("where")} i.status = ${MSN("open")}`, `${K("order by")} i.issued_on ${K("desc")};`],
  q2: [MC("-- One invoice: header, lines, payments"), `${K("exec")} ${TB("dbo.usp_invoice_summary")} ${MV("@invoice_id")} = ${MN("48213")};`],
  q3: [`${K("declare")} ${MV("@from")} ${K("date")} = ${S("2026-11-01")};`, `${K("print")} ${MF("concat")}(${S("Open invoices since ")}, ${MV("@from")});`, `${K("select")} ${MF("count")}(*) ${K("as")} open_invoices, ${MF("sum")}(amount) ${K("as")} open_amount`, `${K("from")} ${TB("dbo.invoices")} ${K("where")} status = ${MSN("open")} ${K("and")} issued_on &gt;= ${MV("@from")};`, K("go"), `${K("print")} ${S("Vendors without payment terms")};`, `${K("select")} id, name ${K("from")} ${TB("dbo.vendors")} ${K("where")} payment_terms ${K("is null")};`],
  q4: [`${K("select top")} (${MN("50")}) id, number, amount`, `${K("from")} <span class="q-err" id="q4-tb">dbo.invoice</span>`, `${K("where")} status = ${MSN("overdue")};`],
  q5: [`${K("select")} * ${K("from")} ${TB("dbo.vendors")};`],
};
const MSVEND = ["PT Sinar Baja Logistik", "CV Maju Kemas", "Lindqvist Freight AB", "Okonkwo Packaging Ltd", "Tanaka Paper Co.", "Haddad Office Supply", "Ferreira Cold Chain", "Nowak Print sp. z o.o.", "Mensah Cargo", "Bianchi Ricambi"];
const MSAMT = [12840, 2310.5, 48200, 760, 15999.9, 3420, 870.25, 22150, 5400, 1260, 9800, 640.8, 31275, 4120, 2890, 18400, 1199, 7350.6, 2045, 66000];
const msDate = (dd) => { const d = new Date(Date.UTC(2026, 11, 2)); d.setUTCDate(d.getUTCDate() - dd); return d.toISOString().slice(0, 10); };
export const MSINV = Array.from({ length: 34 }, (_, i) => [48213 - i * 7, `INV-2026-${String(4821 - i).padStart(5, "0")}`, MSVEND[(i * 3) % 10], MSAMT[i % 20] * (i % 4 === 2 ? 15800 : 1), i % 4 === 2 ? "IDR" : "USD", msDate(i * 2), msDate(i * 2 - 30), i % 9 === 4, `${msDate(Math.floor(i / 3))} ${String(9 + (i % 8)).padStart(2, "0")}:${String((i * 17) % 60).padStart(2, "0")}:${String((i * 31) % 60).padStart(2, "0")}+07:00`]);
const MSINV_COLS = [["id", "int"], ["number", "nvarchar(20)"], ["vendor", "nvarchar(120)"], ["amount", "decimal(14,2)"], ["currency", "char(3)"], ["issued_on", "date"], ["due_on", "date"], ["is_disputed", "bit"], ["updated_at", "datetimeoffset(7)"]];
const msNum = (t) => /^(int|bigint|smallint|tinyint|decimal|numeric|money|float|real)/.test(t);
const msHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: msNum(t) })).join("")}</tr></thead>`;
const msInvRow = (r, i) => tr(i, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), c.text(r[4]), c.text(r[5]), c.text(r[6]), c.bool(r[7]), c.ts(r[8])], i === 2);
const msGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 7 ? " pin" : ""}">${msHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const MS_HEAD = [["id", "int"], ["number", "nvarchar(20)"], ["vendor", "nvarchar(120)"], ["amount", "decimal(14,2)"], ["currency", "char(3)"], ["status", "nvarchar(12)"]];
const MS_LINES = [["line_no", "int"], ["sku", "nvarchar(32)"], ["description", "nvarchar(200)"], ["qty", "int"], ["unit_price", "decimal(14,2)"], ["line_total", "decimal(14,2)"]];
const MS_PAYS = [["paid_on", "date"], ["method", "nvarchar(20)"], ["reference", "nvarchar(40)"], ["amount", "decimal(14,2)"], ["row_guid", "uniqueidentifier"]];
const MS_SETS = {
  q2: [
    msGrid("Result 1 of Query 2", MS_HEAD, tr(1, [c.id(48213), c.text("INV-2026-04821"), c.text("PT Sinar Baja Logistik"), c.num(12840, true), c.text("USD"), c.text("open")])),
    msGrid("Result 2 of Query 2", MS_LINES, [[1, "PAL-EUR-120", "Euro pallet, heat treated", 120, 18.5], [2, "WRAP-500", "Stretch wrap, 500 mm", 40, 42], [3, "STRAP-PP", "PP strapping, 12 mm", 60, 27.4], [4, "SVC-FREIGHT", "Freight, Cikarang to Tanjung Priok", 1, 6575]].map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3]), c.num(r[4], true), c.num(r[3] * r[4], true)])).join("\n")),
    msGrid("Result 3 of Query 2", MS_PAYS, [["2026-11-20", "transfer", "BCA 0021-7781-04", 6000, "3f2a9c1e-8b47-4d0a-9e61-2c5b7f0d4a18"], ["2026-11-29", "transfer", "BCA 0021-7781-11", 2500, "a71d04b6-5c2e-4f93-8d1a-6e0b3c9f2754"]].map((r, i) => tr(i + 1, [c.text(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), `<td class="mono">${r[4]}</td>`])).join("\n")),
  ],
  q3: [
    msGrid("Result 1 of Query 3", [["open_invoices", "int"], ["open_amount", "decimal(38,2)"]], tr(1, [c.num(37), c.num(412880.4, true)])),
    msGrid("Result 2 of Query 3", [["id", "int"], ["name", "nvarchar(120)"]], [[1187, "Mensah Cargo"], [1203, "Bianchi Ricambi"], [1240, "CV Maju Kemas"]].map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1])])).join("\n")),
  ],
};
const MS_VENDORS = MSVEND.concat(["Adeyemi Textiles", "Moreau Emballage", "Kapoor Steel Traders", "Nguyen Ship Chandlers", "Pacific Drum Co.", "Selatan Pallet Works", "Borneo Kraft", "Java Label Print", "Tirta Water Supply", "Merapi Tools"]).map((n, i) => tr(i + 1, [c.id(1100 + i * 7), c.text(n), c.text(["ID", "SE", "NG", "JP", "LB", "PT", "PL", "GH", "IT", "NG"][i % 10]), i % 6 === 5 ? NULLC() : c.text(["net 30", "net 45", "net 14"][i % 3])])).join("\n");
const msSetSeg = `<span class="seg seg--lead" id="ms-sets" role="group" aria-label="Result set" hidden></span>`;
const msWork = `${mstabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-mssql">MS</span><strong>${MSCONN}</strong><span class="sep">/</span>${sel("Database", ["erp", "erp_archive", "master"])}<span class="sep">/</span>${sel("Schema", ["dbo", "sales", "audit"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Open invoices</button><span class="path" id="q-path">Saved queries / Finance</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(MSQ).map(([q, l]) => msCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">18&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${msSetSeg}${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-page="0">${msGrid("Results of Query 1, rows 1 to 20", MSINV_COLS, MSINV.slice(0, 20).map((r, i) => msInvRow(r, i + 1)).join("\n"), inspector("vendor", "nvarchar(120)", 3, MSINV[2][2]))}
          </div>
          <div class="state" data-when="full" data-for="q1" data-page="20" hidden>${msGrid("Results of Query 1, rows 21 to 34", MSINV_COLS, MSINV.slice(20).map((r, i) => msInvRow(r, i + 21)).join("\n"))}
          </div>
          <div class="state" data-when="nomore" data-for="q1" hidden>${msGrid("Results of Query 1, page 3: no rows", MSINV_COLS, "")}
          </div>
${MS_SETS.q2.map((g, i) => STATE("full", g, ` data-for="q2" data-set="${i}"`)).join("\n")}
${MS_SETS.q3.map((g, i) => STATE("full", g, ` data-for="q3" data-set="${i}"`)).join("\n")}
${STATE("full", msGrid("Results of Query 4", [["id", "int"], ["number", "nvarchar(20)"], ["amount", "decimal(14,2)"]], MSINV.filter((_, i) => i % 5 === 1).map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.num(r[3], true)])).join("\n")), ' data-for="q4"')}
${STATE("full", msGrid("Results of Query 5", [["id", "int"], ["name", "nvarchar(120)"], ["country", "char(2)"], ["payment_terms", "nvarchar(20)"]], MS_VENDORS), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${MSCONN}</strong><span>Session 57, started 4.2&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent an attention signal on the query's own connection, and SQL Server stopped the statement and rolled it back. No second connection and no KILL permission needed. If SQL Server doesn't answer within 5&nbsp;s, ypacapy closes that connection instead.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>There's no table called dbo.invoice</strong>
            <span class="hint-line">SQL Server stopped at line 2. This schema has dbo.invoices.</span>
<pre class="db-says"><span class="bad">Msg 208, Level 16, State 1, Line 2</span>
Invalid object name 'dbo.invoice'.</pre>
            <div class="actions"><button type="button" class="btn" id="q4-fix">Use dbo.invoices and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${MSCONN}</strong>
            <span class="msg">An existing connection was forcibly closed by the remote host.</span>
            <span class="hint-line">erp-prod:1433 stopped answering while the query ran. A statement that was writing is rolled back by SQL Server.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="ms-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
const MS_TREE = `
${schemaRow("dbo", "dbo", 14, 0, true, false)}
${group("dbo/tables", "Tables", 7, 16, true)}
${[["invoices", "48k"], ["invoice_lines", "212k"], ["payments", "41k"], ["vendors", "860"], ["products", "1.9k"], ["gl_entries", "3.1M"], ["fx_rates", "12k"]].map(([n, e]) => item(`dbo/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("dbo/views", "Views", 2, 16, false)}
${["v_open_invoices", "v_aging"].map((n) => item(`dbo/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("dbo/procs", "Procedures", 3, 16, true)}
${["usp_invoice_summary", "usp_close_month", "usp_rebuild_aging"].map((n) => item(`dbo/procs/${n}`, "square-terminal", n)).join("\n")}
${group("dbo/functions", "Functions", 2, 16, false)}
${["fn_net_amount", "fn_fx"].map((n) => item(`dbo/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("sales", "sales", 9, 0, false, false)}
${schemaRow("audit", "audit", 3, 0, false, false)}
`;
const msSide = schemaSide("", { tree: MS_TREE, filterLabel: "Filter tables, views, procedures and functions", searchHelp: "Searches table, view, procedure and function names in the schemas loaded so far." });
const mshrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${MSCONN} / ${db || "erp"}`);
const msHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${MSCONN} history" aria-label="Search ${MSCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${mshrow("select i.id, i.number, v.name as vendor, i.amount from dbo.invoices i join dbo.vendors v on v.id = i.vendor_id where i.status = N'open' order by i.issued_on desc", "10:12", "20", "rows")}
${mshrow("exec dbo.usp_invoice_summary @invoice_id = 48213", "10:04", "3 sets", "rows")}
${mshrow("select top (50) id, number, amount from dbo.invoice", "09:58", "error", "fail")}
${mshrow("select count(*) from dbo.gl_entries where posted_on >= '2026-11-01'", "09:31", "1", "rows", "erp_archive")}
        <div class="day">Yesterday</div>
${mshrow("select session_id, status, command, wait_type from sys.dm_exec_requests", "17:40", "6", "rows", "master")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(MSCONN)}
      </div>
    </aside>`;
const MS_EXEC = { sub: "ypacapy can't see what a procedure does, so it asks before EXEC.", kinds: ["EXEC"], cmd: "exec dbo.usp_invoice_summary @invoice_id = 48213;", icon: "circle-alert" };
const msAsk = (id, o) => aGuard({ conn: MSCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const msGuardDialogs = msAsk("guard-confirm-dlg", MS_EXEC) + msAsk("guard-pass-dlg", { verify: true, touch: true, ...MS_EXEC });
pages["mssql.html"] = page({
  title: "ypacapy preview, SQL Server",
  desc: "Design preview of a SQL Server connection in ypacapy: T-SQL in the query tab, the row limit as top, more than one result set, PRINT and GO in Messages, Cancel as an attention signal, and the guard on EXEC.",
  barHtml: bar("mssql", [["results", "Results, top added"], ["paged", "Paged: page 2 (offset)"], ["paged-none", "Paged: empty page"], ["paged-noorder", "No order by: one page"], ["sets", "Three result sets"], ["sets-2", "Second result set"], ["messages", "PRINT and GO"], ["running", "Running"], ["cancelled", "Cancelled"], ["error", "Msg 208"], ["lost", "Connection lost"], ["guard-confirm", "Low: EXEC"], ["guard-pass", "Strict: EXEC"], ["history", "History"]]),
  body: app({ current: MSCONN, conns: MSCONNS, side: msSide + msHistory + savedSide, work: msWork, overlay: msGuardDialogs }),
  script: js("page-mssql.js"),
});
