// Tests for the "Import from clipboard" parser (src/lib/connImport.ts), written against its contract.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { dupeOf, MISSING_LABEL, parseImport, toConn } from "../src/lib/connImport";
import type { ImportCandidate, ImportResult, MissingField } from "../src/lib/connImport";
import { tlsDefault } from "../src/lib/connRules";
import { parseUrl } from "../src/lib/connUrl";
import type { Conn, Engine } from "../src/types";

// ---------- helpers ----------

/** Contract invariants every result keeps, whatever the text was */
function invariants(r: ImportResult): void {
  expect(r.lineTo.length).toBe(r.lines.length);
  expect(r.lineSecret.length).toBe(r.lines.length);
  for (const t of r.lineTo) {
    expect(t).toBeGreaterThanOrEqual(-1);
    expect(t).toBeLessThan(r.candidates.length);
  }
  for (const s of r.lineSecret) expect(typeof s).toBe("string");
  // no two candidates share a name
  const names = r.candidates.map((c) => c.name);
  expect(new Set(names).size).toBe(names.length);
  r.candidates.forEach((c, ci) => {
    expect(c.name.length).toBeGreaterThan(0);
    expect(Array.isArray(c.missing)).toBe(true);
    expect(Array.isArray(c.keys)).toBe(true);
    for (const i of c.lines) {
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(r.lines.length);
      expect(r.lineTo[i]).toBe(ci);
    }
    if (c.engine === null) expect(c.missing).toContain("engine");
    if (c.conn.port !== undefined) expect(typeof c.conn.port).toBe("number");
  });
}

function parse(text: string): ImportResult {
  const r = parseImport(text);
  invariants(r);
  return r;
}

function byName(r: ImportResult, name: string): ImportCandidate {
  const c = r.candidates.find((x) => x.name === name);
  if (!c) throw new Error(`no candidate named ${name}; got ${r.candidates.map((x) => x.name).join(", ")}`);
  return c;
}

function lineOf(r: ImportResult, starts: string): number {
  const i = r.lines.findIndex((l) => l.trimStart().startsWith(starts));
  if (i < 0) throw new Error(`no line starting with ${starts}`);
  return i;
}

function noPassword(c: ImportCandidate): void {
  expect(c.password === undefined || c.password === "").toBe(true);
}

function conn(over: Partial<Conn>): Conn {
  return { id: "x1", name: "existing", engine: "postgres", color: 1, level: "none", ...over };
}

// ---------- fixtures ----------

const LARAVEL = `APP_NAME=Shop
APP_ENV=production
APP_KEY=base64:2fl+Ktvkfl+Fuz4Qp/A75G2RTiWVA/ZoKZvp6fiiM10=
APP_DEBUG=false
APP_URL=https://shop.id

LOG_CHANNEL=stack

DB_CONNECTION=mysql
DB_HOST=mysql-prod.internal.shop.id
DB_PORT=3306
DB_DATABASE=shop
DB_USERNAME=shop_app
DB_PASSWORD="Tq9!vmR2#kw"

CACHE_STORE=redis
MEMCACHED_HOST=127.0.0.1

REDIS_CLIENT=phpredis
REDIS_HOST=cache-prod.internal.shop.id
REDIS_PASSWORD=null
REDIS_PORT=6379

MAIL_MAILER=smtp
MAIL_HOST=smtp.mailgun.org
MAIL_PORT=587
`;

const LARAVEL11 = `APP_NAME=Laravel
APP_ENV=local
APP_KEY=
APP_DEBUG=true

DB_CONNECTION=sqlite
# DB_HOST=127.0.0.1
# DB_PORT=3306
# DB_DATABASE=laravel
# DB_USERNAME=root
# DB_PASSWORD=
`;

const NESTED_YAML = `database:
  driver: postgres
  host: pg-billing.internal
  port: 5432
  name: billing
  user: billing_app
  password: "q7#Lm2!vR9"
  pool: 10
analytics:
  url: clickhouse://reader:pw@ch.internal:8123/events
log_level: info
`;

const INFISICAL_TSV = [
  "SOURCE_DB_HOST\tpg-loans.internal",
  "SOURCE_DB_PORT\t5432",
  "SOURCE_DB_NAME\tloans",
  "SOURCE_DB_USER\tloans_ro",
  "SOURCE_DB_PASSWORD\tSrc!pw1",
  "TARGET_DB_HOST\tcrdb.internal",
  "TARGET_DB_PORT\t26257",
  "TARGET_DB_NAME\tloans",
  "TARGET_DB_USER\tloans_rw",
  "TARGET_DB_PASSWORD\tTgt!pw2",
].join("\n");

const POSTGRES_AND_WAREHOUSE = `POSTGRES_HOST=localhost
POSTGRES_PORT=5433
POSTGRES_DB=shop_dev
POSTGRES_USER=postgres
POSTGRES_PASSWORD=devpw
WAREHOUSE_HOST=wh.internal
WAREHOUSE_USER=etl
WAREHOUSE_PASSWORD=whpw
WAREHOUSE_NAME=dw
`;

const COMPOSE = `services:
  db:
    image: postgres:16
    environment:
      - POSTGRES_USER=ops
      - POSTGRES_PASSWORD=opspw
      - POSTGRES_DB=appdb
`;

const INFISICAL_JSON = JSON.stringify(
  [
    { key: "DB_HOST", value: "pg.internal", type: "shared" },
    { key: "DB_PORT", value: "5432", type: "shared" },
    { key: "DB_DATABASE", value: "orders", type: "shared" },
    { key: "DB_USERNAME", value: "orders_app", type: "shared" },
    { key: "DB_PASSWORD", value: "Ord#3r!", type: "shared" },
  ],
  null,
  2,
);

const BARE_URL = "postgresql://ops:pw@db.internal:5432/shop";

const EXPORTS = `# staging
export DB_HOST=pg.example.com   # primary
export DB_PORT=5432
export DB_NAME='inventory'
export DB_USER=inv
export DB_PASSWORD='s3cr3t#x'  # rotated monthly
`;

const PGVARS = `PGHOST=pg.local
PGPORT=5432
PGUSER=me
PGPASSWORD=mepw
PGDATABASE=notes
`;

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
  test("known engine, no port: default port filled, not missing", () => {
    const r = parse("DB_CONNECTION=pgsql\nDB_HOST=pg.internal\nDB_DATABASE=app\nDB_USERNAME=u\n");
    const c = r.candidates[0];
    expect(c.conn.port).toBe(5432);
    expect(typeof c.conn.port).toBe("number");
    expect(c.missing).not.toContain("port");
  });

  test("sqlsrv with no port gets 1433", () => {
    const r = parse("DB_CONNECTION=sqlsrv\nDB_HOST=sql.internal\nDB_DATABASE=erp\nDB_USERNAME=sa\n");
    expect(r.candidates[0].engine).toBe("mssql");
    expect(r.candidates[0].conn.port).toBe(1433);
  });

  test("no host: Host missing", () => {
    const r = parse("DB_CONNECTION=pgsql\nDB_DATABASE=app\nDB_USERNAME=u\n");
    expect(r.candidates.length).toBe(1);
    expect(r.candidates[0].missing).toContain("host");
    expect(r.candidates[0].conn.host).toBeFalsy();
  });

  test("MYSQL_* image vars default to localhost", () => {
    const r = parse("MYSQL_USER=app\nMYSQL_PASSWORD=apppw\nMYSQL_DATABASE=appdb\n");
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe("mysql");
    expect(c.conn.host).toBe("localhost");
    expect(c.conn.port).toBe(3306);
    expect(c.missing).not.toContain("host");
  });

  test("MONGO_INITDB_* image vars default to localhost", () => {
    const r = parse("MONGO_INITDB_ROOT_USERNAME=root\nMONGO_INITDB_ROOT_PASSWORD=rootpw\n");
    expect(r.candidates.length).toBe(1);
    const c = r.candidates[0];
    expect(c.engine).toBe("mongo");
    expect(c.conn.host).toBe("localhost");
    expect(c.conn.port).toBe(27017);
    expect(c.missing).not.toContain("host");
    expect(c.password).toBe("rootpw");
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
  test("generic prefix uses the database name; engine word when none", () => {
    expect(byName(parse("DB_CONNECTION=mysql\nDB_HOST=h\nDB_DATABASE=shop\n"), "shop").engine).toBe("mysql");
    expect(byName(parse("REDIS_HOST=h\nREDIS_PORT=6379\n"), "redis").engine).toBe("redis");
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

// Go- and Spring-style service envs, values made up
describe("service envs", () => {
  const names = (r: ImportResult) => r.candidates.map((c) => `${c.name}:${c.engine}`);

  test("a service's host and port without a login is not a database, whatever the port", () => {
    const r = parseImport("MAILER_HOST=mailer.internal\nMAILER_PORT=5432\nHOST=0.0.0.0\nPORT=5432\nPAYMENTS_HOST=payments.internal\nPAYMENTS_PORT=6379\n");
    invariants(r);
    expect(r.candidates.length).toBe(0);
  });

  test("port 9000 alone is not ClickHouse (gRPC, MinIO, PHP-FPM all use it)", () => {
    const r = parseImport("GEO_SERVICE_ADDRESS=geo.internal:9000\nPDF_SERVICE_ADDRESS=pdf.internal:9000\n");
    invariants(r);
    expect(r.candidates.length).toBe(0);
  });

  test("a port with a login beside it still says the engine", () => {
    const r = parseImport("HOST=pg.internal\nPORT=5432\nUSER=app\nPASSWORD=s3cret\n");
    invariants(r);
    expect(names(r)).toEqual(["pg:postgres"]);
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

  test("one prefix, two engines: named by the engine, not _2", () => {
    const r = parseImport(
      "CHAT_MONGO_URI=mongodb://u:p@mongo.internal:27017/chat\nCHAT_REDIS_HOST=redis.internal\nCHAT_REDIS_PORT=6379\nBILLING_DATASOURCES_POSTGRES_HOST=pg.internal\nBILLING_DATASOURCES_POSTGRES_USER=billing\nBILLING_REDIS_HOST=redis2.internal\n",
    );
    invariants(r);
    expect(names(r)).toEqual(["chat_mongo:mongo", "chat_redis:redis", "billing_postgres:postgres", "billing_redis:redis"]);
  });

  test("MONGODB_CONNECTION_URI isn't named connection", () => {
    const r = parseImport("MONGODB_CONNECTION_URI=mongodb://u:p@mongo.internal:27017/ledger\n");
    invariants(r);
    expect(r.candidates[0].name).toBe("ledger");
  });

  test("the same connection under two keys is one candidate with both keys", () => {
    const uri = "mongodb://u:p@mongo.internal:27017/users";
    const r = parseImport(`MONGODB_CONNECTION_URI=${uri}\nORDERS_MONGODB_CONNECTION_URI=${uri}\nREDIS_ADDR=redis.internal:6379\n`);
    invariants(r);
    expect(r.candidates.map((c) => c.engine)).toEqual(["mongo", "redis"]);
    expect(r.candidates[0].keys.map((k) => k.key)).toEqual(["MONGODB_CONNECTION_URI", "ORDERS_MONGODB_CONNECTION_URI"]);
    expect(r.unused).toEqual([]);
  });

  test("keys with every value empty (an export without values) give nothing", () => {
    const r = parseImport("DB_HOST=\nDB_PORT=\nDB_USER=\nDB_PASSWORD=\nREDIS_ADDR=\n");
    invariants(r);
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

// ---------- parseUrl reads the schemes the clipboard read ----------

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
