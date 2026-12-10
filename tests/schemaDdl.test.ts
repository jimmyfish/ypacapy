// Tests for which engines take DDL in caps (src/lib/caps.ts): noDdl only on DynamoDB, and alter meaning "has a column
// editor", which ClickHouse and Cassandra don't have. Outside src/ on purpose so tsc (include: ["src"]) doesn't see
// bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { caps, ENGINES } from "../src/lib/caps";

/** the engines with a column editor */
const WITH_EDITOR = ["postgres", "cockroach", "supabase", "mysql", "mariadb", "sqlite", "duckdb", "mssql", "oracle"] as const;

describe("caps: noDdl", () => {
  test("only DynamoDB has it", () => {
    expect(ENGINES.filter((e) => caps(e).noDdl)).toEqual(["dynamodb"]);
    expect(caps("dynamodb").noDdl).toBe(true);
  });

  test("ClickHouse and Cassandra don't", () => {
    expect(caps("clickhouse").noDdl).toBeUndefined();
    expect(caps("cassandra").noDdl).toBeUndefined();
  });
});

describe("caps: alter (a column editor)", () => {
  for (const e of WITH_EDITOR) {
    test(`${e} has one`, () => {
      expect(caps(e).alter).toBe(true);
    });
  }

  test("ClickHouse, Cassandra and DynamoDB don't", () => {
    expect(caps("clickhouse").alter).toBe(false);
    expect(caps("cassandra").alter).toBe(false);
    expect(caps("dynamodb").alter).toBe(false);
  });

  test("every other engine doesn't", () => {
    const rest = ENGINES.filter((e) => !(WITH_EDITOR as readonly string[]).includes(e));
    expect(rest.filter((e) => caps(e).alter)).toEqual([]);
  });
});
