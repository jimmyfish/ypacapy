// Tests for whether a URL wrote its port (src/lib/connUrl.ts portWritten), pinned for SQL Server's JDBC URLs and
// connection strings before that reading moves into SQL Server's engine module, plus a plain postgresql:// URL.
// The URLs are as normUrl gives them (jdbc: already gone). Outside src/ on purpose so tsc (include: ["src"]) doesn't
// see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { portWritten } from "../src/lib/connUrl";

describe("portWritten: SQL Server, JDBC's way", () => {
  // the same answer whether the engine is known yet or not
  for (const engine of ["mssql", undefined] as const) {
    test(`a port after the host (${engine ?? "no engine"})`, () => {
      expect(portWritten("sqlserver://host:1433;databaseName=x", true, engine)).toBe(true);
    });

    test(`no port after the host (${engine ?? "no engine"})`, () => {
      expect(portWritten("sqlserver://host;databaseName=x", true, engine)).toBe(false);
    });

    test(`a port after the instance (${engine ?? "no engine"})`, () => {
      expect(portWritten("sqlserver://host\\inst:1500;databaseName=x", true, engine)).toBe(true);
    });

    test(`no port after the instance (${engine ?? "no engine"})`, () => {
      expect(portWritten("sqlserver://host\\inst;databaseName=x", true, engine)).toBe(false);
    });
  }
});

describe("portWritten: SQL Server's connection string", () => {
  test("a port after the server", () => {
    expect(portWritten("Server=tcp:host,1433;Database=x;User Id=sa", false, "mssql")).toBe(true);
  });

  test("no port after the server", () => {
    expect(portWritten("Server=host;Database=x;User Id=sa", false, "mssql")).toBe(false);
  });
});

describe("portWritten: a plain URL", () => {
  test("postgresql:// with a port", () => {
    expect(portWritten("postgresql://h:5432/db", true, "postgres")).toBe(true);
  });

  test("postgresql:// without one", () => {
    expect(portWritten("postgresql://h/db", true, "postgres")).toBe(false);
  });
});
