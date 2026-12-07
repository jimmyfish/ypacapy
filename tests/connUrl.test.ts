// Tests for the connection dialog's URL field (src/lib/connUrl.ts parseUrl), written against its contract.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { parseUrl } from "../src/lib/connUrl";
import { readUrl } from "../src/lib/import/readers";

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
});

describe("parseUrl: SQL Server connection strings", () => {
  test.each([["Server=h;Database=d"], ["Data Source=h;Database=d"], ["Address=h;Database=d"], ["Addr=h;Database=d"]])("%s: the host, the database, port 1433", (v) => {
    expect(parseUrl(v, "postgres")).toMatchObject({ engine: "mssql", host: "h", database: "d", port: "1433", instance: "" });
  });

  test.each([["Server=h,1444;Database=d"], ["Addr=h,1444;Database=d"], ["Address=tcp:h,1444;Database=d"]])("%s keeps its port", (v) => {
    expect(parseUrl(v, "postgres")).toMatchObject({ engine: "mssql", host: "h", database: "d", port: "1444" });
  });
});

// The URL field reads what the clipboard's import reads: jdbc:, a +driver after the scheme, and the scheme aliases
describe("parseUrl: what the clipboard import reads too", () => {
  const url = (v: string, current: Parameters<typeof parseUrl>[1] = "postgres") => {
    const p = parseUrl(v, current);
    if (!p) throw new Error(`parseUrl gave null for ${v}`);
    return p;
  };

  test("jdbc:postgresql://", () => {
    expect(url("jdbc:postgresql://u@h:5432/db")).toMatchObject({ engine: "postgres", user: "u", host: "h", port: "5432", database: "db" });
    expect(url("jdbc:postgresql://u@h:5432/db").password).toBeUndefined();
    // the dialog's old null for it is gone
    expect(parseUrl("jdbc:postgresql://h:5432/db", "postgres")).toMatchObject({ engine: "postgres", host: "h", port: "5432", database: "db" });
  });

  test("jdbc:mysql://", () => {
    expect(url("jdbc:mysql://h:3306/db")).toMatchObject({ engine: "mysql", user: "", host: "h", port: "3306", database: "db" });
    // MariaDB picked: a mysql:// URL doesn't switch it, with jdbc: or without
    expect(url("jdbc:mysql://h:3306/db", "mariadb").engine).toBe("mariadb");
  });

  test("a +driver after the scheme goes", () => {
    expect(url("postgresql+asyncpg://u:p@h/db")).toMatchObject({ engine: "postgres", user: "u", password: "p", host: "h", port: "", database: "db" });
    expect(url("mysql+pymysql://u@h/db")).toMatchObject({ engine: "mysql", user: "u", host: "h", port: "", database: "db" });
    expect(url("mysql+pymysql://u@h/db").password).toBeUndefined();
  });

  test("postgis:// and pgsql:// are PostgreSQL; crdb:// is CockroachDB", () => {
    expect(url("postgis://u:p@h:5432/gis")).toMatchObject({ engine: "postgres", user: "u", password: "p", host: "h", port: "5432", database: "gis" });
    expect(url("pgsql://u@h:5433/app")).toMatchObject({ engine: "postgres", user: "u", host: "h", port: "5433", database: "app" });
    expect(url("crdb://root@h:26257/defaultdb")).toMatchObject({ engine: "cockroach", user: "root", host: "h", port: "26257", database: "defaultdb" });
    // crdb:// says CockroachDB even off its port
    expect(url("crdb://h/defaultdb").engine).toBe("cockroach");
  });

  // the same reading as the clipboard's (readUrl strips jdbc: and the +driver, maps the aliases, then reads)
  test.each([
    ["jdbc:postgresql://u@h:5432/db"],
    ["jdbc:mysql://h:3306/db"],
    ["postgresql+asyncpg://u:p@h/db"],
    ["mysql+pymysql://u@h/db"],
    ["postgis://u:p@h:5432/gis"],
    ["pgsql://u@h:5433/app"],
    ["crdb://root@h:26257/defaultdb"],
    ["crdb://h/defaultdb"],
    ["jdbc:postgresql://h:5432/db?sslmode=require"],
    ["jdbc:sqlserver://h:1433;databaseName=d;user=u"],
  ])("%s reads as the clipboard reads it", (v) => {
    const read = readUrl(v, null);
    expect(read).not.toBeNull();
    expect(parseUrl(v, "postgres")).toEqual(read!.parts);
  });

  // what it read before reads the same
  test.each([
    ["postgresql://ops:pw@db.internal:5432/shop", "postgres", { engine: "postgres", user: "ops", password: "pw", host: "db.internal", port: "5432", database: "shop" }],
    ["postgres://u@h/app?sslmode=verify-full", "postgres", { engine: "postgres", user: "u", host: "h", port: "", database: "app", sslMode: "verify-full" }],
    ["mysql://root@h:3306/app", "mariadb", { engine: "mariadb", user: "root", host: "h", port: "3306", database: "app" }],
    ["cockroachdb://h:26257/defaultdb", "postgres", { engine: "cockroach", user: "", host: "h", port: "26257", database: "defaultdb" }],
  ] as [string, Parameters<typeof parseUrl>[1], Record<string, unknown>][])("%s still reads as before", (v, current, want) => {
    expect(parseUrl(v, current)).toEqual(want);
  });

  test("a web address and plain text are still no URL", () => {
    expect(parseUrl("hello there", "postgres")).toBeNull();
    expect(parseUrl("ftp://h/x", "postgres")).toBeNull();
  });
});
