// Tests for the connection rules shared by the form and the import (src/lib/connRules.ts), written against its
// contract: the TLS a connection starts with, and when an address has no port.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { portless, tlsDefault } from "../src/lib/connRules";
import type { Engine } from "../src/types";

const BOTH = [false, true];

// ---------- tlsDefault ----------

describe("tlsDefault: SQL Server", () => {
  test.each(BOTH)("always on (saved: %p)", (saved) => {
    expect(tlsDefault("mssql", {}, saved)).toBe("on");
    expect(tlsDefault("mssql", { port: 1433 }, saved)).toBe("on");
    expect(tlsDefault("mssql", { sslCa: "/ca.pem", tlsCert: "/c.pem" }, saved)).toBe("on");
  });
});

describe("tlsDefault: REST engines", () => {
  test.each([
    ["elasticsearch", "on"],
    ["opensearch", "on"],
    ["qdrant", "off"],
  ] as [Engine, string][])("%s: a new connection starts %s", (engine, want) => {
    expect(tlsDefault(engine, {}, false)).toBe(want);
  });

  test.each(["elasticsearch", "opensearch", "qdrant"] as Engine[])("%s: a saved one without TLS reads as off", (engine) => {
    expect(tlsDefault(engine, {}, true)).toBe("off");
  });

  test("the other fields don't change it", () => {
    expect(tlsDefault("qdrant", { sslCa: "/ca.pem", tlsCert: "/c.pem", port: 6333 }, false)).toBe("off");
    expect(tlsDefault("elasticsearch", { sslCa: "/ca.pem" }, true)).toBe("off");
    expect(tlsDefault("opensearch", { port: 9200, srv: true }, false)).toBe("on");
  });
});

describe("tlsDefault: Redis and Cassandra", () => {
  test.each([
    ["redis", false],
    ["redis", true],
    ["cassandra", false],
    ["cassandra", true],
  ] as [Engine, boolean][])("%s is off (saved: %p), whatever the fields", (engine, saved) => {
    expect(tlsDefault(engine, {}, saved)).toBe("off");
    expect(tlsDefault(engine, { sslCa: "/ca.pem" }, saved)).toBe("off");
    expect(tlsDefault(engine, { tlsCert: "/c.pem" }, saved)).toBe("off");
    expect(tlsDefault(engine, { srv: true, port: 8443 }, saved)).toBe("off");
  });
});

describe("tlsDefault: ClickHouse", () => {
  test.each(BOTH)("port 8443, a CA or a client cert: on (saved: %p)", (saved) => {
    expect(tlsDefault("clickhouse", { port: 8443 }, saved)).toBe("on");
    expect(tlsDefault("clickhouse", { sslCa: "/ca.pem" }, saved)).toBe("on");
    expect(tlsDefault("clickhouse", { tlsCert: "/c.pem" }, saved)).toBe("on");
    expect(tlsDefault("clickhouse", { port: 8123, sslCa: "/ca.pem" }, saved)).toBe("on");
  });

  test.each(BOTH)("otherwise off (saved: %p)", (saved) => {
    expect(tlsDefault("clickhouse", {}, saved)).toBe("off");
    expect(tlsDefault("clickhouse", { port: 8123 }, saved)).toBe("off");
    expect(tlsDefault("clickhouse", { port: 9000 }, saved)).toBe("off");
    // SRV is MongoDB's, not a ClickHouse rule
    expect(tlsDefault("clickhouse", { srv: true }, saved)).toBe("off");
    // empty paths are no file
    expect(tlsDefault("clickhouse", { sslCa: "", tlsCert: "" }, saved)).toBe("off");
  });
});

describe("tlsDefault: the other engines", () => {
  const others = ["postgres", "mysql", "mariadb", "cockroach", "mongo"] as Engine[];

  test.each(others)("%s: SRV, a CA or a client cert turns it on", (engine) => {
    for (const saved of BOTH) {
      expect(tlsDefault(engine, { srv: true }, saved)).toBe("on");
      expect(tlsDefault(engine, { sslCa: "/ca.pem" }, saved)).toBe("on");
      expect(tlsDefault(engine, { tlsCert: "/c.pem" }, saved)).toBe("on");
    }
  });

  test.each(others)("%s: none of them: off, whatever the port", (engine) => {
    for (const saved of BOTH) {
      expect(tlsDefault(engine, {}, saved)).toBe("off");
      expect(tlsDefault(engine, { port: 8443 }, saved)).toBe("off");
      expect(tlsDefault(engine, { srv: false, sslCa: "", tlsCert: "" }, saved)).toBe("off");
    }
  });
});

// ---------- portless ----------

describe("portless", () => {
  test("MongoDB with SRV has no port", () => {
    expect(portless("mongo", { srv: true })).toBe(true);
    expect(portless("mongo", { srv: true, port: 27017 })).toBe(true);
  });

  test("MongoDB without SRV has one", () => {
    expect(portless("mongo", {})).toBe(false);
    expect(portless("mongo", { srv: false, port: 27017 })).toBe(false);
  });

  test("SQL Server: a named instance without a port has none", () => {
    expect(portless("mssql", { instance: "SQLEXPRESS" })).toBe(true);
  });

  test("SQL Server: a port, or no instance, means a port", () => {
    expect(portless("mssql", { instance: "SQLEXPRESS", port: 1433 })).toBe(false);
    expect(portless("mssql", { instance: "" })).toBe(false);
    expect(portless("mssql", {})).toBe(false);
    expect(portless("mssql", { port: 1500 })).toBe(false);
  });

  test.each(["postgres", "mysql", "mariadb", "cockroach", "redis", "clickhouse", "cassandra", "elasticsearch", "qdrant"] as Engine[])(
    "%s always has a port",
    (engine) => {
      expect(portless(engine, {})).toBe(false);
      expect(portless(engine, { srv: true })).toBe(false);
      expect(portless(engine, { instance: "SQLEXPRESS" })).toBe(false);
    },
  );
});
