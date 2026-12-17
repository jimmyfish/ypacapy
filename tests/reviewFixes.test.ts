// Tests for the review fixes: a CSV import into a Postgres enum column (trimmed, empty is null), identity ids on the
// Postgres family (overriding system value), how a :name value goes in per engine (N'' on SQL Server, \ doubled on
// ClickHouse and MySQL), and schema compare across two differently named schemas (an enum is the same type when only
// its schema differs; a created one lands in To's schema).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import type { SchemaSnapshot } from "../src/bindings/SchemaSnapshot";
import type { TableColumn } from "../src/bindings/TableColumn";
import { compareScript, compareSnapshots, defaultTicks } from "../src/lib/compare";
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
