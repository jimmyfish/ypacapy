// Tests for the clipboard import's dupeOf and toConn (src/lib/connImport.ts): finding a saved twin, and the Conn a
// candidate saves as. Helpers and fixtures: importKit.ts.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { dupeOf, toConn } from "../src/lib/connImport";
import type { ImportCandidate } from "../src/lib/connImport";
import { tlsDefault } from "../src/lib/connRules";
import type { Conn, Engine } from "../src/types";
import { byName, conn, LARAVEL, parse } from "./importKit";

// ---------- dupeOf / toConn ----------

describe("dupeOf", () => {
  const shop = () => byName(parse(LARAVEL), "shop");

  test("same engine, host, port, database and user", () => {
    const existing = conn({
      id: "c1",
      engine: "mysql",
      host: "mysql-prod.internal.shop.id",
      port: 3306,
      database: "shop",
      user: "shop_app",
    });
    const other = conn({ id: "c2", engine: "mysql", host: "elsewhere", port: 3306, database: "shop", user: "shop_app" });
    expect(dupeOf(shop(), [other, existing])?.id).toBe("c1");
  });

  test("a different user, engine or database is not a dupe", () => {
    const base = { engine: "mysql" as const, host: "mysql-prod.internal.shop.id", port: 3306, database: "shop", user: "shop_app" };
    expect(dupeOf(shop(), [conn({ ...base, user: "root" })])).toBeUndefined();
    expect(dupeOf(shop(), [conn({ ...base, engine: "mariadb" })])).toBeUndefined();
    expect(dupeOf(shop(), [conn({ ...base, database: "other" })])).toBeUndefined();
    expect(dupeOf(shop(), [])).toBeUndefined();
  });

  test("localhost equals 127.0.0.1; default port equals explicit", () => {
    const c = parse("DB_CONNECTION=pgsql\nDB_HOST=localhost\nDB_DATABASE=app\nDB_USERNAME=me\n").candidates[0];
    const existing = conn({ id: "c9", engine: "postgres", host: "127.0.0.1", database: "app", user: "me" });
    expect(dupeOf(c, [existing])?.id).toBe("c9");
    const explicit = conn({ id: "c10", engine: "postgres", host: "127.0.0.1", port: 5432, database: "app", user: "me" });
    expect(dupeOf(c, [explicit])?.id).toBe("c10");
    const otherPort = conn({ id: "c11", engine: "postgres", host: "127.0.0.1", port: 5433, database: "app", user: "me" });
    expect(dupeOf(c, [otherPort])).toBeUndefined();
  });

  test("sqlite: same file", () => {
    const c = parse("DB_CONNECTION=sqlite\nDB_DATABASE=/srv/app.sqlite\n").candidates[0];
    expect(dupeOf(c, [conn({ id: "s1", engine: "sqlite", file: "/srv/app.sqlite" })])?.id).toBe("s1");
    expect(dupeOf(c, [conn({ id: "s2", engine: "sqlite", file: "/srv/other.sqlite" })])).toBeUndefined();
  });
});

describe("toConn", () => {
  test("a new connection with id empty, colour and level", () => {
    const c = byName(parse(LARAVEL), "shop");
    const out = toConn(c, 3, "low");
    expect(out.id).toBe("");
    expect(out.name).toBe("shop");
    expect(out.engine).toBe("mysql");
    expect(out.color).toBe(3);
    expect(out.level).toBe("low");
    expect(out.host).toBe("mysql-prod.internal.shop.id");
    expect(out.port).toBe(3306);
    expect(typeof out.port).toBe("number");
    expect(out.database).toBe("shop");
    expect(out.user).toBe("shop_app");
    expect((out as unknown as Record<string, unknown>).password).toBeUndefined();
  });

  test("filled default port stays a number", () => {
    const c = parse("DB_CONNECTION=pgsql\nDB_HOST=pg.internal\nDB_DATABASE=app\nDB_USERNAME=u\n").candidates[0];
    const out = toConn(c, 1, "strict");
    expect(out.port).toBe(5432);
    expect(out.level).toBe("strict");
  });
});

// ---------- toConn and the form agree on TLS ----------

describe("toConn TLS matches the form's default", () => {
  test("ClickHouse on 8443 without a TLS key: on", () => {
    const c = parse("CLICKHOUSE_HOST=ch.internal\nCLICKHOUSE_PORT=8443\nCLICKHOUSE_USER=reader\n").candidates[0];
    expect(c.engine).toBe("clickhouse");
    expect(c.conn.port).toBe(8443);
    expect(c.conn.tls).toBeFalsy();
    const out = toConn(c, 1, "none");
    expect(out.tls).toBe("on");
    expect(out.tls).toBe(tlsDefault("clickhouse", { port: 8443 }, false));
  });

  test("ClickHouse on 8123 without a TLS key: off, as the form says", () => {
    const c = parse("CLICKHOUSE_HOST=ch.internal\nCLICKHOUSE_PORT=8123\nCLICKHOUSE_USER=reader\n").candidates[0];
    expect(c.engine).toBe("clickhouse");
    expect(c.conn.tls).toBeFalsy();
    expect(toConn(c, 1, "none").tls).toBe(tlsDefault("clickhouse", { port: 8123 }, false));
  });
});

// ---------- toConn keeps every field the dialog keeps (ConnectModal's build and ownFields) ----------

describe("toConn keeps what the dialog keeps", () => {
  /** a candidate as Review hands it to toConn, its fields already filled */
  const cand = (engine: Engine, fields: Partial<Conn>): ImportCandidate => ({ name: "seeded", engine, why: "", conn: fields, prefix: "", keys: [], missing: [], lines: [] });

  test("CockroachDB: the CA, the client certificate and its key", () => {
    const out = toConn(
      cand("cockroach", { host: "crdb.internal", port: 26257, database: "loans", user: "loans_rw", sslMode: "verify-full", sslCa: "/certs/ca.crt", tlsCert: "/certs/client.crt", tlsKey: "/certs/client.key" }),
      2,
      "low",
    );
    expect(out).toMatchObject({ engine: "cockroach", host: "crdb.internal", port: 26257, database: "loans", user: "loans_rw", sslMode: "verify-full" });
    expect(out.sslCa).toBe("/certs/ca.crt");
    expect(out.tlsCert).toBe("/certs/client.crt");
    expect(out.tlsKey).toBe("/certs/client.key");
  });

  test("MongoDB: the CA, the client certificate and the app name, beside what it kept before", () => {
    const out = toConn(
      cand("mongo", { host: "mongo.internal", port: 27017, database: "users", user: "svc", authSource: "admin", tls: "on", sslCa: "/certs/ca.pem", tlsCert: "/certs/client.pem", appName: "capy-import" }),
      1,
      "none",
    );
    expect(out).toMatchObject({ engine: "mongo", host: "mongo.internal", database: "users", user: "svc", authSource: "admin", tls: "on" });
    expect(out.sslCa).toBe("/certs/ca.pem");
    expect(out.tlsCert).toBe("/certs/client.pem");
    expect(out.appName).toBe("capy-import");
  });

  test("Elasticsearch: how it signs in, its CA and client certificate", () => {
    const out = toConn(cand("elasticsearch", { host: "es.internal", port: 9200, tls: "on", auth: "key", sslCa: "/certs/es-ca.crt", tlsCert: "/certs/es-client.pem" }), 1, "none");
    expect(out).toMatchObject({ engine: "elasticsearch", host: "es.internal", port: 9200, tls: "on" });
    expect(out.auth).toBe("key");
    expect(out.sslCa).toBe("/certs/es-ca.crt");
    expect(out.tlsCert).toBe("/certs/es-client.pem");
  });

  test("PostgreSQL: its CA file", () => {
    const out = toConn(cand("postgres", { host: "pg.internal", port: 5432, database: "app", sslMode: "verify-ca", sslCa: "/certs/pg-ca.crt" }), 1, "none");
    expect(out.sslMode).toBe("verify-ca");
    expect(out.sslCa).toBe("/certs/pg-ca.crt");
  });

  // the engines that tell the server an application name: PostgreSQL's wire (CockroachDB too), MongoDB, Redis, SQL Server
  test.each([["postgres"], ["cockroach"], ["mongo"], ["redis"], ["mssql"]] as [Engine][])("%s keeps the app name", (engine) => {
    expect(toConn(cand(engine, { host: "db.internal", appName: "capy-import" }), 1, "none").appName).toBe("capy-import");
  });

  // the dialog has no app name field for these, so it saves none
  test.each([["mysql"], ["mariadb"], ["clickhouse"], ["cassandra"]] as [Engine][])("%s saves no app name, as the dialog doesn't", (engine) => {
    expect(toConn(cand(engine, { host: "db.internal", appName: "capy-import" }), 1, "none").appName).toBeUndefined();
  });

  test("blank file paths aren't saved", () => {
    const out = toConn(cand("cockroach", { host: "crdb.internal", sslCa: "", tlsCert: "", tlsKey: "" }), 1, "none");
    expect(out.sslCa).toBeUndefined();
    expect(out.tlsCert).toBeUndefined();
    expect(out.tlsKey).toBeUndefined();
  });
});
