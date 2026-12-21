// Unit tests for the Hazardous Quality Review frontend fixes:
// - sshTunnel.ts: sshUnavailable for file-based, AWS, Mongo SRV vs TCP engines
// - lint.ts: enumMistakes & closestLabel exported directly from src/lib/lint.ts
// - connImport.ts: DynamoDB AWS_SESSION_TOKEN lands on cand.sessionToken, not cand.conn
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import type { Source } from "../src/lib/complete";
import { parseImport } from "../src/lib/connImport";
import { closestLabel, enumMistakes } from "../src/lib/lint";
import { sshUnavailable } from "../src/lib/sshTunnel";

// ---------- sshTunnel: sshUnavailable ----------

describe("sshTunnel: sshUnavailable", () => {
  test("file-based engines cannot tunnel", () => {
    const sqlite = sshUnavailable("sqlite", false);
    const duckdb = sshUnavailable("duckdb", false);
    expect(sqlite).toBeString();
    expect(sqlite).toContain("SQLite");
    expect(duckdb).toBeString();
    expect(duckdb).toContain("DuckDB");
  });

  test("DynamoDB cannot tunnel", () => {
    const msg = sshUnavailable("dynamodb", false);
    expect(msg).toBeString();
    expect(msg).toContain("DynamoDB");
  });

  test("MongoDB SRV cannot tunnel, but non-SRV MongoDB can", () => {
    const srv = sshUnavailable("mongo", true);
    expect(srv).toBeString();
    expect(srv).toContain("SRV");
    expect(sshUnavailable("mongo", false)).toBeNull();
  });

  test("TCP engines can tunnel", () => {
    for (const engine of ["postgres", "mysql", "redis"] as const) {
      expect(sshUnavailable(engine, false)).toBeNull();
    }
  });
});

// ---------- lint: enumMistakes & closestLabel exported from src/lib/lint.ts ----------

describe("lint: closestLabel and enumMistakes", () => {
  const pgSrc: Source = {
    engine: "postgres",
    schema: "public",
    schemas: ["public"],
    tables: (s) => (s === "public" ? [{ name: "orders", kind: "table", estimate: null }] : undefined),
    columns: (s, t) =>
      s === "public" && t === "orders"
        ? {
            state: "loaded",
            cols: [
              { name: "id", type: "int8", primary: true },
              { name: "status", type: "order_status", primary: false, enumValues: ["pending", "shipped", "refunded"] },
            ],
          }
        : undefined,
  };

  test("closestLabel suggests the unique label within 2 edits, or null on tie / too far", () => {
    const labels = ["pending", "shipped", "refunded"];
    expect(closestLabel("shiped", labels)).toBe("shipped");
    expect(closestLabel("shipped", labels)).toBe("shipped");
    expect(closestLabel("completely_other", labels)).toBeNull();
    expect(closestLabel("ax", ["ab", "ac"])).toBeNull();
  });

  test("enumMistakes returns empty for valid enum values", () => {
    expect(enumMistakes("select * from orders where status = 'shipped'", pgSrc)).toEqual([]);
  });

  test("enumMistakes catches invalid enum values with closest-label suggestions", () => {
    const sql = "select * from orders where status = 'shiped'";
    const mistakes = enumMistakes(sql, pgSrc);
    expect(mistakes.length).toBe(1);
    expect(mistakes[0]).toMatchObject({ value: "shiped", type: "order_status", fix: "shipped" });
    expect(sql.slice(mistakes[0].from, mistakes[0].to)).toBe("'shiped'");
  });

  test("enumMistakes checks IN (...) lists and leaves distant typos without a fix", () => {
    const sql = "select * from orders where status in ('pending', 'refundd', 'bogus_status')";
    const mistakes = enumMistakes(sql, pgSrc);
    expect(mistakes.length).toBe(2);
    expect(mistakes[0]).toMatchObject({ value: "refundd", type: "order_status", fix: "refunded" });
    expect(mistakes[1]).toMatchObject({ value: "bogus_status", type: "order_status", fix: null });
  });
});

// ---------- connImport: DynamoDB AWS_SESSION_TOKEN ----------

describe("connImport: DynamoDB AWS_SESSION_TOKEN", () => {
  test("lands on cand.sessionToken and not on cand.conn", () => {
    const env = [
      "DYNAMODB_ENDPOINT=http://localhost:8000",
      "AWS_REGION=ap-southeast-1",
      "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE",
      "AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      "AWS_SESSION_TOKEN=FwoGZXIvYXdzEBYaDTestSessionToken",
    ].join("\n");

    const res = parseImport(env);
    expect(res.candidates.length).toBe(1);
    const cand = res.candidates[0];
    expect(cand.engine).toBe("dynamodb");
    expect(cand.conn.awsAuth).toBe("keys");
    expect(cand.conn.region).toBe("ap-southeast-1");
    expect(cand.conn.user).toBe("AKIAIOSFODNN7EXAMPLE");
    expect(cand.password).toBe("wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY");
    expect(cand.sessionToken).toBe("FwoGZXIvYXdzEBYaDTestSessionToken");
    expect(cand.conn.sessionToken).toBeUndefined();
    expect("sessionToken" in cand.conn).toBe(false);
    expect(cand.keys.some((k) => k.key === "AWS_SESSION_TOKEN" && k.to === "Session token")).toBe(true);
    expect(res.lineSecret[4]).toBe("FwoGZXIvYXdzEBYaDTestSessionToken");
  });
});
