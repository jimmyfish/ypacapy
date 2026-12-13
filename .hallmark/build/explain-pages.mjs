// Build-time: the EXPLAIN plan view proposal (T30), explain.html. A query tab with an Explain button beside Run, and a
// Plan tab beside Results and Messages. Its browser script is page-explain.js, which draws the plan tree from the
// plans below.
import { ic, esc, bar, page, js, app, tabsbar, schemaSide, sel, runGroup, foldBtn, es, ob, TABS, CONNS, aGuard, K, TB, S, MF, MN, MC, IND } from "./kit.mjs";

// What it proposes. Explain (⇧⌘E) plans the statement at the cursor, as ⌘↵ runs it: ypacapy sends EXPLAIN in the
// engine's machine form (Postgres FORMAT JSON, MySQL FORMAT=TREE, SQLite EXPLAIN QUERY PLAN) and draws the answer as a
// tree. Plain EXPLAIN only plans, so nothing runs and no row is read: it fits the no-heavy-query rule, and the write
// guard lets it through, a DELETE's plan too. Run with ANALYZE is an explicit click that runs the statement to time
// each step. A write's ANALYZE runs inside BEGIN … ROLLBACK (the owner, 2026-12-13): timed for real, no row changed.
// The guard still asks, amber, because sequences move on, triggers fire and the rows stay locked while it runs. The plan opens on its costliest
// step (with ANALYZE: its slowest), picked, with its details on the right. The Plan tab keeps the last run's rows in
// Results. A typed EXPLAIN runs as written and shows its text in Results, as now.

// a plan step: op, what it reads (on), the planner's cost [startup, total] and rows, its details, and with ANALYZE
// a: [self ms, rows, loops] plus what it threw away; kids under it. Self cost = total minus the kids' totals.
const n = (op, on, cost, rows, props, kids = [], a) => ({ op, on, cost, rows, props, kids, a });

const PG = n("Limit", "", [418.6, 419.1], 38, [["Rows", "the first 500"]], [
  n("Sort", "", [418.6, 419.1], 38, [["Sort key", "sum(o.total) DESC"], ["Sort method", "quicksort, in memory"]], [
    n("HashAggregate", "", [413.9, 416.0], 38, [["Group key", "c.email, c.is_vip"], ["Memory", "under work_mem"]], [
      n("Hash Join", "", [112.0, 409.2], 40, [["Join", "inner"], ["Hash cond", "o.customer_id = c.id"]], [
        n("Seq Scan", "on orders o", [0, 330.0], 40, [["Filter", "status = 'refunded' AND created_at > now() - '30 days'"], ["Reads", "every row of orders, ~12k"]], [], [6.8, 274, 1, ["Removed by filter", "11,726 rows"]]),
        n("Hash", "", [72.0, 72.0], 3200, [["Buckets", "4,096"], ["Memory", "212 kB"]], [
          n("Seq Scan", "on customers c", [0, 72.0], 3200, [["Reads", "every row of customers, ~3.2k"]], [], [0.9, 3200, 1]),
        ], [0.4, 3200, 1]),
      ], [0.5, 274, 1]),
    ], [0.3, 198, 1]),
  ], [0.1, 198, 1]),
], [0.0, 198, 1]);
// the planner guesses 40 refunded orders in 30 days (now() keeps it from using the stats well); ANALYZE finds 274

const PG_DEL = n("Delete", "on orders", [0, 330.0], 0, [["Deletes from", "orders"]], [
  n("Seq Scan", "on orders", [0, 330.0], 1180, [["Filter", "status = 'cancelled' AND created_at < now() - '1 year'"], ["Reads", "every row of orders, ~12k"]], [], [3.2, 1204, 1, ["Removed by filter", "10,796 rows"]]),
], [4.1, 0, 1, ["Rolled back", "1,204 rows would have gone; none did"]]);

// MySQL 8 FORMAT=TREE: the inner side of a nested loop carries its cost per loop; ypacapy shows it times the loops
const MY = n("Limit", "", [0, 1852], 50, [["Rows", "50"]], [
  n("Sort", "", [0, 1852], 1980, [["Sort key", "count(*) DESC"]], [
    n("Aggregate", "using a temporary table", [0, 1846], 1980, [["Group key", "p.id"]], [
      n("Nested loop inner join", "", [0, 1840], 4120, [], [
        n("Filter", "", [0, 212], 1980, [["Condition", "p.status = 'published'"]], [
          n("Table scan", "on posts p", [0, 212], 19800, [["Access", "ALL, every row"]]),
        ]),
        n("Index lookup", "on comments c using idx_post", [0, 1628], 2.1, [["Lookup", "c.post_id = p.id"], ["Loops", "1,980, once per post"], ["Cost", "0.82 a loop"]]),
      ]),
    ]),
  ]),
]);

// SQLite's EXPLAIN QUERY PLAN: no costs, no row guesses, only what it does
const LITE = n("QUERY PLAN", "", null, null, [], [
  n("SCAN", "e", null, null, [["Detail", "SCAN e"], ["Reads", "every row of events"]]),
  n("SEARCH", "u USING INTEGER PRIMARY KEY (rowid=?)", null, null, [["Detail", "SEARCH u USING INTEGER PRIMARY KEY (rowid=?)"]]),
  n("USE TEMP B-TREE", "FOR GROUP BY", null, null, [["Detail", "USE TEMP B-TREE FOR GROUP BY"]]),
]);

export const PLANS = { pg: PG, del: PG_DEL, my: MY, lite: LITE };
const RAW_MY = `-> Limit: 50 row(s)  (cost=1852 rows=50)
    -> Sort: comments DESC, limit input to 50 row(s) per chunk  (cost=1852 rows=1980)
        -> Aggregate using temporary table  (cost=1846 rows=1980)
            -> Nested loop inner join  (cost=1840 rows=4120)
                -> Filter: (p.status = 'published')  (cost=212 rows=1980)
                    -> Table scan on p  (cost=212 rows=19800)
                -> Index lookup on c using idx_post (post_id=p.id)  (cost=0.82 rows=2.1)`;
const RAW_DEL = `[
  {
    "Plan": {
      "Node Type": "ModifyTable",
      "Operation": "Delete",
      "Relation Name": "orders",
      "Startup Cost": 0.00,
      "Total Cost": 330.00,
      "Plan Rows": 0,
      "Plans": [
        {
          "Node Type": "Seq Scan",
          "Relation Name": "orders",
          "Startup Cost": 0.00,
          "Total Cost": 330.00,
          "Plan Rows": 1180,
          "Filter": "((status = 'cancelled'::text) AND (created_at < (now() - '1 year'::interval)))"
        }
      ]
    },
    "Planning Time": 0.208
  }
]`;
const RAW_LITE = `QUERY PLAN
|--SCAN e
|--SEARCH u USING INTEGER PRIMARY KEY (rowid=?)
\`--USE TEMP B-TREE FOR GROUP BY`;

// the JSON Postgres sent for the refunds plan (shortened to its top, as the Raw view shows it whole)
const RAW_PG = `[
  {
    "Plan": {
      "Node Type": "Limit",
      "Parallel Aware": false,
      "Startup Cost": 418.60,
      "Total Cost": 419.10,
      "Plan Rows": 38,
      "Plan Width": 61,
      "Plans": [
        {
          "Node Type": "Sort",
          "Parent Relationship": "Outer",
          "Startup Cost": 418.60,
          "Total Cost": 419.10,
          "Plan Rows": 38,
          "Plan Width": 61,
          "Sort Key": ["(sum(o.total)) DESC"],
          "Plans": [
            {
              "Node Type": "Aggregate",
              "Strategy": "Hashed",
              "Group Key": ["c.email", "c.is_vip"],
              "Plans": [
                {
                  "Node Type": "Hash Join",
                  "Join Type": "Inner",
                  "Hash Cond": "(o.customer_id = c.id)",
                  "Plans": [
                    {
                      "Node Type": "Seq Scan",
                      "Relation Name": "orders",
                      "Alias": "o",
                      "Startup Cost": 0.00,
                      "Total Cost": 330.00,
                      "Plan Rows": 40,
                      "Filter": "((status = 'refunded'::text) AND (created_at > (now() - '30 days'::interval)))"
                    },
                    …
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "Planning Time": 0.412
  }
]`;

// the editors: one statement per state, the cursor on it
const L = (s, cur) => `<span class="l${cur ? " cur" : ""}">${s}</span>`;
const SQL = {
  pg: [MC("-- Refunds in the last 30 days, by customer"), `${K("select")} c.email, c.is_vip,`, `${IND(7)}${MF("count")}(*) ${K("as")} refunds,`, `${IND(7)}${MF("sum")}(o.total) ${K("as")} refunded`, `${K("from")} ${TB("orders")} o`, `${K("join")} ${TB("customers")} c ${K("on")} c.id = o.customer_id`, `${K("where")} o.status = ${S("refunded")}`, `${IND(2)}${K("and")} o.created_at &gt; ${MF("now")}() - ${K("interval")} ${S("30 days")}`, `${K("group by")} c.email, c.is_vip ${K("order by")} refunded ${K("desc")}`, `${K("limit")} ${MN("500")};`],
  del: [MC("-- Clear out cancelled orders older than a year"), `${K("delete from")} ${TB("orders")}`, `${K("where")} status = ${S("cancelled")}`, `${IND(2)}${K("and")} created_at &lt; ${MF("now")}() - ${K("interval")} ${S("1 year")};`],
  idx: [`${K("create index concurrently")} orders_status_created`, `${IND(2)}${K("on")} ${TB("orders")} (status, created_at);`],
  err: [`${K("select")} c.email, ${MF("sum")}(o.<span class="q-err">totl</span>)`, `${K("from")} ${TB("orders")} o ${K("join")} ${TB("customers")} c ${K("on")} c.id = o.customer_id`, `${K("group by")} c.email;`],
  my: [`${K("select")} p.title, ${MF("count")}(*) ${K("as")} comments`, `${K("from")} ${TB("posts")} p`, `${K("join")} ${TB("comments")} c ${K("on")} c.post_id = p.id`, `${K("where")} p.status = ${S("published")}`, `${K("group by")} p.id ${K("order by")} comments ${K("desc")}`, `${K("limit")} ${MN("50")};`],
  lite: [`${K("select")} u.country, ${MF("count")}(*) ${K("as")} signups`, `${K("from")} ${TB("events")} e`, `${K("join")} ${TB("users")} u ${K("on")} u.id = e.user_id`, `${K("where")} e.kind = ${S("signup")}`, `${K("group by")} u.country;`],
};
const editors = Object.entries(SQL).map(([k, lines], i) => `<pre class="code" id="xp-code-${k}" tabindex="0" aria-label="SQL editor"${i ? " hidden" : ""}>${lines.map((s, j) => L(s, j === lines.length - 1)).join("")}</pre>`).join("\n");

const explainBtn = `<button type="button" class="btn xp-explain" id="explain" title="Plan the statement at the cursor. Nothing runs  ⇧⌘E">${ic("list-tree", "xp-explain-ico")}${ic("loader-circle", "run-spin")}<span>Explain</span><span class="run-kbd" aria-hidden="true">⇧⌘E</span></button>`;

const STATES = [
  ["plan", "Plan: costliest step picked"], ["plan-pick", "Plan: Hash Join picked"], ["plan-fold", "Plan: Hash folded"], ["plan-raw", "Raw: the JSON Postgres sent"],
  ["explaining", "Planning"], ["stale", "SQL changed since the plan"], ["copied", "Plan copied"],
  ["analyze-running", "ANALYZE: running it"], ["analyze", "ANALYZE: slowest step, a guess way off"],
  ["delete", "Explain a DELETE: nothing runs"], ["delete-guard", "ANALYZE a DELETE: asks, rolls back"], ["delete-analyzed", "ANALYZE a DELETE: timed, rolled back"],
  ["not-plannable", "CREATE INDEX: nothing to plan"], ["error", "Plan failed: SQL error"],
  ["mysql", "MySQL"], ["sqlite", "SQLite: no costs"],
];

const work = `${tabsbar("x1", ["x1"], { tabs: [TABS[0], ["x1", "square-code", "Refunds by customer", ""]] })}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-postgres" id="xp-e">PG</span><strong id="xp-conn">shop_prod</strong><span class="sep" data-xp-db>/</span><span data-xp-db>${sel("Database", ["shop", "shop_staging"])}</span><span class="sep" data-xp-db>/</span><span data-xp-db>${sel("Schema", ["public", "audit"])}</span></div></div>
            ${explainBtn}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Refunds by customer</button><span class="path" id="q-path">Saved queries / Reports</span>${foldBtn("editor")}</div>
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
            <button type="button" class="subtab" data-sub="results" aria-pressed="false">Results</button>
            <button type="button" class="subtab" data-sub="plan" aria-pressed="true">Plan</button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"></span>
            <div class="res-tools sub-tools xp-tools" id="xp-tools"><span class="seg" role="group" aria-label="Show the plan as"><button type="button" aria-pressed="true" data-xp-as="tree">${ic("list-tree")}Tree</button><button type="button" aria-pressed="false" data-xp-as="raw">${ic("file-code")}Raw</button></span><button type="button" class="icon-btn" id="xp-copy" title="Copy the plan as the server sent it" aria-label="Copy the plan">${ic("copy")}</button><button type="button" class="btn" id="xp-analyze" title="Runs the statement to time each step. Its rows aren't kept">${ic("timer")}<span>Run with ANALYZE</span></button></div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="results" hidden>${es({ icon: "play", title: "Run a query to see its rows here", line: "Explain only plans it, so Results stays as the last run left it." })}</div>
          <div class="state xp-state" data-when="plan" hidden>
            <p class="xp-stale" id="xp-stale" hidden>${ic("info")}<span>You changed the SQL after this plan.</span><button type="button" class="btn btn--quiet" id="xp-again">Explain again</button></p>
            <div class="xp-head" id="xp-head"></div>
            <div class="xp-split" id="xp-tree-view">
              <div class="grid-wrap xp-wrap" tabindex="-1"><table class="grid xp-grid" aria-label="Plan steps"><thead id="xp-thead"></thead><tbody id="xp-body"></tbody></table></div>
              <aside class="xp-detail" id="xp-detail" aria-live="polite" aria-label="Step details"></aside>
            </div>
            <pre class="ddl-code xp-raw" id="xp-raw" tabindex="0" aria-label="The plan as the server sent it" hidden></pre>
            <p class="sz-note xp-note" id="xp-note">${ic("info")}<span></span></p>
          </div>
          <div class="state" data-when="explaining" hidden><div class="empty"><span class="spinner"></span><strong id="xp-wait-t">Planning on shop_prod</strong><span id="xp-wait-l">Only EXPLAIN. Nothing runs</span><button type="button" class="btn" id="xp-cancel" hidden>Cancel</button></div></div>
          <div class="state" data-when="not-plannable" hidden>${es({ icon: "list-tree", title: `There's no plan for ${ob("CREATE INDEX")}`, line: "Postgres plans SELECT, INSERT, UPDATE, DELETE, MERGE and VALUES. Put the cursor on one of those and Explain again." })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>Column totl does not exist</strong>
            <span class="hint-line">Postgres checks the SQL before it plans, so the plan stopped here.</span>
<pre class="db-says"><span class="bad">ERROR:  column o.totl does not exist</span>
LINE 1: explain (format json) select c.email, sum(o.totl)
                                                  ^
HINT:  Perhaps you meant to reference the column "o.total".</pre>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" aria-label="Messages"><span class="l" id="xp-msg">Planned in 0.4 ms on shop_prod (PostgreSQL 16.4). EXPLAIN only, nothing ran.</span></pre></div>
        </section>
      </div>
      <script type="application/json" id="xp-plans">${JSON.stringify({ plans: PLANS, raw: { pg: RAW_PG, del: RAW_DEL, my: RAW_MY, lite: RAW_LITE } }).replace(/</g, "\\u003c")}</script>`;

// EXPLAIN ANALYZE of a DELETE: run in a transaction and rolled back, so the ask is amber, not the shredder. What a
// rollback doesn't undo is said in the note. (A MySQL or MariaDB table on MyISAM can't roll back: that one stays red.)
const guard = aGuard({ icon: "rotate-ccw", sub: "EXPLAIN ANALYZE runs the DELETE to time it. ypacapy rolls it back after, so no row is deleted.", kinds: ["DELETE"], cmd: "begin;\nexplain (analyze, format json)\ndelete from orders\nwhere status = 'cancelled'\n  and created_at < now() - interval '1 year';\nrollback;", label: "Run and roll back", safe: true })
  .replace('<div class="backdrop">', '<div class="backdrop" id="xp-guard" hidden>')
  .replace("\n    <form>", `\n    <p class="auth-note">${ic("info")}<span>Sequences still move on and triggers still fire. The rows it touches stay locked while it runs.</span></p>\n    <form>`);

export const explainPages = ({ historySide, savedSide }) => ({
  "explain.html": page({
    title: "ypacapy preview, EXPLAIN plan",
    desc: esc("Design preview of ypacapy's plan view: Explain draws the statement's EXPLAIN as a tree with cost and estimated rows, and opens on its costliest step. Run with ANALYZE times each step and goes through the write guard."),
    barHtml: bar("explain", STATES),
    body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work, overlay: guard + '<div class="toast" role="status" id="xp-toast" hidden></div>' }),
    script: js("page-explain.js"),
  }),
});
