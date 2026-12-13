// Build-time: the query variables proposal (T33), vars.html. A saved query with :name and ${name} in its SQL; Run
// opens a small form under the Run button that asks for their values, then runs the SQL with them filled in. Its
// browser script is page-vars.js, which reads how each value goes in as you type.
import { ic, esc, bar, page, js, app, tabsbar, schemaSide, sel, foldBtn, es, th, c, TABS, CONNS, aGuard, K, TB, S, MF, MN, MC, IND } from "./kit.mjs";

// What it proposes. A SQL editor's statement can carry variables in two forms:
//   :name     a value. What you type goes in as a literal: a plain number as is, null as NULL, anything else quoted
//             ('it''s', the engine's own escaping). A small switch on the field puts it in as typed instead, for an
//             expression (now() - interval '7 days') or a number kept as text.
//   ${name}   a piece of SQL. What you type goes in as typed, always (a column to sort by, a schema name). It may be
//             left empty.
// Run (⌘↵), Run all (⇧⌘↵) and Explain (⇧⌘E) ask first when the statements they run have any. The form lists each
// name once, in the order the SQL uses them, and ↵ runs. The values are filled in before the SQL leaves the editor, so
// the write guard, history and Messages all see the SQL as it ran, values in. Not variables: anything inside a string,
// a quoted name or a comment, a cast (::date), := and a Postgres $$ body. Mongo, Redis, Elasticsearch, Qdrant and
// DynamoDB tabs don't read them. The last values stay with the tab, and with the saved query when it is one.

const V = (t) => `<span class="q-v">${t}</span>`;
const L = (s, cur) => `<span class="l${cur ? " cur" : ""}">${s}</span>`;
const SQL = {
  orders: [MC("-- Orders for a customer, newest first"), `${K("select")} o.id, o.status, o.total, o.created_at`, `${K("from")} ${TB("orders")} o`, `${K("where")} o.customer_id = ${V(":customer_id")}::${K("int8")}`, `${IND(2)}${K("and")} o.status = ${V(":status")}`, `${IND(2)}${K("and")} o.created_at::${K("date")} &gt;= ${V(":since")}::${K("date")}`, `${K("order by")} ${V("${order_by}")}`, `${K("limit")} ${MN("100")};`],
  del: [MC("-- Remove a test order"), `${K("delete from")} ${TB("orders")}`, `${K("where")} id = ${V(":order_id")};`],
  many: [MC("-- Sales report: every filter is a variable"), `${K("select")} ${V("${group_by}")}, ${MF("count")}(*) ${K("as")} orders, ${MF("sum")}(oi.qty * oi.price) ${K("as")} revenue`, `${K("from")} ${TB("orders")} o`, `${K("join")} ${TB("order_items")} oi ${K("on")} oi.order_id = o.id`, `${K("join")} ${TB("products")} p ${K("on")} p.id = oi.product_id`, `${K("join")} ${TB("customers")} c ${K("on")} c.id = o.customer_id`, `${K("join")} ${TB("stores")} s ${K("on")} s.id = o.store_id`,
    `${K("where")} s.region = ${V(":region")}`, ...[["s.country", "country"], ["s.city", "city"], ["o.store_id", "store_id"], ["o.channel", "channel"], ["p.category", "category"], ["p.brand", "brand"]].map(([c, v]) => `${IND(2)}${K("and")} ${c} = ${V(`:${v}`)}`),
    `${IND(2)}${K("and")} oi.price ${K("between")} ${V(":min_price")} ${K("and")} ${V(":max_price")}`, `${IND(2)}${K("and")} oi.qty ${K("between")} ${V(":min_qty")} ${K("and")} ${V(":max_qty")}`, `${IND(2)}${K("and")} o.created_at &gt;= ${V(":from")} ${K("and")} o.created_at &lt; ${V(":to")}`,
    ...[["o.currency", "currency"], ["c.tier", "customer_tier"], ["o.payment_method", "payment_method"], ["o.coupon_code", "coupon"], ["o.warehouse_id", "warehouse"], ["o.courier", "courier"], ["o.status", "status"]].map(([c, v]) => `${IND(2)}${K("and")} ${c} = ${V(`:${v}`)}`),
    `${K("group by")} ${V("${group_by}")}`, `${K("order by")} ${V("${order_by}")};`],
  plain: [`${K("select")} id, status, note`, `${K("from")} ${TB("orders")}`, `${K("where")} created_at::${K("date")} = ${MF("current_date")}  ${MC("-- :today is a comment")}`, `${IND(2)}${K("and")} note ${K("like")} ${S("%:refund%")}`, `${IND(2)}${K("and")} ${MF("to_char")}(created_at, ${S("HH24:MI")}) &gt; ${S("12:30")};`],
};
const editors = Object.entries(SQL).map(([k, lines], i) => `<pre class="code" id="qv-code-${k}" tabindex="0" aria-label="SQL editor"${i ? " hidden" : ""}>${lines.map((s, j) => L(s, j === lines.length - 1)).join("")}</pre>`).join("\n");

// the variables of each statement, in the order its SQL uses them; raw: a ${name}
const VARS = {
  // a cast after a variable (:since::date) stays in the SQL; its field names it in the "Goes in as" line
  // :status sits against o.status, an order_status enum: its field picks from the labels (still free to type)
  orders: [["customer_id", false, "int8"], ["status", false, null, "order_status"], ["since", false, "date"], ["order_by", true]],
  del: [["order_id"]],
  // a name used twice (group_by) is asked once
  many: [["group_by", true], ...["region", "country", "city", "store_id", "channel", "category", "brand", "min_price", "max_price", "min_qty", "max_qty", "from", "to", "currency", "customer_tier", "payment_method", "coupon", "warehouse", "courier", "status"].map((n) => [n]), ["order_by", true]],
};
const field = ([n, raw, cast, en]) => `
                <div class="qv-row" data-v="${n}"${raw ? " data-raw" : ""}${cast ? ` data-cast="${cast}"` : ""}${en ? ` data-enum="${en}"` : ""}>
                  <label class="qv-name" for="qv-${n}">${raw ? `\${${n}}` : `:${n}`}</label>
                  <span class="auth-input ask-input qv-input">${ic(raw ? "code-xml" : "braces", "qv-kind")}<input class="field" id="qv-${n}" autocomplete="off" spellcheck="false" aria-describedby="qv-goes-${n}"${en ? ` role="combobox" aria-expanded="false" aria-controls="qv-enum-list" aria-autocomplete="list"` : ""}>${raw ? "" : `<button type="button" class="icon-btn qv-raw" aria-pressed="false" aria-label="Put :${n} in as typed" title="As typed: no quotes. For an expression or a number kept as text">${ic("code-xml")}</button>`}</span>
                  <p class="qv-goes" id="qv-goes-${n}" aria-live="polite"></p>
                </div>`;
// the app's ask (Ask.tsx's shape: badge, title and why, wells, Cancel and the action in halves), as a popover under Run
const pop = `
            <div class="dialog auth ask qv-pop" id="qv-pop" role="dialog" aria-labelledby="qv-title" hidden>
              <div class="auth-head"><span class="auth-badge">${ic("braces")}</span><div class="auth-head-text"><h2 id="qv-title">Values for this run</h2><p id="qv-sub"></p></div></div>
              <form id="qv-form" novalidate>
                <div class="qv-rows" id="qv-rows">${Object.entries(VARS).map(([k, vs]) => `<div class="qv-set" data-for="${k}"${k === "orders" ? "" : " hidden"}>${vs.map(field).join("")}</div>`).join("")}</div>
                <p class="auth-note qv-note" id="qv-note">${ic("info")}<span></span></p>
                <footer class="auth-actions"><button type="button" class="btn auth-btn" id="qv-cancel">Cancel</button><button type="submit" class="btn auth-btn auth-btn--primary">${ic("play")}Run<span class="run-kbd" aria-hidden="true">↵</span></button></footer>
              </form>
            </div>`;
const runBtn = `<div class="qv-anchor">
            <button type="button" class="btn btn--primary btn--run" id="run" title="Run  ⌘↵" aria-haspopup="dialog" aria-expanded="false">${ic("play", "run-ico")}${ic("loader-circle", "run-spin")}<span class="btn-label">Run</span><span class="run-kbd" aria-hidden="true">⌘↵</span></button>${pop}
          </div>`;

const STATES = [
  ["editor", "Variables coloured in the SQL"], ["ask", "Run asks: first time, empty"], ["ask-filled", "Typed: how each value goes in"],
  ["ask-missing", "A value left empty"], ["as-typed", ":since as typed: an expression"],
  ["ran", "Ran: the rows"], ["ran-messages", "Messages: the SQL as it ran"], ["again", "Run again: last values filled in"],
  ["guard", "DELETE: the guard reads the filled SQL"], ["plain", "No variables: casts, strings, comments"],
  ["enum", ":status is an enum: its values to pick"], ["enum-typed", "Enum: typing narrows the list"], ["enum-off", "Enum: a value it doesn't have"],
  ["many", "22 variables: compact rows, the list scrolls"], ["many-next", "22 variables: ↵ jumps to the next empty one"], ["many-missing", "22 variables: Run with 3 left empty"],
];

// customer 4821's refunds since 1 November, newest first
const ROWS = [[90311, "refunded", 184.5, "2026-12-09 16:42:10.118+07"], [90127, "refunded", 42.0, "2026-11-28 09:05:51.402+07"], [89874, "refunded", 318.75, "2026-11-14 20:31:07.996+07"]];
const PLAIN = [[90402, "paid", "split :refund later"], [90398, "paid", null]];

const work = `${tabsbar("v1", ["v1", "v2", "v3", "v4"], { tabs: [TABS[0], ["v1", "square-code", "Orders for a customer", ""], ["v2", "square-code", "Query 2", ""], ["v3", "square-code", "Query 3", ""], ["v4", "square-code", "Sales report", ""]] })}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-postgres">PG</span><strong>shop_prod</strong><span class="sep">/</span>${sel("Database", ["shop", "shop_staging"])}<span class="sep">/</span>${sel("Schema", ["public", "audit"])}</div></div>
            ${runBtn}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Orders for a customer</button><span class="path" id="q-path">Saved queries / Support</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button><button type="button" class="btn btn--quiet qv-count" id="qv-count" title="Fill in the values. Run asks for them too">${ic("braces")}<span></span></button></div>
${editors}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n" hidden></span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"></span>${foldBtn("results")}
          </nav>
          <div class="state" data-when="idle">${es({ icon: "play", title: "Run a query to see its rows here", line: "This one has variables, so Run asks for their values first." })}</div>
          <div class="state" data-when="orders" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Orders for a customer">
              <table class="grid"><thead><tr>${th("id", "int8", { num: 1 })}${th("status", "text")}${th("total", "numeric(12,2)", { num: 1 })}${th("created_at", "timestamptz")}</tr></thead><tbody>
${ROWS.map(([id, st, t, ts]) => `<tr>${c.id(id)}${c.text(st)}${c.num(t, true)}${c.ts(ts)}</tr>`).join("\n")}
              </tbody></table>
            </div>
          </div>
          <div class="state" data-when="plain" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 3">
              <table class="grid"><thead><tr>${th("id", "int8", { num: 1 })}${th("status", "text")}${th("note", "text")}</tr></thead><tbody>
${PLAIN.map(([id, st, n]) => `<tr>${c.id(id)}${c.text(st)}${c.text(n)}</tr>`).join("\n")}
              </tbody></table>
            </div>
          </div>
          <div class="state" data-when="messages" hidden><pre class="code messages qv-msg" id="qv-msg" aria-label="Messages"></pre></div>
        </section>
      </div>`;

// the guard reads the SQL with the value in: it asks about this DELETE, id 90211, not about :order_id
// the enum's labels under a field, as the grid's enum cell lists them (the .ac-menu.enum-menu); fixed, placed by the script
const enumMenu = `
<div class="menu ac-menu enum-menu qv-enum" id="qv-enum" hidden>
  <div class="ac-head"><b>order_status</b><span class="muted ac-count" id="qv-enum-count"></span></div>
  <div class="ac-list" role="listbox" aria-label="Values of order_status" id="qv-enum-list"></div>
  <p class="enum-none muted" id="qv-enum-none" hidden>No value of order_status has that. It still goes in as typed</p>
</div>`;
const guard = aGuard({ icon: "shield", sub: "Low asks before a DELETE.", kinds: ["DELETE"], cmd: "-- Remove a test order\ndelete from orders\nwhere id = 90211;", label: "Run" })
  .replace('<div class="backdrop">', '<div class="backdrop" id="qv-guard" hidden>');

export const varsPages = ({ historySide, savedSide }) => ({
  "vars.html": page({
    title: "ypacapy preview, query variables",
    desc: esc("Design preview of ypacapy's query variables: :name and ${name} in a SQL tab. Run asks for their values in a small form under the Run button, then runs the SQL with them filled in."),
    barHtml: bar("vars", STATES),
    body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work, overlay: guard + enumMenu }),
    script: js("page-vars.js"),
  }),
});
