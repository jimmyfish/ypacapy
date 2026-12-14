// Tests for importing a CSV into a table (src/lib/importPlan.ts, T32): the file's columns (dataRows, fileColumns),
// matching them to the table's (autoMatch), the whole-file check per column (checkColumn), the statements, counts and
// the sequence move after the commit (importPlan, sequenceStays, movesSequence).
// Asserts on tones and stable substrings, not whole sentences, so the copy can move.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import type { TableColumn } from "../src/bindings/TableColumn";
import { autoMatch, checkColumn, dataRows, fileColumns, importPlan, movesSequence, sequenceStays, type CsvFile } from "../src/lib/importPlan";

// ---------- fixture helpers ----------

const col = (name: string, type: string, nullable = true, def: string | null = null, primary = false): TableColumn => ({ name, type, nullable, default: def, primary, references: null });

/** public.orders, as the preview has it */
const ORDERS: TableColumn[] = [
  col("id", "int8", false, "nextval('orders_id_seq'::regclass)", true),
  col("customer_id", "int8", true),
  col("status", "order_status", false, "'pending'::order_status"),
  col("total", "numeric(12,2)", false),
  col("currency", "char(3)", false, "'USD'::bpchar"),
  col("created_at", "timestamptz", false, "now()"),
];

/** a file; rows include the header row when header is on; lines are 1-based and consecutive unless given */
const file = (rows: string[][], header = true, lines?: number[], name = "orders-november.csv"): CsvFile => ({
  name,
  bytes: 1024,
  delim: ",",
  header,
  rows,
  lines: lines ?? rows.map((_, i) => i + 1),
});

const HEAD = ["id", "customer_id", "Status", "total", "currency", "placed_at"];
const ROWS = [
  ["20001", "3397", "paid", "48.20", "USD", "2026-11-30 09:12:44+07"],
  ["20002", "", "shipped", "129.90", "SGD", "2026-11-30 10:02:10+07"],
  ["20003", "3204", "refunded", "642.75", "USD", "2026-11-30 11:40:03+07"],
];
const NOV = file([HEAD, ...ROWS]);

const ENUM = ["pending", "paid", "shipped", "refunded"];

/** n data rows of a one-column file "id" */
const idFile = (n: number, name = "ids.csv") => file([["id"], ...Array.from({ length: n }, (_, i) => [String(i + 1)])], true, undefined, name);

const lower = (s: string) => s.toLowerCase();

// ---------- the file ----------

describe("dataRows / fileColumns", () => {
  test("with a header the first row is the names, not data", () => {
    expect(dataRows(NOV).rows).toEqual(ROWS);
    expect(fileColumns(NOV)).toEqual(HEAD);
  });

  test("without a header every row is data and the columns are numbered", () => {
    const f = file(ROWS, false);
    expect(dataRows(f).rows).toEqual(ROWS);
    expect(fileColumns(f)).toEqual(["Column 1", "Column 2", "Column 3", "Column 4", "Column 5", "Column 6"]);
  });
});

// ---------- matching ----------

describe("autoMatch", () => {
  test("names match ignoring case; placed_at isn't guessed for created_at", () => {
    expect(autoMatch(ORDERS, NOV)).toEqual([0, 1, 2, 3, 4, -1]);
  });

  test("spaces and underscores don't matter", () => {
    const f = file([["Customer ID", "ID"], ["1", "2"]]);
    expect(autoMatch(ORDERS, f).slice(0, 2)).toEqual([1, 0]);
  });

  test("file columns in another order still go to the right table column", () => {
    const f = file([["total", "id"], ["1.00", "5"]]);
    expect(autoMatch(ORDERS, f)).toEqual([1, -1, -1, 0, -1, -1]);
  });

  test("without a header the columns go by position", () => {
    const f = file([["1", "2", "paid"]], false);
    expect(autoMatch(ORDERS, f)).toEqual([0, 1, 2, -1, -1, -1]);
  });
});

// ---------- the check ----------

describe("checkColumn", () => {
  const opts = { emptyAs: "null" as const };
  // enum labels go with the enum column only, as the dialog passes them
  const optsOf = (c: TableColumn) => (c.name === "status" ? { ...opts, enumValues: ENUM } : opts);

  test("a good column is ok", () => {
    expect(checkColumn("postgres", ORDERS[0], 0, NOV, optsOf(ORDERS[0])).tone).toBe("ok");
    expect(checkColumn("postgres", ORDERS[3], 3, NOV, optsOf(ORDERS[3])).tone).toBe("ok");
    expect(checkColumn("postgres", ORDERS[4], 4, NOV, optsOf(ORDERS[4])).tone).toBe("ok");
  });

  test("left out with a default: info", () => {
    expect(checkColumn("postgres", ORDERS[5], -1, NOV, optsOf(ORDERS[5])).tone).toBe("info");
  });

  test("left out, nullable: not an error", () => {
    expect(checkColumn("postgres", ORDERS[1], -1, NOV, optsOf(ORDERS[1])).tone).not.toBe("err");
  });

  test("left out, not null, no default: err", () => {
    expect(checkColumn("postgres", ORDERS[3], -1, NOV, optsOf(ORDERS[3])).tone).toBe("err");
  });

  test("a whole-number column with text: err naming the first line", () => {
    const f = file([["id"], ["1"], ["2"], ["abc"]]);
    const r = checkColumn("postgres", ORDERS[0], 0, f, optsOf(ORDERS[0]));
    expect(r.tone).toBe("err");
    expect(r.text).toMatch(/\b4\b/);
  });

  test("the line is the file's line, not the row index (a multi-line cell before it)", () => {
    const f = file([["id", "note"], ["1", "a\nb"], ["x", "c"]], true, [1, 2, 4]);
    const r = checkColumn("postgres", ORDERS[0], 0, f, optsOf(ORDERS[0]));
    expect(r.tone).toBe("err");
    expect(r.text).toMatch(/\b4\b/);
  });

  test("a numeric column with a decimal comma: err", () => {
    const f = file([["total"], ["1.299,00"]]);
    expect(checkColumn("postgres", ORDERS[3], 0, f, optsOf(ORDERS[3])).tone).toBe("err");
  });

  test("an enum label that isn't there: err", () => {
    const f = file([["status"], ["paid"], ["lost"]]);
    const r = checkColumn("postgres", ORDERS[2], 0, f, optsOf(ORDERS[2]));
    expect(r.tone).toBe("err");
    expect(r.text).toMatch(/\b3\b/);
  });

  test("empty cells in a nullable int column: ok", () => {
    expect(checkColumn("postgres", ORDERS[1], 1, NOV, optsOf(ORDERS[1])).tone).toBe("ok");
  });

  test("an empty cell in a not-null column: err", () => {
    const f = file([["total"], ["1.00"], [""]]);
    expect(checkColumn("postgres", ORDERS[3], 0, f, optsOf(ORDERS[3])).tone).toBe("err");
  });

  test("char(3) with four characters: err", () => {
    const f = file([["currency"], ["USD"], ["SGDX"]]);
    const r = checkColumn("postgres", ORDERS[4], 0, f, optsOf(ORDERS[4]));
    expect(r.tone).toBe("err");
    expect(r.text).toMatch(/\b3\b/);
  });

  test("header off while the first row is the names: err on line 1", () => {
    const f = file([HEAD, ...ROWS], false);
    const r = checkColumn("postgres", ORDERS[0], 0, f, optsOf(ORDERS[0]));
    expect(r.tone).toBe("err");
    expect(r.text).toMatch(/\b1\b/);
    expect(r.text).toContain("Is it a header?");
  });

  test("a bad value past line 1 with the header on gets no header hint", () => {
    const f = file([["id"], ["1"], ["abc"]]);
    expect(checkColumn("postgres", ORDERS[0], 0, f, optsOf(ORDERS[0])).text).not.toContain("header");
  });
});

// ---------- the plan ----------

const T = { schema: "public", table: "orders" };

describe("importPlan", () => {
  test("1,201 rows in batches of 500: three statements, counts 500, 500, 201", () => {
    const p = importPlan("postgres", T, [ORDERS[0]], [0], idFile(1201), "null", 500);
    expect(p.statements.length).toBe(3);
    expect(p.counts).toEqual([500, 500, 201]);
    expect(p.rows).toBe(1201);
  });

  test("the default batch is 500", () => {
    const p = importPlan("postgres", T, [ORDERS[0]], [0], idFile(1201), "null");
    expect(p.counts).toEqual([500, 500, 201]);
  });

  test("postgres: insert into the qualified table, only picked columns in table order", () => {
    // file columns in another order than the table's; currency and created_at left out
    const f = file([["total", "Status", "id", "customer_id"], ["48.20", "paid", "20001", "3397"]]);
    const p = importPlan("postgres", T, ORDERS, [2, 3, 1, 0, -1, -1], f, "null");
    const s = p.statements[0];
    expect(s.startsWith('insert into "public"."orders"')).toBe(true);
    const list = s.slice('insert into "public"."orders"'.length).match(/^\s*\(([^)]*)\)/);
    expect(list).not.toBeNull();
    expect(list![1].split(",").map((x) => x.trim())).toEqual(['"id"', '"customer_id"', '"status"', '"total"']);
    expect(s).not.toContain('"currency"');
    expect(s).not.toContain('"created_at"');
    expect(s).toContain("20001");
    expect(s).toContain("paid");
  });

  test("single quotes in values are doubled", () => {
    const cols = [col("name", "text")];
    const f = file([["name"], ["O'Brien"]]);
    const p = importPlan("postgres", T, cols, [0], f, "null");
    expect(p.statements[0]).toContain("'O''Brien'");
  });

  test("an empty cell goes in as null when emptyAs is null, as '' when text", () => {
    const cols = [col("id", "int8"), col("note", "text")];
    const f = file([["id", "note"], ["1", ""]]);
    expect(lower(importPlan("postgres", T, cols, [0, 1], f, "null").statements[0])).toContain("null");
    expect(importPlan("postgres", T, cols, [0, 1], f, "text").statements[0]).toContain("''");
  });

  test("oracle: insert all … select 1 from dual", () => {
    const p = importPlan("oracle", { schema: "SHOP", table: "ORDERS" }, [ORDERS[0]], [0], idFile(3), "null");
    expect(p.statements.length).toBe(1);
    const s = lower(p.statements[0]);
    expect(s.startsWith("insert all")).toBe(true);
    expect(s.trimEnd().endsWith("select 1 from dual")).toBe(true);
  });

  test("sql server: picking the identity key wraps the insert in identity_insert on and off", () => {
    const id: TableColumn = { ...col("id", "int", false, null, true), identity: true };
    const p = importPlan("mssql", { schema: "dbo", table: "orders" }, [id], [0], idFile(3), "null");
    const all = lower(p.statements.join("\n"));
    expect(all).toMatch(/set identity_insert [^\n;]*orders[^\n;]* on/);
    expect(all).toMatch(/set identity_insert [^\n;]*orders[^\n;]* off/);
    expect(all.indexOf(" on")).toBeLessThan(all.lastIndexOf(" off"));
  });

  test("sql server: no identity column picked, no identity_insert", () => {
    const cols = [col("name", "nvarchar(50)")];
    const p = importPlan("mssql", { schema: "dbo", table: "orders" }, cols, [0], file([["name"], ["a"]]), "null");
    expect(lower(p.statements.join("\n"))).not.toContain("identity_insert");
  });

  test("postgres: a picked id fed by nextval moves its sequence after the commit", () => {
    const p = importPlan("postgres", T, ORDERS, [0, 1, 2, 3, 4, -1], NOV, "null");
    expect(p.afterCommit).not.toBeNull();
    expect(p.afterCommit!).toContain("setval");
    expect(p.afterCommit!).toContain("pg_sequence_last_value");
  });

  test("postgres: the id left out, nothing to move", () => {
    const p = importPlan("postgres", T, ORDERS, [-1, 1, 2, 3, 4, -1], NOV, "null");
    expect(p.afterCommit).toBeNull();
  });

  test("supabase moves it like postgres", () => {
    const p = importPlan("supabase", T, ORDERS, [0, 1, 2, 3, 4, -1], NOV, "null");
    expect(p.afterCommit).toContain("setval");
  });

  test("cockroach: setval without pg_sequence_last_value", () => {
    const p = importPlan("cockroach", T, ORDERS, [0, 1, 2, 3, 4, -1], NOV, "null");
    expect(p.afterCommit).not.toBeNull();
    expect(p.afterCommit!).toContain("setval");
    expect(p.afterCommit!).not.toContain("pg_sequence_last_value");
  });

  test("mysql moves its own: no afterCommit", () => {
    const cols = [col("id", "bigint", false, null, true)];
    const p = importPlan("mysql", { schema: "shop", table: "orders" }, cols, [0], idFile(3), "null");
    expect(p.afterCommit).toBeNull();
    expect(p.statements[0].startsWith("insert into `shop`.`orders`")).toBe(true);
  });

  test("the summary names the row count and the file", () => {
    const p = importPlan("postgres", T, [ORDERS[0]], [0], idFile(1201, "orders-november.csv"), "null");
    expect(p.summary).toMatch(/1,?201/);
    expect(p.summary).toContain("orders-november.csv");
  });
});

// ---------- sequences ----------

describe("sequenceStays / movesSequence", () => {
  test("oracle and duckdb leave theirs behind; the rest don't", () => {
    expect(sequenceStays("oracle")).toBe(true);
    expect(sequenceStays("duckdb")).toBe(true);
    for (const e of ["postgres", "supabase", "cockroach", "mysql", "mariadb", "sqlite", "mssql"] as const) expect(sequenceStays(e)).toBe(false);
  });

  test("a postgres-family integer column defaulting to nextval", () => {
    const id = ORDERS[0];
    expect(movesSequence("postgres", id)).toBe(true);
    expect(movesSequence("supabase", id)).toBe(true);
    expect(movesSequence("cockroach", id)).toBe(true);
    expect(movesSequence("postgres", col("id", "integer", false, "NEXTVAL('s'::regclass)"))).toBe(true);
  });

  test("not without nextval, not on a text column, not on other engines", () => {
    expect(movesSequence("postgres", col("n", "int8", false, "0"))).toBe(false);
    expect(movesSequence("postgres", col("n", "int8", true, null))).toBe(false);
    expect(movesSequence("postgres", col("code", "text", false, "nextval('s')"))).toBe(false);
    expect(movesSequence("mysql", ORDERS[0])).toBe(false);
    expect(movesSequence("mssql", ORDERS[0])).toBe(false);
  });
});
