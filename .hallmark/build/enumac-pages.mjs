// Build-time: enum values in the SQL editor's autocomplete (proposal, T35), enumac.html. After `o.status =` the list
// offers order_status's labels and inserts them quoted; a quoted value the enum doesn't have gets the red underline and
// a "Did you mean" fix. Its browser script is page-enumac.js, which places the list and the tip at the caret.
import { ic, esc, bar, page, js, app, tabsbar, schemaSide, sel, foldBtn, es, TABS, CONNS, K, TB, S, MN, MC, IND } from "./kit.mjs";

// What it proposes. complete.ts already knows the tables a statement names and their aliases; a "values" mode joins
// its columns and tables modes. It opens after `col =`, `<>`, `!=` or `in (` (and inside the quote just after them)
// when that column's type is an enum, lists the labels in declared order (prefix matches first while typing), and
// inserts the label quoted. In `in (…)`, the labels already listed drop out. Labels: Postgres from pg_enum, one
// catalog lookup per type, kept with the connection's catalog (Refresh and ⌘P read it again); MySQL and MariaDB from
// the column type itself, enum('draft','published'), no lookup. No row is read. A quoted value next to an enum
// column that isn't one of its labels gets the red underline as you type, with the reason and the closest label.

const C = (t) => `<span class="ea-caret" aria-hidden="true"></span>${t ?? ""}`;
const E = (t) => `<span class="q-err ea-bad" id="ea-bad">${t}</span>`;
const L = (s, cur) => `<span class="l${cur ? " cur" : ""}">${s}</span>`;
const head = [MC("-- Orders stuck in one state"), `${K("select")} o.id, o.status, o.total, o.created_at`, `${K("from")} ${TB("orders")} o`];
const tail = [`${K("order by")} o.created_at ${K("desc")}`, `${K("limit")} ${MN("100")};`];
const where = {
  eq: `${K("where")} o.status = ${C()}`,
  typing: `${K("where")} o.status = <span class="q-s">'re</span>${C()}`,
  picked: `${K("where")} o.status = ${S("refunded")}${C()}`,
  in: `${K("where")} o.status ${K("in")} (${S("paid")}, ${C()})`,
  wrong: `${K("where")} o.status = ${E("<span class=\"q-s\">'refundd'</span>")}${C()}`,
};
const SQL = Object.fromEntries(Object.entries(where).map(([k, w]) => [k, [...head, w, ...tail]]));
SQL.ran = SQL.wrong.map((l) => l.replace(C(), ""));
const CUR = 3;
const editors = Object.entries(SQL).map(([k, lines], i) => `<pre class="code" id="ea-code-${k}" tabindex="0" aria-label="SQL editor"${i ? " hidden" : ""}>${lines.map((s, j) => L(s, j === CUR)).join("")}</pre>`).join("\n");

const STATES = [
  ["eq", "After o.status =: its values"], ["typing", "Typing 're: narrowed"], ["picked", "Picked: inserted quoted"],
  ["in", "in (…): the ones listed drop out"], ["wrong", "Not one of them: red, with a fix"], ["ran", "Run anyway: what Postgres says"],
];

const work = `${tabsbar("e1", ["e1"], { tabs: [TABS[0], ["e1", "square-code", "Query 1", ""]] })}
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
          <div class="state" data-when="idle">${es({ icon: "play", title: "Run a query to see its rows here" })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>refundd isn't a value of order_status</strong>
            <span class="hint-line">The editor marked it before the run. Postgres checks it too, so nothing ran.</span>
<pre class="db-says"><span class="bad">ERROR:  invalid input value for enum order_status: "refundd"</span>
LINE 4: where o.status = 'refundd'
                         ^</pre>
          </div></div>
        </section>
      </div>`;

// the list at the caret: the editor's own autocomplete (.ac-menu), in its values mode
const menu = `<div class="menu ac-menu ea-menu" id="ea-menu" role="listbox" aria-label="Values of order_status" hidden></div>`;
// the underline's tip: why, and the closest label as a one-click fix. The clover: Capy found one for you. No AI: the
// label with the fewest edits from what was typed (2 at most, and only when one label is closest); none, no button
const tip = `<div class="ea-tip" id="ea-tip" role="tooltip" hidden>
  <p class="ea-tip-why">${ic("circle-alert")}<span>${esc("'refundd'")} isn't a value of <code>order_status</code>. Postgres will refuse it.</span></p>
  <button type="button" class="btn btn--quiet ea-fix" id="ea-fix">${ic("clover")}Use <code>'refunded'</code></button>
</div>`;

export const enumacPages = ({ historySide, savedSide }) => ({
  "enumac.html": page({
    title: "ypacapy preview, enum autocomplete",
    desc: esc("Design preview of ypacapy's enum values in the SQL editor's autocomplete: after o.status = the list offers order_status's labels and inserts them quoted; a value the enum doesn't have is underlined with a fix."),
    barHtml: bar("enumac", STATES),
    body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work, overlay: menu + tip }),
    script: js("page-enumac.js"),
  }),
});
