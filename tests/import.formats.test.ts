// Tests for the clipboard import's format readers (src/lib/connImport.ts): .env, YAML, key and value rows, JSON,
// bare URLs, export lines and libpq's PG* variables. Helpers and fixtures: importKit.ts.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { BARE_URL, byName, COMPOSE, EXPORTS, INFISICAL_JSON, INFISICAL_TSV, LARAVEL, LARAVEL11, lineOf, NESTED_YAML, noPassword, parse, PGVARS, POSTGRES_AND_WAREHOUSE } from "./importKit";

// ---------- formats ----------

describe("1. stock Laravel .env", () => {
  const r = () => parse(LARAVEL);

  test("format and label", () => {
    expect(r().format).toBe("env");
    expect(r().label).toBe("Laravel .env");
  });

  test("exactly two candidates: shop (mysql) and redis", () => {
    const res = r();
    expect(res.candidates.length).toBe(2);
    expect(res.candidates.map((c) => c.name).sort()).toEqual(["redis", "shop"]);
  });

  test("shop: mysql with every field and the quoted password", () => {
    const c = byName(r(), "shop");
    expect(c.engine).toBe("mysql");
    expect(c.prefix).toBe("DB_");
    expect(c.conn.host).toBe("mysql-prod.internal.shop.id");
    expect(c.conn.port).toBe(3306);
    expect(c.conn.database).toBe("shop");
    expect(c.conn.user).toBe("shop_app");
    expect(c.password).toBe("Tq9!vmR2#kw");
    expect(c.missing).toEqual([]);
    expect(c.why.toLowerCase()).toContain("mysql");
    expect(c.keys.some((k) => k.key === "DB_HOST" && k.to === "Host")).toBe(true);
    expect(c.keys.some((k) => k.key === "DB_PASSWORD" && k.to === "Password")).toBe(true);
  });

  test("redis: phpredis, no password, null noted", () => {
    const c = byName(r(), "redis");
    expect(c.engine).toBe("redis");
    expect(c.prefix).toBe("REDIS_");
    expect(c.conn.host).toBe("cache-prod.internal.shop.id");
    expect(c.conn.port).toBe(6379);
    noPassword(c);
    expect(c.passwordNote).toBeDefined();
    expect(c.passwordNote!.toLowerCase()).toContain("null");
  });

  test("non-db keys go to unused", () => {
    const u = r().unused;
    expect(u).toContain("MAIL_HOST");
    expect(u).toContain("MEMCACHED_HOST");
    expect(u).toContain("APP_KEY");
    expect(u).not.toContain("DB_HOST");
    expect(u).not.toContain("REDIS_HOST");
  });

  test("lineTo maps lines to candidates, -1 for the rest", () => {
    const res = r();
    const shop = res.candidates.findIndex((c) => c.name === "shop");
    const redis = res.candidates.findIndex((c) => c.name === "redis");
    expect(res.lineTo[lineOf(res, "DB_HOST=")]).toBe(shop);
    expect(res.lineTo[lineOf(res, "DB_PASSWORD=")]).toBe(shop);
    expect(res.lineTo[lineOf(res, "REDIS_HOST=")]).toBe(redis);
    expect(res.lineTo[lineOf(res, "MAIL_HOST=")]).toBe(-1);
    expect(res.lineTo[lineOf(res, "APP_NAME=")]).toBe(-1);
    expect(res.lineTo[res.lines.indexOf("")]).toBe(-1);
    expect(byName(res, "shop").lines).toContain(lineOf(res, "DB_HOST="));
  });

  test("lineSecret holds the secrets on their lines", () => {
    const res = r();
    expect(res.lineSecret[lineOf(res, "DB_PASSWORD=")]).toBe("Tq9!vmR2#kw");
    expect(res.lineSecret[lineOf(res, "APP_KEY=")]).toBe("base64:2fl+Ktvkfl+Fuz4Qp/A75G2RTiWVA/ZoKZvp6fiiM10=");
    expect(res.lineSecret[lineOf(res, "DB_HOST=")]).toBe("");
    expect(res.lineSecret[lineOf(res, "MAIL_HOST=")]).toBe("");
  });
});

describe("2. Laravel 11 default (sqlite)", () => {
  test("sqlite with commented-out DB_ lines: missing the file", () => {
    const r = parse(LARAVEL11);
    expect(r.label).toBe("Laravel .env");
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe("sqlite");
    expect(c.conn.host).toBeFalsy();
    expect(c.conn.user).toBeFalsy();
    expect(c.missing).toContain("file");
    expect(c.missing).not.toContain("host");
    expect(r.lineTo[lineOf(r, "# DB_HOST=")]).toBe(-1);
    expect(r.unused).not.toContain("DB_HOST");
  });

  test("sqlite with DB_DATABASE: file set from it", () => {
    const r = parse("DB_CONNECTION=sqlite\nDB_DATABASE=/var/www/database/database.sqlite\n");
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe("sqlite");
    expect(c.conn.file).toBe("/var/www/database/database.sqlite");
    expect(c.missing).not.toContain("file");
  });
});

describe("3. nested YAML", () => {
  const r = () => parse(NESTED_YAML);

  test("format and label", () => {
    expect(r().format).toBe("yaml");
    expect(r().label).toBe("YAML");
  });

  test("billing (postgres) and analytics (clickhouse)", () => {
    const res = r();
    expect(res.candidates.length).toBe(2);
    const b = byName(res, "billing");
    expect(b.engine).toBe("postgres");
    expect(b.prefix).toBe("database");
    expect(b.conn.host).toBe("pg-billing.internal");
    expect(b.conn.port).toBe(5432);
    expect(b.conn.database).toBe("billing");
    expect(b.conn.user).toBe("billing_app");
    expect(b.password).toBe("q7#Lm2!vR9");

    const a = byName(res, "analytics");
    expect(a.engine).toBe("clickhouse");
    expect(a.prefix).toBe("analytics");
    expect(a.conn.host).toBe("ch.internal");
    expect(a.conn.port).toBe(8123);
    expect(a.conn.user).toBe("reader");
    expect(a.conn.database).toBe("events");
    expect(a.password).toBe("pw");
  });

  test("log_level unused; password line secret", () => {
    const res = r();
    expect(res.unused).toContain("log_level");
    expect(res.lineSecret[lineOf(res, "password:")]).toBe("q7#Lm2!vR9");
    expect(res.lineTo[lineOf(res, "log_level:")]).toBe(-1);
  });
});

describe("4. Infisical key and value rows", () => {
  const r = () => parse(INFISICAL_TSV);

  test("format and label", () => {
    expect(r().format).toBe("rows");
    expect(r().label).toBe("key and value rows");
  });

  test("source (postgres by port) and target (cockroach by port)", () => {
    const res = r();
    expect(res.candidates.length).toBe(2);
    const s = byName(res, "source");
    expect(s.prefix).toBe("SOURCE_DB_");
    expect(s.engine).toBe("postgres");
    expect(s.why).toContain("5432");
    expect(s.conn.host).toBe("pg-loans.internal");
    expect(s.conn.port).toBe(5432);
    expect(s.conn.database).toBe("loans");
    expect(s.conn.user).toBe("loans_ro");
    expect(s.password).toBe("Src!pw1");

    const t = byName(res, "target");
    expect(t.prefix).toBe("TARGET_DB_");
    expect(t.engine).toBe("cockroach");
    expect(t.why).toContain("26257");
    expect(t.conn.port).toBe(26257);
    expect(t.conn.user).toBe("loans_rw");
    expect(t.password).toBe("Tgt!pw2");
  });

  test("lineSecret on the password rows", () => {
    const res = r();
    expect(res.lineSecret[lineOf(res, "SOURCE_DB_PASSWORD")]).toBe("Src!pw1");
    expect(res.lineSecret[lineOf(res, "TARGET_DB_PASSWORD")]).toBe("Tgt!pw2");
    expect(res.lineSecret[lineOf(res, "SOURCE_DB_HOST")]).toBe("");
  });
});

describe("5. POSTGRES_ group and an unknown WAREHOUSE_ group", () => {
  test("shop_dev postgres on 5433; warehouse engine null", () => {
    const r = parse(POSTGRES_AND_WAREHOUSE);
    expect(r.label).toBe(".env");
    expect(r.candidates.length).toBe(2);
    const p = byName(r, "shop_dev");
    expect(p.engine).toBe("postgres");
    expect(p.conn.port).toBe(5433);
    expect(p.conn.host).toBe("localhost");
    expect(p.conn.user).toBe("postgres");
    expect(p.password).toBe("devpw");

    const w = byName(r, "warehouse");
    expect(w.engine).toBeNull();
    expect(w.missing).toContain("engine");
    expect(w.conn.host).toBe("wh.internal");
    expect(w.conn.user).toBe("etl");
    expect(w.password).toBe("whpw");
  });
});

describe("6. docker-compose environment list", () => {
  test("POSTGRES_* image vars: postgres on localhost, default port", () => {
    const r = parse(COMPOSE);
    expect(r.format).toBe("yaml");
    expect(r.label).toBe("YAML");
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe("postgres");
    expect(c.conn.user).toBe("ops");
    expect(c.conn.database).toBe("appdb");
    expect(c.password).toBe("opspw");
    expect(c.conn.host).toBe("localhost");
    expect(c.conn.port).toBe(5432);
    expect(c.missing).not.toContain("host");
    expect(c.missing).not.toContain("port");
    expect(r.lineSecret[lineOf(r, "- POSTGRES_PASSWORD")]).toBe("opspw");
  });
});

describe("7. JSON", () => {
  test("Infisical export array", () => {
    const r = parse(INFISICAL_JSON);
    expect(r.format).toBe("json");
    expect(r.label).toBe("JSON");
    expect(r.candidates.length).toBe(1);
    const c = byName(r, "orders");
    expect(c.engine).toBe("postgres");
    expect(c.conn.host).toBe("pg.internal");
    expect(c.conn.port).toBe(5432);
    expect(c.conn.user).toBe("orders_app");
    expect(c.password).toBe("Ord#3r!");
  });

  test("flat object", () => {
    const r = parse(JSON.stringify({ DB_HOST: "my.internal", DB_PORT: "3306", DB_DATABASE: "crm", DB_USERNAME: "crm" }));
    expect(r.format).toBe("json");
    expect(r.candidates.length).toBe(1);
    const c = byName(r, "crm");
    expect(c.engine).toBe("mysql");
    expect(c.conn.host).toBe("my.internal");
    expect(c.conn.port).toBe(3306);
  });

  test("nested object, numeric port", () => {
    const r = parse(
      JSON.stringify({ database: { host: "my.internal", port: 3306, name: "crm", user: "crm", password: "c!pw" } }, null, 2),
    );
    expect(r.format).toBe("json");
    expect(r.candidates.length).toBe(1);
    const c = byName(r, "crm");
    expect(c.engine).toBe("mysql");
    expect(c.prefix).toBe("database");
    expect(c.conn.port).toBe(3306);
    expect(c.password).toBe("c!pw");
  });
});

describe("8. bare URL", () => {
  test("postgresql:// on its own", () => {
    const r = parse(BARE_URL);
    expect(r.format).toBe("url");
    expect(r.label).toBe("URL");
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.prefix).toBe("");
    expect(c.engine).toBe("postgres");
    expect(c.conn.host).toBe("db.internal");
    expect(c.conn.port).toBe(5432);
    expect(c.conn.database).toBe("shop");
    expect(c.conn.user).toBe("ops");
    expect(c.password).toBe("pw");
    expect(r.lineTo[0]).toBe(0);
    expect(r.lineSecret[0]).toBe("pw");
  });

  test("surrounding whitespace is fine", () => {
    const r = parse(`\n  ${BARE_URL}  \n`);
    expect(r.format).toBe("url");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].conn.host).toBe("db.internal");
  });
});

describe("9. export lines and inline comments", () => {
  test("export stripped, quotes stripped, inline comments dropped, # inside quotes kept", () => {
    const r = parse(EXPORTS);
    expect(r.format).toBe("env");
    expect(r.label).toBe(".env");
    expect(r.candidates.length).toBe(1);
    const c = byName(r, "inventory");
    expect(c.engine).toBe("postgres");
    expect(c.conn.host).toBe("pg.example.com");
    expect(c.conn.port).toBe(5432);
    expect(c.conn.database).toBe("inventory");
    expect(c.conn.user).toBe("inv");
    expect(c.password).toBe("s3cr3t#x");
    expect(r.lineTo[0]).toBe(-1);
    expect(r.lineSecret[lineOf(r, "export DB_PASSWORD")]).toBe("s3cr3t#x");
  });
});

describe("10. libpq PG* variables", () => {
  test("prefix PG, postgres", () => {
    const r = parse(PGVARS);
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.prefix).toBe("PG");
    expect(c.engine).toBe("postgres");
    expect(c.conn.host).toBe("pg.local");
    expect(c.conn.port).toBe(5432);
    expect(c.conn.user).toBe("me");
    expect(c.conn.database).toBe("notes");
    expect(c.password).toBe("mepw");
    expect(["notes", "pg"]).toContain(c.name);
  });
});

describe("other formats", () => {
  test("flat YAML DB_HOST: x", () => {
    const r = parse("DB_HOST: my.internal\nDB_PORT: 3306\nDB_DATABASE: crm\nDB_USERNAME: crm\n");
    expect(r.format).toBe("yaml");
    expect(r.label).toBe("YAML");
    const c = byName(r, "crm");
    expect(c.engine).toBe("mysql");
    expect(c.conn.host).toBe("my.internal");
  });

  test("Spring datasource jdbc URL in YAML", () => {
    const r = parse(`spring:
  datasource:
    url: jdbc:postgresql://pg.internal:5432/ledger
    username: ledger_app
    password: L3dg!
`);
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe("postgres");
    expect(c.conn.host).toBe("pg.internal");
    expect(c.conn.port).toBe(5432);
    expect(c.conn.database).toBe("ledger");
    expect(c.conn.user).toBe("ledger_app");
    expect(c.password).toBe("L3dg!");
  });
});
