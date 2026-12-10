// Tests for the clipboard import's service envs, the URL schemes it shares with the dialog's URL field, and SQL
// Server connection strings (src/lib/connImport.ts, src/lib/import/readers.ts). Helpers: importKit.ts.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { parseImport, toConn } from "../src/lib/connImport";
import type { ImportResult } from "../src/lib/connImport";
import { dbUrl, urlish } from "../src/lib/import/readers";
import { parseUrl } from "../src/lib/connUrl";
import type { Engine } from "../src/types";
import { invariants, parse } from "./importKit";

// Go- and Spring-style service envs, values made up
describe("service envs", () => {
  const names = (r: ImportResult) => r.candidates.map((c) => `${c.name}:${c.engine}`);

  test.each([
    ["a service's host and port without a login is not a database, whatever the port", "MAILER_HOST=mailer.internal\nMAILER_PORT=5432\nHOST=0.0.0.0\nPORT=5432\nPAYMENTS_HOST=payments.internal\nPAYMENTS_PORT=6379\n"],
    ["port 9000 alone is not ClickHouse (gRPC, MinIO, PHP-FPM all use it)", "GEO_SERVICE_ADDRESS=geo.internal:9000\nPDF_SERVICE_ADDRESS=pdf.internal:9000\n"],
    ["keys with every value empty (an export without values) give nothing", "DB_HOST=\nDB_PORT=\nDB_USER=\nDB_PASSWORD=\nREDIS_ADDR=\n"],
  ])("%s", (_, text) => {
    const r = parseImport(text);
    invariants(r);
    expect(r.candidates.length).toBe(0);
  });

  test.each([
    ["a port with a login beside it still says the engine", "HOST=pg.internal\nPORT=5432\nUSER=app\nPASSWORD=s3cret\n", ["pg:postgres"]],
    [
      "one prefix, two engines: named by the engine, not _2",
      "CHAT_MONGO_URI=mongodb://u:p@mongo.internal:27017/chat\nCHAT_REDIS_HOST=redis.internal\nCHAT_REDIS_PORT=6379\nBILLING_DATASOURCES_POSTGRES_HOST=pg.internal\nBILLING_DATASOURCES_POSTGRES_USER=billing\nBILLING_REDIS_HOST=redis2.internal\n",
      ["chat_mongo:mongo", "chat_redis:redis", "billing_postgres:postgres", "billing_redis:redis"],
    ],
  ] as [string, string, string[]][])("%s", (_, text, want) => {
    const r = parseImport(text);
    invariants(r);
    expect(names(r)).toEqual(want);
  });

  test("glued words: REDISCONFIG is redis, MONGODBCONFIG is mongo, REPORTINGDATASOURCES is a datasource", () => {
    const r = parseImport(
      [
        "ORDERS_REDISCONFIG_HOST=redis.internal",
        "ORDERS_REDISCONFIG_PORT=6380",
        "ORDERS_REDISCONFIG_PASSWORD=r3d",
        "ORDERS_MONGODBCONFIG_CONNECTIONURI=mongodb://mongo.internal:27017",
        "ORDERS_MONGODBCONFIG_DBNAME=users",
        "ORDERS_MONGODBCONFIG_USERNAME=svc",
        "ORDERS_MONGODBCONFIG_PASSWORD=m0ng",
        "ORDERS_REPORTINGDATASOURCES_POSTGRES_HOST=reporting.internal",
        "ORDERS_REPORTINGDATASOURCES_POSTGRES_PORT=5432",
        "ORDERS_REPORTINGDATASOURCES_POSTGRES_USER=reporting",
        "REDISTRIBUTION_HOST=dist.internal",
        "REDISTRIBUTION_PORT=8080",
      ].join("\n"),
    );
    invariants(r);
    expect(names(r)).toEqual(["orders_redis:redis", "orders_mongo:mongo", "orders_reporting:postgres"]);
    const redis = r.candidates[0];
    expect(redis.why).toBe("REDIS in the keys");
    expect(redis.conn.port).toBe(6380);
    // the URI and its neighbours are one candidate: host from the URI, the rest from the keys
    const mongo = r.candidates[1];
    expect(mongo.conn).toMatchObject({ host: "mongo.internal", port: 27017, database: "users", user: "svc" });
    expect(mongo.password).toBe("m0ng");
    expect(mongo.keys.map((k) => k.key)).toContain("ORDERS_MONGODBCONFIG_CONNECTIONURI");
    expect(r.unused).toContain("REDISTRIBUTION_HOST");
  });

  test("MONGODB_CONNECTION_URI isn't named connection", () => {
    const r = parseImport("MONGODB_CONNECTION_URI=mongodb://u:p@mongo.internal:27017/ledger\n");
    invariants(r);
    expect(r.candidates[0].name).toBe("ledger");
  });

  test("MONGODB_CONNECTION_URI, MONGODB_DB_NAME, MONGODB_USERNAME, MONGODB_PASSWORD are one candidate", () => {
    const r = parseImport(
      [
        "LOG_LEVEL='debug'",
        "MONGODB_CONNECTION_URI='mongodb+srv://cluster0.abcde.mongodb.net'",
        "MONGODB_DB_NAME='ledger'",
        "MONGODB_PASSWORD='m0ng'",
        "MONGODB_USERNAME='svc'",
        "REDIS_ADDRESS='10.0.0.5:6379'",
        "REDIS_PASSWORD='r3d'",
      ].join("\n"),
    );
    invariants(r);
    expect(r.candidates.map((c) => c.engine)).toEqual(["mongo", "redis"]);
    const mongo = r.candidates[0];
    expect(mongo.conn).toMatchObject({ host: "cluster0.abcde.mongodb.net", srv: true, database: "ledger", user: "svc" });
    expect(mongo.password).toBe("m0ng");
    expect(mongo.keys.map((k) => k.key)).toEqual(["MONGODB_CONNECTION_URI", "MONGODB_DB_NAME", "MONGODB_PASSWORD", "MONGODB_USERNAME"]);
  });

  test("a lone DB_NAME stays with DB_HOST", () => {
    const r = parseImport("DB_HOST=pg.internal\nDB_PORT=5432\nDB_NAME=shop\nDB_USER=app\n");
    invariants(r);
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].conn).toMatchObject({ host: "pg.internal", database: "shop", user: "app" });
  });

  test("the same connection under two keys is one candidate with both keys", () => {
    const uri = "mongodb://u:p@mongo.internal:27017/users";
    const r = parseImport(`MONGODB_CONNECTION_URI=${uri}\nORDERS_MONGODB_CONNECTION_URI=${uri}\nREDIS_ADDR=redis.internal:6379\n`);
    invariants(r);
    expect(r.candidates.map((c) => c.engine)).toEqual(["mongo", "redis"]);
    expect(r.candidates[0].keys.map((k) => k.key)).toEqual(["MONGODB_CONNECTION_URI", "ORDERS_MONGODB_CONNECTION_URI"]);
    expect(r.unused).toEqual([]);
  });
});

// ---------- the clipboard reads the schemes the URL field reads (parseUrl itself: connUrl.test.ts) ----------

describe("parseImport reads those URLs as before", () => {
  test.each([
    ["clickhouse://u:p@h:8123/db", "clickhouse", 8123],
    ["clickhouses://h", "clickhouse", 8443],
    ["clickhouse://h:9000", "clickhouse", 8123],
    ["cassandra://h/ks", "cassandra", 9042],
    ["scylla://h", "cassandra", 9042],
    ["sqlserver://h\\inst;databaseName=d;user=u", "mssql", undefined],
    ["mssql://h:1500", "mssql", 1500],
  ] as [string, Engine, number | undefined][])("%s", (v, engine, port) => {
    const r = parse(v);
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe(engine);
    expect(c.conn.host).toBe("h");
    expect(c.conn.port).toBe(port);
    // and the dialog's URL field reads the same engine, host and port
    const p = parseUrl(v, "postgres");
    expect(p?.engine).toBe(engine);
    expect(p?.host).toBe("h");
    if (port !== undefined) expect(p?.port).toBe(String(port));
  });

  test("sqlserver:// named instance: instance kept, no port", () => {
    const c = parse("sqlserver://h\\inst;databaseName=d;user=u").candidates[0];
    expect(c.conn.instance).toBe("inst");
    expect(c.conn.database).toBe("d");
    expect(c.conn.user).toBe("u");
    expect(toConn(c, 1, "none").port).toBeUndefined();
  });
});

// ---------- SQL Server connection strings: every key SQL Server takes for the address ----------

describe("SQL Server connection strings", () => {
  const read = (r: ImportResult) => ({ format: r.format, candidates: r.candidates.map((c) => ({ engine: c.engine, host: c.conn.host, port: c.conn.port, instance: c.conn.instance, database: c.conn.database })) });

  test.each([["Server=h;Database=d"], ["Data Source=h;Database=d"], ["Address=h;Database=d"], ["Addr=h;Database=d"], ["Addr=h,1444;Database=d"], ["Address=tcp:h,1444;Database=d"]])(
    "%s is a connection string",
    (v) => {
      expect(urlish(v)).toBe(true);
      expect(dbUrl(v)).toBe(true);
    },
  );

  test.each([["Data Source=h;Database=d"], ["Address=h;Database=d"], ["Addr=h;Database=d"]])("%s reads as Server= does", (v) => {
    const r = parse(v);
    expect(r.format).toBe("url");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0]).toMatchObject({ engine: "mssql", conn: { host: "h", database: "d" } });
    expect(read(r)).toEqual(read(parse("Server=h;Database=d")));
  });

  test.each([["Addr=h,1444;Database=d"], ["Address=tcp:h,1444;Database=d"]])("%s keeps its port", (v) => {
    const r = parse(v);
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c).toMatchObject({ engine: "mssql", conn: { host: "h", port: 1444, database: "d" } });
    expect(toConn(c, 1, "none").port).toBe(1444);
    expect(read(r)).toEqual(read(parse("Server=h,1444;Database=d")));
  });

  test.each([["Address=h;Database=d"], ["Addr=h,1444;Database=d"]])("%s under a key reads as Server= does", (v) => {
    const server = v.replace(/^Addr(ess)?=/, "Server=");
    expect(read(parse(`SQL_CONNECTION_STRING=${v}\n`))).toEqual(read(parse(`SQL_CONNECTION_STRING=${server}\n`)));
  });
});
