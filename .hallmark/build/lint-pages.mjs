// Build-time: SQL mistakes marked in the editor before Run (proposal, T36), lint.html. A misspelt keyword, a table or a
// column the loaded schema doesn't have get the red underline and a tip with the closest name; after a run fails, the
// spot the server names is underlined too. Its browser script is page-lint.js, which places the tip under the mistake.
import { ic, esc, bar, page, js, app, tabsbar, schemaSide, sel, foldBtn, es, TABS, CONNS, K, TB, MN, MC } from "./kit.mjs";

// What it proposes. As you type, each statement is read against what the app already knows: the keywords of the
// connection's dialect and the schema the tree has read (tables) and autocomplete has read (columns). No query of its
// own: a schema or table not read yet isn't judged, and nothing is marked there. Three marks:
//   a keyword typo: a word that is 2 edits or fewer from a clause keyword (SELECT, FROM, WHERE, JOIN, GROUP, ORDER,
//     LIMIT…), isn't a name the schema knows, and stands where a name can't (SLECT at the start, FRM before a table);
//   a table the schema doesn't have, after FROM / JOIN / UPDATE / INTO, when that schema is read;
//   a column a named table doesn't have, when that table's columns are read.
// The tip says why; the clover button puts in the closest name (2 edits at most, one clear winner), else no button.
// After Run fails, the position the server's error names (Postgres sends one; MySQL says "near '…'") is underlined
// too, until the text there changes. The server stays the judge: a mark never stops Run.

const L = (s, cur) => `<span class="l${cur ? " cur" : ""}">${s}</span>`;
const E = (t, fix, why) => `<span class="q-err lt-bad" data-fix="${esc(fix ?? "")}" data-why="${esc(why)}">${t}</span>`;
const SQL = {
  keyword: [`${K("SELECT")} * ${E("FRM", "FROM", "<code>FRM</code> isn't a SQL keyword.")} ${TB("orders")} ${K("LIMIT")} ${MN("100")} ${K("offset")} ${MN("200")};`],
  slect: [`${E("SLECT", "SELECT", "<code>SLECT</code> isn't a SQL keyword.")} id, status`, `${K("FROM")} ${TB("orders")};`],
  table: [`${K("select")} * ${K("from")} ${E("oders", "orders", "<code>oders</code> isn't a table in <code>public</code>.")} ${K("limit")} ${MN("100")};`],
  column: [`${K("select")} id, ${E("totl", "total", "<code>orders</code> has no column <code>totl</code>.")}, status`, `${K("from")} ${TB("orders")};`],
  far: [`${K("select")} * ${K("from")} ${E("ordrs_archive", "", "<code>ordrs_archive</code> isn't a table in <code>public</code>.")};`],
  unread: [MC("-- audit isn't read yet in the tree: nothing here is judged"), `${K("select")} * ${K("from")} ${TB("audit")}.${TB("order_events_old")};`],
  server: [`${K("select")} id, total`, `${K("from")} ${TB("orders")}`, `${K("where")} total <span class="q-err lt-srv" id="lt-srv">&gt;&gt;</span> ${MN("100")};`],
};
const CUR = { keyword: 0, slect: 0, table: 0, column: 0, far: 0, unread: 1, server: 2 };
const editors = Object.entries(SQL).map(([k, lines], i) => `<pre class="code" id="lt-code-${k}" tabindex="0" aria-label="SQL editor"${i ? " hidden" : ""}>${lines.map((s, j) => L(s, j === CUR[k])).join("")}</pre>`).join("\n");

const STATES = [
  ["keyword", "FRM: a keyword typo"], ["slect", "SLECT at the start"], ["table", "oders: no such table"], ["column", "totl: no such column"],
  ["far", "Nothing close: no fix button"], ["fixed", "Fixed with the clover"], ["unread", "Schema not read yet: not judged"], ["server", "Run failed: the server's spot"],
];

const work = `${tabsbar("l1", ["l1"], { tabs: [TABS[0], ["l1", "square-code", "Query 1", ""]] })}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-postgres">PG</span><strong>shop_prod</strong><span class="sep">/</span>${sel("Database", ["shop", "shop_staging"])}<span class="sep">/</span>${sel("Schema", ["public", "audit"])}</div></div>
            <button type="button" class="btn btn--primary btn--run" id="run" title="Run  ⌘↵">${ic("play", "run-ico")}<span class="btn-label">Run</span><span class="run-kbd" aria-hidden="true">⌘↵</span></button>
          </div>
          <div class="req-title"><button type="button" class="name">Query 1</button><span class="path">Not saved</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${editors}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" aria-pressed="true">Results</button>
            <button type="button" class="subtab" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="dim">Not run</span></span>${foldBtn("results")}
          </nav>
          <div class="state" data-when="idle">${es({ icon: "play", title: "Run a query to see its rows here", line: "A red underline is a heads-up. Run still sends it: the server has the last word." })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>Postgres has no &gt;&gt; for numeric and integer</strong>
            <span class="hint-line">The underline in the editor marks where it stopped. Nothing ran.</span>
<pre class="db-says"><span class="bad">ERROR:  operator does not exist: numeric &gt;&gt; integer</span>
LINE 3: where total &gt;&gt; 100;
                    ^
HINT:  No operator matches the given name and argument types.</pre>
          </div></div>
        </section>
      </div>`;

// the underline's tip: why, and the closest name as a one-click fix (the clover: Capy found one for you; no AI)
const tip = `<div class="ea-tip lt-tip" id="lt-tip" role="tooltip" hidden>
  <p class="ea-tip-why">${ic("circle-alert")}<span id="lt-why"></span></p>
  <button type="button" class="btn btn--quiet ea-fix" id="lt-fix">${ic("clover")}<span>Use <code id="lt-fix-to"></code></span></button>
</div>`;

export const lintPages = ({ historySide, savedSide }) => ({
  "lint.html": page({
    title: "ypacapy preview, SQL mistakes",
    desc: esc("Design preview of ypacapy marking SQL mistakes before Run: a misspelt keyword, a table or column the loaded schema doesn't have, and after a failed run the spot the server names."),
    barHtml: bar("lint", STATES),
    body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work, overlay: tip }),
    script: js("page-lint.js"),
  }),
});
