// Characterization tests for DynamoDB's grid edits as PartiQL (src/lib/engine/dynamodb.ts): dyLit, the literal a value
// is written as in each attribute type, and dyPlan, the statements a save becomes. Both are module-private, so they're
// reached the way the grid reaches them: DYNAMO_EDIT's plan, target, check and lock. These write data, so the quoting
// and escaping are pinned down exactly.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { DYNAMO_EDIT, writeDone } from "../src/lib/engine/dynamodb";

const plan = DYNAMO_EDIT.plan!;
const target = DYNAMO_EDIT.target!;
const check = DYNAMO_EDIT.check!;
const lock = DYNAMO_EDIT.lock!;

type Target = Parameters<typeof plan>[0];
type Set = Parameters<typeof plan>[1];
type Edits = Parameters<typeof plan>[2];
type Items = Parameters<typeof target>[1];

const keyCol = (name: string, type = "S") => ({ name, type, nullable: false, default: null, primary: true, references: null });

function targetOf(table: string, set: Set, keys: string[], items: Items = "*"): Target {
  const t = target(table, items, set, keys.map((k) => keyCol(k)));
  if (typeof t === "string") throw new Error(t);
  return t;
}

const edits = (e: Partial<Edits>): Edits => ({ cells: {}, deleted: {}, ...e });

// ---------- dyLit ----------

/** a one-attribute table: id (S, the partition key) and v, of type `ty` */
const litSet = (ty: string): Set => ({ columns: [{ name: "id", type: "S", key: "partition" }, { name: "v", type: ty }], rows: [], truncated: false });

/** The literal dyLit writes for `v` in a column of type `ty`, read off a one-item insert; an error as "! <message>". */
function lit(ty: string, v: string | null): string {
  const set = litSet(ty);
  const out = plan(targetOf("t", set, ["id"]), set, edits({ added: [{ 0: "x", 1: v }] }));
  if (typeof out === "string") return `! ${out}`;
  const head = `insert into "t" value {'id': 'x', 'v': `;
  expect(out).toHaveLength(1);
  expect(out[0].sql.startsWith(head)).toBe(true);
  expect(out[0].sql.endsWith("}")).toBe(true);
  return out[0].sql.slice(head.length, -1);
}

const NOT_NUMBER = "! v takes a number.";
const NOT_BOOL = "! v takes true or false.";
const NO_EMPTY_SET = "! v needs at least one value: DynamoDB has no empty set.";
const BYTES = "! v holds bytes, so change it in a query.";
const MIXED = "! v has more than one type in this page. Write the update in a query.";

// [type, value as the grid holds it, the literal (or "! error")]
const LITS: [string, string | null, string][] = [
  // S: single quotes doubled, everything else as typed (no trim)
  ["S", "hello", "'hello'"],
  ["S", "it's", "'it''s'"],
  ["S", "''", "''''''"],
  ["S", "'; delete from t; --", "'''; delete from t; --'"],
  ["S", "", "''"],
  ["S", 'say "hi"', `'say "hi"'`],
  ["S", " pad ", "' pad '"],
  ["S", "line\nbreak", "'line\nbreak'"],
  ["S", "é 😀", "'é 😀'"],
  ["S", "42", "'42'"],
  // a column only NULLs were read in writes as S; NULL beside one type is that type
  ["NULL", "x", "'x'"],
  ["S, NULL", "it's", "'it''s'"],
  ["N, NULL", "7", "7"],
  // N: trimmed, then written as typed: no float round trip, so big and precise numbers stay exact
  ["N", "42", "42"],
  ["N", " 42 ", "42"],
  ["N", "-0.5", "-0.5"],
  ["N", "+3", "+3"],
  ["N", ".5", ".5"],
  ["N", "1.", "1."],
  ["N", "6.02e23", "6.02e23"],
  ["N", "1E-7", "1E-7"],
  ["N", "9007199254740993", "9007199254740993"],
  ["N", "12345678901234567890123456789012345678", "12345678901234567890123456789012345678"],
  ["N", "0.10000000000000000000000000000000000001", "0.10000000000000000000000000000000000001"],
  ["N", "abc", NOT_NUMBER],
  ["N", "", NOT_NUMBER],
  ["N", "1,000", NOT_NUMBER],
  ["N", "NaN", NOT_NUMBER],
  ["N", "Infinity", NOT_NUMBER],
  ["N", "0x1F", NOT_NUMBER],
  ["N", "1 2", NOT_NUMBER],
  ["N", "1; delete from t", NOT_NUMBER],
  // BOOL: boolOf's words, trimmed, any case
  ["BOOL", "true", "true"],
  ["BOOL", "FALSE", "false"],
  ["BOOL", " yes ", "true"],
  ["BOOL", "0", "false"],
  ["BOOL", "on", "true"],
  ["BOOL", "t", "true"],
  ["BOOL", "maybe", NOT_BOOL],
  ["BOOL", "", NOT_BOOL],
  // null is PartiQL's null in every type, bytes included
  ["S", null, "null"],
  ["N", null, "null"],
  ["BOOL", null, "null"],
  ["M", null, "null"],
  ["SS", null, "null"],
  ["B", null, "null"],
  // M: a JSON object, its keys and strings single-quoted
  ["M", `{"a":1,"b":"it's"}`, "{'a': 1, 'b': 'it''s'}"],
  ["M", `{"x":{"y":[1,"z",null,true]}}`, "{'x': {'y': [1, 'z', null, true]}}"],
  ["M", `{"o'k":"v"}`, "{'o''k': 'v'}"],
  ["M", "{}", "{}"],
  ["M", `{"f":1.50}`, "{'f': 1.50}"],
  // a number inside a map, list or set is kept as written, as an N column's is: past 2^53 too
  ["M", `{"n":9007199254740993}`, "{'n': 9007199254740993}"],
  ["M", `{"n":-12345678901234567890123456789.012345678}`, "{'n': -12345678901234567890123456789.012345678}"],
  ["M", `{"__proto__":{"x":1}}`, "{'__proto__': {'x': 1}}"],
  ["M", `{"a" : [ 1 , { } ] , "b":"]}"}`, "{'a': [1, {}], 'b': ']}'}"],
  ["M", "[1]", "! v takes a map, written as a JSON object."],
  ["M", "null", "! v takes a map, written as a JSON object."],
  ["M", `"s"`, "! v takes a map, written as a JSON object."],
  ["M", "{a:1}", "! v takes a map, written as JSON."],
  // L: a JSON array
  ["L", `[1,"a",false,null,{"k":[]}]`, "[1, 'a', false, null, {'k': []}]"],
  ["L", "[]", "[]"],
  ["L", `["it's"]`, "['it''s']"],
  ["L", `{"a":1}`, "! v takes a list, written as a JSON array."],
  ["L", "oops", "! v takes a list, written as JSON."],
  // SS and NS: << >>, never empty; NS's strings must be numbers, and go unquoted as written
  ["SS", `["a","it's"]`, "<<'a', 'it''s'>>"],
  ["SS", "[]", NO_EMPTY_SET],
  ["SS", "[1]", "! v takes a set of strings, written as a JSON array."],
  ["SS", `"a"`, "! v takes a set of strings, written as a JSON array."],
  ["SS", "a", "! v takes a set, written as JSON."],
  ["NS", "[1,2.5]", "<<1, 2.5>>"],
  ["NS", `["9007199254740993","1e3"]`, "<<9007199254740993, 1e3>>"],
  ["NS", "[9007199254740993]", "<<9007199254740993>>"],
  ["L", "[1e400, 0.1]", "[1e400, 0.1]"],
  ["NS", `["x"]`, "! v takes a set of numbers, written as a JSON array."],
  ["NS", `["1; delete from t"]`, "! v takes a set of numbers, written as a JSON array."],
  ["NS", "[true]", "! v takes a set of numbers, written as a JSON array."],
  ["NS", "[]", NO_EMPTY_SET],
  // bytes: no PartiQL literal
  ["B", "AQID", BYTES],
  ["BS", `["AQID"]`, BYTES],
  // a page that read two types: no type to write in
  ["S, N", "x", MIXED],
];

describe("dyLit: a value as a PartiQL literal", () => {
  for (const [ty, v, want] of LITS)
    test(`${ty}: ${JSON.stringify(v)}`, () => {
      expect(lit(ty, v)).toBe(want);
    });

  test("check says the same: null where the literal writes, the error where it doesn't", () => {
    for (const [ty, v, want] of LITS) expect([ty, v, check(litSet(ty), 1, v)]).toEqual([ty, v, want.startsWith("! ") ? want.slice(2) : null]);
  });

  test("a string's literal reads back as the string: no lone single quote inside", () => {
    for (const s of ["it's", "''", "a'b'c", "'", "x''y"]) {
      const l = lit("S", s);
      expect(l.startsWith("'") && l.endsWith("'")).toBe(true);
      const body = l.slice(1, -1);
      expect(body.replace(/''/g, "")).not.toContain("'");
      expect(body.replace(/''/g, "'")).toBe(s);
    }
  });
});

// ---------- dyTarget ----------

/** orders, keyed on pk (partition) and sk (sort); raw is bytes, note a column the page read in two types.
 *  Item 1 has no tags and no raw; item 2 no raw. */
const SET: Set = {
  columns: [
    { name: "pk", type: "S", key: "partition" },
    { name: "sk", type: "N", key: "sort" },
    { name: "name", type: "S, NULL" },
    { name: "qty", type: "N" },
    { name: "tags", type: "SS" },
    { name: "raw", type: "B" },
    { name: "note", type: "S, N" },
  ],
  rows: [
    ["u#1", "10", "Ann", "3", `["a"]`, "AQID", "hi"],
    ["it's", "20", null, "5", null, null, "7"],
    ["u#3", "30", "Cy", "1", `["x","y"]`, null, "x"],
  ],
  missing: [
    [false, false, false, false, false, false, false],
    [false, false, false, false, true, true, false],
    [false, false, false, false, false, true, false],
  ],
  truncated: false,
};
const TABLE = 'my"table';
const T = `"my""table"`;
const K0 = `"pk" = 'u#1' and "sk" = 10`;
const K1 = `"pk" = 'it''s' and "sk" = 20`;
const K2 = `"pk" = 'u#3' and "sk" = 30`;

describe("dyTarget", () => {
  test("the table double-quoted with its quote doubled, the key's columns, bytes not editable", () => {
    expect(targetOf(TABLE, SET, ["pk", "sk"])).toEqual({
      engine: "dynamodb",
      from: T,
      table: TABLE,
      cols: ["pk", "sk", "name", "qty", "tags", null, "note"],
      by: { kind: "pk", cols: [0, 1] },
    });
  });

  test("a select list: an expression isn't editable, a column goes by the attribute it reads", () => {
    const set: Set = { columns: [{ name: "pk", type: "S" }, { name: "q", type: "N" }, { name: "e", type: "N" }], rows: [], truncated: false };
    expect(targetOf("t", set, ["pk"], ["pk", "qty", null])).toMatchObject({ cols: ["pk", "qty", null], by: { kind: "pk", cols: [0] } });
  });

  const two: Set = { columns: [{ name: "pk", type: "S" }, { name: "x", type: "N" }], rows: [], truncated: false };
  const CASES: [string, Items, Set, string[], string][] = [
    ["no key read", "*", two, [], "Could not read the key of t."],
    ["the sort key not selected", "*", two, ["pk", "sk"], "Add the key attribute sk to the select to edit these items."],
    ["a select list that doesn't line up", ["pk"], two, ["pk"], "The result's columns do not line up with the select list."],
    ["a binary key", "*", { ...two, columns: [{ name: "pk", type: "B" }, two.columns[1]] }, ["pk"], "pk is a binary key, so these items can't be edited here."],
  ];
  for (const [what, items, set, keys, want] of CASES)
    test(what, () => {
      expect(target("t", items, set, keys.map((k) => keyCol(k)))).toBe(want);
    });
});

// ---------- dyPlan ----------

describe("dyPlan: grid edits as PartiQL", () => {
  const t = targetOf(TABLE, SET, ["pk", "sk"]);
  const run = (e: Partial<Edits>) => plan(t, SET, edits(e));

  // [what, edits, the statements and their rows, or the error]
  const CASES: [string, Partial<Edits>, [string, number][] | string][] = [
    ["a set, conditioned on the values read", { cells: { 0: { 2: "Bo", 3: "4" } } }, [[`update ${T} set "name" = 'Bo' set "qty" = 4 where ${K0} and "name" = 'Ann' and "qty" = 3`, 0]]],
    ["a quote in the key and the value; a null read is 'is null'", { cells: { 1: { 2: "O'Neil" } } }, [[`update ${T} set "name" = 'O''Neil' where ${K1} and "name" is null`, 1]]],
    ["a set on an attribute the item lacks is 'is missing'", { cells: { 1: { 4: `["z","it's"]` } } }, [[`update ${T} set "tags" = <<'z', 'it''s'>> where ${K1} and "tags" is missing`, 1]]],
    ["set to null", { cells: { 0: { 2: null } } }, [[`update ${T} set "name" = null where ${K0} and "name" = 'Ann'`, 0]]],
    ["remove an attribute", { removed: { 0: { 4: true } } }, [[`update ${T} remove "tags" where ${K0} and "tags" = <<'a'>>`, 0]]],
    [
      "sets, then removes; a set beats a remove of the same attribute",
      { cells: { 2: { 3: "9" } }, removed: { 2: { 3: true, 2: true } } },
      [[`update ${T} set "qty" = 9 remove "name" where ${K2} and "qty" = 1 and "name" = 'Cy'`, 2]],
    ],
    ["an empty remove writes nothing", { removed: { 0: {} } }, []],
    // a delete checks what the item carries, as read: not the key, not a missing attribute, not bytes, not a mixed type
    ["delete", { deleted: { 0: true } }, [[`delete from ${T} where ${K0} and "name" = 'Ann' and "qty" = 3 and "tags" = <<'a'>>`, 0]]],
    ["delete an item with a null and a missing attribute", { deleted: { 1: true } }, [[`delete from ${T} where ${K1} and "name" is null and "qty" = 5`, 1]]],
    ["a deleted item's sets and removes are dropped", { cells: { 0: { 2: "x" } }, removed: { 0: { 3: true } }, deleted: { 0: true } }, [[`delete from ${T} where ${K0} and "name" = 'Ann' and "qty" = 3 and "tags" = <<'a'>>`, 0]]],
    // an insert names its attributes as single-quoted strings, in column order; its row is after the page's
    ["insert", { added: [{ 0: "new", 1: "40", 2: "Dee", 4: `["q"]` }] }, [[`insert into ${T} value {'pk': 'new', 'sk': 40, 'name': 'Dee', 'tags': <<'q'>>}`, 3]]],
    ["insert a null attribute", { added: [{ 0: "n'1", 1: "1", 3: null }] }, [[`insert into ${T} value {'pk': 'n''1', 'sk': 1, 'qty': null}`, 3]]],
    ["insert two: rows after the page, in order", { added: [{ 0: "a", 1: "1" }, { 0: "b", 1: "2" }] }, [[`insert into ${T} value {'pk': 'a', 'sk': 1}`, 3], [`insert into ${T} value {'pk': 'b', 'sk': 2}`, 4]]],
    ["insert without the sort key", { added: [{ 0: "n" }] }, "Add item needs pk and sk."],
    ["insert with an empty key", { added: [{ 0: "", 1: "1" }] }, "Add item needs pk and sk."],
    ["insert with a null key", { added: [{ 0: null, 1: "1" }] }, "Add item needs pk and sk."],
    [
      "updates by row, then deletes, then inserts",
      { cells: { 2: { 2: "Z" }, 0: { 2: "A" } }, deleted: { 1: true }, added: [{ 0: "n", 1: "1" }] },
      [
        [`update ${T} set "name" = 'A' where ${K0} and "name" = 'Ann'`, 0],
        [`update ${T} set "name" = 'Z' where ${K2} and "name" = 'Cy'`, 2],
        [`delete from ${T} where ${K1} and "name" is null and "qty" = 5`, 1],
        [`insert into ${T} value {'pk': 'n', 'sk': 1}`, 3],
      ],
    ],
    ["rows past the page are left out", { cells: { 7: { 2: "x" } }, removed: { 8: { 2: true } }, deleted: { 9: true } }, []],
    ["no edits", {}, []],
    ["a column of two types can't be set", { cells: { 0: { 6: "y" } } }, "note has more than one type in this page. Write the update in a query."],
    ["one bad value fails the whole save", { cells: { 0: { 2: "ok" }, 2: { 3: "lots" } } }, "qty takes a number."],
    ["bytes can't be written", { added: [{ 0: "a", 1: "1", 5: "AQID" }] }, "raw holds bytes, so change it in a query."],
  ];

  for (const [what, e, want] of CASES)
    test(what, () => {
      expect(run(e)).toEqual(typeof want === "string" ? want : want.map(([sql, row]) => ({ sql, row })));
    });

  test("attribute names: double-quoted in a where or a set, single-quoted in an insert, quotes doubled", () => {
    const set: Set = { columns: [{ name: 'a"b', type: "S", key: "partition" }, { name: "it's", type: "N" }], rows: [[`k"1`, "1"]], truncated: false };
    const tt = targetOf("t.x", set, ['a"b']);
    expect(tt.from).toBe(`"t.x"`);
    expect(plan(tt, set, edits({ cells: { 0: { 1: "2" } } }))).toEqual([{ sql: `update "t.x" set "it's" = 2 where "a""b" = 'k"1' and "it's" = 1`, row: 0 }]);
    expect(plan(tt, set, edits({ added: [{ 0: "z", 1: "3" }] }))).toEqual([{ sql: `insert into "t.x" value {'a"b': 'z', 'it''s': 3}`, row: 1 }]);
    expect(plan(tt, set, edits({ deleted: { 0: true } }))).toEqual([{ sql: `delete from "t.x" where "a""b" = 'k"1' and "it's" = 1`, row: 0 }]);
  });

  test("a renamed column writes the attribute it reads", () => {
    const set: Set = { columns: [{ name: "pk", type: "S" }, { name: "q", type: "N" }], rows: [["a", "1"]], truncated: false };
    const tt = targetOf("t", set, ["pk"], ["pk", "qty"]);
    expect(plan(tt, set, edits({ cells: { 0: { 1: "2" } } }))).toEqual([{ sql: `update "t" set "qty" = 2 where "pk" = 'a' and "qty" = 1`, row: 0 }]);
  });

  test("the table a write names reads back through writeDone", () => {
    const out = run({ cells: { 0: { 3: "4" } }, deleted: { 1: true }, added: [{ 0: "n", 1: "1" }] });
    if (typeof out === "string") throw new Error(out);
    const done = { kind: "done", affected: 1 } as unknown as Parameters<typeof writeDone>[1];
    for (const { sql } of out) expect(writeDone(sql, done)?.table).toBe(TABLE);
  });
});

// ---------- dyLock ----------

describe("dyLock: cells the grid won't edit", () => {
  const t = targetOf(TABLE, SET, ["pk", "sk"]);
  const CASES: [number, number, string | null][] = [
    [0, 0, "pk is the partition key. A key can't change in place: DynamoDB would need a new item. Duplicate the item with the new key, then delete this one."],
    [1, 1, "sk is the sort key. A key can't change in place: DynamoDB would need a new item. Duplicate the item with the new key, then delete this one."],
    // a new item's key is typed in
    [3, 0, null],
    [0, 2, null],
    [0, 4, null],
    [0, 5, "raw holds bytes, so change it in a query."],
    [0, 6, "note has more than one type in this page. Write the update in a query."],
  ];
  for (const [r, c, want] of CASES)
    test(`row ${r}, ${SET.columns[c].name}`, () => {
      expect(lock(t, SET, r, c)).toBe(want);
    });
});
