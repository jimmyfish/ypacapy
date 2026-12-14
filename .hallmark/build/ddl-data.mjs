// Build-time: DDL text for the T28 preview (table.html's DDL view and ddl.html). shop_prod / shop's catalog, as the
// tree, the column editor and the diagram already draw it, written out as the statements that make it again.
// Postgres has no SHOW CREATE TABLE, so ypacapy rebuilds the text from the catalog (pg_attribute, format_type,
// pg_get_constraintdef, pg_get_indexdef, pg_get_viewdef, pg_get_functiondef); MySQL's comes as SHOW CREATE TABLE says it.
import { esc } from "./kit.mjs";

// SQL colouring for one line of DDL, in the editor's roles: comments, strings, keywords, types, functions, qualified names
const KW = new Set(("create table type as enum not null default primary key constraint foreign references on delete update cascade restrict set unique index using alter add view select from where join left group by order and or in is "
  + "function returns language begin end return returns trigger before after for each row execute comment column schema if exists check desc asc nulls last first case when then else coalesce interval with stable immutable "
  + "plpgsql sql new extract epoch filter distinct auto_increment engine charset collate current_timestamp replace drop value commit modify after key").split(" "));
const TY = new Set("bigint bigserial integer int smallint serial numeric decimal text char varchar boolean timestamptz datetime date jsonb json uuid tinyint".split(" "));
const FN = new Set("now sum count date_trunc max min nextval".split(" "));
export const hlSql = (line) => {
  const ind = line.match(/^ */)[0], body = line.slice(ind.length);
  const re = /(--.*$)|('(?:[^']|'')*')|(`[^`]+`)|\b([a-z_]+\.[a-z_]+)\b|\b([A-Za-z_]+)\b|(\b\d+(?:\.\d+)?\b)/g;
  let out = "", at = 0;
  for (const m of body.matchAll(re)) {
    out += esc(body.slice(at, m.index)); at = m.index + m[0].length;
    const w = m[5]?.toLowerCase();
    out += m[1] ? `<span class="q-c">${esc(m[1])}</span>` : m[2] ? `<span class="q-s">${esc(m[2])}</span>` : m[3] ? `<span class="q-tb">${esc(m[3])}</span>`
      : m[4] ? (/^(public|audit)\./.test(m[4]) ? `<span class="q-tb">${m[4]}</span>` : m[4])
      : m[5] ? (TY.has(w) ? `<span class="q-t">${m[5]}</span>` : FN.has(w) ? `<span class="q-f">${m[5]}</span>` : KW.has(w) ? `<span class="q-k">${m[5]}</span>` : m[5])
      : `<span class="q-n">${m[6]}</span>`;
  }
  return (ind ? `<span class="ind">${ind}</span>` : "") + out + esc(body.slice(at));
};

// ---------- the catalog: shop / public (and audit, for Whole database) ----------
// columns: [name, type, not null, default]; a bigserial is a column that owns its sequence (shown as pg_dump would not,
// but as people write it); checks and uniques as named constraints; fks as [name, cols, ref, on delete]
const T = (schema, name, cols, { pk = "", checks = [], uniques = [], fks = [], idx = [], comment = "", colComments = [] } = {}) => ({ schema, name, cols, pk, checks, uniques, fks, idx, comment, colComments });
export const SCHEMA = [
  T("public", "customers", [["id", "bigserial", 1], ["email", "text", 1], ["full_name", "text", 1], ["phone", "text"], ["is_vip", "boolean", 1, "false"], ["country", "char(2)", 1, "'ID'"], ["created_at", "timestamptz", 1, "now()"]],
    { uniques: [["customers_email_key", "email"]], idx: [["customers_country_idx", "country"]] }),
  T("public", "orders", [["id", "bigserial", 1], ["customer_id", "bigint", 1], ["status", "public.order_status", 1, "'pending'"], ["total", "numeric(12,2)", 1], ["currency", "char(3)", 1, "'USD'"], ["created_at", "timestamptz", 1, "now()"], ["shipped_at", "timestamptz"], ["meta", "jsonb"]],
    { checks: [["orders_total_check", "total >= 0"]], fks: [["orders_customer_id_fkey", "customer_id", "public.customers (id)", "restrict"]],
      idx: [["orders_customer_id_idx", "customer_id"], ["orders_status_created_at_idx", "status, created_at desc"]],
      comment: "One row per checkout. Totals are in the order''s own currency.", colComments: [["meta", "Whatever the storefront sent along, as is."]] }),
  T("public", "order_items", [["order_id", "bigint", 1], ["line", "integer", 1], ["product_id", "bigint", 1], ["qty", "integer", 1, "1"], ["unit_price", "numeric(12,2)", 1]],
    { checks: [["order_items_qty_check", "qty > 0"]], fks: [["order_items_order_id_fkey", "order_id", "public.orders (id)", "cascade"], ["order_items_product_id_fkey", "product_id", "public.products (id)", "restrict"]],
      idx: [["order_items_product_id_idx", "product_id"]], pk: "order_id, line" }),
  T("public", "products", [["id", "bigserial", 1], ["sku", "text", 1], ["name", "text", 1], ["price", "numeric(12,2)", 1], ["warehouse_id", "bigint"]],
    { uniques: [["products_sku_key", "sku"]], fks: [["products_warehouse_id_fkey", "warehouse_id", "public.warehouses (id)", "set null"]] }),
  T("public", "refunds", [["id", "bigserial", 1], ["order_id", "bigint", 1], ["customer_id", "bigint", 1], ["amount", "numeric(12,2)", 1], ["reason", "text"], ["created_at", "timestamptz", 1, "now()"]],
    { fks: [["refunds_order_id_fkey", "order_id", "public.orders (id)", "restrict"], ["refunds_customer_id_fkey", "customer_id", "public.customers (id)", "restrict"]], idx: [["refunds_order_id_idx", "order_id"]] }),
  T("public", "shipments", [["id", "bigserial", 1], ["order_id", "bigint", 1], ["warehouse_id", "bigint", 1], ["carrier", "text", 1], ["tracking", "text"], ["shipped_at", "timestamptz"]],
    { uniques: [["shipments_order_id_key", "order_id"]], fks: [["shipments_order_id_fkey", "order_id", "public.orders (id)", "cascade"], ["shipments_warehouse_id_fkey", "warehouse_id", "public.warehouses (id)", "restrict"]] }),
  T("public", "warehouses", [["id", "bigserial", 1], ["code", "text", 1], ["city", "text", 1]], { uniques: [["warehouses_code_key", "code"]] }),
  T("public", "schema_migrations", [["version", "text", 1], ["applied_at", "timestamptz", 1, "now()"]], { pk: "version" }),
];
export const AUDIT = [T("audit", "order_events", [["id", "bigserial", 1], ["order_id", "bigint", 1], ["kind", "text", 1], ["at", "timestamptz", 1, "now()"]],
  { fks: [["order_events_order_id_fkey", "order_id", "public.orders (id)", "cascade"]], idx: [["order_events_order_id_at_idx", "order_id, at"]] })];
const TYPES = [["public.order_status", "'pending', 'paid', 'shipped', 'refunded', 'cancelled'"]];
const VIEWS = [
  ["public.daily_revenue", ["select date_trunc('day', o.created_at) as day,", "       o.currency,", "       count(*) as orders,", "       sum(o.total) as revenue", "  from public.orders o", " where o.status in ('paid', 'shipped')", " group by 1, 2;"]],
  ["public.open_orders", ["select o.id, o.customer_id, o.status, o.total, o.created_at", "  from public.orders o", " where o.status in ('pending', 'paid')", "   and o.shipped_at is null;"]],
];
const FUNCS = [
  ["public.order_total(p_order bigint)", "numeric", "sql", "stable", ["select coalesce(sum(qty * unit_price), 0)", "  from public.order_items", " where order_id = p_order;"]],
  ["public.touch_updated_at()", "trigger", "plpgsql", "", ["begin", "    new.updated_at := now();", "    return new;", "end;"]],
  ["public.refund_window(p_order bigint)", "interval", "sql", "stable", ["select interval '30 days' - (now() - created_at)", "  from public.orders", " where id = p_order;"]],
];

// one view's or function's statement, as the tree's Show DDL dialog shows it
export const objDdl = (name) => {
  const v = VIEWS.find(([n]) => n === `public.${name}`);
  if (v) return [`create view ${v[0]} as`, ...v[1]];
  const [sig, ret, lang, vol, body] = FUNCS.find(([n]) => n.startsWith(`public.${name}(`));
  return [`create function ${sig}`, `returns ${ret} language ${lang}${vol ? ` ${vol}` : ""}`, "as $$", ...body, "$$;"];
};

// one table's create statement. inlineFks: the table alone keeps its foreign keys inside; the schema puts them last
const pad = (cols) => Math.max(...cols.map((c) => c[0].length));
export const createTable = (t, { inlineFks = true } = {}) => {
  const w = pad(t.cols), q = `${t.schema}.${t.name}`;
  const pkInline = !t.pk;
  const lines = t.cols.map(([n, ty, nn, def], i) => `    ${n.padEnd(w)} ${ty}${pkInline && i === 0 ? " primary key" : nn ? " not null" : ""}${def ? ` default ${def}` : ""}`);
  if (t.pk) lines.push(`    constraint ${t.name}_pkey primary key (${t.pk})`);
  for (const [n, col] of t.uniques) lines.push(`    constraint ${n} unique (${col})`);
  for (const [n, ex] of t.checks) lines.push(`    constraint ${n} check (${ex})`);
  if (inlineFks) for (const [n, col, ref, del] of t.fks) lines.push(`    constraint ${n} foreign key (${col})`, `        references ${ref} on delete ${del}`);
  const out = [`create table ${q} (`, ...lines.map((l, i) => (i < lines.length - 1 && !lines[i + 1].startsWith("        ") ? `${l},` : l)), ");"];
  for (const [n, cols] of t.idx) out.push(`create index ${n} on ${q} using btree (${cols});`);
  if (t.comment) out.push(`comment on table ${q} is '${t.comment}';`);
  for (const [c, s] of t.colComments) out.push(`comment on column ${q}.${c} is '${s}';`);
  return out;
};
const fkLines = (t) => t.fks.flatMap(([n, col, ref, del]) => [`alter table ${t.schema}.${t.name} add constraint ${n}`, `    foreign key (${col}) references ${ref} on delete ${del};`]);

// the schema (or the whole database) as one script, in the order it runs: types, tables with their indexes, foreign keys,
// views, functions. Returns { lines, marks }: marks are [section key, line index] for the jump chips.
export const schemaDdl = (whole = false) => {
  const tables = whole ? [...SCHEMA, ...AUDIT] : SCHEMA;
  const n = (k) => ({ type: TYPES.length, table: tables.length, idx: tables.reduce((a, t) => a + t.idx.length, 0), fk: tables.reduce((a, t) => a + t.fks.length, 0), view: VIEWS.length, fn: FUNCS.length }[k]);
  const lines = [], marks = [];
  const sec = (k, title) => { if (lines.length) lines.push(""); marks.push([k, lines.length]); lines.push(`-- ${title}`); };
  lines.push(whole ? "-- shop_prod / shop, schemas public and audit" : "-- shop_prod / shop / public");
  lines.push("-- Foreign keys come after every table, so this runs top to bottom on an empty database.");
  if (whole) { sec("schema", "Schemas"); lines.push("create schema if not exists public;", "create schema audit;"); }
  sec("type", "Types");
  for (const [name, vals] of TYPES) lines.push(`create type ${name} as enum (${vals});`);
  sec("table", "Tables");
  tables.forEach((t, i) => { if (i) lines.push(""); lines.push(...createTable(t, { inlineFks: false })); });
  sec("fk", "Foreign keys");
  for (const t of tables) lines.push(...fkLines(t));
  sec("view", "Views");
  VIEWS.forEach(([name, body], i) => { if (i) lines.push(""); lines.push(`create view ${name} as`, ...body); });
  sec("fn", "Functions");
  FUNCS.forEach(([sig, ret, lang, vol, body], i) => {
    if (i) lines.push("");
    lines.push(`create function ${sig}`, `returns ${ret} language ${lang}${vol ? ` ${vol}` : ""}`, "as $$", ...body, "$$;");
  });
  return { lines, marks, n };
};

// orders on legacy_cms, as MySQL's SHOW CREATE TABLE writes it. AUTO_INCREMENT=n is the next id, not structure: left out
export const MY_ORDERS = ["CREATE TABLE `orders` (",
  "  `id` bigint NOT NULL AUTO_INCREMENT,",
  "  `customer_id` bigint NOT NULL,",
  "  `status` varchar(16) NOT NULL DEFAULT 'pending',",
  "  `total` decimal(12,2) NOT NULL,",
  "  `currency` char(3) NOT NULL DEFAULT 'USD',",
  "  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,",
  "  `shipped_at` datetime DEFAULT NULL,",
  "  `meta` json DEFAULT NULL,",
  "  PRIMARY KEY (`id`),",
  "  KEY `orders_customer_id_idx` (`customer_id`),",
  "  KEY `orders_status_created_at_idx` (`status`,`created_at` DESC),",
  "  CONSTRAINT `orders_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`)",
  ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;"];

// a numbered listing; data-mark on a line the jump chips scroll to
export const listing = (lines, { id, label, marks = [], cls = "" }) => {
  const at = new Map(marks.map(([k, i]) => [i, k]));
  return `<pre class="ddl-code${cls ? ` ${cls}` : ""}" id="${id}" tabindex="0" aria-label="${label}">${lines.map((l, i) => `<span class="l"${at.has(i) ? ` data-mark="${at.get(i)}"` : ""}>${hlSql(l)}</span>`).join("")}</pre>`;
};
