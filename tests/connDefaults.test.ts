// Tests for the defaults a connection falls back on (src/lib/connDefaults.ts), written against its contract:
// the level a new connection starts at, and the row limit a query or a table page uses.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { DEFAULT_ROW_LIMIT, DEFAULT_STATEMENT_TIMEOUT, newConnLevel, pageLimit, rowLimitOf } from "../src/lib/connDefaults";
import { DEFAULT_LEVEL, type SecurityLevel } from "../src/types";
import { ENGINE_FACTS } from "../src/bindings/engineFacts";
import { ENGINES, caps } from "../src/lib/caps";

const BOTH = [false, true];

describe("constants", () => {
  test("the fixed fallbacks", () => {
    expect(DEFAULT_ROW_LIMIT).toBe(100);
    expect(DEFAULT_STATEMENT_TIMEOUT).toBe(30);
    expect(DEFAULT_LEVEL).toBe("none");
  });
});

// ---------- newConnLevel ----------

describe("newConnLevel", () => {
  test.each(BOTH)("no default in Settings: none (passphrase set: %p)", (passSet) => {
    expect(newConnLevel({}, passSet)).toBe("none");
    expect(newConnLevel({ defaultLevel: undefined }, passSet)).toBe("none");
  });

  test("strict without a passphrase starts at low", () => {
    expect(newConnLevel({ defaultLevel: "strict" }, false)).toBe("low");
  });

  test("strict with a passphrase stays strict", () => {
    expect(newConnLevel({ defaultLevel: "strict" }, true)).toBe("strict");
  });

  test.each([
    ["low", false],
    ["low", true],
    ["none", false],
    ["none", true],
  ] as [SecurityLevel, boolean][])("%s passes through (passphrase set: %p)", (level, passSet) => {
    expect(newConnLevel({ defaultLevel: level }, passSet)).toBe(level);
  });
});

// ---------- rowLimitOf ----------

describe("rowLimitOf", () => {
  test("the connection's own limit wins", () => {
    expect(rowLimitOf({ rowLimit: 50 }, { rowLimit: 500 })).toBe(50);
    expect(rowLimitOf({ rowLimit: 5000 }, {})).toBe(5000);
  });

  test("no limit on the connection: Settings'", () => {
    expect(rowLimitOf({}, { rowLimit: 500 })).toBe(500);
    expect(rowLimitOf({ rowLimit: undefined }, { rowLimit: 500 })).toBe(500);
    expect(rowLimitOf(undefined, { rowLimit: 500 })).toBe(500);
  });

  test("0 falls through like missing", () => {
    expect(rowLimitOf({ rowLimit: 0 }, { rowLimit: 500 })).toBe(500);
    expect(rowLimitOf({ rowLimit: 0 }, { rowLimit: 0 })).toBe(DEFAULT_ROW_LIMIT);
  });

  test("neither set: 100", () => {
    expect(rowLimitOf({}, {})).toBe(100);
    expect(rowLimitOf(undefined, {})).toBe(100);
    expect(rowLimitOf(undefined, { rowLimit: undefined })).toBe(100);
  });
});

// ---------- pageLimit ----------

describe("pageLimit", () => {
  const conn = { rowLimit: 50 };
  const settings = { rowLimit: 500 };

  test("a positive per-page limit on the tab wins", () => {
    expect(pageLimit(conn, settings, { limit: "25" })).toBe(25);
    expect(pageLimit(conn, settings, { limit: "1000" })).toBe(1000);
    expect(pageLimit(undefined, {}, { limit: "7" })).toBe(7);
  });

  test("it is a number, not the string", () => {
    expect(typeof pageLimit(conn, settings, { limit: "25" })).toBe("number");
  });

  test.each([undefined, "", "0", "-5", "abc", "  "])("tab limit %p: the row limit", (limit) => {
    expect(pageLimit(conn, settings, { limit })).toBe(50);
    expect(pageLimit({}, settings, { limit })).toBe(500);
    expect(pageLimit(undefined, {}, { limit })).toBe(100);
  });

  test("no limit key on the tab: the row limit", () => {
    expect(pageLimit(conn, settings, {})).toBe(50);
  });
});

// ---------- engine facts ----------

describe("engine facts from Rust (src/bindings/engineFacts.ts)", () => {
  test.each([...ENGINES])("%s reads its name, port and wire from Rust's row", (e) => {
    const f = ENGINE_FACTS[e];
    expect([caps(e).name, caps(e).port, caps(e).wire]).toEqual([f.name, f.port ?? undefined, f.wire]);
  });
});
