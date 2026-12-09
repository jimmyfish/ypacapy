// Build-time: Oracle's preview page (oracle.html), assembled with kit.mjs; build.mjs writes it. Its browser script is page-oracle.js.
import { ic, tr, kb, es, esHist, NULLC, c, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, qPager, refreshBtn, runGroup, app, sel, bar, page, js, engIco, K, TB, S, MF, MN, MC, IND, aGuard } from "./kit.mjs";
import { MSINV } from "./mssql-pages.mjs";

export const pages = {};

// ---------- Oracle (proposed) ----------
// A SQL engine like PostgreSQL and SQL Server: the same query tab, grid, guard and history. What is Oracle's own: the
// connection goes to one service (a pluggable database), so the query line picks a schema, and a schema is a user. The
// row limit goes in as fetch first n rows only, later pages as offset … fetch next after the query's own order by. A
// script splits at a / on its own line, so a ; inside begin … end doesn't cut a PL/SQL block, and DBMS_OUTPUT shows in
// Messages. Quoted names keep their case. Cancel is alter system cancel sql from a second session; a user without that
// privilege gets the query's connection closed instead. The schemas Oracle makes and maintains (ORACLE_MAINTAINED = 'Y':
// SYS, SYSTEM, XDB and the rest) sit folded in one Oracle group under the user's own.
const ORCONN = "erp_oracle";
const ORCONNS = [CONNS[0], [ORCONN, "server", 6, "oracle"]];
const ORVER = "Oracle Database 19c, 19.27";
const ORTABS = [["q1", "square-code", "Query 1", "./oracle.html"], ["q2", "square-code", "Query 2", "./oracle.html?show=script"], ["q3", "square-code", "Query 3", "./oracle.html?show=error"], ["q4", "square-code", "Query 4", "./oracle.html?show=running"], ["q5", "square-code", "Query 5", "./oracle.html?show=types"]];
const ortabs = (active, local) => tabsbar(active, local, { tabs: ORTABS, pinned: [], conn: ORCONN });
const orCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${ORTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const ORQ = {
  q1: [MC("-- Open invoices, newest first"), `${K("select")} i.id, i.invoice_no, v.name ${K("as")} vendor, i.amount, i.currency,`, `${IND(7)}i.issued_on, i.due_on, i.is_disputed, i.updated_at`, `${K("from")} ${TB("invoices")} i`, `${K("join")} ${TB("vendors")} v ${K("on")} v.id = i.vendor_id`, `${K("where")} i.status = ${S("OPEN")}`, `${K("order by")} i.issued_on ${K("desc")};`],
  q2: [MC("-- Month-end preview: what close_period would post"), K("begin"), `${IND(2)}${TB("dbms_output")}.put_line(${S("Period 2026-11, as of ")} || ${MF("to_char")}(${K("sysdate")}, ${S("YYYY-MM-DD HH24:MI")}));`, `${IND(2)}${TB("pkg_month_end")}.preview_close(p_period =&gt; ${S("2026-11")});`, `${K("end")};`, K("/"), `${K("select")} account, debit, credit ${K("from")} ${TB("month_end_preview")} ${K("order by")} account;`],
  q3: [`${K("select")} id, invoice_no, amount`, `${K("from")} <span class="q-err" id="q3-tb">"invoices"</span>`, `${K("where")} status = ${S("OVERDUE")};`],
  q4: [MC("-- Balance per account since 2020"), `${K("select")} account, ${MF("sum")}(debit) - ${MF("sum")}(credit) ${K("as")} balance`, `${K("from")} ${TB("gl_entries")}`, `${K("where")} posted_on &gt;= ${K("date")} ${S("2020-01-01")}`, `${K("group by")} account;`],
  q5: [`${K("select")} id, vendor_id, note, attachment_id, credit_limit, created_at`, `${K("from")} ${TB("vendor_notes")}`, `${K("order by")} id ${K("fetch first")} ${MN("5")} ${K("rows only")};`],
};
const orNum = (t) => /^(NUMBER|FLOAT|BINARY)/.test(t);
const orHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: orNum(t) })).join("")}</tr></thead>`;
const orGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 7 ? " pin" : ""}">${orHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
// Oracle names come back in capitals unless quoted; DATE holds a time too, so it shows one
const ORINV_COLS = [["ID", "NUMBER(10)"], ["INVOICE_NO", "VARCHAR2(20)"], ["VENDOR", "VARCHAR2(120)"], ["AMOUNT", "NUMBER(14,2)"], ["CURRENCY", "CHAR(3)"], ["ISSUED_ON", "DATE"], ["DUE_ON", "DATE"], ["IS_DISPUTED", "NUMBER(1)"], ["UPDATED_AT", "TIMESTAMP(6) WITH TIME ZONE"]];
const orInvRow = (r, i) => tr(i, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), c.text(r[4]), c.ts(`${r[5]} 00:00:00`), c.ts(`${r[6]} 00:00:00`), c.num(r[7] ? 1 : 0), c.ts(r[8])], i === 2);
const OR_MEP = [["1100", 0, 412880.4], ["2100", 286310.15, 0], ["4000", 0, 1184225], ["5100", 702440.6, 0], ["6200", 48210.25, 0], ["7900", 1320.8, 0]];
const OR_BAL = [["1100", 1840220.75], ["1200", 96410], ["2100", -1288400.4], ["3000", -500000], ["4000", -9214880.15], ["5100", 6120415.6], ["6200", 402118.95], ["7900", -12030.2]];
const OR_NOTES = [
  [9001, 1100, "Agreed net 45 from January. Old invoices stay on net 30; see the email from 2026-10-14 attached.", "3F2A9C1E8B474D0A9E612C5B7F0D4A18", "250000000", "2026-10-14 09:12:44.418302"],
  [9002, 1107, "Disputed INV-2026-04807: pallets arrived short by 12. Credit note promised, not received yet.", null, "75000.5", "2026-11-02 15:40:09.000117"],
  [9003, 1114, "New bank account from 2026-12-01. Confirmed by phone with their finance lead before the change.", "A71D04B65C2E4F938D1A6E0B3C9F2754", "1200000", "2026-11-20 11:03:51.772910"],
  [9004, 1121, "Freight paid in IDR. FX at the BI middle rate of the invoice date, per contract clause 7.2.", null, "18446744073709.551615", "2026-11-28 08:55:30.240006"],
  [9005, 1128, "Moved to quarterly statements. They send one PDF a quarter; reconcile against INVOICE_LINES.", "0C9E3B7A12D84F65B0A4E9D271C3F806", null, "2026-12-03 16:21:07.905431"],
];
const orWork = `${ortabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-oracle">OR</span><strong>${ORCONN}</strong><span class="ctx-chip ctx-db" title="Service ERPPDB1 on erp-db.internal.shop.id:1521">ERPPDB1</span><span class="sep">/</span>${sel("Schema", ["FINANCE", "HR", "AUDIT"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Open invoices</button><span class="path" id="q-path">Saved queries / Finance</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(ORQ).map(([q, l]) => orCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">24&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-page="0">${orGrid("Results of Query 1, rows 1 to 20", ORINV_COLS, MSINV.slice(0, 20).map((r, i) => orInvRow(r, i + 1)).join("\n"), inspector("VENDOR", "VARCHAR2(120)", 3, MSINV[2][2]))}
          </div>
${STATE("full", orGrid("Results of Query 1, rows 21 to 34", ORINV_COLS, MSINV.slice(20).map((r, i) => orInvRow(r, i + 21)).join("\n")), ' data-for="q1" data-page="20"')}
${STATE("full", orGrid("Results of Query 2, statement 2", [["ACCOUNT", "VARCHAR2(10)"], ["DEBIT", "NUMBER(14,2)"], ["CREDIT", "NUMBER(14,2)"]], OR_MEP.map((r, i) => tr(i + 1, [c.text(r[0]), c.num(r[1], true), c.num(r[2], true)])).join("\n")), ' data-for="q2"')}
${STATE("full", orGrid("Results of Query 3", [["ID", "NUMBER(10)"], ["INVOICE_NO", "VARCHAR2(20)"], ["AMOUNT", "NUMBER(14,2)"]], MSINV.filter((_, i) => i % 9 === 4).map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.num(r[3], true)])).join("\n")), ' data-for="q3"')}
${STATE("full", orGrid("Results of Query 4", [["ACCOUNT", "VARCHAR2(10)"], ["BALANCE", "NUMBER"]], OR_BAL.map((r, i) => tr(i + 1, [c.text(r[0]), c.num(r[1], true)])).join("\n")), ' data-for="q4"')}
${STATE("full", orGrid("Results of Query 5", [["ID", "NUMBER(10)"], ["VENDOR_ID", "NUMBER(10)"], ["NOTE", "CLOB"], ["ATTACHMENT_ID", "RAW(16)"], ["CREDIT_LIMIT", "NUMBER"], ["CREATED_AT", "TIMESTAMP(6)"]], OR_NOTES.map((r, i) => tr(i + 1, [c.id(r[0]), c.id(r[1]), c.text(r[2]), r[3] === null ? NULLC() : `<td class="mono">${r[3]}</td>`, r[4] === null ? NULLC(" num") : `<td class="num">${r[4]}</td>`, c.ts(r[5])])).join("\n"), inspector("NOTE", "CLOB", 1, OR_NOTES[0][2])), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${ORCONN}</strong><span>Session 412, serial# 38117, started 6.1&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent alter system cancel sql '412, 38117' from a second session, and Oracle stopped the statement with ORA-01013. Anything it wrote is rolled back. The connection stays open.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="closed" hidden>${es({ tone: "stop", icon: "unplug", title: "Stopped by closing the connection", line: "This user can't run alter system cancel sql, so ypacapy closed the query's connection instead. Oracle may keep working until it next sends rows, then rolls back anything the statement wrote. The next run opens a new connection.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>There's no table called "invoices"</strong>
            <span class="hint-line">Quoted names keep their case in Oracle, and this schema's table is INVOICES. Without the quotes, invoices means INVOICES.</span>
<pre class="db-says"><span class="bad">ORA-00942: table or view does not exist</span>
Line 2, column 6</pre>
            <div class="actions"><button type="button" class="btn" id="q3-fix">Drop the quotes and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${ORCONN}</strong>
            <span class="msg">ORA-03113: end-of-file on communication channel</span>
            <span class="hint-line">erp-db.internal.shop.id:1521 closed the connection while the query ran. Oracle rolls back anything the statement wrote.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="or-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// The tree: the user's own schema first and open, then the other schemas it can see, then one folded Oracle group with
// the schemas Oracle maintains. Their contents load when opened, so they carry no count.
const OR_SYSTEM = ["SYS", "SYSTEM", "AUDSYS", "CTXSYS", "DBSNMP", "DVSYS", "GSMADMIN_INTERNAL", "LBACSYS", "MDSYS", "OJVMSYS", "OLAPSYS", "ORDSYS", "OUTLN", "WMSYS", "XDB"];
const OR_TREE = `
${schemaRow("FINANCE", "FINANCE", 14, 0, true, false)}
${group("FINANCE/tables", "Tables", 7, 16, true)}
${[["INVOICES", "48k"], ["INVOICE_LINES", "212k"], ["PAYMENTS", "41k"], ["VENDORS", "860"], ["VENDOR_NOTES", "2.1k"], ["GL_ENTRIES", "3.1M"], ["MONTH_END_PREVIEW", ""]].map(([n, e]) => item(`FINANCE/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("FINANCE/views", "Views", 2, 16, false)}
${["V_OPEN_INVOICES", "V_AGING"].map((n) => item(`FINANCE/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("FINANCE/packages", "Packages", 1, 16, true)}
${["PKG_MONTH_END"].map((n) => item(`FINANCE/packages/${n}`, "package", n)).join("\n")}
${group("FINANCE/procs", "Procedures", 1, 16, false)}
${["REBUILD_AGING"].map((n) => item(`FINANCE/procs/${n}`, "square-terminal", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("FINANCE/functions", "Functions", 1, 16, false)}
${["FN_NET_AMOUNT"].map((n) => item(`FINANCE/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("FINANCE/sequences", "Sequences", 2, 16, false)}
${["INVOICES_SEQ", "PAYMENTS_SEQ"].map((n) => item(`FINANCE/sequences/${n}`, "hash", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("HR", "HR", 9, 0, false, false)}
${schemaRow("AUDIT", "AUDIT", 3, 0, false, false)}
${group("oracle", "Oracle", OR_SYSTEM.length, 0, false, false).replace(`${ic("chevron-right", "caret")}`, `${ic("chevron-right", "caret")}${engIco("oracle", 14)}`).replace('<div class="row collection"', '<div class="row collection tree-owngroup" title="Schemas Oracle makes and maintains (ORACLE_MAINTAINED = \'Y\'): SYS, SYSTEM, XDB and the rest"')}
${OR_SYSTEM.map((n) => group(`oracle/${n}`, n, 0, 16, false, false).replace('<div class="row"', '<div class="row" data-row-menu="schema-menu" hidden').replace('<span class="count">(0)</span>', "")).join("\n")}
`;
const orSide = schemaSide("", { tree: OR_TREE, filterLabel: "Filter tables, views, packages, procedures and functions", searchHelp: "Searches table, view, package, procedure and function names in the schemas loaded so far." });
const orhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${ORCONN} / ${db || "FINANCE"}`);
const orHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${ORCONN} history" aria-label="Search ${ORCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${orhrow("select i.id, i.invoice_no, v.name as vendor, i.amount from invoices i join vendors v on v.id = i.vendor_id where i.status = 'OPEN' order by i.issued_on desc", "10:12", "20", "rows")}
${orhrow("begin dbms_output.put_line('Period 2026-11, as of ' || to_char(sysdate, 'YYYY-MM-DD HH24:MI')); pkg_month_end.preview_close(p_period => '2026-11'); end;", "10:06", "done", "rows")}
${orhrow("select id, invoice_no, amount from \"invoices\" where status = 'OVERDUE'", "09:58", "error", "fail")}
${orhrow("select count(*) from gl_entries where posted_on >= date '2026-11-01'", "09:31", "1", "rows")}
        <div class="day">Yesterday</div>
${orhrow("select employee_id, last_name, department_id from employees where hire_date >= date '2026-01-01'", "17:40", "12", "rows", "HR")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(ORCONN)}
      </div>
    </aside>`;
const OR_PLSQL = { sub: "ypacapy can't see what a PL/SQL block does, so it asks before running one.", kinds: ["PL/SQL block"], cmd: "begin … pkg_month_end.preview_close(p_period => '2026-11'); end;", icon: "circle-alert" };
const orAsk = (id, o) => aGuard({ conn: ORCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const orGuardDialogs = orAsk("guard-confirm-dlg", OR_PLSQL) + orAsk("guard-pass-dlg", { verify: true, touch: true, ...OR_PLSQL });
pages["oracle.html"] = page({
  title: "ypacapy preview, Oracle",
  desc: "Design preview of an Oracle connection in ypacapy: one service and its schemas, the row limit as fetch first, scripts split at / with DBMS_OUTPUT in Messages, quoted names, Cancel as alter system cancel sql, and Oracle's own schemas folded in one group.",
  barHtml: bar("oracle", [["results", "Results, fetch first added"], ["paged", "Paged: page 2 (offset)"], ["script", "Script: PL/SQL block, then a select"], ["messages", "DBMS_OUTPUT in Messages"], ["guard-confirm", "Low: PL/SQL block"], ["guard-pass", "Strict: PL/SQL block"], ["error", "ORA-00942: a quoted name"], ["types", "CLOB, RAW and NUMBER"], ["running", "Running"], ["cancelled", "Cancelled"], ["cancel-closed", "Cancelled, no privilege"], ["lost", "ORA-03113"], ["system", "Oracle's own schemas, open"], ["history", "History"]]),
  body: app({ current: ORCONN, conns: ORCONNS, side: orSide + orHistory + savedSide, work: orWork, overlay: orGuardDialogs }),
  script: js("page-oracle.js"),
});
