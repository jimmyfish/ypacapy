// Tests for the DuckDB driver's words on the frontend (src/lib/driverApi.ts): driverNeed reads Rust's missing and
// out-of-date texts exactly, driverCrashed tells a run that lost its driver from DuckDB's own errors.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, mock, test } from "bun:test";

mock.module("@tauri-apps/api/core", () => ({ invoke: async () => null }));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { driverNeed, driverCrashed, DRIVER_MISSING, DRIVER_OUTDATED, BAD_SIGNATURE } = await import("../src/lib/driverApi");

describe("Rust's words", () => {
  test("are the texts Rust sends", () => {
    expect(DRIVER_MISSING).toBe("DuckDB isn't installed yet.");
    expect(DRIVER_OUTDATED).toBe("The DuckDB driver is out of date.");
    expect(BAD_SIGNATURE).toBe("The download didn't pass the signature check.");
  });
});

describe("driverNeed", () => {
  test.each([
    ["DuckDB isn't installed yet.", "missing"],
    ["  DuckDB isn't installed yet.\n", "missing"],
    ["The DuckDB driver is out of date.", "outdated"],
    ["Table with name nope does not exist!", null],
    // only the whole text: DuckDB's own words that happen to contain it are not a missing driver
    ["Error: DuckDB isn't installed yet. Or is it?", null],
    ["The download didn't pass the signature check.", null],
    ["", null],
  ] as [string, "missing" | "outdated" | null][])("%s", (text, need) => {
    expect(driverNeed("duckdb", text)).toBe(need);
  });

  test("nothing to read is no need", () => {
    expect(driverNeed("duckdb", null)).toBeNull();
    expect(driverNeed("duckdb", undefined)).toBeNull();
  });

  test("only DuckDB has a driver", () => {
    expect(driverNeed("sqlite", "DuckDB isn't installed yet.")).toBeNull();
    expect(driverNeed(undefined, "The DuckDB driver is out of date.")).toBeNull();
  });
});

describe("driverCrashed", () => {
  test("DuckDB stopped, in the driver's words", () => {
    expect(driverCrashed({ title: "DuckDB stopped", message: "The DuckDB driver quit while this query ran." })).toBe(true);
  });

  test("DuckDB's own errors are not a crash", () => {
    expect(driverCrashed({ title: "Table with name nope does not exist", message: "Table with name nope does not exist!" })).toBe(false);
    expect(driverCrashed({ title: "DuckDB stopped", message: "something else" })).toBe(false);
    expect(driverCrashed({ title: "Interrupted", message: "The DuckDB driver quit" })).toBe(false);
  });
});
