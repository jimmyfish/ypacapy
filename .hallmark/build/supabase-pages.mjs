// Build-time: Supabase's preview page (supabase.html), assembled with kit.mjs; build.mjs writes it. Its browser script is page-supabase.js.
import { ic, tr, esHist, c, th, ROWHEAD, STATE, inspector, CONNS, group, item, schemaRow, schemaSide, hrow, savedSide, tabsbar, foldBtn, resActions, runGroup, app, sel, bar, page, js, engIco, K, TB, S, MF, MC } from "./kit.mjs";

export const pages = {};

// ---------- Supabase (proposed) ----------
// Supabase is PostgreSQL, so the same query tab, grid, limit, guard, history and ERD as PostgreSQL. What is Supabase's
// own: the connection names its pooler (Session :5432, Transaction :6543, or the direct host), and the schemas Supabase
// makes and manages (auth, storage, realtime, …) sit folded in one Supabase group under the project's own, so public
// stays on top. On the transaction pooler ypacapy sends no prepared statements, and a SET lasts only for the run it's in.
const SBCONN = "shop_supabase";
const SBCONNS = [CONNS[0], [SBCONN, "server", 2, "supabase"]];
const SBVER = "PostgreSQL 17.6 on Supabase";
const SBTABS = [["q1", "square-code", "Query 1", "./supabase.html"], ["q2", "square-code", "Query 2", "./supabase.html?show=auth-users"], ["q3", "square-code", "Query 3", "./supabase.html?show=tx-set"]];
const sbtabs = (active, local) => tabsbar(active, local, { tabs: SBTABS, pinned: [], conn: SBCONN });
const sbCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${SBTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const SBQ = {
  q1: [MC("-- Orders from the last day, with who placed them"), `${K("select")} o.id, p.username, o.status, o.total, o.created_at`, `${K("from")} ${TB("orders")} o ${K("join")} ${TB("profiles")} p ${K("on")} p.id = o.user_id`, `${K("where")} o.created_at &gt; ${MF("now")}() - ${K("interval")} ${S("1 day")}`, `${K("order by")} o.created_at ${K("desc")};`],
  q2: [MC("-- Who signed in lately"), `${K("select")} id, email, last_sign_in_at, email_confirmed_at`, `${K("from")} ${TB("auth.users")}`, `${K("order by")} last_sign_in_at ${K("desc nulls last")};`],
  q3: [MC("-- search_path was set to storage in the run before this one"), `${K("select")} name, bucket_id, created_at ${K("from")} ${TB("objects")};`],
};
const SBSTAT = ["paid", "shipped", "packed", "paid", "delivered", "refunded", "paid", "shipped"];
const SBUSER = ["rina_h", "bayu.s", "dewi", "capyfan", "arief", "sari.p", "tommy_k", "nadia"];
const sbUuid = (i) => { const h = (n) => ((n * 2246822519) >>> 0).toString(16).padStart(8, "0"); return `${h(i + 3)}-${h(i + 5).slice(0, 4)}-4${h(i + 9).slice(0, 3)}-${["8", "9", "a", "b"][i % 4]}${h(i + 13).slice(0, 3)}-${h(i + 21)}${h(i + 29).slice(0, 4)}`; };
const sbTs = (i, day = "08") => `2026-12-${day} ${String(14 - Math.floor(i / 3)).padStart(2, "0")}:${String((53 - i * 7 + 600) % 60).padStart(2, "0")}:${String((i * 19) % 60).padStart(2, "0")}.${String(100000 + i * 41257).slice(0, 6)}+00:00`;
const SBORD = Array.from({ length: 20 }, (_, i) => [4410 + 20 - i, SBUSER[i % 8], SBSTAT[i % 8], [129000, 349000, 89900, 1249000, 45000, 219500, 680000, 99000][i % 8] * (1 + (i % 3)), sbTs(i)]);
const SBORD_COLS = [["id", "int8"], ["username", "text"], ["status", "text"], ["total", "numeric"], ["created_at", "timestamptz"]];
const SBUSERS = Array.from({ length: 8 }, (_, i) => [sbUuid(i), `${SBUSER[i].replace(/[._]/g, "")}@capy.id`, i === 6 ? null : sbTs(i * 2, i < 4 ? "08" : "07"), i === 5 ? null : sbTs(i * 2 + 1, "01")]);
const SBUSER_COLS = [["id", "uuid"], ["email", "varchar"], ["last_sign_in_at", "timestamptz"], ["email_confirmed_at", "timestamptz"]];
const sbHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: /^(int|numeric)/.test(t) })).join("")}</tr></thead>`;
const sbGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid">${sbHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const sbWork = `${sbtabs("q1", ["q1", "q2", "q3"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-supabase">SB</span><strong>${SBCONN}</strong><span class="ctx-chip" id="sb-pool" title="aws-0-ap-southeast-1.pooler.supabase.com:5432">Session pooler</span><span class="sep">/</span>${sel("Database", ["postgres"])}<span class="sep">/</span>${sel("Schema", ["public", "auth", "storage"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Last day's orders</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(SBQ).map(([q, l]) => sbCode(q, l, q !== "q1")).join("\n")}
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
${STATE("full", sbGrid("Results of Query 1", SBORD_COLS, SBORD.map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), c.ts(r[4])], i === 2)).join("\n"), inspector("username", "text", 3, SBORD[2][1])), ' data-for="q1"')}
${STATE("full", sbGrid("Results of Query 2", SBUSER_COLS, SBUSERS.map((r, i) => tr(i + 1, [`<td class="mono">${r[0]}</td>`, c.text(r[1]), c.ts(r[2]), c.ts(r[3])])).join("\n")), ' data-for="q2"')}
${STATE("objects", sbGrid("Results of Query 3", [["name", "text"], ["bucket_id", "text"], ["created_at", "timestamptz"]], [["avatars/rina_h.png", "avatars"], ["avatars/bayu.s.jpg", "avatars"], ["products/CAPY-PLUSH-L.webp", "public-media"], ["products/CAPY-MUG.webp", "public-media"], ["invoices/2026-12/4429.pdf", "invoices"]].map((r, i) => tr(i + 1, [c.text(r[0]), c.text(r[1]), c.ts(sbTs(i * 3, "07"))])).join("\n")), ' data-for="q3"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${SBCONN}</strong><span>Through the Session pooler, started 1.2&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="txset" hidden><div class="error-box">
            <strong>There's no table objects in public</strong>
            <span class="hint-line">The set search_path from the run before didn't carry over. On the Transaction pooler each run can get another server connection, so a SET lasts only for the run it's in. Name the schema (storage.objects), or put the SET in this run.</span>
<pre class="db-says"><span class="bad">ERROR: relation "objects" does not exist</span>
LINE 2: select name, bucket_id, created_at from objects;
                                                ^
SQLSTATE: 42P01</pre>
            <div class="actions"><button type="button" class="btn" id="sb-qualify">Use storage.objects</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="sb-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// The tree: the project's own schemas first (public, then any you made), then one folded Supabase group with the
// schemas Supabase makes. Only the ones the project has are listed; a schema you make yourself is never put in the group.
const SB_INTERNAL = [
  ["auth", ["audit_log_entries", "flow_state", "identities", "instances", "mfa_amr_claims", "mfa_challenges", "mfa_factors", "one_time_tokens", "refresh_tokens", "saml_providers", "sessions", "users"]],
  ["extensions", []], ["graphql", []], ["graphql_public", []], ["pgbouncer", []],
  ["realtime", ["messages", "schema_migrations", "subscription"]],
  ["storage", ["buckets", "migrations", "objects", "s3_multipart_uploads", "s3_multipart_uploads_parts"]],
  ["vault", ["secrets"]],
];
const sbSchema = ([s, tables]) => [
  group(`supabase/${s}`, s, tables.length, 16, false, false).replace('<div class="row"', '<div class="row" data-row-menu="schema-menu" hidden'),
  ...(tables.length ? [group(`supabase/${s}/tables`, "Tables", tables.length, 32, true).replace('<div class="row"', '<div class="row" hidden'),
    ...tables.map((t) => item(`supabase/${s}/tables/${t}`, "table-2", t, "", false, "").replace('--indent:40px"', '--indent:56px" hidden'))] : []),
].join("\n");
const SB_TREE = `
${schemaRow("public", "public", 7, 0, true, false)}
${group("public/tables", "Tables", 6, 16, true)}
${[["orders", "4.4k"], ["order_items", "12k"], ["profiles", "1.9k"], ["products", "310"], ["carts", "820"], ["promo_codes", ""]].map(([n, e]) => item(`public/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("public/functions", "Functions", 1, 16, false)}
${["handle_new_user"].map((n) => item(`public/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("supabase", "Supabase", SB_INTERNAL.length, 0, false, false).replace(`${ic("chevron-right", "caret")}`, `${ic("chevron-right", "caret")}${engIco("supabase", 14)}`).replace('<div class="row collection"', '<div class="row collection tree-owngroup" title="Schemas Supabase makes and manages: auth, storage, realtime and the rest"')}
${SB_INTERNAL.map(sbSchema).join("\n")}
`;
const sbSide = schemaSide("", { tree: SB_TREE });
const sbhrow = (sql, time, status, cls) => hrow(sql, time, status, cls).replace("shop_prod / shop", `${SBCONN} / postgres`);
const sbHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${SBCONN} history" aria-label="Search ${SBCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${sbhrow("select o.id, p.username, o.status, o.total, o.created_at from orders o join profiles p on p.id = o.user_id where o.created_at > now() - interval '1 day' order by o.created_at desc", "14:12", "20", "rows")}
${sbhrow("select id, email, last_sign_in_at, email_confirmed_at from auth.users order by last_sign_in_at desc nulls last", "14:05", "8", "rows")}
${sbhrow("select name, bucket_id, created_at from objects", "13:58", "error", "fail")}
${sbhrow("set search_path to storage", "13:57", "SET", "rows")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(SBCONN)}
      </div>
    </aside>`;
pages["supabase.html"] = page({
  title: "ypacapy preview, Supabase",
  desc: "Design preview of a Supabase connection in ypacapy: PostgreSQL's query tab through the Session or Transaction pooler, and Supabase's own schemas (auth, storage, realtime and the rest) folded in one group under public.",
  barHtml: bar("supabase", [["results", "Results, Session pooler"], ["messages", "Messages"], ["internal", "Supabase schemas, open"], ["filter", "Filter finds auth.users"], ["auth-users", "auth.users"], ["tx-set", "Transaction pooler: SET didn't carry"], ["tx-fixed", "Transaction pooler: storage.objects"], ["tx-messages", "Transaction pooler: Messages"], ["running", "Running"], ["history", "History"]]),
  body: app({ current: SBCONN, conns: SBCONNS, side: sbSide + sbHistory + savedSide, work: sbWork }),
  script: js("page-supabase.js"),
});
