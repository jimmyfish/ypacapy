// Tests for the clipboard import's grouping, engine detection, defaults, names and missing fields
// (src/lib/connImport.ts), and that it never throws. Helpers and fixtures: importKit.ts.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { MISSING_LABEL, parseImport } from "../src/lib/connImport";
import type { ImportCandidate, ImportResult, MissingField } from "../src/lib/connImport";
import type { Engine } from "../src/types";
import { byName, INFISICAL_TSV, invariants, LARAVEL, LARAVEL11, lineOf, noPassword, parse } from "./importKit";

// ---------- grouping, engine, defaults ----------

describe("engine detection", () => {
  test.each([
    ["pgsql", "postgres"],
    ["mysql", "mysql"],
    ["sqlsrv", "mssql"],
  ] as [string, Engine][])("DB_CONNECTION=%s means %s", (value, engine) => {
    const r = parse(`DB_CONNECTION=${value}\nDB_HOST=db.internal\nDB_DATABASE=app\nDB_USERNAME=u\n`);
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].engine).toBe(engine);
    expect(r.candidates[0].why).toContain(value);
  });

  test("REDIS_CLIENT=phpredis means redis", () => {
    const r = parse("REDIS_CLIENT=phpredis\nREDIS_HOST=cache.internal\n");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].engine).toBe("redis");
  });

  test.each([
    ["5432", "postgres"],
    ["3306", "mysql"],
    ["26257", "cockroach"],
    ["6379", "redis"],
    ["27017", "mongo"],
    ["1433", "mssql"],
    ["8123", "clickhouse"],
    ["9042", "cassandra"],
  ] as [string, Engine][])("port %s means %s", (port, engine) => {
    const r = parse(`DB_HOST=db.internal\nDB_PORT=${port}\nDB_USERNAME=u\n`);
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe(engine);
    expect(c.conn.port).toBe(Number(port));
    expect(c.why).toContain(port);
  });

  test.each([
    ["POSTGRES_", "postgres", 5432],
    ["REDIS_", "redis", 6379],
    ["MONGO_", "mongo", 27017],
  ] as [string, Engine, number][])("prefix %s means %s and the port defaults", (prefix, engine, port) => {
    const r = parse(`${prefix}HOST=db.internal\n${prefix}USER=u\n`);
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe(engine);
    expect(c.conn.port).toBe(port);
    expect(c.missing).not.toContain("port");
  });

  test("engine key beats port", () => {
    const r = parse("DB_CONNECTION=pgsql\nDB_HOST=h\nDB_PORT=3306\nDB_DATABASE=app\n");
    expect(r.candidates[0].engine).toBe("postgres");
    expect(r.candidates[0].conn.port).toBe(3306);
  });

  test("prefix word beats port", () => {
    const r = parse("POSTGRES_HOST=h\nPOSTGRES_PORT=3306\nPOSTGRES_DB=app\n");
    expect(r.candidates[0].engine).toBe("postgres");
  });

  test("URL scheme beats engine key", () => {
    const r = parse("DB_CONNECTION=mysql\nDB_URL=postgres://u:p@pg.internal:5432/app\n");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].engine).toBe("postgres");
    expect(r.candidates[0].conn.host).toBe("pg.internal");
  });

  test("no clue: engine null, the engine missing", () => {
    const r = parse("WAREHOUSE_HOST=wh.internal\nWAREHOUSE_USER=etl\n");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].engine).toBeNull();
    expect(r.candidates[0].missing).toContain("engine");
  });
});

describe("defaults and missing", () => {
  test.each([
    ["known engine, no port: default port filled, not missing", "DB_CONNECTION=pgsql\nDB_HOST=pg.internal\nDB_DATABASE=app\nDB_USERNAME=u\n", { conn: { port: 5432 } }],
    ["sqlsrv with no port gets 1433", "DB_CONNECTION=sqlsrv\nDB_HOST=sql.internal\nDB_DATABASE=erp\nDB_USERNAME=sa\n", { engine: "mssql", conn: { port: 1433 } }],
  ] as [string, string, Partial<ImportCandidate>][])("%s", (_, text, want) => {
    const c = parse(text).candidates[0];
    expect(c).toMatchObject(want);
    expect(typeof c.conn.port).toBe("number");
    expect(c.missing).not.toContain("port");
  });

  test("no host: Host missing", () => {
    const r = parse("DB_CONNECTION=pgsql\nDB_DATABASE=app\nDB_USERNAME=u\n");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].missing).toContain("host");
    expect(r.candidates[0].conn.host).toBeFalsy();
  });

  test.each([
    ["MYSQL_*", "MYSQL_USER=app\nMYSQL_PASSWORD=apppw\nMYSQL_DATABASE=appdb\n", { engine: "mysql", conn: { host: "localhost", port: 3306 } }],
    ["MONGO_INITDB_*", "MONGO_INITDB_ROOT_USERNAME=root\nMONGO_INITDB_ROOT_PASSWORD=rootpw\n", { engine: "mongo", conn: { host: "localhost", port: 27017 }, password: "rootpw" }],
  ] as [string, string, Partial<ImportCandidate>][])("%s image vars default to localhost", (_, text, want) => {
    const r = parse(text);
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c).toMatchObject(want);
    expect(c.missing).not.toContain("host");
  });

  test.each([["DB_PASSWORD="], ['DB_PASSWORD=""'], ["DB_PASSWORD=null"], ["DB_PASSWORD=''"]])(
    "%s means no password",
    (line) => {
      const r = parse(`DB_CONNECTION=mysql\nDB_HOST=h\nDB_DATABASE=app\n${line}\n`);
      noPassword(r.candidates[0]);
    },
  );

  test("DB_HOST=null is empty: Host missing", () => {
    const r = parse("DB_CONNECTION=mysql\nDB_HOST=null\nDB_DATABASE=app\n");
    const c = r.candidates[0];
    expect(c.conn.host === undefined || c.conn.host === "").toBe(true);
    expect(c.missing).toContain("host");
  });
});

describe("non-db groups", () => {
  test("MAIL_, MEMCACHED_, APP_, AWS_ are not candidates and land in unused", () => {
    const r = parse(
      [
        "APP_KEY=base64:abc",
        "MAIL_HOST=smtp.mailgun.org",
        "MAIL_PORT=587",
        "MEMCACHED_HOST=127.0.0.1",
        "AWS_ACCESS_KEY_ID=AKIAEXAMPLE",
        "AWS_SECRET_ACCESS_KEY=secretexample",
        "AWS_DEFAULT_REGION=us-east-1",
      ].join("\n"),
    );
    expect(r.candidates.length).toBe(0);
    for (const k of ["APP_KEY", "MAIL_HOST", "MAIL_PORT", "MEMCACHED_HOST", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]) {
      expect(r.unused).toContain(k);
    }
    expect(r.lineTo.every((t) => t === -1)).toBe(true);
    expect(r.lineSecret[lineOf(r, "AWS_SECRET_ACCESS_KEY")]).toBe("secretexample");
  });
});

describe("URL values inside a group", () => {
  test("REDIS_URL=rediss://: redis, password, TLS on", () => {
    const r = parse("REDIS_URL=rediss://default:pw@cache.internal:6379/0\n");
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe("redis");
    expect(c.conn.host).toBe("cache.internal");
    expect(c.conn.port).toBe(6379);
    expect(c.password).toBe("pw");
    expect(c.conn.tls).toBeTruthy();
    expect(c.conn.tls).not.toBe("off");
    expect(c.why).toContain("rediss");
    expect(r.lineSecret[0]).toContain("pw");
  });
});

describe("names", () => {
  test.each([
    ["shop", "DB_CONNECTION=mysql\nDB_HOST=h\nDB_DATABASE=shop\n", "mysql"],
    ["redis", "REDIS_HOST=h\nREDIS_PORT=6379\n", "redis"],
  ] as [string, string, Engine][])("generic prefix uses the database name; engine word when none: %s", (name, text, engine) => {
    expect(byName(parse(text), name).engine).toBe(engine);
  });

  test("prefix in lower case", () => {
    const r = parse(INFISICAL_TSV);
    expect(r.candidates.map((c) => c.name).sort()).toEqual(["source", "target"]);
  });

  test("two groups with the same database get different names", () => {
    const r = parse(
      "DB_HOST=a.internal\nDB_PORT=5432\nDB_DATABASE=shop\nDATABASE_HOST=b.internal\nDATABASE_PORT=5432\nDATABASE_NAME=shop\n",
    );
    expect(r.candidates.length).toBe(2);
    expect(r.candidates[0].name).not.toBe(r.candidates[1].name);
  });
});

// ---------- never throws ----------

describe("never throws", () => {
  test.each([
    ["empty", ""],
    ["blank lines", "  \n\n\t\n"],
    ["prose", "Hey, can you check the staging database? It's been slow since Tuesday. Thanks!"],
    ["binary-ish junk", "\u0000\u0001\u0002�ÿ\u0007PK\u0003\u0004\u001b[31m\r\n\u0000==\u0000"],
    ["JSON without connections", '{"a":1,"b":[1,2,3]}'],
    ["JSON array of numbers", "[1,2,3]"],
    ["broken JSON", '{"DB_HOST": '],
    ["lone equals signs", "=\n==\n=value\nKEY=\n"],
    ["unbalanced quotes", 'DB_X="unterminated\nFOO=\'bar'],
    ["a URL that is not a db", "https://example.com/some/page?x=1"],
  ])("%s gives no candidates", (_name, text) => {
    let r: ImportResult | undefined;
    expect(() => {
      r = parseImport(text);
    }).not.toThrow();
    invariants(r!);
    expect(r!.candidates.length).toBe(0);
  });
});

describe("engine keys outside a database prefix", () => {
  test("CACHE_STORE, QUEUE_CONNECTION and SESSION_DRIVER naming redis are not connections", () => {
    const r = parseImport("CACHE_STORE=redis\nQUEUE_CONNECTION=redis\nSESSION_DRIVER=redis\nBROADCAST_CONNECTION=redis\n");
    expect(r.candidates.length).toBe(0);
  });
});

// ---------- missing keys and their words ----------

describe("missing: keys, worded by MISSING_LABEL", () => {
  const KEYS: MissingField[] = ["engine", "file", "host", "port", "database", "user", "password"];

  test("every key has its words", () => {
    expect(Object.keys(MISSING_LABEL).sort()).toEqual([...KEYS].sort());
    for (const k of KEYS) {
      expect(typeof MISSING_LABEL[k]).toBe("string");
      expect(MISSING_LABEL[k].length).toBeGreaterThan(0);
    }
    expect(MISSING_LABEL.engine).toBe("the engine");
    expect(MISSING_LABEL.file).toBe("the file");
    expect(MISSING_LABEL.host).toBe("Host");
    expect(MISSING_LABEL.port).toBe("Port");
  });

  test("candidates hold keys, never the words", () => {
    const texts = [
      "WAREHOUSE_HOST=wh.internal\nWAREHOUSE_USER=etl\n",
      "DB_CONNECTION=pgsql\nDB_DATABASE=app\nDB_USERNAME=u\n",
      "DB_CONNECTION=sqlite\n",
      LARAVEL,
      LARAVEL11,
    ];
    for (const t of texts) {
      for (const c of parse(t).candidates) {
        for (const m of c.missing) expect(KEYS).toContain(m);
      }
    }
  });
});

describe("quoted .env value over lines", () => {
  test("JSON inside a quoted value doesn't make the text read as YAML", () => {
    const json = ["'{", '  "realm-a": {', '    "admin_username": "a",', '    "admin_password": "p"', "  },", '  "realm-b": {', '    "admin_username": "b",', '    "admin_password": "q"', "  },", '  "realm-c": {', '    "admin_username": "c",', '    "admin_password": "r"', "  }", "}'"];
    const r = parse(`DB_HOST='10.0.0.1'\nDB_NAME='app'\nDB_PASSWORD='pw'\nDB_PORT='5432'\nDB_USER='u'\nADMIN_CONFIGS=${json.join("\n")}\n`);
    expect(r.format).toBe("env");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].missing).toEqual([]);
  });
});
