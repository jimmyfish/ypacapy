// Shared helpers and fixtures for the "Import from clipboard" parser's tests (src/lib/connImport.ts): the
// import.*.test.ts files. Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { expect } from "bun:test";
import { parseImport } from "../src/lib/connImport";
import type { ImportCandidate, ImportResult } from "../src/lib/connImport";
import type { Conn } from "../src/types";

// ---------- helpers ----------

/** Contract invariants every result keeps, whatever the text was */
export function invariants(r: ImportResult): void {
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

export function parse(text: string): ImportResult {
  const r = parseImport(text);
  invariants(r);
  return r;
}

export function byName(r: ImportResult, name: string): ImportCandidate {
  const c = r.candidates.find((x) => x.name === name);
  if (!c) throw new Error(`no candidate named ${name}; got ${r.candidates.map((x) => x.name).join(", ")}`);
  return c;
}

export function lineOf(r: ImportResult, starts: string): number {
  const i = r.lines.findIndex((l) => l.trimStart().startsWith(starts));
  if (i < 0) throw new Error(`no line starting with ${starts}`);
  return i;
}

export function noPassword(c: ImportCandidate): void {
  expect(c.password === undefined || c.password === "").toBe(true);
}

export function conn(over: Partial<Conn>): Conn {
  return { id: "x1", name: "existing", engine: "postgres", color: 1, level: "none", ...over };
}

// ---------- fixtures ----------

export const LARAVEL = `APP_NAME=Shop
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

export const LARAVEL11 = `APP_NAME=Laravel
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

export const NESTED_YAML = `database:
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

export const INFISICAL_TSV = [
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

export const POSTGRES_AND_WAREHOUSE = `POSTGRES_HOST=localhost
POSTGRES_PORT=5433
POSTGRES_DB=shop_dev
POSTGRES_USER=postgres
POSTGRES_PASSWORD=devpw
WAREHOUSE_HOST=wh.internal
WAREHOUSE_USER=etl
WAREHOUSE_PASSWORD=whpw
WAREHOUSE_NAME=dw
`;

export const COMPOSE = `services:
  db:
    image: postgres:16
    environment:
      - POSTGRES_USER=ops
      - POSTGRES_PASSWORD=opspw
      - POSTGRES_DB=appdb
`;

export const INFISICAL_JSON = JSON.stringify(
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

export const BARE_URL = "postgresql://ops:pw@db.internal:5432/shop";

export const EXPORTS = `# staging
export DB_HOST=pg.example.com   # primary
export DB_PORT=5432
export DB_NAME='inventory'
export DB_USER=inv
export DB_PASSWORD='s3cr3t#x'  # rotated monthly
`;

export const PGVARS = `PGHOST=pg.local
PGPORT=5432
PGUSER=me
PGPASSWORD=mepw
PGDATABASE=notes
`;
