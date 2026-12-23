// Tests for schema compare (T34): the pure compare logic (src/lib/compare.ts) on two snapshots: which objects land
// in which list, the changes and their ticks, and the script. Asserts on ids, sections and the presence and order of
// key lines, not on whole scripts, so wording can move.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import type { SchemaSnapshot } from "../src/bindings/SchemaSnapshot";
import type { TableColumn } from "../src/bindings/TableColumn";
import type { TableIndex } from "../src/bindings/TableIndex";
import type { TableKey } from "../src/bindings/TableKey";
import type { CmpChange, CompareResult } from "../src/lib/compare";
import { compareScript, compareSnapshots, defaultTicks, objTick, sameCompareEngine, setObjTick, setTick, statementCount } from "../src/lib/compare";

// ---------- fixture helpers ----------

type Snap = SchemaSnapshot;
type SnapTable = Snap["tables"][number];

const col = (name: string, type: string, nullable = true, def: string | null = null, primary = false): TableColumn => ({ name, type, nullable, default: def, primary, references: null });

const idx = (name: string, columns: string, unique = false, primary = false): TableIndex => ({ name, columns, method: "btree", unique, primary });

const fk = (name: string, from: string[], schema: string, table: string, columns: string[], onDelete = "NO ACTION"): TableKey => ({
  name,
  column: from.join(", "),
  references: `${table}(${columns.join(", ")})`,
  onDelete,
  from,
  target: { schema, table, columns },
});

const table = (name: string, columns: TableColumn[], ddl: string, more: { indexes?: TableIndex[]; foreignKeys?: TableKey[] } = {}): SnapTable => ({
  name,
  kind: "table",
  info: { columns, indexes: more.indexes ?? [], foreignKeys: more.foreignKeys ?? [] },
  ddl,
});

const snap = (s: Partial<Snap>): Snap => ({ tables: [], views: [], routines: [], enums: [], ...s });

/** a change by id, failing loudly when it isn't there */
function byId(r: CompareResult, id: string): CmpChange {
  const c = r.changes.find((x) => x.id === id);
  if (!c) throw new Error(`no change ${id}: ${r.changes.map((x) => x.id).join(", ")}`);
  return c;
}

/** the changes of one object, optionally in one section */
const of = (r: CompareResult, obj: string, section?: CmpChange["section"]) => r.changes.filter((c) => c.obj === obj && (!section || c.section === section));

/** the one change of an object in a section */
function one(r: CompareResult, obj: string, section: CmpChange["section"]): CmpChange {
  const cs = of(r, obj, section);
  if (cs.length !== 1) throw new Error(`${obj} has ${cs.length} ${section} changes: ${r.changes.map((x) => x.id).join(", ")}`);
  return cs[0];
}

const objOf = (r: CompareResult, name: string) => r.objects.find((o) => o.name === name);
const allIds = (r: CompareResult) => new Set(r.changes.map((c) => c.id));
const lines = (s: string) => s.split("\n");
/** where the first line matching re sits in the script, -1 if none */
const at = (script: string, re: RegExp) => lines(script).findIndex((l) => re.test(l));

const PG_NAMES = { from: "shop_staging", to: "shop_prod" };
const PG_HEAD = { from: "shop_staging / shop / public", to: "shop_prod / shop / public" };

// ---------- Postgres fixture ----------

const ORDERS_FROM_DDL = [
  "create table public.orders (",
  "  id bigint not null,",
  "  customer_id bigint,",
  "  total numeric(12,2) not null,",
  "  coupon_code text,",
  "  primary key (id)",
  ");",
  "create index orders_coupon_code_idx on public.orders (coupon_code);",
  "comment on table public.orders is 'Orders';",
  "comment on column public.orders.total is 'Gross, tax in';",
].join("\n");

const ORDERS_TO_DDL = [
  "create table public.orders (",
  "  id bigint not null,",
  "  customer_id bigint,",
  "  total numeric(10,2) not null,",
  "  legacy_flag boolean,",
  "  primary key (id)",
  ");",
  "comment on table public.orders is 'Orders';",
].join("\n");

const pgOrders = (side: "from" | "to") =>
  side === "from"
    ? table("orders", [col("id", "bigint", false, null, true), col("customer_id", "bigint"), col("total", "numeric(12,2)", false), col("coupon_code", "text")], ORDERS_FROM_DDL, {
        indexes: [idx("orders_pkey", "id", true, true), idx("orders_coupon_code_idx", "coupon_code")],
      })
    : table("orders", [col("id", "bigint", false, null, true), col("customer_id", "bigint"), col("total", "numeric(10,2)", false), col("legacy_flag", "boolean")], ORDERS_TO_DDL, {
        indexes: [idx("orders_pkey", "id", true, true)],
      });

const pgCustomers = (phoneNullable: boolean) =>
  table("customers", [col("id", "bigint", false, null, true), col("phone", "text", phoneNullable)], `create table public.customers (\n  id bigint not null,\n  phone text${phoneNullable ? "" : " not null"},\n  primary key (id)\n);`, {
    indexes: [idx("customers_pkey", "id", true, true)],
  });

const ZONES = table("zones", [col("id", "int", false, null, true), col("name", "text", false)], "create table public.zones (\n  id int not null,\n  name text not null,\n  primary key (id)\n);", {
  indexes: [idx("zones_pkey", "id", true, true)],
});

/** a new table whose key points at another new table (zones): zones has to come first */
const GIFT_CARDS = table("gift_cards", [col("id", "bigint", false, null, true), col("zone_id", "int")], "create table public.gift_cards (\n  id bigint not null,\n  zone_id int references public.zones (id),\n  primary key (id)\n);", {
  indexes: [idx("gift_cards_pkey", "id", true, true)],
  foreignKeys: [fk("gift_cards_zone_id_fkey", ["zone_id"], "public", "zones", ["id"])],
});

const TMP = table("tmp_import_2026", [col("line", "text")], "create table public.tmp_import_2026 (\n  line text\n);");

/** the same columns on both sides, but a check only the DDL shows: compare can't write it */
const notes = (check: boolean) => table("notes", [col("body", "text", false)], `create table public.notes (\n  body text not null${check ? "\n  check (length(body) > 0)" : ""}\n);`);

const SAME = table("countries", [col("code", "char(2)", false, null, true)], "create table public.countries (\n  code char(2) not null,\n  primary key (code)\n);", {
  indexes: [idx("countries_pkey", "code", true, true)],
});

const VIEW_FROM = { name: "daily_revenue", ddl: "create view public.daily_revenue as\n select date(created_at) as day, sum(total) as revenue\n from public.orders\n group by 1;" };
const VIEW_TO = { name: "daily_revenue", ddl: "create view public.daily_revenue as\n select date(created_at) as day, sum(total) as revenue\n from public.orders\n where total > 0\n group by 1;" };

const PG_FROM = snap({
  tables: [pgOrders("from"), pgCustomers(false), ZONES, GIFT_CARDS, notes(true), SAME],
  views: [VIEW_FROM],
  enums: [{ name: "public.order_status", values: ["new", "paid", "shipped", "refunded"] }],
});

const PG_TO = snap({
  tables: [pgOrders("to"), pgCustomers(true), TMP, notes(false), SAME],
  views: [VIEW_TO],
  enums: [{ name: "public.order_status", values: ["new", "paid", "shipped"] }],
});

const pg = () => compareSnapshots("postgres", "public", PG_FROM, PG_TO, PG_NAMES);

// ---------- sameCompareEngine ----------

describe("sameCompareEngine", () => {
  test("Postgres and Supabase count as one, both ways", () => {
    expect(sameCompareEngine("postgres", "supabase")).toBe(true);
    expect(sameCompareEngine("supabase", "postgres")).toBe(true);
  });

  test("an engine matches itself", () => {
    expect(sameCompareEngine("postgres", "postgres")).toBe(true);
    expect(sameCompareEngine("mysql", "mysql")).toBe(true);
  });

  test("MySQL and MariaDB don't", () => {
    expect(sameCompareEngine("mysql", "mariadb")).toBe(false);
    expect(sameCompareEngine("mariadb", "mysql")).toBe(false);
  });

  test("Postgres and CockroachDB don't", () => {
    expect(sameCompareEngine("postgres", "cockroach")).toBe(false);
  });
});

// ---------- Postgres: the lists ----------

describe("postgres: objects", () => {
  test("grouped by side (from, changed, to), names sorted inside", () => {
    const r = pg();
    const order = { from: 0, changed: 1, to: 2 } as const;
    const sides = r.objects.map((o) => order[o.side]);
    expect(sides).toEqual([...sides].sort((a, b) => a - b));
    for (const side of ["from", "changed", "to"] as const) {
      const names = r.objects.filter((o) => o.side === side).map((o) => o.name);
      expect(names).toEqual([...names].sort());
    }
  });

  test("new tables are on From, the To-only table on To, the rest changed", () => {
    const r = pg();
    expect(objOf(r, "gift_cards")?.side).toBe("from");
    expect(objOf(r, "zones")?.side).toBe("from");
    expect(objOf(r, "tmp_import_2026")?.side).toBe("to");
    expect(objOf(r, "orders")?.side).toBe("changed");
    expect(objOf(r, "customers")?.side).toBe("changed");
    expect(objOf(r, "daily_revenue")?.side).toBe("changed");
    expect(objOf(r, "order_status")?.side ?? objOf(r, "public.order_status")?.side).toBe("changed");
  });

  test("identical objects are in same, not in the list", () => {
    const r = pg();
    expect(r.same).toContainEqual({ name: "countries", kind: "table" });
    expect(objOf(r, "countries")).toBeUndefined();
    expect(of(r, "countries")).toEqual([]);
  });

  test("two equal snapshots: nothing to list, nothing to change", () => {
    const r = compareSnapshots("postgres", "public", PG_FROM, PG_FROM, PG_NAMES);
    expect(r.objects).toEqual([]);
    expect(r.changes).toEqual([]);
    expect(r.same.length).toBeGreaterThan(0);
  });

  test("DDL that differs where compare can't write anything is a ddlOnly object: both DDLs, no change", () => {
    const r = pg();
    const o = objOf(r, "notes");
    expect(o?.ddlOnly).toBe(true);
    expect(o?.changes).toEqual([]);
    expect(o?.fromDdl).toBeTruthy();
    expect(o?.toDdl).toBeTruthy();
    expect(of(r, "notes")).toEqual([]);
    expect(r.same.some((s) => s.name === "notes")).toBe(false);
  });

  test("every object's changes are ids of the result's changes", () => {
    const r = pg();
    const ids = allIds(r);
    for (const o of r.objects) for (const id of o.changes) expect(ids.has(id)).toBe(true);
  });
});

// ---------- Postgres: the changes ----------

describe("postgres: changes", () => {
  test("a new table: its From DDL, section table", () => {
    const c = byId(pg(), "gift_cards:table");
    expect(c.section).toBe("table");
    expect(c.drop).toBe(false);
    expect(c.sql.length).toBe(1);
    expect(c.sql[0]).toContain("create table public.gift_cards");
  });

  test("a column only From has is an add", () => {
    const c = byId(pg(), "orders:col:coupon_code");
    expect(c.section).toBe("col");
    expect(c.drop).toBe(false);
    expect(c.sql.join("\n")).toMatch(/ADD COLUMN "coupon_code" text/i);
  });

  test("a column only To has is a drop, in the Drops section", () => {
    const c = byId(pg(), "orders:col:legacy_flag");
    expect(c.drop).toBe(true);
    expect(c.section).toBe("drop");
    expect(c.sql.join("\n")).toMatch(/DROP COLUMN "legacy_flag"/i);
  });

  test("a column on both with another type is one change to From's type, no warn", () => {
    const c = byId(pg(), "orders:col:total");
    expect(c.section).toBe("col");
    expect(c.drop).toBe(false);
    expect(c.sql.join("\n")).toMatch(/ALTER COLUMN "total" TYPE numeric\(12,2\)/i);
    expect(c.warn).toBeFalsy();
  });

  test("null to not null sets the column and warns", () => {
    const c = byId(pg(), "customers:col:phone");
    expect(c.sql.join("\n")).toMatch(/ALTER COLUMN "phone" SET NOT NULL/i);
    expect(c.warn).toBeTruthy();
  });

  test("not null to null doesn't warn", () => {
    const r = compareSnapshots("postgres", "public", snap({ tables: [pgCustomers(true)] }), snap({ tables: [pgCustomers(false)] }), PG_NAMES);
    const c = byId(r, "customers:col:phone");
    expect(c.sql.join("\n")).toMatch(/DROP NOT NULL/i);
    expect(c.warn).toBeFalsy();
  });

  test("every statement ends in a semicolon", () => {
    for (const c of pg().changes) for (const s of c.sql) expect(s.trimEnd().endsWith(";")).toBe(true);
  });

  test("an index on a new column creates it and needs that column's add", () => {
    const c = byId(pg(), "orders:idx:orders_coupon_code_idx");
    expect(c.section).toBe("idx");
    expect(c.sql.join("\n")).toMatch(/create index .*orders_coupon_code_idx.* on .*orders.*\(coupon_code\)/i);
    expect(c.needs).toBe("orders:col:coupon_code");
  });

  test("primary key indexes aren't compared", () => {
    const r = pg();
    expect(r.changes.some((c) => /pkey/.test(c.id))).toBe(false);
  });

  test("comment on lines From's DDL has and To's lacks: one change with just those lines", () => {
    const c = byId(pg(), "orders:cmt");
    expect(c.section).toBe("cmt");
    expect(c.sql.length).toBe(1);
    expect(c.sql[0]).toMatch(/^comment on column public\.orders\.total is 'Gross, tax in';$/i);
    expect(c.sql.some((s) => /comment on table/i.test(s))).toBe(false);
  });

  test("a changed view is create or replace", () => {
    const c = one(pg(), "daily_revenue", "view");
    expect(c.drop).toBe(false);
    expect(c.sql.join("\n")).toMatch(/create or replace view public\.daily_revenue/i);
    expect(c.sql.join("\n")).not.toMatch(/where total > 0/);
  });

  test("an enum value only From has is added after the one before it", () => {
    const r = pg();
    const c = r.changes.find((x) => x.section === "type");
    expect(c).toBeTruthy();
    expect(c!.sql.join("\n")).toMatch(/alter type .*order_status.* add value 'refunded' after 'shipped';/i);
  });

  test("a table only To has is a drop table", () => {
    const cs = of(pg(), "tmp_import_2026");
    expect(cs.length).toBe(1);
    expect(cs[0].drop).toBe(true);
    expect(cs[0].section).toBe("drop");
    expect(cs[0].sql.join("\n")).toMatch(/drop table "public"\."tmp_import_2026"/i);
  });

  test("an enum value only To has can't be dropped: no statement, a reason", () => {
    const r = compareSnapshots(
      "postgres",
      "public",
      snap({ enums: [{ name: "public.order_status", values: ["new", "paid"] }] }),
      snap({ enums: [{ name: "public.order_status", values: ["new", "paid", "shipped"] }] }),
      PG_NAMES,
    );
    const cs = r.changes.filter((c) => c.section === "type" || c.obj.endsWith("order_status"));
    expect(cs.length).toBeGreaterThan(0);
    expect(cs.every((c) => c.sql.length === 0 && !!c.reason)).toBe(true);
    for (const c of cs) expect(defaultTicks(r).has(c.id)).toBe(false);
  });
});

// ---------- From's schema named differently from To's ----------

describe("From's schema respelled as To's", () => {
  const NAMES = { from: "shop", to: "shop" };
  const cmp = (from: Partial<Snap>, to: Partial<Snap> = {}, toSchema = "public", fromSchema = "staging") => compareSnapshots("postgres", toSchema, snap(from), snap(to), NAMES, fromSchema);
  const sqlOf = (r: CompareResult, id: string) => byId(r, id).sql.join("\n");

  const items = (schema: string, comment = "Items") =>
    table(
      "items",
      [col("id", "bigint", false, `nextval('${schema}.items_id_seq'::regclass)`, true), col("order_id", "bigint")],
      `create table ${schema}.items (\n  id bigint not null default nextval('${schema}.items_id_seq'::regclass),\n  order_id bigint references ${schema}.orders (id),\n  primary key (id)\n);\ncomment on table ${schema}.items is '${comment}';`,
      { foreignKeys: [fk("items_order_id_fkey", ["order_id"], schema, "orders", ["id"])] },
    );
  const open = (schema: string) => ({ name: "open_items", ddl: `create view ${schema}.open_items as\n select i.id\n from ${schema}.items i;` });
  const count = (schema: string) => ({ name: "item_count", ddl: `create function ${schema}.item_count() returns bigint language sql as $$\n select count(*) from ${schema}.items\n$$;` });

  test("a new key to another schema's table stays there, though this one has a table of that name", () => {
    const users = (schema: string) => table("users", [col("id", "uuid", false, null, true)], `create table ${schema}.users (\n  id uuid not null,\n  primary key (id)\n);`);
    const profiles = (schema: string, keys: TableKey[]) => table("profiles", [col("id", "uuid", false, null, true)], `create table ${schema}.profiles (\n  id uuid not null,\n  primary key (id)\n);`, { foreignKeys: keys });
    const key = (schema: string) => cmp({ tables: [users("staging"), profiles("staging", [fk("p_fk", ["id"], schema, "users", ["id"])])] }, { tables: [users("public"), profiles("public", [])] });
    expect(sqlOf(key("auth"), "profiles:fk:p_fk")).toContain(`REFERENCES "auth"."users" ("id")`);
    expect(sqlOf(key("staging"), "profiles:fk:p_fk")).toContain(`REFERENCES "public"."users" ("id")`);
  });

  test("a new table: its name, its key's target and its sequence", () => {
    const sql = sqlOf(cmp({ tables: [items("staging")] }), "items:table");
    expect(sql).toContain("create table public.items (");
    expect(sql).toContain("references public.orders (id)");
    expect(sql).toContain("nextval('public.items_id_seq'::regclass)");
    expect(sql).toContain("comment on table public.items is 'Items';");
    expect(sql).not.toContain("staging");
  });

  test("a new view; x.staging.y is a column, not the schema", () => {
    const ddl = "create view staging.v as\n select x.staging.y\n from staging.items x;";
    expect(sqlOf(cmp({ views: [{ name: "v", ddl }] }), "v:view")).toBe("create view public.v as\n select x.staging.y\n from public.items x;");
  });

  test("a new function: its $$ body too, but not a plain string or a comment", () => {
    const ddl = (schema: string) => `create function ${schema}.f() returns text language sql as $$\n -- staging.x\n select 'staging.note' from ${schema}.items\n$$;`;
    expect(sqlOf(cmp({ routines: [{ name: "f", ddl: ddl("staging") }] }), "f:routine")).toBe(ddl("public"));
  });

  test("only the schema differs: all in same, no change", () => {
    const side = (schema: string) => ({ tables: [items(schema)], views: [open(schema)], routines: [count(schema)] });
    const r = cmp(side("staging"), side("public"));
    expect(r.changes).toEqual([]);
    expect(r.objects).toEqual([]);
    expect(r.same.map((s) => s.name)).toEqual(["item_count", "items", "open_items"]);
  });

  test("a comment that differs is set on To's table, nothing cleared", () => {
    const r = cmp({ tables: [items("staging", "Order lines")] }, { tables: [items("public")] });
    expect(r.changes.map((c) => c.id)).toEqual(["items:cmt"]);
    expect(byId(r, "items:cmt").sql).toEqual(["comment on table public.items is 'Order lines';"]);
  });

  test("a schema with the name of one of its tables: the table's columns stay", () => {
    const ddl = "create view orders.order_ids as\n select orders.id\n from orders.orders;";
    const orders = (schema: string) => table("orders", [col("id", "bigint")], `create table ${schema}.orders (\n  id bigint\n);`);
    const r = cmp({ tables: [orders("orders")], views: [{ name: "order_ids", ddl }] }, { tables: [orders("public")] }, "public", "orders");
    expect(sqlOf(r, "order_ids:view")).toBe("create view public.order_ids as\n select orders.id\n from public.orders;");
  });

  test("a To schema that needs quotes gets them", () => {
    const sql = sqlOf(cmp({ tables: [items("staging")] }, {}, "My Schema"), "items:table");
    expect(sql).toContain('create table "My Schema".items (');
    expect(sql).toContain('references "My Schema".orders (id)');
    expect(sql).toContain(`nextval('"My Schema".items_id_seq'::regclass)`);
  });

  test("MySQL: a view's database, in backticks", () => {
    const ddl = (db: string) => `CREATE VIEW \`${db}\`.\`v\` AS select \`${db}\`.\`orders\`.\`id\` AS \`id\` from \`${db}\`.\`orders\`;`;
    const r = compareSnapshots("mysql", "shop", snap({ views: [{ name: "v", ddl: ddl("shop_staging") }] }), snap({}), NAMES, "shop_staging");
    expect(sqlOf(r, "v:view")).toBe(ddl("shop"));
  });

  test("the same schema on both sides: the DDL as it was read", () => {
    const from = { tables: [items("public")], views: [open("public")], routines: [count("public")] };
    const r = cmp(from, {}, "public", "public");
    expect(sqlOf(r, "items:table")).toBe(from.tables[0].ddl);
    expect(sqlOf(r, "open_items:view")).toBe(from.views[0].ddl);
    expect(sqlOf(r, "item_count:routine")).toBe(from.routines[0].ddl);
  });
});

// ---------- ticks ----------

describe("ticks", () => {
  test("defaultTicks: every change with SQL, drops left unticked", () => {
    const r = pg();
    const t = defaultTicks(r);
    for (const c of r.changes) expect(t.has(c.id)).toBe(c.sql.length > 0 && !c.drop);
    expect(t.has("orders:col:legacy_flag")).toBe(false);
    expect(t.has("orders:col:coupon_code")).toBe(true);
  });

  test("ticking an index on a new column ticks the column too", () => {
    const r = pg();
    const t = setTick(r, new Set(), "orders:idx:orders_coupon_code_idx", true);
    expect(t.has("orders:idx:orders_coupon_code_idx")).toBe(true);
    expect(t.has("orders:col:coupon_code")).toBe(true);
  });

  test("unticking the column unticks the index that needs it", () => {
    const r = pg();
    const t = setTick(r, defaultTicks(r), "orders:col:coupon_code", false);
    expect(t.has("orders:col:coupon_code")).toBe(false);
    expect(t.has("orders:idx:orders_coupon_code_idx")).toBe(false);
  });

  test("setTick leaves the set it was given alone", () => {
    const r = pg();
    const before = defaultTicks(r);
    const size = before.size;
    setTick(r, before, "orders:col:coupon_code", false);
    expect(before.size).toBe(size);
  });

  test("objTick: some by default on an object with a drop, all and none after setObjTick", () => {
    const r = pg();
    const ids = objOf(r, "orders")!.changes;
    const t = defaultTicks(r);
    expect(objTick(r, t, ids)).toBe("some");
    const all = setObjTick(r, t, ids, true);
    expect(objTick(r, all, ids)).toBe("all");
    expect(all.has("orders:col:legacy_flag")).toBe(true);
    const none = setObjTick(r, all, ids, false);
    expect(objTick(r, none, ids)).toBe("none");
    // other objects keep their ticks
    expect(none.has("gift_cards:table")).toBe(true);
  });

  test("objTick: an object whose changes are all ticked is all", () => {
    const r = pg();
    expect(objTick(r, defaultTicks(r), objOf(r, "gift_cards")!.changes)).toBe("all");
  });

  test("ticking a changed view doesn't tick the drop of a function with its name", () => {
    const view = (n: number) => ({ name: "stats", ddl: `create view public.stats as\n select ${n} as n;` });
    const fn = { name: "stats", ddl: "create function public.stats() returns int language sql as $$ select 1 $$;" };
    const r = compareSnapshots("postgres", "public", snap({ views: [view(1)] }), snap({ views: [view(2)], routines: [fn] }), PG_NAMES);
    const ids = (kind: string) => r.objects.find((o) => o.kind === kind)!.changes;
    const t = setObjTick(r, new Set(), ids("view"), true);
    expect([...t]).toEqual(ids("view"));
    expect(objTick(r, t, ids("view"))).toBe("all");
    expect(objTick(r, t, ids("routine"))).toBe("none");
  });

  test("statementCount counts the statements of the ticked changes", () => {
    const r = pg();
    const t = defaultTicks(r);
    const want = r.changes.filter((c) => t.has(c.id)).reduce((n, c) => n + c.sql.length, 0);
    expect(statementCount(r, t)).toBe(want);
    expect(statementCount(r, new Set())).toBe(0);
    const more = setTick(r, t, "orders:col:legacy_flag", true);
    expect(statementCount(r, more)).toBe(want + byId(r, "orders:col:legacy_flag").sql.length);
  });
});

// ---------- Postgres: the script ----------

describe("postgres: script", () => {
  const r = pg();
  const all = new Set(r.changes.filter((c) => c.sql.length).map((c) => c.id));
  const script = compareScript("postgres", r, all, PG_HEAD);

  test("the header says which side changes", () => {
    expect(script).toContain(`-- Makes ${PG_HEAD.to} match ${PG_HEAD.from}`);
    expect(script).toMatch(/-- Compared at \d{1,2}:\d{2}\. Nothing here has run\./);
  });

  test("the enum value goes before begin;, under its comment", () => {
    const add = at(script, /add value 'refunded'/i);
    const begin = at(script, /^begin;$/i);
    const note = at(script, /^-- Runs on its own first/);
    expect(add).toBeGreaterThan(-1);
    expect(begin).toBeGreaterThan(add);
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(add);
    expect(at(script, /^commit;$/i)).toBeGreaterThan(begin);
  });

  test("sections in order: new tables, columns, indexes, views, comments, drops", () => {
    const heads = ["-- New tables", "-- Columns", "-- Indexes", "-- Views", "-- Comments", "-- Drops"].map((h) => at(script, new RegExp(`^${h}`)));
    for (const h of heads) expect(h).toBeGreaterThan(-1);
    expect(heads).toEqual([...heads].sort((a, b) => a - b));
  });

  test("a new table that another new table's key targets comes first", () => {
    const zones = at(script, /create table public\.zones/);
    const gift = at(script, /create table public\.gift_cards/);
    expect(zones).toBeGreaterThan(-1);
    expect(gift).toBeGreaterThan(zones);
  });

  test("the index comes after the column it needs", () => {
    expect(at(script, /orders_coupon_code_idx/)).toBeGreaterThan(at(script, /ADD COLUMN "coupon_code"/i));
  });

  test("a warn change has its can-fail line right before it", () => {
    const warnLine = at(script, /^-- Can fail on existing rows/);
    const phone = at(script, /SET NOT NULL/i);
    expect(warnLine).toBeGreaterThan(-1);
    expect(warnLine).toBeLessThan(phone);
    // the statement it warns about is the next thing after the comment (an ALTER that may span lines)
    expect(lines(script)[warnLine + 1]).toMatch(/alter table/i);
    expect(lines(script)[warnLine]).toContain("customers");
  });

  test("the comment line and the view are in", () => {
    expect(at(script, /^comment on column public\.orders\.total/i)).toBeGreaterThan(-1);
    expect(at(script, /create or replace view/i)).toBeGreaterThan(-1);
  });

  test("by default there are no drops", () => {
    const s = compareScript("postgres", r, defaultTicks(r), PG_HEAD);
    expect(at(s, /^-- Drops/)).toBe(-1);
    expect(s).not.toMatch(/DROP COLUMN "legacy_flag"/i);
    expect(s).not.toMatch(/drop table/i);
  });

  test("nothing ticked: the header and a line saying so, no transaction", () => {
    const s = compareScript("postgres", r, new Set(), PG_HEAD);
    expect(s).toContain(`-- Makes ${PG_HEAD.to} match ${PG_HEAD.from}`);
    expect(s).toContain("-- Nothing ticked yet.");
    expect(at(s, /^begin;$/i)).toBe(-1);
  });

  test("Supabase writes the same Postgres script", () => {
    const rs = compareSnapshots("supabase", "public", PG_FROM, PG_TO, PG_NAMES);
    expect(rs.changes.map((c) => c.id).sort()).toEqual(r.changes.map((c) => c.id).sort());
    const s = compareScript("supabase", rs, defaultTicks(rs), PG_HEAD);
    expect(at(s, /add value 'refunded'/i)).toBeLessThan(at(s, /^begin;$/i));
  });
});

// ---------- MySQL ----------

const myOrders = (side: "from" | "to") =>
  table(
    "orders",
    [col("id", "bigint", false, null, true), col("total", side === "from" ? "decimal(12,2)" : "decimal(10,2)", false)],
    `CREATE TABLE \`orders\` (\n  \`id\` bigint NOT NULL,\n  \`total\` ${side === "from" ? "decimal(12,2)" : "decimal(10,2)"} NOT NULL,\n  PRIMARY KEY (\`id\`)\n) ENGINE=InnoDB COMMENT='${side === "from" ? "Customer orders" : "Orders"}';`,
    { indexes: [idx("PRIMARY", "id", true, true)] },
  );

const MY_NAMES = { from: "shop_staging", to: "shop_prod" };
const MY_HEAD = { from: "shop_staging / shop / shop", to: "shop_prod / shop / shop" };
const my = () => compareSnapshots("mysql", "shop", snap({ tables: [myOrders("from")] }), snap({ tables: [myOrders("to")] }), MY_NAMES);

describe("mysql", () => {
  test("a changed column is a MODIFY", () => {
    const c = byId(my(), "orders:col:total");
    expect(c.sql.join("\n")).toMatch(/MODIFY COLUMN `total` decimal\(12,2\) NOT NULL/i);
  });

  test("a table COMMENT that differs is ALTER TABLE … COMMENT, section cmt", () => {
    const c = one(my(), "orders", "cmt");
    expect(c.sql.join("\n")).toMatch(/ALTER TABLE .*orders.* COMMENT\s*=\s*'Customer orders';/i);
  });

  test("a column comment that differs is a column change", () => {
    const withComment = (comment: string) =>
      table("orders", [{ ...col("id", "bigint", false, null, true), mysql: { extra: "", comment, charset: null, collation: null } }], `CREATE TABLE \`orders\` (\n  \`id\` bigint NOT NULL COMMENT '${comment}'\n);`);
    const r = compareSnapshots("mysql", "shop", snap({ tables: [withComment("Order id")] }), snap({ tables: [withComment("")] }), MY_NAMES);
    const c = byId(r, "orders:col:id");
    expect(c.sql.join("\n")).toMatch(/MODIFY COLUMN `id` .*COMMENT 'Order id'/i);
  });

  test("no transaction: one line saying each statement lands on its own", () => {
    const r = my();
    const s = compareScript("mysql", r, defaultTicks(r), MY_HEAD);
    expect(at(s, /^-- .*commits each statement as it runs/i)).toBeGreaterThan(-1);
    expect(at(s, /^begin;$/i)).toBe(-1);
    expect(at(s, /^commit;$/i)).toBe(-1);
  });
});

// ---------- SQLite ----------

describe("sqlite", () => {
  const ledger = (type: string) => table("ledger", [col("id", "integer", false, null, true), col("amount", type)], `CREATE TABLE ledger (\n  id integer NOT NULL PRIMARY KEY,\n  amount ${type}\n)`);
  const r = compareSnapshots("sqlite", "main", snap({ tables: [ledger("real")] }), snap({ tables: [ledger("integer")] }), { from: "a.db", to: "b.db" });

  test("a type change has no statement, and says why", () => {
    const c = byId(r, "ledger:col:amount");
    expect(c.sql).toEqual([]);
    expect(c.reason).toBeTruthy();
  });

  test("it isn't ticked by default and counts no statement", () => {
    const t = defaultTicks(r);
    expect(t.has("ledger:col:amount")).toBe(false);
    expect(statementCount(r, t)).toBe(0);
  });

  test("an added column still writes its ALTER", () => {
    const r2 = compareSnapshots(
      "sqlite",
      "main",
      snap({ tables: [table("ledger", [col("id", "integer", false, null, true), col("note", "text")], "CREATE TABLE ledger (id integer NOT NULL PRIMARY KEY, note text)")] }),
      snap({ tables: [table("ledger", [col("id", "integer", false, null, true)], "CREATE TABLE ledger (id integer NOT NULL PRIMARY KEY)")] }),
      { from: "a.db", to: "b.db" },
    );
    const c = byId(r2, "ledger:col:note");
    expect(c.sql.join("\n")).toMatch(/ADD COLUMN "note" text/i);
    const s = compareScript("sqlite", r2, defaultTicks(r2), { from: "a.db / main / main", to: "b.db / main / main" });
    expect(at(s, /^begin;$/i)).toBeGreaterThan(-1);
  });
});
