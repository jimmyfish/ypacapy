// Tests for the review fixes: a CSV import into a Postgres enum column (trimmed, empty is null), identity ids on the
// Postgres family (overriding system value), how a :name value goes in per engine (N'' on SQL Server, \ doubled on
// ClickHouse and MySQL), and schema compare across two differently named schemas (an enum is the same type when only
// its schema differs; a created one lands in To's schema).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import type { SchemaSnapshot } from "../src/bindings/SchemaSnapshot";
import type { TableColumn } from "../src/bindings/TableColumn";
import type { TableIndex } from "../src/bindings/TableIndex";
import { compareScript, compareSnapshots, defaultTicks } from "../src/lib/compare";
import { completeContext, tokens, unquote, type Source } from "../src/lib/complete";
import { PG_SQL, TSQL, runs } from "../src/lib/dialect";
import { scalarText } from "../src/lib/docCards";
import { deleteCommand, insertCommand, invalid, newField, toField, updateCommand } from "../src/lib/docEdit";
import { checkColumn, importPlan, type CsvFile } from "../src/lib/importPlan";
import { goesIn, type SqlVar } from "../src/lib/vars";

// ---------- fixture helpers ----------

const col = (name: string, type: string, nullable = true, def: string | null = null, primary = false): TableColumn => ({ name, type, nullable, default: def, primary, references: null });

/** a file; rows include the header row; lines are 1-based and consecutive */
const file = (rows: string[][], name = "orders.csv"): CsvFile => ({ name, bytes: 1024, delim: ",", header: true, rows, lines: rows.map((_, i) => i + 1) });

const T = { schema: "public", table: "orders" };
const lower = (s: string) => s.toLowerCase();

/** a plain `:name` var, for goesIn */
const plain = (name: string): SqlVar => ({ name, raw: false, key: `:${name}`, uses: [] });

const snap = (s: Partial<SchemaSnapshot>): SchemaSnapshot => ({ tables: [], views: [], routines: [], enums: [], ...s });

// ---------- import: a Postgres enum column ----------

describe("importPlan: an enum column with its labels", () => {
  const status = col("status", "order_status", true);
  const enumValues = { status: ["shipped", "refunded"] };
  const f = file([["status"], [" shipped"], [""]]);

  test("a label with a space around it goes in trimmed", () => {
    const s = importPlan("postgres", T, [status], [0], f, "text", 500, enumValues).statements.join("\n");
    expect(s).toContain("'shipped'");
    expect(s).not.toContain("' shipped'");
  });

  test("an empty cell goes in as null even when emptyAs is text, as checkColumn says", () => {
    const s = lower(importPlan("postgres", T, [status], [0], f, "text", 500, enumValues).statements.join("\n"));
    expect(s).toContain("null");
    expect(s).not.toContain("''");
    const c = checkColumn("postgres", status, 0, f, { emptyAs: "text", enumValues: enumValues.status });
    expect(c.tone).toBe("ok");
    expect(c.text).toContain("null");
  });
});

// ---------- import: identity ids on the Postgres family ----------

describe("importPlan: identity column, overriding system value", () => {
  const id: TableColumn = { ...col("id", "int8", false, null, true), identity: true };
  const ids = file([["id"], ["1"], ["2"]]);

  for (const engine of ["postgres", "supabase", "cockroach"] as const) {
    test(`${engine}: a picked identity column writes overriding system value before values`, () => {
      const s = lower(importPlan(engine, T, [id], [0], ids, "null").statements[0]);
      expect(s).toMatch(/^insert into [^(]*\([^)]*\) overriding system value values /);
    });

    test(`${engine}: no identity column, no overriding`, () => {
      const s = lower(importPlan(engine, T, [col("id", "int8", false, null, true)], [0], ids, "null").statements[0]);
      expect(s).not.toContain("overriding");
    });
  }

  test("mysql never writes overriding", () => {
    const s = lower(importPlan("mysql", { schema: "shop", table: "orders" }, [id], [0], ids, "null").statements.join("\n"));
    expect(s).not.toContain("overriding");
  });
});

// ---------- vars: how a text value goes in per engine ----------

describe("goesIn: text per engine", () => {
  test("sql server: non-ASCII text goes in as N''", () => {
    expect(goesIn(plain("s"), { value: "東京" }, "mssql")).toMatchObject({ kind: "sql", text: "N'東京'" });
  });

  test("clickhouse: a backslash is doubled", () => {
    expect(goesIn(plain("s"), { value: "C:\\temp" }, "clickhouse")).toMatchObject({ kind: "sql", text: "'C:\\\\temp'" });
  });

  test("mysql: a backslash is still doubled", () => {
    expect(goesIn(plain("s"), { value: "a\\b" }, "mysql")).toMatchObject({ kind: "sql", text: "'a\\\\b'" });
  });

  test("postgres: plain quoting, quote doubled, unchanged", () => {
    expect(goesIn(plain("s"), { value: "it's" }, "postgres")).toEqual({ kind: "sql", text: "'it''s'", how: "text" });
  });
});

// ---------- compare: enums across differently named schemas ----------

describe("compareSnapshots: an enum in From's schema vs To's", () => {
  const NAMES = { from: "shop_staging", to: "shop_prod" };
  const HEAD = { from: "shop_staging / shop / staging", to: "shop_prod / shop / prod" };
  const staging = snap({ enums: [{ name: "staging.order_status", values: ["a", "b"] }] });

  test("the same enum in both, schemas apart: no change", () => {
    const r = compareSnapshots("postgres", "prod", staging, snap({ enums: [{ name: "prod.order_status", values: ["a", "b"] }] }), NAMES);
    const cs = r.changes.filter((c) => c.obj.includes("order_status"));
    expect(cs).toEqual([]);
    expect(compareScript("postgres", r, defaultTicks(r), HEAD)).not.toMatch(/(create|drop) type/i);
  });

  test("To lacks it: the script creates it in To's schema, not From's", () => {
    const r = compareSnapshots("postgres", "prod", staging, snap({}), NAMES);
    const cs = r.changes.filter((c) => c.obj.includes("order_status"));
    expect(cs.length).toBe(1);
    expect(cs[0].drop).toBeFalsy();
    const sql = cs[0].sql.join("\n");
    expect(sql).toMatch(/create type "?prod"?\."?order_status"? as enum \('a', 'b'\)/i);
    expect(sql).not.toContain("staging");
    const script = compareScript("postgres", r, defaultTicks(r), HEAD);
    expect(script).toMatch(/create type "?prod"?\."?order_status"?/i);
    expect(script).not.toMatch(/create type "?staging"?\./i);
  });
});

// ---------- dialect & complete: T-SQL bracketed identifiers ----------

describe("T-SQL bracketed identifiers in dialect and complete", () => {
  test("runs keeps [Order Details] and escaped [a]]b] as single table tokens", () => {
    expect(runs("select * from [Order Details]", TSQL.keywords)).toContainEqual(["q-tb", "[Order Details]"]);
    expect(runs("select * from [a]]b]", TSQL.keywords)).toContainEqual(["q-tb", "[a]]b]"]);
  });

  test("only SQL Server reads [ … ] as a name: elsewhere it's a subscript or a list", () => {
    expect(runs("select arr[1] from t", PG_SQL.keywords).map(([, t]) => t)).not.toContain("[1]");
    expect(runs("select arr[1] from t").map(([, t]) => t)).not.toContain("[1]");
    expect(tokens("select arr[1]", PG_SQL.keywords).map((k) => k.t)).not.toContain("[1]");
  });

  test("unquote strips brackets and unescapes ]]", () => {
    expect(unquote("[Order Details]")).toBe("Order Details");
    expect(unquote("[a]]b]")).toBe("a]b");
  });

  test("tokens keeps bracketed identifiers intact", () => {
    const toks = tokens("select [Order Details].[a]]b] from [Order Details]", TSQL.keywords).map((k) => k.t);
    expect(toks).toEqual(["select", "[Order Details]", ".", "[a]]b]", "from", "[Order Details]"]);
  });

  test("completeContext resolves columns on bracketed table names", () => {
    const mssqlSrc: Source = {
      engine: "mssql",
      schema: "dbo",
      schemas: ["dbo"],
      tables: (s) => (s === "dbo" ? [{ name: "Order Details", kind: "table", estimate: null }, { name: "a]b", kind: "table", estimate: null }] : undefined),
      columns: () => undefined,
    };

    const q1 = "select * from [Order Details] where [Order Details].";
    const ctx1 = completeContext(q1, q1.length, mssqlSrc);
    expect(ctx1?.mode).toBe("columns");
    if (ctx1?.mode === "columns") {
      expect(ctx1.tables).toEqual([{ schema: "dbo", table: "Order Details", alias: null, known: true }]);
    }

    const q2 = "select * from [a]]b] where [a]]b].";
    const ctx2 = completeContext(q2, q2.length, mssqlSrc);
    expect(ctx2?.mode).toBe("columns");
    if (ctx2?.mode === "columns") {
      expect(ctx2.tables).toEqual([{ schema: "dbo", table: "a]b", alias: null, known: true }]);
    }
  });
});

// ---------- docEdit: integer bounds and collection access ----------

describe("docEdit: int32/int64 bounds and collection names", () => {
  test("int32 accepts INT32_MIN (-2147483648) and rejects -2147483649", () => {
    expect(invalid({ ...newField("n"), type: "int32", text: "-2147483648" })).toBeNull();
    expect(invalid({ ...newField("n"), type: "int32", text: "2147483647" })).toBeNull();
    expect(invalid({ ...newField("n"), type: "int32", text: "-2147483649" })).not.toBeNull();
    expect(invalid({ ...newField("n"), type: "int32", text: "2147483648" })).not.toBeNull();
  });

  test("int64 accepts i64::MAX (9223372036854775807) and rejects 9223372036854775808", () => {
    expect(invalid({ ...newField("n"), type: "int64", text: "9223372036854775807" })).toBeNull();
    expect(invalid({ ...newField("n"), type: "int64", text: "-9223372036854775808" })).toBeNull();
    expect(invalid({ ...newField("n"), type: "int64", text: "9223372036854775808" })).not.toBeNull();
    expect(invalid({ ...newField("n"), type: "int64", text: "-9223372036854775809" })).not.toBeNull();
  });

  test("collection names reuse mongoColl (valid $ dot-access, db.getCollection for db methods/hyphens)", () => {
    const f = { ...newField("a"), text: "1" };
    expect(deleteCommand("my$coll", 1)).toMatch(/^db\.my\$coll\.deleteOne\(/);
    expect(insertCommand("my-coll", [f])).toMatch(/^db\.getCollection\("my-coll"\)\.insertOne\(/);
    expect(deleteCommand("getCollection", 1)).toMatch(/^db\.getCollection\("getCollection"\)\.deleteOne\(/);
    expect(updateCommand("runCommand", 1, [f])).toMatch(/^db\.getCollection\("runCommand"\)\.updateOne\(/);
  });
});

// ---------- docCards: scalarText escaping ----------

describe("docCards: scalarText escapes edited strings", () => {
  test("escapes single quotes, backslashes, and newlines in edited string values", () => {
    const edited = { ...toField("note", "before"), text: "it's a\\b\nline2" };
    expect(scalarText(edited)).toBe("'it\\'s a\\\\b\\nline2'");
  });
});

// ---------- compare: colon in table names & MSSQL XACT_ABORT ----------

describe("compare: colon table drop ordering and MSSQL XACT_ABORT", () => {
  const NAMES = { from: "staging", to: "prod" };
  const HEAD = { from: "staging / db / public", to: "prod / db / public" };
  const idx = (name: string, columns: string): TableIndex => ({ name, columns, method: "btree", unique: false, primary: false });

  test("table names containing ':' preserve drop ordering (idx before col before table)", () => {
    const id = col("id", "int8", false, null, true);
    const extra = col("extra", "text", true);
    const from = snap({
      tables: [{ name: "a:b", kind: "table", ddl: 'create table "a:b" (id int8 primary key);', info: { columns: [id], indexes: [], foreignKeys: [] } }],
    });
    const to = snap({
      tables: [
        {
          name: "a:b",
          kind: "table",
          ddl: 'create table "a:b" (id int8 primary key, extra text);',
          info: { columns: [id, extra], indexes: [idx("ab_extra_idx", "extra")], foreignKeys: [] },
        },
        { name: "c:d", kind: "table", ddl: 'create table "c:d" (id int8 primary key);', info: { columns: [id], indexes: [], foreignKeys: [] } },
      ],
    });

    const r = compareSnapshots("postgres", "public", from, to, NAMES);
    const all = new Set(r.changes.map((c) => c.id));
    const script = compareScript("postgres", r, all, HEAD);
    const lines = script.split("\n");
    const dropIdxLine = lines.findIndex((l) => /drop index/i.test(l) && l.includes("ab_extra_idx"));
    const dropColLine = lines.findIndex((l) => /drop column/i.test(l) && l.includes("extra"));
    const dropTblLine = lines.findIndex((l) => /drop table/i.test(l) && l.includes("c:d"));

    expect(dropIdxLine).toBeGreaterThan(-1);
    expect(dropColLine).toBeGreaterThan(dropIdxLine);
    expect(dropTblLine).toBeGreaterThan(dropColLine);
  });

  test("MSSQL compareScript includes SET XACT_ABORT ON", () => {
    const id = col("id", "bigint", false, null, true);
    const from = snap({
      tables: [{ name: "orders", kind: "table", ddl: "create table [dbo].[orders] ([id] bigint primary key);", info: { columns: [id], indexes: [], foreignKeys: [] } }],
    });
    const r = compareSnapshots("mssql", "dbo", from, snap({}), NAMES);
    const script = compareScript("mssql", r, defaultTicks(r), { from: "staging / shop / dbo", to: "prod / shop / dbo" });
    expect(script).toMatch(/set\s+xact_abort\s+on/i);
  });
});
