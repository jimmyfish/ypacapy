// Tests for the column editor's Type list (T29): typeRows in src/lib/colTypes.ts, over the PostgreSQL and MySQL lists.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { typeRows } from "../src/lib/colTypes";
import { MY_TYPES, PG_TYPES } from "../src/lib/engine/kit";

const names = (rows: { name: string }[]) => rows.map((r) => r.name);

describe("typeRows", () => {
  test("nothing typed lists every type, in the engine's order", () => {
    expect(names(typeRows(PG_TYPES, "", ""))).toHaveLength(PG_TYPES.length);
    expect(typeRows(PG_TYPES, "", "")[0].name).toBe("smallint");
  });

  test("the catalog's spelling ticks the type: bigint and timestamp with time zone", () => {
    expect(typeRows(PG_TYPES, "", "bigint").filter((r) => r.current).map((r) => r.name)).toEqual(["bigint"]);
    expect(typeRows(PG_TYPES, "", "timestamp with time zone").filter((r) => r.current).map((r) => r.name)).toEqual(["timestamptz"]);
    expect(typeRows(PG_TYPES, "", "INT8").find((r) => r.current)?.name).toBe("bigint");
  });

  test("typing the other spelling finds the type and shows that spelling beside it", () => {
    const rows = typeRows(PG_TYPES, "int8", "int8");
    expect(names(rows)).toEqual(["bigint"]);
    expect(rows[0].also).toBe("int8");
  });

  test("prefix matches come first, then the ones that contain the text", () => {
    expect(names(typeRows(PG_TYPES, "time", ""))).toEqual(["time", "timestamp", "timestamptz"]);
    expect(names(typeRows(MY_TYPES, "char", ""))).toEqual(["char(3)", "varchar(255)"]);
  });

  test("a type that isn't in the list gives no rows (it still goes in as typed)", () => {
    expect(typeRows(PG_TYPES, "numeric(14,4)", "numeric(14,4)")).toEqual([]);
  });

  test("MySQL offers unsigned integers; typing unsig finds them", () => {
    expect(names(typeRows(MY_TYPES, "unsig", ""))).toEqual(["tinyint unsigned", "int unsigned", "bigint unsigned"]);
    expect(typeRows(MY_TYPES, "", "tinyint(1)").find((r) => r.current)?.name).toBe("boolean");
  });

  test("PostgreSQL has no unsigned", () => {
    expect(typeRows(PG_TYPES, "unsigned", "")).toEqual([]);
  });
});
