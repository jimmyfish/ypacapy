// Build-time: the schema compare proposal (T34), compare.html. One schema against the same schema on another connection
// of the same engine (staging and prod, say): what's only on one side, what changed, and the statements that make the
// "To" side match the "From" side. Its browser script is page-compare.js. Builds on T28: both sides are read with the
// catalog reads Show DDL already makes, compared as structure (not as text), and the script is written for the engine.
import { ic, esc, bar, page, js, app, tabsbar, schemaSide, TABS, es, ob, engIco } from "./kit.mjs";
import { hlSql, listing } from "./ddl-data.mjs";

// What it proposes.
//   Open        The schema menu's "Compare with…" (and the palette's "Compare schemas"). It opens a Compare tab on the
//               connection it was started from. That side is To: the one the script changes. You pick From.
//   The sides   From and To are each a connection, a database and a schema. The dropdowns list only saved connections
//               of the To side's engine (Postgres and Supabase count as one: same catalog, same DDL). Every engine with
//               Show DDL (T28) gets Compare. A connection that isn't open
//               is opened for the read and closed after: no tab of its own, no heartbeat. ⇄ swaps them.
//   The read    Catalog only, the reads Show DDL makes, on Compare and on Refresh, never on its own. Nothing counts
//               rows; "~1.4k rows" is the table's estimate.
//   Compared    Tables (columns: type, null, default; primary key, uniques, checks, foreign keys, indexes), enum
//               types, views (definition), functions (definition), and comments on tables and columns. Grants and
//               owners are left out, as in Show DDL. A renamed column reads as one dropped and one added: names are all it goes by.
//   The list    Only in From (create), Changed, Only in To (drop), and Same folded at the bottom. Each has a tick
//               for the script; a changed object's tick is mixed when only some of its changes are in.
//   Detail      The picked object, both sides next to each other, one tick per change. An index on a new column
//               needs that column: ticking it ticks the column, unticking the column unticks it.
//   Drops       Anything that takes data with it (drop table, drop column) starts unticked and is marked with the
//               shredder. Ticked, it goes to the end of the script under its own comment.
//   The script  Live, for the ticked changes, in the order it runs. Postgres wraps it in begin/commit, except a new
//               enum value, which has to run on its own first. MySQL commits each statement as it goes; the script
//               says so. A change that can fail on the data (set not null) says why, and ypacapy doesn't count rows
//               to check.
//   Nothing runs  The tab only writes the script: Copy, Save as .sql…, Open in a console (a new query tab on the To
//               connection; nothing runs until you hit Run there). No Run button here.

const D = (n) => ob(n);
const PG = { from: ["shop_staging", "shop", "public"], to: ["shop_prod", "shop", "public"], ico: "postgres" };
const MY = { from: ["legacy_cms_staging", "cms", "cms"], to: ["legacy_cms", "cms", "cms"], ico: "mysql" };

// ---------- the changes: one per tick. parts: [section, lines]; sections run in the order of SECS ----------
const view = (vals) => ["create or replace view public.daily_revenue as", "select date_trunc('day', o.created_at) as day,", "       o.currency,", "       count(*) as orders,", "       sum(o.total) as revenue", "  from public.orders o", ` where o.status in (${vals})`, " group by 1, 2;"];
const CH = {
  pg: [
    { id: "t-gift", obj: "gift_cards", what: "Create gift_cards", parts: [["table", ["create table public.gift_cards (", "    id          bigserial primary key,", "    code        text not null,", "    customer_id bigint not null,", "    balance     numeric(12,2) not null default 0,", "    created_at  timestamptz not null default now(),", "    constraint gift_cards_code_key unique (code)", ");"]], ["fk", ["alter table public.gift_cards add constraint gift_cards_customer_id_fkey", "    foreign key (customer_id) references public.customers (id) on delete restrict;"]]] },
    { id: "o-coupon", obj: "orders", what: "Add column coupon_code", parts: [["col", ["alter table public.orders add column coupon_code text;"]]] },
    { id: "o-total", obj: "orders", what: "Change total to numeric(14,2)", parts: [["col", ["alter table public.orders alter column total type numeric(14,2);"]]] },
    { id: "o-idx", obj: "orders", what: "Create index orders_coupon_code_idx", needs: "o-coupon", parts: [["idx", ["create index orders_coupon_code_idx on public.orders using btree (coupon_code);"]]] },
    { id: "o-cmt", obj: "orders", what: "Change the table's comment", parts: [["cmt", ["comment on table public.orders is 'One row per checkout. Totals are in the order''s own currency, after any coupon.';"]]] },
    { id: "o-meta", obj: "orders", what: "Drop column meta", drop: 1, parts: [["drop", ["alter table public.orders drop column meta;"]]] },
    { id: "c-optin", obj: "customers", what: "Add column marketing_opt_in", parts: [["col", ["alter table public.customers add column marketing_opt_in boolean not null default false;"]]] },
    { id: "c-phone", obj: "customers", what: "Set phone not null", warn: "Fails if a customer on shop_prod has no phone. ypacapy doesn't count them for you.", parts: [["col", ["alter table public.customers alter column phone set not null;"]]] },
    { id: "e-disp", obj: "order_status", what: "Add value 'disputed'", parts: [["type", ["alter type public.order_status add value 'disputed' after 'refunded';"]]] },
    { id: "v-daily", obj: "daily_revenue", what: "Replace daily_revenue", needs: "e-disp", parts: [["view", view("'paid', 'shipped', 'disputed'")]] },
    { id: "x-tmp", obj: "tmp_import_2026", what: "Drop table tmp_import_2026", drop: 1, parts: [["drop", ["drop table public.tmp_import_2026;"]]] },
  ],
  my: [
    { id: "t-gift", obj: "gift_cards", what: "Create gift_cards", parts: [["table", ["CREATE TABLE `gift_cards` (", "  `id` bigint NOT NULL AUTO_INCREMENT,", "  `code` varchar(32) NOT NULL,", "  `customer_id` bigint NOT NULL,", "  `balance` decimal(12,2) NOT NULL DEFAULT 0,", "  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,", "  PRIMARY KEY (`id`),", "  UNIQUE KEY `gift_cards_code_key` (`code`)", ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;"]], ["fk", ["ALTER TABLE `gift_cards` ADD CONSTRAINT `gift_cards_customer_id_fkey`", "  FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`);"]]] },
    { id: "o-coupon", obj: "orders", what: "Add column coupon_code", parts: [["col", ["ALTER TABLE `orders` ADD COLUMN `coupon_code` varchar(32) DEFAULT NULL AFTER `currency`;"]]] },
    { id: "o-total", obj: "orders", what: "Change total to decimal(14,2)", parts: [["col", ["ALTER TABLE `orders` MODIFY COLUMN `total` decimal(14,2) NOT NULL;"]]] },
    { id: "o-idx", obj: "orders", what: "Add key orders_coupon_code_idx", needs: "o-coupon", parts: [["idx", ["ALTER TABLE `orders` ADD KEY `orders_coupon_code_idx` (`coupon_code`);"]]] },
    { id: "o-cmt", obj: "orders", what: "Change the table's comment", parts: [["cmt", ["ALTER TABLE `orders` COMMENT = 'One row per checkout. Totals are in the order''s own currency, after any coupon.';"]]] },
    { id: "o-meta", obj: "orders", what: "Drop column meta", drop: 1, parts: [["drop", ["ALTER TABLE `orders` DROP COLUMN `meta`;"]]] },
    { id: "c-optin", obj: "customers", what: "Add column marketing_opt_in", parts: [["col", ["ALTER TABLE `customers` ADD COLUMN `marketing_opt_in` tinyint(1) NOT NULL DEFAULT 0 AFTER `country`;"]]] },
    { id: "c-phone", obj: "customers", what: "Make phone NOT NULL", warn: "In strict mode this fails on a customer with no phone. Outside it, MySQL quietly turns those into ''.", parts: [["col", ["ALTER TABLE `customers` MODIFY COLUMN `phone` varchar(32) NOT NULL;"]]] },
    { id: "x-tmp", obj: "tmp_import_2026", what: "Drop table tmp_import_2026", drop: 1, parts: [["drop", ["DROP TABLE `tmp_import_2026`;"]]] },
  ],
};

// ---------- the objects, as the list and the detail draw them ----------
// cols: [name, on From, on To, change id]; "" is "not there"
const OBJS = {
  pg: [
    { name: "gift_cards", kind: "table", side: "from", sum: "5 columns, 1 foreign key", ch: ["t-gift"] },
    { name: "orders", kind: "table", side: "changed", sum: "2 columns, 1 index, 1 comment, 1 drop", ch: ["o-coupon", "o-total", "o-idx", "o-cmt", "o-meta"], cmt: [["orders", "One row per checkout. Totals are in the order's own currency, after any coupon.", "One row per checkout. Totals are in the order's own currency.", "o-cmt"]],
      cols: [["id", "bigserial primary key", "bigserial primary key"], ["customer_id", "bigint not null", "bigint not null"], ["status", "order_status not null default 'pending'", "order_status not null default 'pending'"], ["total", "numeric(14,2) not null", "numeric(12,2) not null", "o-total"], ["currency", "char(3) not null default 'USD'", "char(3) not null default 'USD'"], ["coupon_code", "text", "", "o-coupon"], ["created_at", "timestamptz not null default now()", "timestamptz not null default now()"], ["shipped_at", "timestamptz", "timestamptz"], ["meta", "", "jsonb", "o-meta"]],
      idx: [["orders_pkey", "id, primary key", "id, primary key"], ["orders_customer_id_idx", "customer_id", "customer_id"], ["orders_status_created_at_idx", "status, created_at desc", "status, created_at desc"], ["orders_coupon_code_idx", "coupon_code", "", "o-idx"]] },
    { name: "customers", kind: "table", side: "changed", sum: "2 columns", ch: ["c-optin", "c-phone"],
      cols: [["id", "bigserial primary key", "bigserial primary key"], ["email", "text not null", "text not null"], ["full_name", "text not null", "text not null"], ["phone", "text not null", "text", "c-phone"], ["is_vip", "boolean not null default false", "boolean not null default false"], ["country", "char(2) not null default 'ID'", "char(2) not null default 'ID'"], ["marketing_opt_in", "boolean not null default false", "", "c-optin"], ["created_at", "timestamptz not null default now()", "timestamptz not null default now()"]] },
    { name: "order_status", kind: "type", side: "changed", sum: "1 value", ch: ["e-disp"], vals: ["pending", "paid", "shipped", "refunded", "+disputed", "cancelled"] },
    { name: "daily_revenue", kind: "view", side: "changed", sum: "Definition", ch: ["v-daily"] },
    { name: "tmp_import_2026", kind: "table", side: "to", sum: "~1.4k rows", ch: ["x-tmp"], cols: [["id", "", "bigint"], ["payload", "", "jsonb"], ["imported_at", "", "timestamptz"]] },
  ],
  my: [
    { name: "gift_cards", kind: "table", side: "from", sum: "5 columns, 1 foreign key", ch: ["t-gift"] },
    { name: "orders", kind: "table", side: "changed", sum: "2 columns, 1 index, 1 comment, 1 drop", ch: ["o-coupon", "o-total", "o-idx", "o-cmt", "o-meta"], cmt: [["orders", "One row per checkout. Totals are in the order's own currency, after any coupon.", "One row per checkout. Totals are in the order's own currency.", "o-cmt"]],
      cols: [["id", "bigint NOT NULL AUTO_INCREMENT", "bigint NOT NULL AUTO_INCREMENT"], ["customer_id", "bigint NOT NULL", "bigint NOT NULL"], ["status", "varchar(16) NOT NULL DEFAULT 'pending'", "varchar(16) NOT NULL DEFAULT 'pending'"], ["total", "decimal(14,2) NOT NULL", "decimal(12,2) NOT NULL", "o-total"], ["currency", "char(3) NOT NULL DEFAULT 'USD'", "char(3) NOT NULL DEFAULT 'USD'"], ["coupon_code", "varchar(32) DEFAULT NULL", "", "o-coupon"], ["created_at", "datetime NOT NULL DEFAULT CURRENT_TIMESTAMP", "datetime NOT NULL DEFAULT CURRENT_TIMESTAMP"], ["shipped_at", "datetime DEFAULT NULL", "datetime DEFAULT NULL"], ["meta", "", "json DEFAULT NULL", "o-meta"]],
      idx: [["PRIMARY", "id", "id"], ["orders_customer_id_idx", "customer_id", "customer_id"], ["orders_status_created_at_idx", "status, created_at DESC", "status, created_at DESC"], ["orders_coupon_code_idx", "coupon_code", "", "o-idx"]] },
    { name: "customers", kind: "table", side: "changed", sum: "2 columns", ch: ["c-optin", "c-phone"],
      cols: [["id", "bigint NOT NULL AUTO_INCREMENT", "bigint NOT NULL AUTO_INCREMENT"], ["email", "varchar(255) NOT NULL", "varchar(255) NOT NULL"], ["full_name", "varchar(255) NOT NULL", "varchar(255) NOT NULL"], ["phone", "varchar(32) NOT NULL", "varchar(32) DEFAULT NULL", "c-phone"], ["country", "char(2) NOT NULL DEFAULT 'ID'", "char(2) NOT NULL DEFAULT 'ID'"], ["marketing_opt_in", "tinyint(1) NOT NULL DEFAULT 0", "", "c-optin"], ["created_at", "datetime NOT NULL DEFAULT CURRENT_TIMESTAMP", "datetime NOT NULL DEFAULT CURRENT_TIMESTAMP"]] },
    { name: "tmp_import_2026", kind: "table", side: "to", sum: "~1.4k rows", ch: ["x-tmp"], cols: [["id", "", "bigint"], ["payload", "", "json"], ["imported_at", "", "datetime"]] },
  ],
};
const SAME = { pg: [["order_items", "table"], ["products", "table"], ["refunds", "table"], ["shipments", "table"], ["warehouses", "table"], ["schema_migrations", "table"], ["open_orders", "view"], ["order_total", "fn"], ["touch_updated_at", "fn"], ["refund_window", "fn"]],
  my: [["order_items", "table"], ["products", "table"], ["pages", "table"], ["page_revisions", "table"], ["users", "table"]] };
const KIND = { table: ["table-2", "Table"], view: ["eye", "View"], type: ["circle-dot", "Enum type"], fn: ["square-function", "Function"] };

// ---------- markup ----------
const chById = (d, id) => CH[d].find((c) => c.id === id);
const tick = (d, id, label) => { const c = chById(d, id); return `<input type="checkbox" data-ch="${id}"${c.drop ? "" : " checked"} aria-label="${esc(label ?? c.what)}">`; };
const mark = (from, to) => (from && !to ? ["add", "plus", "Only on From"] : !from && to ? ["drop", "x", "Only on To"] : ["change", "pencil", "Different"]);

const item = (d, o) => {
  const [icon, kname] = KIND[o.kind];
  return `<div class="cmp-item" data-obj="${o.name}" data-side="${o.side}">
            <input type="checkbox" data-obj-tick="${o.name}"${o.side === "to" ? "" : " checked"} aria-label="Put ${o.name} in the script">
            <button type="button" class="cmp-item-main" data-pick="${o.name}">${ic(icon, "cmp-k")}<span class="cmp-item-name">${o.name}</span><span class="cmp-item-sum">${o.sum}</span>${o.side === "to" ? ic("shredder", "cmp-shred") : ""}<span class="sr-only">, ${kname}</span></button>
          </div>`;
};
const group = (d, side, label, n) => {
  const list = OBJS[d].filter((o) => o.side === side);
  return list.length ? `<section class="cmp-group" data-group="${side}"><h3>${label}<span class="n">${list.length}</span></h3>${list.map((o) => item(d, o)).join("")}</section>` : "";
};
const sameGroup = (d) => `<section class="cmp-group cmp-group--same"><h3><button type="button" class="cmp-fold" aria-expanded="false" data-fold-same>${ic("chevron-right", "caret")}Same on both<span class="n">${SAME[d].length}</span></button></h3><ul class="cmp-same" hidden>${SAME[d].map(([n, k]) => `<li>${ic(KIND[k][0], "cmp-k")}${n}</li>`).join("")}</ul></section>`;

// a column (or index) row: a tick when it differs, From and To side by side
const crow = (d, [name, from, to, id]) => {
  const none = '<span class="cmp-none">not there</span>';
  if (!id) return `<tr class="cmp-same-row"><td class="cmp-t"></td><td class="cmp-n">${name}</td><td>${from ? esc(from) : none}</td><td>${to ? esc(to) : none}</td></tr>`;
  const [kind, icon, t] = mark(from, to), c = chById(d, id);
  const note = c.warn ? `<tr class="cmp-warn-row" data-row-of="${id}"><td></td><td colspan="3"><p class="cmp-warn">${ic("triangle-alert")}<span>${esc(c.warn)}</span></p></td></tr>` : c.needs ? `<tr class="cmp-need-row" data-row-of="${id}"><td></td><td colspan="3"><p class="cmp-need">${ic("link")}<span>Needs ${chById(d, c.needs).what.replace(/^Add (column |value )?/, "")}: ticking this ticks it too.</span></p></td></tr>` : "";
  return `<tr class="cmp-row" data-k="${kind}" data-row-of="${id}"><td class="cmp-t">${tick(d, id, `${c.what}`)}</td><td class="cmp-n"><span class="cmp-mark" title="${t}">${ic(c.drop ? "shredder" : icon)}</span>${name}</td><td>${from ? esc(from) : '<span class="cmp-none">not there</span>'}</td><td>${to ? esc(to) : '<span class="cmp-none">not there</span>'}</td></tr>${note}`;
};
const ctable = (d, rows, cap, conns) => `<table class="cmp-cols"><caption>${cap}</caption><thead><tr><th class="cmp-t"><span class="sr-only">In the script</span></th><th>Name</th><th>${conns.from[0]}</th><th>${conns.to[0]}</th></tr></thead><tbody>${rows.map((r) => crow(d, r)).join("")}</tbody></table>`;

const head = (o, line) => `<header class="cmp-det-head">${ic(KIND[o.kind][0], "cmp-det-ico")}<h2>${o.name}</h2><span class="cmp-det-kind">${KIND[o.kind][1]}</span><p>${line}</p></header>`;
const detail = (d, o, conns) => {
  const F = conns.from[0], T = conns.to[0];
  let body = "";
  if (o.side === "from") {
    const c = chById(d, "t-gift");
    body = `${head(o, `Only on ${F}. The script creates it on ${T}.`)}<label class="cmp-one">${tick(d, "t-gift")}Create gift_cards on ${T}</label><div class="ddl-card">${listing([...c.parts[0][1], "", ...c.parts[1][1]], { id: `cmp-gift-${d}`, label: "gift_cards as it would be created" })}</div>`;
  } else if (o.side === "to") {
    body = `${head(o, `Only on ${T}, ~1.4k rows by its statistics.`)}<label class="cmp-one cmp-one--drop">${tick(d, "x-tmp")}${ic("shredder")}Drop tmp_import_2026 and its rows</label>${ctable(d, o.cols.map(([n, f, t]) => [n, f, t]), "Columns", conns)}`;
  } else if (o.kind === "type") {
    body = `${head(o, `${F} has one value ${T} doesn't.`)}<label class="cmp-one">${tick(d, "e-disp")}Add 'disputed' after 'refunded'</label><ol class="cmp-vals">${o.vals.map((v) => v.startsWith("+") ? `<li data-k="add">${ic("plus")}'${v.slice(1)}'</li>` : `<li>'${v}'</li>`).join("")}</ol><p class="cmp-warn">${ic("info")}<span>Postgres can add a value but can't take one away or reorder. This runs on its own, before the rest: a new value can't be used in the transaction that adds it.</span></p>`;
  } else if (o.kind === "view") {
    const a = view("'paid', 'shipped', 'disputed'").slice(1), b = view("'paid', 'shipped'").slice(1);
    const dl = (ls, other, k) => ls.map((l) => `<span class="l"${other.includes(l) ? "" : ` data-k="${k}"`}>${hlSql(l)}</span>`).join("");
    body = `${head(o, "The definitions differ in one line.")}<label class="cmp-one">${tick(d, "v-daily")}Replace daily_revenue on ${T}</label><p class="cmp-need">${ic("link")}<span>Needs 'disputed' in order_status: ticking this ticks it too.</span></p><div class="cmp-two"><div><h3>${F}</h3><pre class="ddl-code cmp-def" tabindex="0" aria-label="daily_revenue on ${F}">${dl(a, b, "add")}</pre></div><div><h3>${T}</h3><pre class="ddl-code cmp-def" tabindex="0" aria-label="daily_revenue on ${T}">${dl(b, a, "drop")}</pre></div></div>`;
  } else {
    body = `${head(o, `${o.ch.length} differences. Same columns are shown dim, for context.`)}${ctable(d, o.cols, "Columns", conns)}${o.idx ? ctable(d, o.idx, "Indexes", conns) : ""}${o.cmt ? ctable(d, o.cmt, "Comment", conns) : ""}`;
  }
  return `<div class="cmp-det" data-det="${o.name}" hidden>${body}</div>`;
};

// the script's pieces, highlighted here once; the browser puts the ticked ones together
const scriptData = (d) => JSON.stringify(CH[d].map((c) => ({ id: c.id, obj: c.obj, drop: !!c.drop, warn: !!c.warn, needs: c.needs || "", parts: c.parts.map(([s, ls]) => [s, ls, ls.map(hlSql)]) })));
const side = (key, [conn, db, sch], ico, opts) => `<div class="cmp-side" data-side-of="${key}">
            <span class="cmp-side-k">${key === "from" ? "From" : "To"}</span>${["postgres", "mysql"].map((e) => `<span class="cmp-eng" data-eng="${e}"${e === ico ? "" : " hidden"}>${engIco(e, 14)}</span>`).join("")}
            <span class="ctx-select"><select aria-label="${key === "from" ? "From" : "To"}: connection" data-conn="${key}">${opts.map(([v, l]) => `<option value="${v}"${v === conn ? " selected" : ""}>${l}</option>`).join("")}</select>${ic("chevron-down")}</span><span class="cmp-slash">/</span>
            <span class="ctx-select"><select aria-label="Database"><option>${db}</option></select>${ic("chevron-down")}</span><span class="cmp-slash">/</span>
            <span class="ctx-select"><select aria-label="Schema"><option>${sch}</option></select>${ic("chevron-down")}</span>
          </div>`;
const main = (d, conns) => `
          <div class="cmp-main" data-dialect="${d}"${d === "my" ? " hidden" : ""}>
            <nav class="cmp-list" aria-label="Differences">
              <p class="cmp-tally">${OBJS[d].filter((o) => o.side === "from").length} only on ${conns.from[0]}, ${OBJS[d].filter((o) => o.side === "changed").length} changed, ${OBJS[d].filter((o) => o.side === "to").length} only on ${conns.to[0]}</p>
              ${group(d, "from", `Only on ${conns.from[0]}`)}${group(d, "changed", "Changed")}${group(d, "to", `Only on ${conns.to[0]}`)}${sameGroup(d)}
            </nav>
            <div class="cmp-right">
              <div class="cmp-detail">${OBJS[d].map((o) => detail(d, o, conns)).join("")}</div>
              <section class="cmp-script" aria-label="Script">
                <div class="cmp-script-head"><h3>Script for ${conns.to[0]}<span class="n" data-count></span></h3><span class="grow"></span>
                  <button type="button" class="btn" data-cmp-console title="A new query tab on ${conns.to[0]} with this text. Nothing runs until you hit Run">${ic("square-code")}Open in a console</button>
                  <button type="button" class="btn" data-cmp-save>${ic("download")}Save as .sql…</button>
                  <button type="button" class="btn" data-cmp-copy>${ic("copy")}<span data-cp-w>Copy</span></button></div>
                <div class="ddl-card cmp-script-card"><pre class="ddl-code" data-script tabindex="0" aria-label="Script for ${conns.to[0]}"></pre></div>
                <p class="cmp-drops" data-drops>${ic("shredder")}<span></span></p>
              </section>
            </div>
            <script type="application/json" data-changes>${scriptData(d)}</script>
          </div>`;

// Postgres and Supabase connections only: the To side is Postgres. legacy_cms (MySQL) isn't offered
const CONN_OPTS = [["shop_staging", "shop_staging"], ["shop_dev", "shop_dev"], ["shop_supabase", "shop_supabase (Supabase)"], ["shop_prod", "shop_prod"]];
const TO_OPTS = [["shop_prod", "shop_prod"], ["shop_staging", "shop_staging"], ["shop_dev", "shop_dev"], ["shop_supabase", "shop_supabase (Supabase)"]];
// the From dropdown, drawn open for the preview: the same list the select holds, shop_prod (the To side) greyed
const OPTS = `<div class="menu cmp-opts" id="cmp-opts" role="listbox" aria-label="From: connection" hidden><p class="menu-note">Postgres and Supabase</p>${CONN_OPTS.map(([v, l]) => `<button type="button" role="option"${v === "shop_prod" ? ' aria-disabled="true" title="That\'s the To side"' : ""} data-opt="${v}">${engIco(l.includes("Supabase") ? "supabase" : "postgres", 14)}${l}</button>`).join("")}</div>`;
const MY_FROM = [["legacy_cms_staging", "legacy_cms_staging"], ["legacy_cms", "legacy_cms"]], MY_TO = [["legacy_cms", "legacy_cms"], ["legacy_cms_staging", "legacy_cms_staging"]];

const body = `
      <div class="work-body cmp-body">
        <div class="cmp-pick" data-pick-of="pg">
          ${side("from", PG.from, "postgres", [["", "Pick a connection"], ...CONN_OPTS])}${OPTS}
          <button type="button" class="icon-btn cmp-swap" id="cmp-swap" aria-label="Swap From and To" title="Swap From and To">${ic("arrow-up-down")}</button>
          ${side("to", PG.to, "postgres", TO_OPTS)}
          <span class="grow"></span>
          <button type="button" class="btn btn--primary" id="cmp-run" title="Read both catalogs and compare  ⌘↵">${ic("columns-3")}<span>Compare</span></button>
        </div>
        <div class="cmp-pick" data-pick-of="my" hidden>
          ${side("from", MY.from, "mysql", MY_FROM)}
          <button type="button" class="icon-btn cmp-swap" aria-label="Swap From and To" title="Swap From and To">${ic("arrow-up-down")}</button>
          ${side("to", MY.to, "mysql", MY_TO)}
          <span class="grow"></span>
          <button type="button" class="btn btn--primary" title="Read both catalogs and compare  ⌘↵">${ic("columns-3")}<span>Compare</span></button>
        </div>
        <p class="cmp-say" id="cmp-say">The script changes <strong data-to-name>shop_prod</strong> to match <strong data-from-name>shop_staging</strong>. Nothing runs from here.</p>
        <div class="state" data-when="pick" hidden>${es({ icon: "columns-3", title: `Compare ${ob("public")} on shop_prod with another connection`, line: "From lists your saved Postgres and Supabase connections. It's opened just for the read, catalog only." })}</div>
        <div class="state" data-when="loading" hidden><div class="cmp-loading">
          <p data-l="from"><span class="spinner"></span><span><strong>shop_staging</strong> reading the catalog of public</span></p>
          <p data-l="to"><span class="spinner"></span><span><strong>shop_prod</strong> reading the catalog of public</span></p>
        </div></div>
        <div class="state cmp-state" data-when="full" hidden>${main("pg", PG)}${main("my", MY)}</div>
        <div class="state" data-when="same" hidden>${es({ tone: "done", icon: "circle-check", title: `${ob("public")} is the same on both`, line: "Tables, columns, keys, indexes, enum types, views, functions and comments all match. Grants and owners aren't compared." })}</div>
        <div class="state" data-when="error" hidden>${es({ tone: "error", icon: "triangle-alert", title: `Couldn't read ${ob("shop_staging")}`, line: "shop_prod was read fine. Nothing's compared until both sides are.", extra: `<pre class="db-says es-says">connection to server at "10.0.8.21", port 5432 failed: timeout expired</pre>`, actions: '<button type="button" class="btn" id="cmp-retry">Try again</button>' })}</div>
      </div>`;

const STATES = [
  ["menu", "Schema menu: Compare with…"], ["pick", "Pick From"], ["loading", "Reading both catalogs"], ["full", "Compared: orders"],
  ["dep", "coupon_code unticked: its index goes too"], ["warn", "customers: set not null can fail"], ["new", "Only on staging: gift_cards"],
  ["enum", "Enum value: runs on its own"], ["view", "View definition differs"], ["extra", "Only on prod: tmp_import_2026"],
  ["drops", "Drops ticked"], ["copied", "Copied"], ["saved", "Saved as .sql"], ["console", "Opened in a console"],
  ["same", "Same on both"], ["dropdown", "From lists only Postgres and Supabase"], ["error", "Couldn't read one side"], ["mysql", "MySQL: legacy_cms"],
];
const TAB_LIST = [TABS[0], ["cmp", "columns-3", "Compare public", ""], TABS[1]];

export const comparePages = ({ historySide, savedSide }) => ({
  "compare.html": page({
    title: "ypacapy preview, schema compare",
    desc: esc("Design preview of comparing a schema on two connections of the same engine in ypacapy: what's only on one side, what changed, and the statements that make one match the other. Nothing runs."),
    barHtml: bar("compare", STATES),
    body: app({ current: "shop_prod", side: schemaSide("") + historySide + savedSide, work: tabsbar("cmp", ["cmp"], { tabs: TAB_LIST }) + body, overlay: '<div class="toast" role="status" id="cmp-toast" hidden></div>' }),
    script: js("page-compare.js"),
  }),
});
