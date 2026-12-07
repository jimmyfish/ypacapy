// Import from the clipboard, keys: which field a key fills and which group (connection) it belongs to

import type { Engine } from "../../types";
import type { Entry } from "./readers";

export type Field = "host" | "port" | "user" | "password" | "database" | "url" | "engine" | "file" | "tls";
export const LABEL: Record<Field, string> = { host: "Host", port: "Port", user: "User", password: "Password", database: "Database", url: "URL", engine: "Engine", file: "File", tls: "TLS" };

const WORDS: Record<string, Field> = {
  HOST: "host", HOSTNAME: "host", SERVER: "host", ADDR: "host", ADDRESS: "host", ENDPOINT: "host", HOSTADDR: "host",
  PORT: "port",
  USER: "user", USERNAME: "user", LOGIN: "user", UID: "user",
  PASSWORD: "password", PASS: "password", PWD: "password", SECRET: "password",
  DATABASE: "database", DB: "database", DBNAME: "database", NAME: "database", SCHEMA: "database", KEYSPACE: "database",
  URL: "url", URI: "url", DSN: "url", CONNECTIONSTRING: "url",
  CONNECTION: "engine", DRIVER: "engine", DIALECT: "engine", ENGINE: "engine", TYPE: "engine", CLIENT: "engine", ADAPTER: "engine",
  FILE: "file", PATH: "file",
  SSL: "tls", SSLMODE: "tls", TLS: "tls",
};
/** field names made of more than one word, longest first */
const MULTI: [string[], Field][] = [
  [["DRIVER", "CLASS", "NAME"], "engine"],
  [["CONNECTION", "STRING"], "url"],
  [["CONN", "STR"], "url"],
  [["SSL", "MODE"], "tls"],
  [["USER", "NAME"], "user"],
  [["HOST", "NAME"], "host"],
];
/** fields that count only when the rest of the group agrees: resolved after the engine is known */
export const IFFY = new Set(["SECRET", "NAME", "SCHEMA", "FILE", "PATH"]);

/** the words a prefix can hold that say "a database" */
export const DB_WORDS = new Set(
  "DB DATABASE DATASOURCE DATASOURCES PG POSTGRES POSTGRESQL MYSQL MARIADB MONGO MONGODB REDIS VALKEY SQL MSSQL SQLSERVER CLICKHOUSE CH CASSANDRA SCYLLA CRDB COCKROACH COCKROACHDB ELASTIC ELASTICSEARCH ES OPENSEARCH QDRANT DUCKDB SQLITE SOURCE TARGET REPLICA PRIMARY READ WRITE WAREHOUSE DWH ANALYTICS LEGACY INITDB".split(" "),
);
/** prefixes that are never a database, whatever the port */
export const NOT_DB = new Set("MAIL SMTP AWS PUSHER VITE APP LOG SESSION QUEUE BROADCAST CACHE FILESYSTEM MEMCACHED SENTRY STRIPE OAUTH JWT S3".split(" "));
/** a prefix word that names the engine */
export const PREFIX_ENGINE: Record<string, Engine> = {
  PG: "postgres", POSTGRES: "postgres", POSTGRESQL: "postgres", MYSQL: "mysql", MARIADB: "mariadb", MONGO: "mongo", MONGODB: "mongo",
  REDIS: "redis", VALKEY: "redis", MSSQL: "mssql", SQLSERVER: "mssql", CLICKHOUSE: "clickhouse", CH: "clickhouse", CASSANDRA: "cassandra",
  SCYLLA: "cassandra", CRDB: "cockroach", COCKROACH: "cockroach", COCKROACHDB: "cockroach", ELASTIC: "elasticsearch", ELASTICSEARCH: "elasticsearch",
  ES: "elasticsearch", OPENSEARCH: "opensearch", QDRANT: "qdrant", DUCKDB: "duckdb", SQLITE: "sqlite",
};
/** ports that say an engine on their own. Not 9000 (ClickHouse native, but also gRPC, MinIO, PHP-FPM) nor 8443 (any HTTPS) */
export const PORT_ENGINE: Record<number, Engine> = {
  5432: "postgres", 3306: "mysql", 1433: "mssql", 26257: "cockroach", 8123: "clickhouse", 9042: "cassandra",
  27017: "mongo", 6379: "redis", 9200: "elasticsearch", 9243: "elasticsearch", 6333: "qdrant", 6334: "qdrant",
};
/** prefix words a name doesn't keep: SOURCE_DB_ is "source", SPRING_DATASOURCE_ is "spring", POSTGRES_ is nothing */
export const GENERIC = new Set([...Object.keys(PREFIX_ENGINE), "DB", "DATABASE", "DATASOURCE", "DATASOURCES", "DATA", "SQL", "INITDB", "ROOT", "CONNECTION", "CONN", "CONFIG", "CFG"]);
/** database words written glued to another: REPORTINGDATASOURCES, REDISCONFIG, MONGODBCONFIG. Longest first */
const GLUE = "DATASOURCES DATASOURCE ELASTICSEARCH POSTGRESQL CLICKHOUSE COCKROACH OPENSEARCH SQLSERVER CASSANDRA POSTGRES DATABASE MONGODB MARIADB SCYLLA VALKEY QDRANT DUCKDB SQLITE ELASTIC MSSQL MYSQL MONGO REDIS".split(" ");
/** what may follow a glued word at the front: REDISCONFIG, not REDISTRIBUTION */
export const GLUE_TAIL = new Set(["CONFIG", "CFG", "CONN", "CONNECTION", "CLIENT", "SETTINGS", "OPTIONS", "SERVER", "CLUSTER", "DB"]);
/** a prefix word as its database word (REDISCONFIG is REDIS), and what's left of it ("CONFIG") */
export function glued(w: string): { word: string; rest: string } | null {
  if (DB_WORDS.has(w)) return { word: w, rest: "" };
  for (const g of GLUE) {
    if (w.length <= g.length) continue;
    if (w.endsWith(g)) return { word: g, rest: w.slice(0, -g.length) };
    if (w.startsWith(g) && GLUE_TAIL.has(w.slice(g.length))) return { word: g, rest: w.slice(g.length) };
  }
  return null;
}
/** what a docker image reads from its env, by image: these groups sit on localhost */
const DOCKER = /^(POSTGRES_(USER|PASSWORD|DB)|(MYSQL|MARIADB)_(USER|PASSWORD|DATABASE|ROOT_PASSWORD)|MONGO_INITDB_(ROOT_USERNAME|ROOT_PASSWORD|DATABASE))$/;
const SECRET_WORDS = new Set(["PASSWORD", "PASS", "PWD", "SECRET", "TOKEN", "KEY", "APIKEY", "PASSPHRASE"]);

/** an engine key's value as an engine: pgsql, django.db.backends.postgresql, org.mariadb.jdbc.Driver, phpredis… */
export function engineOf(v: string): Engine | null {
  const s = v.trim().toLowerCase();
  if (!s || s.includes("://")) return null;
  const rules: [RegExp, Engine][] = [
    [/cockroach/, "cockroach"],
    [/mariadb/, "mariadb"],
    [/postgres|pgsql|psycopg|asyncpg|^pg$/, "postgres"],
    [/mysql/, "mysql"],
    [/sqlite/, "sqlite"],
    [/sqlsrv|mssql|sqlserver|tedious/, "mssql"],
    [/mongo/, "mongo"],
    [/redis|valkey/, "redis"],
    [/clickhouse/, "clickhouse"],
    [/cassandra|scylla/, "cassandra"],
    [/duckdb/, "duckdb"],
    [/opensearch/, "opensearch"],
    [/elasticsearch|^elastic$/, "elasticsearch"],
    [/qdrant/, "qdrant"],
  ];
  return rules.find(([re]) => re.test(s))?.[1] ?? null;
}

export interface KeyInfo {
  /** the group it joins */
  gid: string;
  /** the prefix as written: "DB_", "SOURCE_DB_", "database", "PG" */
  prefix: string;
  /** the prefix's words in capitals */
  words: string[];
  field: Field | null;
  /** the field's word (NAME, SECRET…), for the fields that count only sometimes */
  word: string;
  docker: boolean;
  /** MYSQL_ROOT_PASSWORD, MARIADB_ROOT_PASSWORD: root's password */
  root: boolean;
  secret: boolean;
}

/** a key's words with where each starts: snake_case, kebab-case and camelCase */
export const words = (s: string) => [...s.matchAll(/[A-Z]?[a-z0-9]+|[A-Z0-9]+(?![a-z])/g)].map((m) => ({ w: m[0].toUpperCase(), at: m.index ?? 0 }));

export function keyInfo(e: Entry): KeyInfo {
  const last = e.path[e.path.length - 1];
  const ws = words(last);
  const tail = ws.map((x) => x.w);
  const secret = tail.some((w) => SECRET_WORDS.has(w)) || /^PGPASSWORD$/i.test(last);
  // which of the last words name a field
  let n = 0;
  let field: Field | null = null;
  for (const [m, f] of MULTI) {
    if (tail.length >= m.length && m.every((w, i) => tail[tail.length - m.length + i] === w)) {
      n = m.length;
      field = f;
      break;
    }
  }
  if (!field && tail.length && WORDS[tail[tail.length - 1]]) {
    n = 1;
    field = WORDS[tail[tail.length - 1]];
  }
  // a glued URL word (CONNECTIONURI, CONNECTIONURI, BASEURL): the URL, in the same group as its neighbours' DBNAME and USERNAME
  if (!field && tail.length > 1 && /^[A-Z]+(URI|URL|DSN)$/.test(tail[tail.length - 1])) {
    n = 1;
    field = "url";
  }
  const word = field ? tail.slice(tail.length - n).join("_") : "";
  if (e.path.length > 1) {
    // database.host: the group is the path without its last part
    const parents = e.path.slice(0, -1);
    return { gid: "." + parents.join(".").toLowerCase(), prefix: parents.join("."), words: parents.flatMap((p) => words(p).map((x) => x.w)), field, word, docker: false, root: false, secret };
  }
  // libpq's own: PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, PGSSLMODE
  const pq = /^PG(HOST|HOSTADDR|PORT|USER|PASSWORD|DATABASE|SSLMODE)$/i.exec(last);
  if (pq) {
    const w = pq[1].toUpperCase();
    return { gid: "PG", prefix: last.slice(0, 2), words: ["PG"], field: WORDS[w], word: w, docker: false, root: false, secret };
  }
  const pw = tail.slice(0, tail.length - n);
  const prefix = field ? last.slice(0, ws[ws.length - n].at) : last;
  let gw = field ? pw : tail;
  const up = last.toUpperCase();
  const docker = DOCKER.test(up);
  const root = /^(MYSQL|MARIADB)_ROOT_PASSWORD$/.test(up);
  // MONGO_INITDB_ROOT_USERNAME and MONGO_INITDB_DATABASE are one group; MYSQL_ROOT_PASSWORD joins MYSQL_
  if (gw[gw.length - 1] === "ROOT" && /^(MYSQL|MARIADB|MONGO_INITDB)_ROOT$/.test(gw.join("_"))) gw = gw.slice(0, -1);
  return { gid: field ? gw.join("_") : "!" + up, prefix, words: pw, field, word, docker, root, secret };
}
