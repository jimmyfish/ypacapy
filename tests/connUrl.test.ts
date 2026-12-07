// Tests for the connection dialog's URL field (src/lib/connUrl.ts parseUrl), written against its contract.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { parseUrl } from "../src/lib/connUrl";

describe("parseUrl: ClickHouse, Cassandra and SQL Server URLs", () => {
  const url = (v: string) => {
    const p = parseUrl(v, "postgres");
    if (!p) throw new Error(`parseUrl gave null for ${v}`);
    return p;
  };

  test("clickhouse:// with everything", () => {
    expect(url("clickhouse://u:p@h:8123/db")).toMatchObject({ engine: "clickhouse", host: "h", port: "8123", database: "db", user: "u", password: "p" });
  });

  test("clickhouses:// is TLS on 8443", () => {
    expect(url("clickhouses://h")).toMatchObject({ engine: "clickhouse", host: "h", tls: true, port: "8443" });
  });

  test("the native port reads as the HTTP one, with a note", () => {
    const p = url("clickhouse://h:9000");
    expect(p).toMatchObject({ engine: "clickhouse", host: "h", port: "8123" });
    const note = (p as { note?: string }).note;
    expect(typeof note).toBe("string");
    expect(note).toMatch(/native/i);
    expect(note).toContain("9000");
  });

  test("cassandra:// and scylla:// are Cassandra on 9042", () => {
    expect(url("cassandra://h/ks")).toMatchObject({ engine: "cassandra", host: "h", port: "9042", database: "ks" });
    expect(url("scylla://h")).toMatchObject({ engine: "cassandra", host: "h", port: "9042" });
  });

  test("sqlserver:// JDBC style: instance and properties", () => {
    expect(url("sqlserver://h\\inst;databaseName=d;user=u")).toMatchObject({ engine: "mssql", host: "h", instance: "inst", database: "d", user: "u" });
  });

  test("mssql:// with a port", () => {
    expect(url("mssql://h:1500")).toMatchObject({ engine: "mssql", host: "h", port: "1500" });
  });

  test("jdbc: isn't stripped by parseUrl (the clipboard's reader does that)", () => {
    expect(parseUrl("jdbc:postgresql://h:5432/db", "postgres")).toBeNull();
  });
});

describe("parseUrl: SQL Server connection strings", () => {
  test.each([["Server=h;Database=d"], ["Data Source=h;Database=d"], ["Address=h;Database=d"], ["Addr=h;Database=d"]])("%s: the host, the database, port 1433", (v) => {
    expect(parseUrl(v, "postgres")).toMatchObject({ engine: "mssql", host: "h", database: "d", port: "1433", instance: "" });
  });

  test.each([["Server=h,1444;Database=d"], ["Addr=h,1444;Database=d"], ["Address=tcp:h,1444;Database=d"]])("%s keeps its port", (v) => {
    expect(parseUrl(v, "postgres")).toMatchObject({ engine: "mssql", host: "h", database: "d", port: "1444" });
  });
});
