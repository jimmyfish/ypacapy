// Build-time: the import-a-CSV proposal (T32), csv.html. A .csv file goes into a table that's already there: the file's
// columns are matched to the table's, the whole file is checked here before anything is sent, the write guard asks,
// and the rows go in one transaction, so a row that fails keeps none of them. Its browser script is page-csv.js.
import { ic, esc, bar, page, js, app, tabsbar, schemaSide, th, c, inspector, refreshBtn, runGroup, tPager, resActions, TABS, aGuard, es } from "./kit.mjs";

// What it proposes.
//   Where       A table tab's Rows, the Import button beside Export; the tree's table menu, "Import CSV…"; or a .csv
//               dropped on a table tab. Each opens the Mac's file picker (a drop skips it), then this dialog. Only
//               into a table that exists: no create table from the file.
//   Engines     The SQL engines with grid edits: PostgreSQL, Supabase, CockroachDB, MySQL, MariaDB, SQLite, DuckDB,
//               SQL Server, Oracle. Not ClickHouse (its grid is read only, and it has no transactions), not the
//               document, key and vector engines.
//   The file    Read on this Mac, never sent anywhere as a file. UTF-8 (a BOM is dropped). The delimiter is found
//               from the first lines (comma, semicolon, tab, pipe) and can be changed. "First row is a header" is
//               on when the first row has no number in it. Quotes are CSV's: "a ""b"" c". Counting the lines and
//               checking the values reads the file, not the database, so the no-heavy-query rule doesn't come in.
//   Matching    A table column takes the file column with the same name, ignoring case, spaces and underscores.
//               No guessing past that: placed_at isn't matched to created_at, you pick it. Without a header the
//               file's columns go in by position. A column can be left out: it gets its default, or null, and a
//               not-null column with no default can't be left out.
//   The check   Every row of the file, against each column's type, before the Import button turns on: numbers,
//               whole numbers, dates and times, true and false, char(n) and varchar(n) lengths, enum labels (the
//               labels T35 already reads), empty cells in not-null columns. Each problem says how many rows and the
//               first line. What only the server knows (a key already there, a foreign key, a check) shows up at
//               the run.
//   Empty cells Null, or empty text. Null by default. An empty cell in a number or date column is always null.
//   The guard   Import asks as any INSERT asks on that connection: the level's ask (or none on None), the
//               passphrase on Strict. The ask shows the statement's shape and the row count, not 12k rows of SQL.
//   The run     begin; insert … values (…), (…) in batches (500 rows, fewer where the engine caps parameters:
//               SQL Server 2100, SQLite 32766); commit. All of it in one transaction under no statement timeout of
//               its own: each batch has the connection's timeout. Stop rolls back. The console history gets the
//               begin, one line per batch ("orders · Import, rows 1 – 500") and the commit or rollback.
//   A failure   Rolls back. Says the file's line, the server's error and the row as the file had it. Back to the
//               mapping keeps every pick.
//   No rollback A MySQL or MariaDB table on MyISAM (information_schema.TABLES.ENGINE) can't roll back: the line by
//               Import turns red and says rows sent before a failure stay. The guard's ask gets the shredder line.
//   Done        The dialog closes, the Rows tab reads its page again, a toast says how many went in.
//   The sequence (owner, 2026-12-14) PostgreSQL, Supabase, CockroachDB: when a column fed from the file has a
//               sequence (pg_get_serial_sequence), after the commit ypacapy moves it past the column's highest value
//               (setval, only forward). MySQL, MariaDB, SQLite and SQL Server move theirs on their own. Oracle and
//               DuckDB don't: their id row keeps a warning. No "skip rows already there" option.

const FILE = { name: "orders-november.csv", rows: "12,480", size: "284 KB" };
// the table: name, type, key, not null, default
const COLS = [
  { n: "id", t: "int8", key: "pk", nn: 1, def: "nextval('orders_id_seq')", k: "int" },
  { n: "customer_id", t: "int8", key: "fk", nn: 0, k: "int" },
  { n: "status", t: "order_status", nn: 1, def: "'pending'", k: "enum" },
  { n: "total", t: "numeric(12,2)", nn: 1, k: "num" },
  { n: "currency", t: "char(3)", nn: 1, def: "'USD'", k: "char3" },
  { n: "created_at", t: "timestamptz", nn: 1, def: "now()", k: "ts" },
];
// the file: header, what its values are, its first three values
const CSV = [
  { h: "id", k: "int", v: ["20001", "20002", "20003"] },
  { h: "customer_id", k: "int", v: ["3397", "", "3204"] },
  { h: "Status", k: "enum", v: ["paid", "shipped", "refunded"] },
  { h: "total", k: "num", v: ["48.20", "129.90", "642.75"] },
  { h: "currency", k: "char3", v: ["USD", "SGD", "USD"] },
  { h: "placed_at", k: "ts", v: ["2026-11-30 09:12:44+07", "2026-11-30 10:02:10+07", "2026-11-30 11:40:03+07"] },
];

const ORD = [
  [10482, 3397, "paid", 4820, "USD", "2026-11-14 18:02:11+07"], [10481, 3204, "shipped", 129.9, "USD", "2026-11-14 16:40:52+07"],
  [10480, 3288, "refunded", 642.75, "SGD", "2026-11-14 11:15:40+07"], [10479, 3397, "shipped", 88, "USD", "2026-11-13 21:30:07+07"],
  [10478, null, "paid", 1499, "USD", "2026-11-13 19:04:18+07"], [10477, 3150, "shipped", 35.5, "USD", "2026-11-13 10:12:33+07"],
  [10476, 3488, "shipped", 210, "SGD", "2026-11-12 22:47:09+07"], [10475, 3412, "refunded", 979, "USD", "2026-11-12 08:58:45+07"],
  [10474, 3290, "paid", 64.2, "USD", "2026-11-11 14:22:30+07"], [10473, 3204, "shipped", 312.4, "USD", "2026-11-11 09:36:27+07"],
  [10472, 3061, "shipped", 189, "USD", "2026-11-10 17:09:51+07"], [10471, 3397, "paid", 154.2, "SGD", "2026-11-10 07:03:14+07"],
];
const ordRow = ([id, cu, st, tot, cur, ts]) => `<tr>${c.id(id)}${cu === null ? c.text(null) : c.id(cu)}${c.text(st)}${c.num(tot, true)}${c.text(cur)}${c.ts(ts)}</tr>`;

// the Import button sits with Copy and Export, as the way in that goes the other way
const actions = resActions("t").replace('<div class="res-actions">', `<div class="res-actions"><button type="button" class="icon-btn csv-open" id="csv-open" title="Import CSV…" aria-label="Import CSV into orders">${ic("folder-input")}</button>`);

const ordersBody = `
      <div class="work-body">
        <div class="request-line">
          <div class="url-field"><span class="where-k">where</span><input class="where-in" aria-label="Where clause for orders" value="" placeholder="No filter" spellcheck="false" autocomplete="off"></div>${refreshBtn("t-refresh", "Read this page again")}${runGroup}
        </div>
        <div class="req-title"><span class="name name--static">orders</span><span class="path">shop_prod / shop / public</span></div>
        <section class="response" aria-label="orders">
          <nav class="subtabs" aria-label="Table">
            <button type="button" class="subtab" aria-pressed="true">Rows<span class="n" id="csv-est" title="Estimate from table statistics">~12k</span></button>
            <button type="button" class="subtab" aria-pressed="false">Columns<span class="n">6</span></button>
            <button type="button" class="subtab" aria-pressed="false">Indexes<span class="n">3</span></button>
            <span class="push meta"><span class="dim">6&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${tPager(20)}${actions}</div>
          </nav>
          <div class="state csv-state">
            <div class="grid-wrap" tabindex="0" aria-label="Rows of orders">
              <table class="grid"><thead><tr>${th("id", "int8", { num: 1, key: "Primary key" })}${th("customer_id", "int8", { num: 1, key: "References customers.id" })}${th("status", "order_status", { enum: 1 })}${th("total", "numeric(12,2)", { num: 1 })}${th("currency", "char(3)")}${th("created_at", "timestamptz")}</tr></thead><tbody>
${ORD.map(ordRow).join("\n")}
              </tbody></table>
            </div>${inspector("status", "order_status", 1, "paid")}
            <div class="csv-drop" id="csv-drop" hidden>${ic("folder-input")}<p><strong>Drop to import into orders</strong><span>${FILE.name}</span></p></div>
          </div>
        </section>
      </div>`;

// the dialog: the file, how it's read, the column matching, then Cancel and Import. The run and its end replace the
// matching in place, so the dialog keeps its size.
const opt = (v, l, on) => `<option value="${v}"${on ? " selected" : ""}>${l}</option>`;
const dialog = `
<div class="backdrop csv-bd" id="csv-bd" hidden>
  <div class="dialog csv" role="dialog" aria-modal="true" aria-labelledby="csv-title">
    <header class="csv-head">
      <span class="csv-badge">${ic("folder-input")}</span>
      <div class="csv-head-text">
        <h2 id="csv-title">Import into <span class="csv-tname">orders</span></h2>
        <p class="csv-file"><span class="csv-fname">${ic("file-down")}<span>${FILE.name}</span></span><span class="csv-fmeta" id="csv-fmeta">${FILE.rows} rows, ${FILE.size}</span><button type="button" class="link csv-other" data-csv-lock>Pick another file…</button></p>
      </div>
      <button type="button" class="icon-btn csv-x" data-csv-cancel aria-label="Close" title="Close  Esc">${ic("x")}</button>
    </header>
    <div class="csv-view" data-csv-view="map">
      <div class="csv-opts">
        <label class="csv-opt">Delimiter<span class="select-wrap"><select class="field" id="csv-delim" data-csv-lock>${opt(",", "Comma, found", 1)}${opt(";", "Semicolon")}${opt("\t", "Tab")}${opt("|", "Pipe")}</select>${ic("chevron-down", "select-chev")}</span></label>
        <label class="csv-opt">Empty cells<span class="select-wrap"><select class="field" id="csv-empty" data-csv-lock>${opt("null", "Null", 1)}${opt("text", "Empty text")}</select>${ic("chevron-down", "select-chev")}</span></label>
        <label class="check csv-hdr"><input type="checkbox" id="csv-header" data-csv-lock checked>First row is a header</label>
      </div>
      <div class="csv-map-wrap">
        <table class="csv-map">
          <thead><tr><th scope="col">Column in orders</th><th scope="col">From the file</th><th scope="col">First values</th><th scope="col">Check</th></tr></thead>
          <tbody id="csv-rows"></tbody>
        </table>
      </div>
      <p class="csv-left" id="csv-left" hidden></p>
    </div>
    <div class="csv-view csv-run" data-csv-view="run" hidden>
      <div class="csv-run-top"><span class="spinner"></span><strong id="csv-run-n">Sending rows 1 – 500</strong><span class="csv-run-of" id="csv-run-of">of ${FILE.rows}</span></div>
      <div class="csv-bar" role="progressbar" aria-label="Rows sent" aria-valuemin="0" aria-valuemax="12480" aria-valuenow="0" id="csv-bar"><span id="csv-bar-fill"></span></div>
      <p class="csv-run-note">${ic("layers")}<span>In one transaction, 500 rows a statement. Stop rolls it back: nothing's kept.</span></p>
    </div>
    <div class="csv-view csv-end" data-csv-view="failed" hidden>
      ${es({ size: "sm", tone: "error", icon: "circle-x", title: "Line 4,213 failed, so nothing was imported", line: "Rolled back. orders is as it was before the import.", extra: `<pre class="db-says es-says">duplicate key value violates unique constraint "orders_pkey"\nKey (id)=(24212) already exists.</pre><div class="csv-line"><span class="csv-line-n">Line 4,213</span><code>24212,3150,paid,35.50,USD,2026-11-30 22:04:51+07</code></div>` })}
    </div>
    <div class="csv-view csv-end" data-csv-view="stopped" hidden>
      ${es({ size: "sm", tone: "match", icon: "circle-stop", title: "Stopped at row 4,500 of 12,480", line: "Rolled back. Nothing was imported." })}
    </div>
    <footer class="csv-foot">
      <p class="csv-tx" id="csv-tx">${ic("layers")}<span>One transaction: if a row fails, none are kept.</span></p>
      <button type="button" class="btn" id="csv-back" hidden>${ic("arrow-left")}Back to the columns</button>
      <button type="button" class="btn" data-csv-cancel id="csv-cancel">Cancel</button>
      <button type="button" class="btn btn--danger" id="csv-stop" hidden>${ic("circle-stop")}Stop</button>
      <button type="button" class="btn btn--primary" id="csv-go">${ic("folder-input")}<span id="csv-go-l">Import ${FILE.rows} rows</span></button>
    </footer>
  </div>
</div>`;

// the guard's ask over the dialog: the statement's shape, not every row
const CMD = `insert into public.orders
  (id, customer_id, status, total,
   currency, created_at)
values (…), (…), …

-- 12,480 rows from ${FILE.name}
-- 500 rows a statement, one transaction
-- then, after the commit:
select setval('public.orders_id_seq', max(id)) from public.orders`;
const guard = (k, o) => `<div class="csv-guard" data-csv-guard="${k}" hidden>${aGuard({ sub: "It adds rows to orders on shop_prod.", kinds: ["INSERT"], cmd: CMD, label: "Import", ...o })}</div>`;
const guards = guard("ask", {}) + guard("strict", { verify: true }) + guard("myisam", { tone: "danger", icon: "shredder", conn: "legacy_cms", sub: "It adds rows to orders on legacy_cms. orders is a MyISAM table, so it can't roll back.", final: true })
  .replace("It can't be undone. Capy keeps no copy of what it shreds or overwrites. Gone is gone.", "It can't be undone. If a row fails, the rows sent before it stay in orders.");

const STATES = [
  ["entry", "Rows: Import beside Export"], ["drop", "A .csv dragged over the table"],
  ["map", "Matched by name: placed_at not picked"], ["mapped", "created_at picked from placed_at"],
  ["required", "total left out: it needs a column"], ["issues", "Values that won't fit"], ["noheader", "Header off: line 1 read as data"],
  ["myisam", "MySQL table on MyISAM: no rollback"],
  ["guard", "Guard asks (Moderate)"], ["strict", "Guard asks for the passphrase (Strict)"], ["guard-myisam", "Guard on MyISAM: shredder line"],
  ["running", "Sending rows"], ["failed", "A row failed: rolled back"], ["stopped", "Stopped: rolled back"], ["done", "Done: 12,480 rows in"],
];

export const csvPages = ({ historySide, savedSide }) => ({
  "csv.html": page({
    title: "ypacapy preview, import a CSV",
    desc: esc("Design preview of importing a CSV file into a table in ypacapy: columns matched by name, every row checked before the run, the write guard first, one transaction."),
    barHtml: bar("csv", STATES),
    body: app({ current: "shop_prod", side: schemaSide("orders") + historySide + savedSide, work: tabsbar("orders", ["orders"], { tabs: TABS }) + ordersBody, overlay: dialog + guards + `<script type="application/json" id="csv-data">${JSON.stringify({ COLS, CSV })}</script><div class="toast" role="status" id="csv-toast" hidden></div>` }),
    script: js("page-csv.js"),
  }),
});
