// Tests for a page of rows as the query tab's results and the table tab show it (src/lib/runState.ts's pageView),
// written against its contract: where the page starts (an offset, or by state from the rows the pages before it came
// back with), the empty page past the first, and what a limit that counts the items read says of a page. Then
// readsStrong, the consistency a query tab reads with.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { pageView, readsStrong } from "../src/lib/runState";
import type { ColMeta, RunOutcome } from "../src/types";

/** a run that went through; pageView reads only its kind and whether a next page follows */
const done = (more?: boolean): RunOutcome => ({ kind: "done", sets: [], limit: 50, more, ms: 1 }) as unknown as RunOutcome;
const failed = { kind: "error", title: "boom", says: null, message: "boom", hint: null, ms: 1 } as unknown as RunOutcome;

const KEPT: ColMeta[] = [{ name: "id", type: "int4" }] as ColMeta[];
const CATALOG: ColMeta[] = [{ name: "id", type: "int4" }, { name: "name", type: "text" }] as ColMeta[];

// ---------- where a page starts ----------

describe("pageView: offset paging (PostgreSQL)", () => {
  test("the rows before a page are its offset", () => {
    const v = pageView({ offset: 100 }, done(), { engine: "postgres", limit: 50, rows: 50 });
    expect(v.byState).toBe(false);
    expect(v.before).toBe(100);
    expect(v.rows).toBe(50);
  });

  test("a missing offset is the first page", () => {
    expect(pageView({}, done(), { engine: "postgres", limit: 50, rows: 10 }).before).toBe(0);
  });

  test("what the pages before came back with doesn't count: the offset is written into the text", () => {
    const v = pageView({ offset: 100, seenRows: { 0: 40, 50: 30 } }, done(), { engine: "postgres", limit: 50, rows: 50 });
    expect(v.before).toBe(100);
  });
});

describe("pageView: paged by state (Cassandra, DynamoDB)", () => {
  test("the rows before a page are what the pages before it came back with", () => {
    const v = pageView({ offset: 100, seenRows: { 0: 50, 50: 30 } }, done(true), { engine: "cassandra", limit: 50, rows: 20 });
    expect(v.byState).toBe(true);
    expect(v.before).toBe(80);
  });

  test("one page before it not known: the offset", () => {
    const v = pageView({ offset: 100, seenRows: { 0: 50 } }, done(true), { engine: "dynamodb", limit: 50, rows: 20 });
    expect(v.before).toBe(100);
  });

  test("nothing kept: the offset", () => {
    expect(pageView({ offset: 50 }, done(true), { engine: "dynamodb", limit: 50, rows: 20 }).before).toBe(50);
  });

  test("the first page starts at 0", () => {
    expect(pageView({ offset: 0, seenRows: { 0: 12 } }, done(true), { engine: "cassandra", limit: 50, rows: 12 }).before).toBe(0);
  });

  test("no limit: the offset", () => {
    expect(pageView({ offset: 30, seenRows: { 0: 10 } }, done(), { engine: "cassandra", limit: null, rows: 5 }).before).toBe(30);
  });
});

// ---------- the empty page ----------

describe("pageView: an empty page past the first", () => {
  test("shows the grid with the columns the tab kept", () => {
    const v = pageView({ offset: 50, pageCols: KEPT }, done(), { engine: "postgres", limit: 50, rows: 0, cols: CATALOG });
    expect(v.empty).toEqual({ columns: KEPT, rows: [], truncated: false });
  });

  test("none kept: the columns given (a table tab's catalog)", () => {
    const v = pageView({ offset: 50 }, done(), { engine: "postgres", limit: 50, rows: 0, cols: CATALOG });
    expect(v.empty).toEqual({ columns: CATALOG, rows: [], truncated: false });
  });

  test("none kept and none given: no columns", () => {
    const v = pageView({ offset: 50 }, done(), { engine: "postgres", limit: 50, rows: 0 });
    expect(v.empty).toEqual({ columns: [], rows: [], truncated: false });
  });

  test("the first page with no rows isn't one", () => {
    expect(pageView({ offset: 0, pageCols: KEPT }, done(), { engine: "postgres", limit: 50, rows: 0 }).empty).toBeUndefined();
  });

  test("a page with rows isn't one", () => {
    expect(pageView({ offset: 50, pageCols: KEPT }, done(), { engine: "postgres", limit: 50, rows: 3 }).empty).toBeUndefined();
  });

  test("a run with no limit added doesn't page, so isn't one", () => {
    expect(pageView({ offset: 50, pageCols: KEPT }, done(), { engine: "postgres", limit: null, rows: 0 }).empty).toBeUndefined();
  });

  test("a run that didn't go through isn't one", () => {
    expect(pageView({ offset: 50, pageCols: KEPT }, failed, { engine: "postgres", limit: 50, rows: 0 }).empty).toBeUndefined();
    expect(pageView({ offset: 50, pageCols: KEPT }, undefined, { engine: "postgres", limit: 50, rows: 0 }).empty).toBeUndefined();
  });

  test("a DynamoDB page that found nothing is one too (the table tab shows its own empty state: noMatch)", () => {
    const v = pageView({ offset: 50, pageCols: KEPT }, done(true), { engine: "dynamodb", limit: 50, rows: 0 });
    expect(v.empty).toEqual({ columns: KEPT, rows: [], truncated: false });
    expect(v.noMatch).toBe(true);
  });
});

// ---------- a limit that counts the items read ----------

describe("pageView: readHint (DynamoDB's limit counts items read)", () => {
  test("a page that came full says how many were read to get here", () => {
    expect(pageView({ offset: 50 }, done(true), { engine: "dynamodb", limit: 25, rows: 3 }).readHint).toBe("75 read");
  });

  test("the first page counts its own", () => {
    expect(pageView({}, done(true), { engine: "dynamodb", limit: 25, rows: 3 }).readHint).toBe("25 read");
  });

  test("the last page: not known", () => {
    expect(pageView({ offset: 50 }, done(false), { engine: "dynamodb", limit: 25, rows: 3 }).readHint).toBeNull();
    expect(pageView({ offset: 50 }, done(), { engine: "dynamodb", limit: 25, rows: 3 }).readHint).toBeNull();
  });

  test("no limit: none", () => {
    expect(pageView({}, done(true), { engine: "dynamodb", limit: null, rows: 3 }).readHint).toBeNull();
    expect(pageView({}, done(true), { engine: "dynamodb", limit: 0, rows: 3 }).readHint).toBeNull();
  });

  test("a run that didn't go through: none", () => {
    expect(pageView({}, failed, { engine: "dynamodb", limit: 25, rows: 0 }).readHint).toBeNull();
  });

  test("a limit that counts rows returned says nothing", () => {
    expect(pageView({ offset: 50 }, done(true), { engine: "postgres", limit: 25, rows: 3 }).readHint).toBeNull();
    expect(pageView({ offset: 50 }, done(true), { engine: "cassandra", limit: 25, rows: 3 }).readHint).toBeNull();
  });
});

describe("pageView: noMatch (a page that found nothing, though the table goes on)", () => {
  test("DynamoDB: no rows and a next page", () => {
    expect(pageView({}, done(true), { engine: "dynamodb", limit: 25, rows: 0 }).noMatch).toBe(true);
  });

  test("DynamoDB: no rows and no next page is the end", () => {
    expect(pageView({}, done(false), { engine: "dynamodb", limit: 25, rows: 0 }).noMatch).toBe(false);
    expect(pageView({}, done(), { engine: "dynamodb", limit: 25, rows: 0 }).noMatch).toBe(false);
  });

  test("DynamoDB: rows on the page", () => {
    expect(pageView({}, done(true), { engine: "dynamodb", limit: 25, rows: 4 }).noMatch).toBe(false);
  });

  test("a run that didn't go through", () => {
    expect(pageView({}, failed, { engine: "dynamodb", limit: 25, rows: 0 }).noMatch).toBe(false);
    expect(pageView({}, undefined, { engine: "dynamodb", limit: 25, rows: 0 }).noMatch).toBe(false);
  });

  test("an engine whose limit counts rows returned never", () => {
    expect(pageView({}, done(true), { engine: "postgres", limit: 25, rows: 0 }).noMatch).toBe(false);
    expect(pageView({}, done(true), { engine: "cassandra", limit: 25, rows: 0 }).noMatch).toBe(false);
  });
});

// ---------- readsStrong ----------

describe("readsStrong", () => {
  test("the tab's own pick wins over the connection's", () => {
    expect(readsStrong({ strongReads: true }, { strongReads: false })).toBe(true);
    expect(readsStrong({ strongReads: false }, { strongReads: true })).toBe(false);
  });

  test("no pick on the tab: the connection's", () => {
    expect(readsStrong({}, { strongReads: true })).toBe(true);
    expect(readsStrong(undefined, { strongReads: true })).toBe(true);
  });

  test("neither: eventually consistent", () => {
    expect(readsStrong({}, {})).toBe(false);
    expect(readsStrong(undefined, undefined)).toBe(false);
  });
});
