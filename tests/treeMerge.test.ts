// Tests for merging a schema's fresh read into the one the tree shows (src/lib/treeMerge.ts): what didn't change keeps
// its object, so the rows that didn't change don't draw again, and the tables a read no longer lists.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { droppedTables, mergeSchemaObjects } from "../src/lib/treeMerge";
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

describe("mergeSchemaObjects", () => {
  test("nothing changed: the old object itself comes back", () => {
    const o = old();
    expect(mergeSchemaObjects(o, again(o))).toBe(o);
  });

  test("nothing changed with every optional group there: still the old object", () => {
    const o: SchemaObjects = { ...old(), procedures: ["p1"], packages: ["pkg"], sequences: ["seq1", "seq2"] };
    expect(mergeSchemaObjects(o, again(o))).toBe(o);
  });

  test("an estimate changed: that row is the fresh one, the others keep their old objects", () => {
    const o = old();
    const f = again(o);
    f.tables[0].estimate = 250;
    const r = mergeSchemaObjects(o, f);
    expect(r).not.toBe(o);
    expect(r.tables[0]).toEqual(t("orders", 250));
    expect(r.tables[0]).not.toBe(o.tables[0]);
    expect(r.tables[1]).toBe(o.tables[1]);
    expect(r.tables[2]).toBe(o.tables[2]);
    expect(r.functions).toBe(o.functions);
  });

  test("an estimate gone to null counts as a change", () => {
    const o = old();
    const f = again(o);
    f.tables[1].estimate = null;
    const r = mergeSchemaObjects(o, f);
    expect(r.tables[1]).toEqual(t("users", null));
    expect(r.tables[0]).toBe(o.tables[0]);
  });

  test("a kind changed (table made a view): that row is the fresh one", () => {
    const o = old();
    const f = again(o);
    f.tables[1].kind = "view";
    const r = mergeSchemaObjects(o, f);
    expect(r.tables[1]).toEqual(t("users", 5, "view"));
    expect(r.tables[1]).not.toBe(o.tables[1]);
    expect(r.tables[0]).toBe(o.tables[0]);
  });

  test("a table added: it shows where the read put it; the rows around it keep their objects", () => {
    const o = old();
    const f = again(o);
    f.tables.splice(1, 0, t("payments", 7));
    const r = mergeSchemaObjects(o, f);
    expect(r.tables.map((x) => x.name)).toEqual(["orders", "payments", "users", "active_users"]);
    expect(r.tables[1]).toEqual(t("payments", 7));
    expect(r.tables[0]).toBe(o.tables[0]);
    expect(r.tables[2]).toBe(o.tables[1]);
    expect(r.tables[3]).toBe(o.tables[2]);
  });

  test("a table dropped: it's gone; the rest keep their objects", () => {
    const o = old();
    const f = again(o);
    f.tables.splice(0, 1);
    const r = mergeSchemaObjects(o, f);
    expect(r.tables.map((x) => x.name)).toEqual(["users", "active_users"]);
    expect(r.tables[0]).toBe(o.tables[1]);
    expect(r.tables[1]).toBe(o.tables[2]);
  });

  test("the order follows the fresh read, rows keeping their objects", () => {
    const o = old();
    const f = again(o);
    f.tables.reverse();
    const r = mergeSchemaObjects(o, f);
    expect(r.tables.map((x) => x.name)).toEqual(["active_users", "users", "orders"]);
    expect(r.tables[0]).toBe(o.tables[2]);
    expect(r.tables[1]).toBe(o.tables[1]);
    expect(r.tables[2]).toBe(o.tables[0]);
  });

  test("functions changed: the fresh list; unchanged rows keep their objects", () => {
    const o = old();
    const f = again(o);
    f.functions.push("hash_pw");
    const r = mergeSchemaObjects(o, f);
    expect(r.functions).toEqual(["now_utc", "slugify", "hash_pw"]);
    expect(r.tables[0]).toBe(o.tables[0]);
    expect(r.tables[2]).toBe(o.tables[2]);
  });

  test("functions in another order is a change: the fresh order", () => {
    const o = old();
    const f = again(o);
    f.functions.reverse();
    const r = mergeSchemaObjects(o, f);
    expect(r.functions).toEqual(["slugify", "now_utc"]);
  });

  test("each optional group keeps its old array when equal, takes the fresh one when not", () => {
    const o: SchemaObjects = { ...old(), procedures: ["p1"], packages: ["pkg"], sequences: ["seq1"] };
    const f = again(o);
    f.sequences = ["seq1", "seq2"];
    const r = mergeSchemaObjects(o, f);
    expect(r.procedures).toBe(o.procedures!);
    expect(r.packages).toBe(o.packages!);
    expect(r.sequences).toEqual(["seq1", "seq2"]);
    expect(r.functions).toBe(o.functions);
  });

  test("an optional group the fresh read doesn't have isn't in the result", () => {
    const o: SchemaObjects = { ...old(), procedures: ["p1"], sequences: ["seq1"] };
    const f = again(o);
    delete f.procedures;
    const r = mergeSchemaObjects(o, f);
    expect(r).not.toBe(o);
    expect(Object.keys(r)).not.toContain("procedures");
    expect(r.sequences).toBe(o.sequences!);
  });

  test("an optional group only the fresh read has comes in", () => {
    const o = old();
    const f: SchemaObjects = { ...again(o), packages: ["pkg"] };
    const r = mergeSchemaObjects(o, f);
    expect(r).not.toBe(o);
    expect(r.packages).toEqual(["pkg"]);
    expect(r.tables[0]).toBe(o.tables[0]);
  });

  test("an empty schema read again stays the same object", () => {
    const o: SchemaObjects = { tables: [], functions: [] };
    expect(mergeSchemaObjects(o, { tables: [], functions: [] })).toBe(o);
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
