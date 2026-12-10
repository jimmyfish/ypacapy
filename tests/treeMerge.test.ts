// Tests for a schema's fresh read against the one the tree shows (src/lib/treeMerge.ts): nothing changed keeps the
// cached object, any change takes the fresh read; and the tables a read no longer lists.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { droppedTables, sameOrFresh } from "../src/lib/treeMerge";
import type { SchemaObjects } from "../src/bindings/SchemaObjects";
import type { TreeTable } from "../src/bindings/TreeTable";

const t = (name: string, estimate: number | null = 10, kind: TreeTable["kind"] = "table"): TreeTable => ({ name, kind, estimate });

/** a schema as the tree holds it */
const old = (): SchemaObjects => ({
  tables: [t("orders", 100), t("users", 5), t("active_users", null, "view")],
  functions: ["now_utc", "slugify"],
});

/** the same schema read again: equal contents, all new objects (as an answer from Rust is) */
const again = (s: SchemaObjects): SchemaObjects => structuredClone(s);

describe("sameOrFresh", () => {
  test("nothing changed: the old object itself comes back", () => {
    const o = old();
    expect(sameOrFresh(o, again(o))).toBe(o);
  });

  test("nothing changed with every optional group there: still the old object", () => {
    const o: SchemaObjects = { ...old(), procedures: ["p1"], packages: ["pkg"], sequences: ["seq1", "seq2"] };
    expect(sameOrFresh(o, again(o))).toBe(o);
  });

  test("an empty schema read again stays the same object", () => {
    const o: SchemaObjects = { tables: [], functions: [] };
    expect(sameOrFresh(o, { tables: [], functions: [] })).toBe(o);
  });

  const changes: [string, (f: SchemaObjects) => void][] = [
    ["an estimate changed", (f) => (f.tables[0].estimate = 250)],
    ["an estimate gone to null", (f) => (f.tables[1].estimate = null)],
    ["a kind changed", (f) => (f.tables[1].kind = "view")],
    ["a table added", (f) => f.tables.splice(1, 0, t("payments", 7))],
    ["a table dropped", (f) => f.tables.splice(0, 1)],
    ["the order changed", (f) => f.tables.reverse()],
    ["a function added", (f) => f.functions.push("hash_pw")],
    ["functions in another order", (f) => f.functions.reverse()],
    ["an optional group only the fresh read has", (f) => (f.packages = ["pkg"])],
  ];
  for (const [what, change] of changes) {
    test(`${what}: the fresh read`, () => {
      const o = old();
      const f = again(o);
      change(f);
      expect(sameOrFresh(o, f)).toBe(f);
    });
  }

  test("an optional group the fresh read doesn't have: the fresh read", () => {
    const o: SchemaObjects = { ...old(), procedures: ["p1"] };
    const f = again(o);
    delete f.procedures;
    expect(sameOrFresh(o, f)).toBe(f);
  });
});

describe("droppedTables", () => {
  test("the names the old read had and the fresh one doesn't", () => {
    const o = old();
    const f = again(o);
    f.tables = [f.tables[1], t("payments")];
    expect(droppedTables(o, f)).toEqual(["orders", "active_users"]);
  });

  test("none dropped: empty, even when some were added or changed", () => {
    const o = old();
    const f = again(o);
    f.tables[0].estimate = 1;
    f.tables.push(t("payments"));
    expect(droppedTables(o, f)).toEqual([]);
  });

  test("a table whose kind changed isn't dropped", () => {
    const o = old();
    const f = again(o);
    f.tables[1].kind = "view";
    expect(droppedTables(o, f)).toEqual([]);
  });

  test("everything gone: every old name", () => {
    expect(droppedTables(old(), { tables: [], functions: [] })).toEqual(["orders", "users", "active_users"]);
  });
});
