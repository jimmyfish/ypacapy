// Build-time: Run from the gutter (proposal), gutter.html. A play beside the line number of each statement's first
// line runs that statement. The Run button on the query line becomes Run all (⇧⌘↵): one statement is the gutter's
// play or ⌘↵, everything is Run all or ⇧⌘↵. Its browser script is page-gutter.js,
// which marks the lines a play would run and plays a run.
import { ic, esc, bar, page, js, app, tabsbar, sel, schemaSide, foldBtn, es, TABS, CONNS, K, TB, S, MN, MC, MF } from "./kit.mjs";

// What it proposes.
//   The Run button on the query line becomes Run all: the double play, ⇧⌘↵, the whole editor. It no longer looks for
//   the statement at the cursor; one statement is its play or ⌘↵. Explain and Refresh stay where they are.
//   A play sits on the first line of every statement and is always shown. The statements are the ones ⌘↵ already
//   finds, by each engine's own rule:
//     SQL: up to the ; (the engine's split: Oracle's / after a PL/SQL block, SQL Server's GO);
//     MongoDB: no terminator; a statement runs to a blank line, or to the next line starting with db;
//     Redis: one line, one command;
//     Elasticsearch, OpenSearch, Qdrant: a method line (GET, POST…) and its body, up to the next method line.
//   A comment above a statement isn't its start: the play sits on the first code line.
//   Click: runs that statement, the same as ⌘↵ with the caret in it. A selection doesn't change what it runs.
//   A statement with :name or ${x} opens the values form first, like ⌘↵.
//   The caret's statement has its play in the accent; the others are quiet, so the gutter doesn't shout.
//   Hover a play: the lines it runs get a soft band. Hover Run all: every statement is banded.
//   MongoDB runs one statement per run today (MongoSteps::parse): Run all there needs the editor split into its
//   statements first, an open question.
//   While a run is out, every play and Run all are off; the one that started it turns. One run per tab, as now.

const playBtn = (st) => `<button type="button" class="rg-play" data-play="${st}" aria-label="Run statement ${st + 1}" title="Run this statement">${ic("play", "rg-ico")}${ic("loader-circle", "rg-spin")}</button>`;
const L = ([s, st = -1, play = false, cur = false]) => `<span class="l${cur ? " cur" : ""}"${st >= 0 ? ` data-st="${st}"` : ""}>${play ? playBtn(st) : ""}${s}</span>`;

// [line, statement, play here, caret here]
const SQL = [
  [MC("-- orders still waiting")],
  [`${K("select")} id, status, total`, 0, true],
  [`${K("from")} ${TB("orders")}`, 0],
  [`${K("where")} status = ${S("pending")};`, 0],
  [""],
  [`${K("update")} ${TB("orders")}`, 1, true],
  [`  ${K("set")} status = ${S("shipped")}`, 1, false, true],
  [`  ${K("where")} id = ${MN("1042")};`, 1],
  [""],
  [`${K("select")} ${K("count")}(*) ${K("from")} ${TB("customers")};`, 2, true],
];
const LONG = [];
for (let i = 0; i < 14; i++) LONG.push([MC(`-- day ${i + 1}`)], [`${K("select")} * ${K("from")} ${TB("orders")} ${K("where")} day = ${MN(String(i + 1))};`, i, true]);
// MongoDB: no ; to end on. A blank line ends a statement, and so does a line starting with db
const q = (t) => `<span class="q-s">"${t}"</span>`;
const MONGO = [
  [MC("// still waiting")],
  [`${K("db")}.${TB("orders")}.${MF("find")}({ status: ${q("pending")} })`, 0, true],
  [`  .${MF("sort")}({ created: ${MN("-1")} })`, 0],
  [`  .${MF("limit")}(${MN("20")})`, 0],
  [""],
  [`${K("db")}.${TB("orders")}.${MF("updateOne")}(`, 1, true],
  [`  { _id: ${MN("1042")} },`, 1, false, true],
  [`  { $set: { status: ${q("shipped")} } }`, 1],
  [")", 1],
  [`${K("db")}.${TB("customers")}.${MF("countDocuments")}()`, 2, true],
];
// Redis: every line is its own command
const REDIS = [
  [MC("# carts touched today")],
  [`${K("GET")} ${TB("cart:3107")}`, 0, true],
  [`${K("HGETALL")} ${TB("user:3107")}`, 1, true, true],
  [""],
  [`${K("SCAN")} ${MN("0")} ${K("MATCH")} ${TB("session:*")} ${K("COUNT")} ${MN("100")}`, 2, true],
  [`${K("TTL")} ${TB("session:9f2a")}`, 3, true],
];
// Elasticsearch: a method line and its body, up to the next method line
const ES = [
  [`${K("GET")} ${TB("orders/_search")}`, 0, true],
  ["{", 0],
  [`  ${q("query")}: { ${q("term")}: { ${q("status")}: ${q("pending")} } }`, 0],
  ["}", 0],
  [""],
  [`${K("POST")} ${TB("orders/_update/1042")}`, 1, true],
  [`{ ${q("doc")}: { ${q("status")}: ${q("shipped")} } }`, 1, false, true],
  [""],
  [`${K("GET")} ${TB("_cat/indices?v")}`, 2, true],
];

const CTX = {
  sql: `<span class="e e-postgres">PG</span><strong>shop_prod</strong><span class="sep">/</span>${sel("Database", ["shop", "shop_staging"])}<span class="sep">/</span>${sel("Schema", ["public", "audit"])}`,
  mongo: `<span class="e e-mongo">MDB</span><strong>events_prod</strong><span class="sep">/</span>${sel("Database", ["events", "analytics"])}`,
  redis: `<span class="e e-redis">REDIS</span><strong>cache_prod</strong><span class="sep">/</span><span class="ctx-db">db0</span>`,
  elastic: `<span class="e e-elasticsearch">ES</span><strong>search_prod</strong><span class="sep">/</span><span class="ctx-db">logs-prod</span>`,
};
const editor = (id, lines, ctx, label, hidden = true) =>
  `<pre class="code rg-code" id="rg-code-${id}" data-ctx="${esc(CTX[ctx])}" tabindex="0" aria-label="${label}"${hidden ? " hidden" : ""}>${lines.map(L).join("")}</pre>`;

const STATES = [
  ["rest", "A play beside each statement"], ["hover", "Hover a play: its lines banded"], ["running", "Running one statement"], ["ran", "Ran: its result under"],
  ["all-hover", "Hover Run all: everything banded"], ["all-running", "Running all"], ["long", "Long file, scrolled"], ["l3", "Lines 97 to 106: three digits"], ["l4", "Lines 997 to 1,006: four digits"],
  ["mongo", "MongoDB: ends at a blank line or db"], ["redis", "Redis: one line, one command"], ["elastic", "Elasticsearch: a method and its body"],
];

const work = `${tabsbar("g1", ["g1"], { tabs: [TABS[0], ["g1", "square-code", "Query 1", ""]] })}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx" id="rg-ctx">${CTX.sql}</div></div>
            <button type="button" class="btn btn--primary btn--run" id="run" title="Run all  ⇧⌘↵">${ic("fast-forward", "run-ico")}${ic("loader-circle", "run-spin")}<span class="btn-label">Run all</span><span class="run-kbd" aria-hidden="true">⇧⌘↵</span></button>
          </div>
          <div class="req-title"><button type="button" class="name">Query 1</button><span class="path">Not saved</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${editor("sql", SQL, "sql", "SQL editor", false)}
${editor("long", LONG, "sql", "SQL editor")}
${editor("l3", SQL, "sql", "SQL editor").replace('class="code rg-code"', 'class="code rg-code rg-from-96"')}
${editor("l4", SQL, "sql", "SQL editor").replace('class="code rg-code"', 'class="code rg-code rg-from-996"')}
${editor("mongo", MONGO, "mongo", "mongosh editor")}
${editor("redis", REDIS, "redis", "Redis editor")}
${editor("elastic", ES, "elastic", "Request editor")}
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
          <div class="state" data-when="idle">${es({ icon: "play", title: "Run a query to see its rows here", line: "The play beside a statement runs just that one, like ⌘↵. Run all runs the whole editor." })}</div>
          <div class="state" data-when="running" hidden>${es({ icon: "loader-circle", title: "Running", line: "Every play waits until this one's back." })}</div>
          <div class="state" data-when="ran" hidden>${es({ icon: "check", title: "Done", line: "Only that statement went." })}</div>
        </section>
      </div>`;

export const gutterPages = ({ historySide, savedSide }) => ({
  "gutter.html": page({
    title: "ypacapy preview, run from the gutter",
    desc: esc("Design preview of ypacapy's run gutter: a play beside each statement's line number runs that statement, and Run all, on the query line, runs the whole editor."),
    barHtml: bar("gutter", STATES),
    body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work }),
    script: js("page-gutter.js"),
  }),
});
