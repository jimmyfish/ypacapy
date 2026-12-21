// Tests for the play buttons' statement spans in the query editor's gutter: mongoSpans (src/lib/mongosh.ts),
// redisSpans (src/lib/rediscli.ts) and esSpans (src/lib/esreq.ts). Each gives { from, to } per statement, 0-based
// lines, from = its first code line (never blank, never a comment), to = its last line, in order, non-overlapping. The
// play on line `from` runs what ⌘↵ runs with the caret at that line's start, so every span must agree with the
// family's own ⌘↵ picker (mongoStatementAt, redisCommandAt, esRequestAt).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { esRequestAt, esSpans } from "../src/lib/esreq";
import { mongoSpans, mongoStatementAt } from "../src/lib/mongosh";
import { redisCommandAt, redisSpans } from "../src/lib/rediscli";

type Span = { from: number; to: number };

/** The editor's offset of line `n`'s first character */
const lineStart = (src: string, n: number) =>
  src
    .split("\n")
    .slice(0, n)
    .reduce((at, l) => at + l.length + 1, 0);

/** Spans in order, each from <= to, none overlapping, every `from` a code line as `isCode` reads it */
function wellFormed(src: string, spans: Span[], isCode: (line: string) => boolean) {
  const lines = src.split("\n");
  let last = -1;
  for (const s of spans) {
    expect(s.from).toBeGreaterThan(last);
    expect(s.to).toBeGreaterThanOrEqual(s.from);
    expect(s.to).toBeLessThan(lines.length);
    expect(isCode(lines[s.from])).toBe(true);
    last = s.to;
  }
}

// ---------- Redis: one command per line ----------

const redisCode = (l: string) => !!l.trim() && !/^\s*#/.test(l);

const REDIS = [
  "SET a 1\n\n# note\nGET a\n  HGETALL h  \n#x",
  "\n# hi\nPING",
  "INCR n\nINCR n\nINCR n",
  "  # indented comment\n\n\tDEL k\n",
];

describe("redisSpans", () => {
  test("each command line is its own span; blanks and # comments give none", () => {
    expect(redisSpans("SET a 1\n\n# note\nGET a\n  HGETALL h  \n#x")).toEqual([
      { from: 0, to: 0 },
      { from: 3, to: 3 },
      { from: 4, to: 4 },
    ]);
    expect(redisSpans("\n# hi\nPING")).toEqual([{ from: 2, to: 2 }]);
    expect(redisSpans("INCR n\nINCR n\nINCR n")).toEqual([
      { from: 0, to: 0 },
      { from: 1, to: 1 },
      { from: 2, to: 2 },
    ]);
  });

  test("nothing to run", () => {
    expect(redisSpans("")).toEqual([]);
    expect(redisSpans("\n\n  \n")).toEqual([]);
    expect(redisSpans("# a\n  # b")).toEqual([]);
  });

  test.each(REDIS)("agrees with redisCommandAt: %p", (src) => {
    const spans = redisSpans(src);
    const lines = src.split("\n");
    wellFormed(src, spans, redisCode);
    // every command line has its span
    expect(spans.length).toBe(lines.filter(redisCode).length);
    for (const s of spans) {
      expect(s.to).toBe(s.from);
      expect(redisCommandAt(src, lineStart(src, s.from))).toBe(lines[s.from].trim());
    }
  });
});

// ---------- MongoDB: blank lines end a statement, a db line starts one ----------

const mongoNote = (l: string) => /^\s*\/\//.test(l);
const mongoCode = (l: string) => !!l.trim() && !mongoNote(l);

const MONGO_MAIN = [
  "// recent orders", //               0: goes with the find, the play sits on line 1
  'db.orders.find({ status: "paid" })', // 1
  "  .sort({ at: -1 })", //            2
  "  .limit(10)", //                   3
  "", //                               4
  "db.orders.updateOne(", //           5
  "  { _id: 1 },", //                  6
  '  { $set: { status: "shipped" } }', // 7
  ")", //                              8
  "db.users.countDocuments()", //      9: a db line right under: a new statement, no blank line between
  "", //                               10
  "// lonely note", //                 11: touches no statement
  "", //                               12
  "show dbs", //                       13
].join("\n");

const MONGO = [
  MONGO_MAIN,
  "use shop\n\n// count\n// them\nshow collections",
  "db.a.find()\ndb.b.find()\n  .limit(1)\ndb.c.drop()",
  "\n\n  db.x.insertOne({ a: 1 })  \n\n",
  "// a\ndb.a.find()\n// mid\n  .limit(2)\n\n// tail only",
];

describe("mongoSpans", () => {
  test("chained calls, a multi-line call, two db statements with no blank line between, a lonely note", () => {
    expect(mongoSpans(MONGO_MAIN)).toEqual([
      { from: 1, to: 3 },
      { from: 5, to: 8 },
      { from: 9, to: 9 },
      { from: 13, to: 13 },
    ]);
  });

  test("comments right above a statement go with it, but the play sits on its first code line", () => {
    expect(mongoSpans("use shop\n\n// count\n// them\nshow collections")).toEqual([
      { from: 0, to: 0 },
      { from: 4, to: 4 },
    ]);
    expect(mongoSpans("// a\ndb.a.find()\n// mid\n  .limit(2)\n\n// tail only")).toEqual([{ from: 1, to: 3 }]);
  });

  test("each db line starts its own statement", () => {
    expect(mongoSpans("db.a.find()\ndb.b.find()\n  .limit(1)\ndb.c.drop()")).toEqual([
      { from: 0, to: 0 },
      { from: 1, to: 2 },
      { from: 3, to: 3 },
    ]);
  });

  test("nothing to run", () => {
    expect(mongoSpans("")).toEqual([]);
    expect(mongoSpans("\n  \n\n")).toEqual([]);
    expect(mongoSpans("// a\n// b")).toEqual([]);
    expect(mongoSpans("// a\n\n  // b\n")).toEqual([]);
  });

  test.each(MONGO)("agrees with mongoStatementAt: %p", (src) => {
    const spans = mongoSpans(src);
    const lines = src.split("\n");
    wellFormed(src, spans, mongoCode);
    for (const s of spans) {
      const got = mongoStatementAt(src, lineStart(src, s.from));
      expect(got).not.toBe("");
      const run = got.split("\n");
      // comments above it may come along; its first code line is the span's first line
      expect(run.find(mongoCode)?.trim()).toBe(lines[s.from].trim());
      expect(run[run.length - 1].trim()).toBe(lines[s.to].trim());
    }
  });
});

// ---------- Elasticsearch: a method line through its body ----------

const esMethod = (l: string) => /^\s*(GET|POST|PUT|DELETE|HEAD|PATCH)(\s|$)/i.test(l);

const ES_MAIN = [
  "# all indices", //                   0
  "GET _cat/indices?v", //              1
  "", //                                2: trailing blank, not the GET's
  "POST orders/_search", //             3
  "{", //                               4
  '  "query": { "match_all": {} }', //  5
  "}", //                               6
  "", //                                7
  "# next one", //                      8: a comment above the PUT belongs to no one
  "PUT orders/_doc/1", //               9
  '{ "a": 1 }', //                      10
  "DELETE orders/_doc/2", //            11
  "# trailing", //                      12
  "", //                                13
].join("\n");

const ES = [ES_MAIN, "get orders\n  POST orders/_refresh", "{ }\nGET a", "HEAD orders\n\n\n# end"];

describe("esSpans", () => {
  test("one span per method line through its body; trailing blanks and comments left out", () => {
    expect(esSpans(ES_MAIN)).toEqual([
      { from: 1, to: 1 },
      { from: 3, to: 6 },
      { from: 9, to: 10 },
      { from: 11, to: 11 },
    ]);
  });

  test("any case, indented; a body with no method above starts nothing", () => {
    expect(esSpans("get orders\n  POST orders/_refresh")).toEqual([
      { from: 0, to: 0 },
      { from: 1, to: 1 },
    ]);
    expect(esSpans("{ }\nGET a")).toEqual([{ from: 1, to: 1 }]);
    expect(esSpans("HEAD orders\n\n\n# end")).toEqual([{ from: 0, to: 0 }]);
  });

  test("nothing to run", () => {
    expect(esSpans("")).toEqual([]);
    expect(esSpans("# only comments\n\n")).toEqual([]);
  });

  test.each(ES)("agrees with esRequestAt: %p", (src) => {
    const spans = esSpans(src);
    const lines = src.split("\n");
    wellFormed(src, spans, esMethod);
    // every method line has its span
    expect(spans.length).toBe(lines.filter(esMethod).length);
    for (const s of spans) {
      const got = esRequestAt(src, lineStart(src, s.from));
      expect(got).not.toBe("");
      expect(got).toBe(lines.slice(s.from, s.to + 1).join("\n"));
    }
  });
});
