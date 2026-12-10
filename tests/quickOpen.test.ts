// Tests for Quick Open's matching (src/lib/quickOpen.ts): a query split into words, each word found in a name (as one
// run, or letter by letter), a row scored over its name and its schema, and a text cut into marked runs.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { fuzzy, marks, score, words } from "../src/lib/quickOpen";

/** a match's hits as a sorted list, whether they come as an array or a Set */
const list = (hits: Iterable<number>) => [...hits].sort((a, b) => a - b);

describe("words", () => {
  test("one leading > goes, the rest trimmed, lowercased, split on spaces and dots", () => {
    expect(words("> Pub.Rev ")).toEqual(["pub", "rev"]);
  });

  test("only one > goes", () => {
    expect(words(">>a")).toEqual([">a"]);
  });

  test("runs of spaces and dots split once; no empty words", () => {
    expect(words("a  b..c . d")).toEqual(["a", "b", "c", "d"]);
    expect(words(".orders.")).toEqual(["orders"]);
  });

  test("nothing typed, or only the >: no words", () => {
    expect(words("")).toEqual([]);
    expect(words(">")).toEqual([]);
    expect(words(">   ")).toEqual([]);
  });

  test("underscores and dashes stay in a word", () => {
    expect(words("Order_Items my-tbl")).toEqual(["order_items", "my-tbl"]);
  });
});

describe("fuzzy", () => {
  test("a run at the start: 1000, plus 100 for the word start; hits are the run", () => {
    const r = fuzzy("reviews", "rev")!;
    expect(r.score).toBe(1100);
    expect(list(r.hits)).toEqual([0, 1, 2]);
  });

  test("a run after a dot starts a word: 1000 - index + 100", () => {
    const r = fuzzy("public.reviews", "rev")!;
    expect(r.score).toBe(1093);
    expect(list(r.hits)).toEqual([7, 8, 9]);
  });

  test("each of space / _ . - starts a word", () => {
    for (const sep of [" ", "/", "_", ".", "-"]) expect(fuzzy(`ab${sep}rev`, "rev")!.score).toBe(1000 - 3 + 100);
  });

  test("a run inside a word: no bonus", () => {
    const r = fuzzy("prevent", "rev")!;
    expect(r.score).toBe(999);
    expect(list(r.hits)).toEqual([1, 2, 3]);
  });

  test("the text's case doesn't matter", () => {
    const r = fuzzy("Reviews", "rev")!;
    expect(r.score).toBe(1100);
    expect(list(r.hits)).toEqual([0, 1, 2]);
  });

  test("letters in order, not together: 400 - skipped*4 - first hit", () => {
    // c0 u s t o m5 e r s8: 4 skipped between c and m, 2 between m and s
    const r = fuzzy("customers", "cms")!;
    expect(r.score).toBe(400 - 6 * 4 - 0);
    expect(list(r.hits)).toEqual([0, 5, 8]);
  });

  test("a later first letter costs its index", () => {
    const r = fuzzy("a_customers", "cms")!;
    expect(r.score).toBe(400 - 6 * 4 - 2);
    expect(list(r.hits)).toEqual([2, 7, 10]);
  });

  test("letters across a separator", () => {
    // o0 r d e r _ i6: 5 skipped
    const r = fuzzy("order_items", "oi")!;
    expect(r.score).toBe(400 - 5 * 4);
    expect(list(r.hits)).toEqual([0, 6]);
  });

  test("a run always beats letters in order", () => {
    expect(fuzzy("zzzzzzzzzzzzzzzzzzzzrev", "rev")!.score).toBeGreaterThan(fuzzy("reviews", "rvw")!.score);
  });

  test("a letter missing, or out of order: null", () => {
    expect(fuzzy("users", "xyz")).toBeNull();
    expect(fuzzy("users", "usrz")).toBeNull();
    expect(fuzzy("abc", "cba")).toBeNull();
  });

  test("empty text: null", () => {
    expect(fuzzy("", "a")).toBeNull();
  });
});

describe("score", () => {
  test("a word in the name: the name's score, its hits on the name", () => {
    const r = score("reviews", "public", ["rev"])!;
    expect(r.score).toBe(1100);
    expect(list(r.name)).toEqual([0, 1, 2]);
    expect(list(r.where)).toEqual([]);
  });

  test("a word only the schema has: 0.6 of its score, hits on the schema", () => {
    const r = score("orders", "sales", ["sales"])!;
    expect(r.score).toBeCloseTo(1100 * 0.6);
    expect(list(r.name)).toEqual([]);
    expect(list(r.where)).toEqual([0, 1, 2, 3, 4]);
  });

  test("schema and name words together: each to its side", () => {
    const r = score("reviews", "public", ["pub", "rev"])!;
    expect(list(r.where)).toEqual([0, 1, 2]);
    expect(list(r.name)).toEqual([0, 1, 2]);
  });

  test("the same match on both: the name takes it", () => {
    const r = score("sales", "sales", ["sales"])!;
    expect(r.score).toBe(1100);
    expect(list(r.name)).toEqual([0, 1, 2, 3, 4]);
    expect(list(r.where)).toEqual([]);
  });

  test("a weak name match loses to a strong schema one", () => {
    // name: letters in order, 400 - 4*4 = 384; schema: a run at 0, 1100 * 0.6 = 660
    const r = score("s_a_l_e_s", "sales", ["sales"])!;
    expect(r.score).toBeCloseTo(660);
    expect(list(r.name)).toEqual([]);
    expect(list(r.where)).toEqual([0, 1, 2, 3, 4]);
  });

  test("two words in the name: both runs hit", () => {
    const r = score("order_items", "public", ["order", "items"])!;
    expect(list(r.name)).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 9, 10]);
    expect(list(r.where)).toEqual([]);
  });

  test("every word has to hit: one that hits neither side is null", () => {
    expect(score("reviews", "public", ["rev", "zzz"])).toBeNull();
    expect(score("reviews", "public", ["zzz"])).toBeNull();
  });

  test("an empty schema never matches; the name still can", () => {
    expect(score("orders", "", ["pub"])).toBeNull();
    const r = score("orders", "", ["ord"])!;
    expect(list(r.name)).toEqual([0, 1, 2]);
    expect(list(r.where)).toEqual([]);
  });

  test("a better match scores higher", () => {
    const start = score("reviews", "public", ["rev"])!.score;
    const inside = score("prevent", "public", ["rev"])!.score;
    const letters = score("r_e_v", "public", ["rev"])!.score;
    expect(start).toBeGreaterThan(inside);
    expect(inside).toBeGreaterThan(letters);
  });
});

describe("marks", () => {
  test("no hits: one run, not marked", () => {
    expect(marks("reviews")).toEqual([{ text: "reviews", on: false }]);
  });

  test("an empty set of hits: one run, not marked", () => {
    expect(marks("reviews", new Set())).toEqual([{ text: "reviews", on: false }]);
  });

  test("a run at the start", () => {
    expect(marks("reviews", new Set([0, 1, 2]))).toEqual([
      { text: "rev", on: true },
      { text: "iews", on: false },
    ]);
  });

  test("a run in the middle", () => {
    expect(marks("public.reviews", new Set([7, 8, 9]))).toEqual([
      { text: "public.", on: false },
      { text: "rev", on: true },
      { text: "iews", on: false },
    ]);
  });

  test("scattered hits, up to the last letter", () => {
    expect(marks("abc", new Set([0, 2]))).toEqual([
      { text: "a", on: true },
      { text: "b", on: false },
      { text: "c", on: true },
    ]);
  });

  test("every letter hit: one marked run", () => {
    expect(marks("abc", new Set([0, 1, 2]))).toEqual([{ text: "abc", on: true }]);
  });
});
