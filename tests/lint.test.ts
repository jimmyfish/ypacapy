// Tests for the SQL editor's mistake marks (src/lib/lint.ts): misspelt keywords, tables and columns the catalog
// doesn't know (with the closest name as a fix), wrong enum labels, and where a server error points in the editor.
// Precision matters as much as recall: aliases, CTEs, functions, subqueries, placeholders and anything not loaded
// yet must stay unmarked.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import type { Source } from "../src/lib/complete";
import { serverSpot, sqlMistakes } from "../src/lib/lint";
import type { RunError } from "../src/bindings/RunError";

const LABELS = ["pending", "paid", "shipped", "refunded", "cancelled"];

/** postgres, schema public with orders, customers and audit_trails loaded; columns read for orders and customers
 *  only. Schema audit exists but its tables aren't loaded (tables() gives undefined). */
const src: Source = {
  engine: "postgres",
  schema: "public",
  schemas: ["public", "audit"],
  tables: (schema) =>
    schema === "public"
      ? [
          { name: "orders", kind: "table", estimate: null },
          { name: "customers", kind: "table", estimate: null },
          { name: "audit_trails", kind: "table", estimate: null },
        ]
      : undefined,
  columns: (schema, table) => {
    if (schema !== "public") return undefined;
    if (table === "orders")
      return {
        state: "loaded",
        cols: [
          { name: "id", type: "int8", primary: true },
          { name: "total", type: "numeric", primary: false },
          { name: "status", type: "order_status", primary: false, enumValues: LABELS },
          { name: "customer_id", type: "int8", primary: false },
        ],
      } as ReturnType<Source["columns"]>;
    if (table === "customers")
      return {
        state: "loaded",
        cols: [
          { name: "id", type: "int8", primary: true },
          { name: "name", type: "text", primary: false },
          { name: "email", type: "text", primary: false },
        ],
      } as ReturnType<Source["columns"]>;
    return undefined;
  },
};

const marks = (text: string, s: Source = src) => sqlMistakes(text, s);

/** a failed run as the Rust side sends it; at: the server's position in characters from 0 */
const runError = (message: string, at?: number): RunError => ({
  title: "Query failed",
  says: `ERROR:  ${message}`,
  message,
  hint: null,
  ms: 3,
  ...(at === undefined ? {} : { at }),
});

/** the code point offset of a JS string index, the way Postgres counts */
const chars = (s: string, i: number) => [...s.slice(0, i)].length;

describe("keyword marks", () => {
  test("FRM in the owner's example is one keyword mistake, fix FROM", () => {
    const text = "SELECT * FRM audit_trails LIMIT 100 offset 200;";
    const ms = marks(text);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "keyword", word: "FRM", fix: "FROM" });
    expect(text.slice(ms[0].from, ms[0].to)).toBe("FRM");
  });

  test("SLECT at the start is a keyword mistake, fix SELECT", () => {
    const text = "SLECT id FROM orders";
    const ms = marks(text);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "keyword", word: "SLECT", fix: "SELECT" });
    expect(text.slice(ms[0].from, ms[0].to)).toBe("SLECT");
  });

  test("lowercase slect keeps its case: fix select", () => {
    const ms = marks("slect id from orders");
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "keyword", word: "slect", fix: "select" });
  });

  test("frm before a known table is a keyword mistake, fix from", () => {
    const text = "select id frm orders";
    const ms = marks(text);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "keyword", word: "frm", fix: "from" });
    expect(text.slice(ms[0].from, ms[0].to)).toBe("frm");
  });
});

describe("table marks", () => {
  test("oders is not a table in public: fix orders", () => {
    const text = "select * from oders";
    const ms = marks(text);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "table", word: "oders", schema: "public", fix: "orders" });
    expect(text.slice(ms[0].from, ms[0].to)).toBe("oders");
  });

  test("ordrs_archive_2019 is nowhere near a table: marked with fix null", () => {
    const ms = marks("select * from ordrs_archive_2019");
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "table", word: "ordrs_archive_2019", schema: "public", fix: null });
  });
});

describe("column marks", () => {
  test("totl in the select list is not a column of orders: fix total", () => {
    const text = "select id, totl from orders";
    const ms = marks(text);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "column", word: "totl", table: "orders", fix: "total" });
    expect(text.slice(ms[0].from, ms[0].to)).toBe("totl");
  });

  test("o.totl marks only totl, not the alias", () => {
    const text = "select o.totl from orders o";
    const ms = marks(text);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "column", word: "totl", table: "orders", fix: "total" });
    expect(text.slice(ms[0].from, ms[0].to)).toBe("totl");
  });
});

describe("enum marks", () => {
  test("'refundd' compared with o.status is one enum mistake, fix refunded", () => {
    const text = "select * from orders o where o.status = 'refundd'";
    const ms = marks(text);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ kind: "enum", value: "refundd", type: "order_status", fix: "refunded" });
    expect(text.slice(ms[0].from, ms[0].to)).toContain("refundd");
  });
});

describe("no marks", () => {
  test("a table in a schema whose tables aren't loaded (audit.order_events_old)", () => {
    expect(marks("select * from audit.order_events_old")).toEqual([]);
  });

  test("a select-list alias used in order by", () => {
    expect(marks("select id as n from orders order by n")).toEqual([]);
  });

  test("a CTE name used as a table", () => {
    expect(marks("with x as (select id from orders) select * from x")).toEqual([]);
  });

  test("a function in from with an alias (generate_series)", () => {
    expect(marks("select * from generate_series(1, 3) g")).toEqual([]);
  });

  test("function calls in the select list (count, coalesce)", () => {
    expect(marks("select count(*), coalesce(total, 0) from orders")).toEqual([]);
  });

  test("a subquery's column through its alias", () => {
    expect(marks("select t.a from (select 1 as a) t")).toEqual([]);
  });

  test("placeholders :id and $1", () => {
    expect(marks("select id from orders where id = :id and total > $1")).toEqual([]);
  });

  test("a join with aliases on both tables", () => {
    expect(marks("select o.id, c.name from orders o join customers c on c.id = o.customer_id")).toEqual([]);
  });

  test("a cast (total::text)", () => {
    expect(marks("select total::text from orders")).toEqual([]);
  });

  test("the owner's example spelt right", () => {
    expect(marks("SELECT * FROM orders LIMIT 100 OFFSET 200;")).toEqual([]);
  });

  test("a column of a table whose columns aren't loaded (audit_trails)", () => {
    expect(marks("select whatever from audit_trails")).toEqual([]);
  });

  test("a non-SQL engine (mongo) marks nothing", () => {
    expect(marks("SLECT totl FRM oders", { ...src, engine: "mongo" })).toEqual([]);
  });
});

describe("order", () => {
  test("two mistakes come sorted by from (totl then 'refundd')", () => {
    const text = "select totl from orders where status = 'refundd'";
    const ms = marks(text);
    expect(ms).toHaveLength(2);
    expect(ms.map((m) => m.kind)).toEqual(["column", "enum"]);
    expect(ms[0].from).toBeLessThan(ms[1].from);
    expect(text.slice(ms[0].from, ms[0].to)).toBe("totl");
    expect(text.slice(ms[1].from, ms[1].to)).toContain("refundd");
  });

  test("a misspelt first word leaves the columns unjudged (SLECT totl): only the keyword", () => {
    expect(marks("SLECT totl from orders").map((m) => m.kind)).toEqual(["keyword"]);
  });
});

describe("serverSpot", () => {
  test("postgres: at points at >> and the spot covers it with the error's message", () => {
    const text = "select id, total\nfrom orders\nwhere total >> 100;";
    const i = text.indexOf(">>");
    const err = runError("operator does not exist: numeric >> integer", chars(text, i));
    const spot = serverSpot(text, text, err, "postgres");
    expect(spot).not.toBeNull();
    expect(spot!.from).toBe(i);
    expect(text.slice(spot!.from, spot!.to)).toBe(">>");
    expect(spot!.message).toBe(err.message);
  });

  test("postgres: ran is the statement at the cursor further down, so offsets shift by where it starts", () => {
    const ran = "select id, total\nfrom orders\nwhere total >> 100;";
    const text = `select 1;\n\n${ran}`;
    const base = text.indexOf(ran);
    const err = runError("operator does not exist: numeric >> integer", chars(ran, ran.indexOf(">>")));
    const spot = serverSpot(text, ran, err, "postgres");
    expect(spot).not.toBeNull();
    expect(spot!.from).toBe(base + ran.indexOf(">>"));
    expect(text.slice(spot!.from, spot!.to)).toBe(">>");
  });

  test("postgres: at counts the emoji as one character, the spot still covers >> in JS indices", () => {
    const text = "select 'é😀', x >> 1";
    const i = text.indexOf(">>");
    const at = chars(text, i);
    expect(at).toBe(i - 1); // the emoji is two UTF-16 units, one character
    const spot = serverSpot(text, text, runError("operator does not exist: unknown >> integer", at), "postgres");
    expect(spot).not.toBeNull();
    expect(spot!.from).toBe(i);
    expect(text.slice(spot!.from, spot!.to)).toBe(">>");
  });

  test("postgres: ran is no longer in the editor text (edited since): null", () => {
    const ran = "select id from orders where total >> 100";
    const text = "select id from orders where total > 100";
    const err = runError("operator does not exist: numeric >> integer", ran.indexOf(">>"));
    expect(serverSpot(text, ran, err, "postgres")).toBeNull();
  });

  test("postgres: an error without at gives null", () => {
    const text = "select id from orders";
    expect(serverSpot(text, text, runError("permission denied for table orders"), "postgres")).toBeNull();
  });

  test("mysql: the near '...' text points at FRM", () => {
    const text = "SELECT * FRM audit_trails LIMIT 100 offset 200;";
    const err = runError(
      "You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version for the right syntax to use near 'FRM audit_trails LIMIT 100 offset 200' at line 1",
    );
    const spot = serverSpot(text, text, err, "mysql");
    expect(spot).not.toBeNull();
    expect(text.slice(spot!.from, spot!.to)).toBe("FRM");
  });

  test("sqlite gives null", () => {
    const text = "SELECT * FRM audit_trails LIMIT 100 offset 200;";
    expect(serverSpot(text, text, runError('near "FRM": syntax error'), "sqlite")).toBeNull();
  });
});
