// Build-time: the follow-a-foreign-key proposal (T31), fk.html. In a table's Rows grid, a column that references
// another table (the link mark in its head) gets a small arrow in each cell that has a value. The arrow opens a peek:
// the row it points at, read with one select ... limit 1, as a list of columns and values. Its browser script is
// page-fk.js.
import { ic, esc, bar, page, js, app, tabsbar, schemaSide, th, c, NULLC, TYPE_ICON, inspector, refreshBtn, runGroup, tPager, resActions, TABS, es, ob, money } from "./kit.mjs";

// What it proposes.
//   Where       Table tabs only: the grid knows a column's foreign key there (the same keys the Columns tab and the
//               ERD read). Query results don't carry keys today, so they get no arrow. A later task can trace a
//               result column back to its table.
//   The arrow   In every cell of an FK column that holds a value. Shown on hover and on the picked cell, so the grid
//               reads as plain values at rest. Null gets none. The cell keeps its space for it, so values don't move.
//   Open        Click the arrow, ⌥↓ on the picked cell (⌘↓ already jumps to the last row), the cell menu's "Open customers 3397", or the inspector's
//               "References customers.id". ⌘-click the arrow skips the peek and opens the tab.
//   The read    select * from "public"."customers" where "id" = '3397' limit 1. One row, on the click only, never
//               on hover or ahead of time. It lands in the console history as ypacapy's. Read only: no guard.
//               The where uses the referenced columns, which needn't be the primary key (a unique column works the
//               same). A key over two columns opens from either cell and its where names both; if one of them is
//               null there's nothing to follow, so neither cell gets the arrow.
//   The peek    Under the cell (above it when there's no room). The row as name and value, in the table's column
//               order, its key marked. A column of that row that's itself an FK has its own arrow: following it
//               stays in the peek, with the trail on top and Back (⌥↑). Esc closes and puts focus back on the cell.
//   Open in a tab  The referenced table's tab, filtered to that row (where id = 3397). A tab already open for that
//               table is reused and its filter replaced.
//   Edited      A cell edited but not saved follows the value in the cell, so you can check the row you're about to
//               point at. The peek says it isn't saved yet.
//   Points at nothing  No row comes back: the key isn't checked for this row (SQLite with foreign_keys off, a
//               Postgres key added NOT VALID, MySQL with foreign_key_checks off during a load). The peek says so.

const sqlOf = (t, col, v) => `select * from "public"."${t}" where "${col}" = '${v}' limit 1`;
const FK = (v, edited) => v === null ? NULLC(" num fk-null") : `<td class="num fk${edited ? " cell-edit" : ""}" data-ref="${v}" data-full="${v}"><span class="fk-v">${v}</span><button type="button" class="fk-go" tabindex="-1" aria-label="Open customers ${v}" title="Open customers ${v}  ⌥↓">${ic("move-up-right")}</button></td>`;

// orders, newest first. customer_id references customers.id; a guest checkout has none
const ORD = [
  [10482, 3397, "paid", 4820, "USD", "2026-11-14 18:02:11+07"], [10481, 3204, "shipped", 129.9, "USD", "2026-11-14 16:40:52+07"],
  [10480, 3288, "refunded", 642.75, "SGD", "2026-11-14 11:15:40+07"], [10479, 3397, "shipped", 88, "USD", "2026-11-13 21:30:07+07"],
  [10478, null, "paid", 1499, "USD", "2026-11-13 19:04:18+07"], [10477, 3150, "shipped", 35.5, "USD", "2026-11-13 10:12:33+07"],
  [10476, 3488, "shipped", 210, "SGD", "2026-11-12 22:47:09+07"], [10475, 9999, "refunded", 979, "USD", "2026-11-12 08:58:45+07"],
  [10474, 3290, "paid", 64.2, "USD", "2026-11-11 14:22:30+07"], [10473, 3204, "shipped", 312.4, "USD", "2026-11-11 09:36:27+07"],
  [10472, 3061, "shipped", 189, "USD", "2026-11-10 17:09:51+07"], [10471, 3397, "paid", 154.2, "SGD", "2026-11-10 07:03:14+07"],
];
const ordRow = ([id, cu, st, tot, cur, ts], i) => `<tr data-r="${i}">${c.id(id)}${FK(cu)}${c.text(st)}${c.num(tot, true)}${c.text(cur)}${c.ts(ts)}</tr>`;

// customers: the rows a peek can open. referred_by references customers.id, so a peek can follow on
const CUST_COLS = [["id", "int8", "pk"], ["email", "text"], ["full_name", "text"], ["phone", "text"], ["is_vip", "bool"], ["country", "char(2)"], ["city", "text"], ["referred_by", "int8", "fk"], ["lifetime_value", "numeric(12,2)"], ["orders_count", "int4"], ["last_order_at", "timestamptz"], ["created_at", "timestamptz"], ["deleted_at", "timestamptz"], ["preferences", "jsonb"], ["notes", "text"]];
const CUST = {
  3397: [3397, "mei.tanaka@example.org", "Mei Tanaka", "+81 90 2231 7754", true, "JP", "Osaka", 3390, 642.75, 3, "2026-11-14 18:02:11+07", "2025-03-06 10:00:00+07", null, { lang: "ja", newsletter: true }, "Prefers email over phone; ships to the office on weekdays"],
  3390: [3390, "a.lindqvist@example.net", "Astrid Lindqvist", "+46 70 412 8890", true, "SE", "Göteborg", null, 1284.5, 9, "2026-11-09 13:04:18+07", "2024-11-21 10:00:00+07", null, { lang: "sv", newsletter: false }, null],
  3412: [3412, "r.okonkwo@example.com", "Rotimi Okonkwo", "+234 803 555 0142", false, "NG", "Lagos", null, 979, 2, "2026-11-12 09:15:40+07", "2025-08-14 10:00:00+07", null, { lang: "en", newsletter: true }, null],
};
// a value in the peek, read by its type as the grid reads it
const val = (type, v) => {
  if (v === null) return '<span class="null-pill">null</span>';
  if (type === "bool") return `<span class="fk-bool ${v ? "yes" : "no"}">${v ? "True" : "False"}</span>`;
  if (type.startsWith("numeric")) return money(v);
  if (type === "timestamptz") { const [d, t] = v.split(" "); return `${d} <span class="fk-t">${t.slice(0, 8)}</span><span class="fk-tz">${t.slice(8)}</span>`; }
  if (type === "jsonb") return `<span class="fk-json">${esc(JSON.stringify(v))}</span>`;
  return esc(v);
};
const peekRow = (id) => `<dl class="fk-row" data-row="${id}">${CUST_COLS.map(([n, t, k], i) => {
  const v = CUST[id][i];
  const go = k === "fk" && v !== null ? `<button type="button" class="fk-go fk-go--in" data-follow="${v}" aria-label="Open customers ${v}" title="Open customers ${v}  ⌥↓">${ic("move-up-right")}</button>` : "";
  return `<div class="fk-kv${k === "fk" ? " fk-kv--fk" : ""}"><dt>${ic(TYPE_ICON(t), "t-ico")}<span>${n}</span>${k === "pk" ? `<span class="col-key" title="Primary key">${ic("key-round", "k-ico")}</span>` : k === "fk" ? `<span class="col-key" title="References customers.id">${ic("link", "k-ico")}</span>` : ""}</dt><dd class="${v === null ? "is-null" : ""}${t === "jsonb" || t === "text" ? " fk-long" : ""}">${val(t, v)}${go}</dd></div>`;
}).join("")}</dl>`;

const peek = `
<div class="fk-peek" id="fk-peek" role="dialog" aria-labelledby="fk-title" hidden>
  <div class="fk-head">
    <button type="button" class="icon-btn" id="fk-back" aria-label="Back" title="Back  ⌥↑" hidden>${ic("arrow-left")}</button>
    <h2 id="fk-title"><span class="fk-tname">customers</span><code class="fk-where" id="fk-where">id = 3397</code></h2>
    <button type="button" class="icon-btn" id="fk-tab" aria-label="Open in a tab" title="Open customers in a tab, filtered to this row  ⌘↵">${ic("external-link")}</button>
    <button type="button" class="icon-btn" id="fk-close" aria-label="Close" title="Close  Esc">${ic("x")}</button>
  </div>
  <nav class="fk-trail" id="fk-trail" aria-label="Followed so far" hidden></nav>
  <p class="fk-note" id="fk-edited" hidden>${ic("pencil")}<span>3412 isn't saved yet. This is the customer the order will point at.</span></p>
  <div class="fk-body">
    <div class="fk-pane" data-fk="loading" hidden><span class="spinner"></span><span>Reading customers <span id="fk-reading">3397</span></span></div>
${Object.keys(CUST).map((id) => `    <div class="fk-pane" data-fk="row-${id}" hidden>${peekRow(id)}</div>`).join("\n")}
    <div class="fk-pane fk-pane--empty" data-fk="orphan" hidden>${es({ size: "sm", tone: "match", icon: "unlink", title: `No row of ${ob("customers")} has id 9999`, line: "The key isn't checked for this order. That happens with a key added NOT VALID, so older rows were never checked." })}</div>
    <div class="fk-pane fk-pane--empty" data-fk="error" hidden>${es({ size: "sm", tone: "error", icon: "triangle-alert", title: `Couldn't read ${ob("customers")}`, line: "Your role can read orders but not customers.", extra: `<pre class="db-says es-says">permission denied for table customers</pre>` })}</div>
  </div>
  <p class="fk-foot"><code id="fk-sql">${sqlOf("customers", "id", 3397)}</code><button type="button" class="icon-btn fk-copy" id="fk-copy" aria-label="Copy the query" title="Copy the query">${ic("copy")}</button></p>
</div>
<div class="toast" role="status" id="fk-toast" hidden></div>`;

// the inspector: an FK cell adds where it points, as a link that opens the peek
const ins = inspector("customer_id", "int8", 1, "3397").replace('<span class="ins-row">row 1</span>', `<span class="ins-row">row 1</span><button type="button" class="link ins-fk" id="ins-fk" title="Open the row  ⌥↓">${ic("link")}<span>customers.id</span></button>`);

const TAB_LIST = [TABS[0], ["customers", "table-2", "customers", ""], TABS[1]];
const ordersBody = `
      <div class="work-body fk-work" data-work="orders">
        <div class="request-line">
          <div class="url-field"><span class="where-k">where</span><input class="where-in" aria-label="Where clause for orders" value="" placeholder="No filter" spellcheck="false" autocomplete="off"></div>${refreshBtn("t-refresh", "Read this page again")}${runGroup}
        </div>
        <div class="req-title"><span class="name name--static">orders</span><span class="path">shop_prod / shop / public</span></div>
        <section class="response" aria-label="orders">
          <nav class="subtabs" aria-label="Table">
            <button type="button" class="subtab" aria-pressed="true">Rows<span class="n" title="Estimate from table statistics">~12k</span></button>
            <button type="button" class="subtab" aria-pressed="false">Columns<span class="n">6</span></button>
            <button type="button" class="subtab" aria-pressed="false">Indexes<span class="n">3</span></button>
            <span class="push meta"><span class="dim">6&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${tPager(20)}${resActions("t")}</div>
          </nav>
          <div class="state" data-view-of="rows">
            <div class="grid-wrap" id="fk-grid" tabindex="0" aria-label="Rows of orders">
              <table class="grid"><thead><tr>${th("id", "int8", { num: 1, key: "Primary key" })}${th("customer_id", "int8", { num: 1, key: "References customers.id" })}${th("status", "order_status", { enum: 1 })}${th("total", "numeric(12,2)", { num: 1 })}${th("currency", "char(3)")}${th("created_at", "timestamptz")}</tr></thead><tbody>
${ORD.map(ordRow).join("\n")}
              </tbody></table>
            </div>${ins}
          </div>
        </section>
      </div>`;
// Open in a tab: the customers tab, filtered to the row. One row, the whole table's columns
const custTab = `
      <div class="work-body fk-work" data-work="customers" hidden>
        <div class="request-line">
          <div class="url-field"><span class="where-k">where</span><input class="where-in" aria-label="Where clause for customers" value="id = 3397" spellcheck="false" autocomplete="off"></div>${refreshBtn("t-refresh-2", "Read this page again")}${runGroup.replace('id="run"', 'id="run-2"')}
        </div>
        <div class="req-title"><span class="name name--static">customers</span><span class="path">shop_prod / shop / public</span></div>
        <section class="response" aria-label="customers">
          <nav class="subtabs" aria-label="Table">
            <button type="button" class="subtab" aria-pressed="true">Rows<span class="n">1</span></button>
            <button type="button" class="subtab" aria-pressed="false">Columns<span class="n">${CUST_COLS.length}</span></button>
            <button type="button" class="subtab" aria-pressed="false">Indexes<span class="n">2</span></button>
            <span class="push meta"><span class="dim">4&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${tPager(20)}${resActions("c")}</div>
          </nav>
          <div class="state">
            <div class="grid-wrap" tabindex="0" aria-label="Rows of customers">
              <table class="grid"><thead><tr>${CUST_COLS.map(([n, t, k]) => th(n, t, { num: /^(int|numeric)/.test(t) ? 1 : 0, key: k === "pk" ? "Primary key" : k === "fk" ? "References customers.id" : "" })).join("")}</tr></thead><tbody>
<tr>${CUST_COLS.map(([, t, k], i) => { const v = CUST[3397][i]; return k === "fk" ? FK(v) : t === "bool" ? c.bool(v) : t === "jsonb" ? c.json(v) : t === "timestamptz" ? c.ts(v) : t.startsWith("numeric") ? c.num(v, true) : t.startsWith("int") ? c.id(v) : c.text(v); }).join("")}</tr>
              </tbody></table>
            </div>${inspector("id", "int8", 1, "3397")}
          </div>
        </section>
      </div>`;

const STATES = [
  ["rows", "Rows: the arrow on the picked FK cell"], ["loading", "Peek: reading the row"], ["peek", "Peek: customers 3397"],
  ["chain", "Followed referred_by: customers 3390"], ["edited", "Edited, not saved: peek of 3412"], ["orphan", "Points at nothing: 9999"],
  ["error", "Couldn't read customers"], ["null", "Null: nothing to follow"], ["menu", "Cell menu: Open customers 3397"],
  ["tab", "Open in a tab: customers where id = 3397"],
];

export const fkPages = ({ historySide, savedSide }) => ({
  "fk.html": page({
    title: "ypacapy preview, follow a foreign key",
    desc: esc("Design preview of following a foreign key from ypacapy's table grid: an arrow in an FK cell opens a peek of the row it points at, read with one select ... limit 1."),
    barHtml: bar("fk", STATES),
    body: app({ current: "shop_prod", side: schemaSide("orders") + historySide + savedSide, work: tabsbar("orders", ["orders", "customers"], { tabs: TAB_LIST }) + ordersBody + custTab, overlay: peek }),
    script: js("page-fk.js"),
  }),
});
