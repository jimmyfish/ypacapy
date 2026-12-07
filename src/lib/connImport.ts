// Import from the clipboard: finds connections in copied text. Reads .env lines (export, quotes, # comments),
// YAML (nested or flat), key and value rows as Infisical's web table copies them (KEY<tab>value), Infisical's JSON
// export ([{ key, value }]) and flat JSON objects, and connection URLs on their own or as any of those values.
// Keys are grouped by what comes before the part that names a field: DB_HOST and DB_PORT under DB_,
// SOURCE_DB_PASSWORD under SOURCE_DB_, database.host under database. Pure: no clipboard, no store.

import type { Conn, Engine, SecurityLevel, SslMode, TlsMode } from "../types";
import { parseUrl, type UrlParts } from "./connUrl";
import { ENGINE_NAME, PORTS, isFile } from "./caps";

/** Which shape the text had. label is what the dialog says ("Laravel .env", "YAML", "key and value rows"). */
export type ImportFormat = "env" | "yaml" | "rows" | "json" | "url";

/** One key a connection used, for the "Show keys" list: the key, the field it filled, an optional why */
export interface ImportKey {
  key: string;
  /** the field's label as the form shows it: Engine, Host, Port, Database, User, Password, URL, File */
  to: string;
  /** e.g. "mysql means MySQL", "null means none" */
  note?: string;
}

/** One connection found in the text */
export interface ImportCandidate {
  /** suggested name: the prefix in lower case (source, target, analytics), or the database name for a generic prefix
   * (DB_, DATABASE_, POSTGRES_, MYSQL_, REDIS_…; then the engine's word when there is no database) */
  name: string;
  /** null: couldn't tell; the row can't be saved before Review picks one */
  engine: Engine | null;
  /** why this engine, in a few words: "DB_CONNECTION is mysql", "port 3306", "rediss:// in REDIS_URL, so TLS on" */
  why: string;
  /** the fields it found, as a Conn holds them: host, port, database, user, file, srv, authSource, sslMode, tls… */
  conn: Partial<Conn>;
  /** undefined or "": no password (a missing key, an empty value, or null) */
  password?: string;
  /** why there is no password when a key said so: "REDIS_PASSWORD=null means none" */
  passwordNote?: string;
  /** the prefix as written: "DB_", "SOURCE_DB_", "database", "" for a bare URL */
  prefix: string;
  keys: ImportKey[];
  /** fields it should have and didn't find, in the words the form uses: "the engine", "Host", "Port", "the file" */
  missing: string[];
  /** indexes into ImportResult.lines this connection was read from */
  lines: number[];
}

export interface ImportResult {
  format: ImportFormat;
  /** ".env", "Laravel .env", "YAML", "key and value rows", "JSON", "URL" */
  label: string;
  /** the text as lines, for the Clipboard text view */
  lines: string[];
  /** for each line: the index of the candidate it went to, or -1 when it wasn't used */
  lineTo: number[];
  /** for each line: the secret value in it (a password, an API key, anything under a key that reads as secret:
   * PASSWORD, PASS, PWD, SECRET, TOKEN, KEY), so the view can show it as dots. "" when there is none */
  lineSecret: string[];
  candidates: ImportCandidate[];
  /** keys that were read but didn't go to any connection (APP_KEY, MAIL_HOST) */
  unused: string[];
}

// ---------------------------------------------------------------------------------------------------------------
// Reading: every format turns into entries (a key, its value, the lines it came from), in text order.

/** one key and its value as the text holds it */
interface Entry {
  key: string;
  /** the key split into a path: one part for KEY=value, more for database.host */
  path: string[];
  value: string;
  /** the value as written, for a note ("null", "\"\"") */
  raw: string;
  /** null, NULL, "", '' or nothing: no value */
  nullish: boolean;
  /** the lines the key and its value are on */
  lines: number[];
  /** the lines of the parents it sits under (YAML's database:, JSON's "database": {) */
  ctx: number[];
}

const KEYISH = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const UPPER_KEY = /^[A-Z][A-Z0-9_]*$/;

function entry(key: string, value: string, raw: string, quoted: boolean, lines: number[], ctx: number[] = [], path?: string[]): Entry {
  // ${VAR:-default} (docker-compose): the default is the value
  const dflt = /^\$\{[A-Za-z_][A-Za-z0-9_]*:?-([^}]*)\}$/.exec(value);
  const v = dflt ? dflt[1] : value;
  const nullish = v === "" || (!quoted && /^(null|~)$/i.test(v));
  return { key, path: path ?? (key.includes(".") ? key.split(".").filter(Boolean) : [key]), value: nullish ? "" : v, raw, nullish, lines, ctx };
}

/** where a quote closes in s (a backslash escapes in double quotes), -1 when it doesn't */
function closeAt(s: string, q: string): number {
  for (let i = 0; i < s.length; i++) {
    if (q === '"' && s[i] === "\\") i++;
    else if (s[i] === q) return i;
  }
  return -1;
}

/** a scalar with its quotes taken off and an unquoted ` # comment` dropped */
function scalar(v: string): { value: string; raw: string; quoted: boolean } {
  const t = v.trim();
  const q = t[0];
  if (q === '"' || q === "'") {
    const end = closeAt(t.slice(1), q);
    const inner = end < 0 ? t.slice(1) : t.slice(1, end + 1);
    const value = q === '"' ? inner.replace(/\\(["\\])/g, "$1") : inner.replace(/''/g, "'");
    return { value, raw: q + inner + q, quoted: true };
  }
  const value = t.replace(/(^|\s+)#.*$/, "").trim();
  return { value, raw: value, quoted: false };
}

/** .env: KEY=value, export KEY=value, quotes (a quoted value may run over lines), # comments */
function readEnv(lines: string[]): Entry[] {
  const out: Entry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(t);
    if (!m) continue;
    const used = [i];
    let rest = m[2];
    const q = rest[0];
    if ((q === '"' || q === "'") && closeAt(rest.slice(1), q) < 0) {
      // a quoted value over several lines (a key file): read on to its closing quote
      while (i + 1 < lines.length && closeAt(rest.slice(1), q) < 0) {
        i++;
        used.push(i);
        rest += "\n" + lines[i];
      }
    }
    const s = scalar(rest);
    out.push(entry(m[1], s.value, s.raw, s.quoted, used));
  }
  return out;
}

/** a YAML line without its comment (a # after a space, outside quotes) */
function yamlLine(t: string): string {
  let q = "";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === q) q = "";
    } else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(t[i - 1]))) return t.slice(0, i).trimEnd();
  }
  return t;
}

/** YAML, as config snippets use it: maps nested by indentation (flattened to database.host), flat KEY: value,
 *  and lists of KEY=value (docker-compose's environment:). Block scalars are skipped. */
function readYaml(lines: string[]): Entry[] {
  const out: Entry[] = [];
  const stack: { indent: number; key: string; line: number }[] = [];
  // anchors (default: &default) and where they merge in (<<: *default), for Rails' database.yml
  const anchors = new Map<string, string[]>();
  const merges: { into: string[]; from: string; line: number; ctx: number[] }[] = [];
  let block = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const indent = /^\s*/.exec(line)![0].length;
    if (block >= 0) {
      if (indent > block) continue;
      block = -1;
    }
    let t = yamlLine(line.trim());
    if (!t || t === "---" || t === "...") continue;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const ctx = stack.map((s) => s.line);
    const parents = stack.map((s) => s.key);
    let at = indent;
    if (t === "-" || t.startsWith("- ")) {
      t = t.slice(1).trim();
      at = indent + 2;
      const kv = /^([A-Za-z_][A-Za-z0-9_.-]*)=(.*)$/.exec(scalar(t).value);
      if (kv) {
        const s = scalar(kv[2]);
        out.push(entry(kv[1], s.value, s.raw, s.quoted, [i], ctx));
        continue;
      }
      if (!t) continue;
    }
    const m = /^("[^"]*"|'[^']*'|[^\s:#"'][^:#]*?)\s*:(?:\s+(.*))?$/.exec(t);
    if (!m) continue;
    const key = m[1].replace(/^["']|["']$/g, "").trim();
    const v = (m[2] ?? "").trim();
    // a parent (database:), also one with an anchor (default: &default)
    if (!v || /^&\S+$/.test(v)) {
      if (v) anchors.set(v.slice(1), [...parents, key]);
      stack.push({ indent: at, key, line: i });
      continue;
    }
    if (key === "<<" && /^\*\S+$/.test(v)) {
      merges.push({ into: parents, from: v.slice(1), line: i, ctx });
      continue;
    }
    if (/^[|>][-+0-9]*$/.test(v)) {
      block = indent;
      continue;
    }
    if (key === "<<" || /^[[{]/.test(v)) continue;
    const s = scalar(v);
    // an env var's name (POSTGRES_USER: ops under environment:) stands alone; anything else hangs off its parents
    const path = UPPER_KEY.test(key) ? [key] : [...parents, ...key.split(".")].filter(Boolean);
    out.push(entry(path.join("."), s.value, s.raw, s.quoted, [i], ctx, path));
  }
  // what an anchor holds, copied in where it merges, unless the map sets it itself
  for (const m of merges) {
    const from = anchors.get(m.from);
    if (!from) continue;
    const own = new Set(out.filter((e) => e.path.length === m.into.length + 1 && m.into.every((k, j) => e.path[j] === k)).map((e) => e.path[m.into.length]));
    for (const e of out.slice()) {
      if (e.path.length !== from.length + 1 || !from.every((k, j) => e.path[j] === k) || own.has(e.path[from.length])) continue;
      out.push({ ...e, path: [...m.into, e.path[from.length]], lines: [m.line], ctx: m.ctx });
    }
  }
  return out;
}

/** JSON: Infisical's export ([{ key, value }] or secretKey/secretValue), a flat object, or nested objects */
function readJson(data: unknown, lines: string[]): Entry[] {
  const out: Entry[] = [];
  let cur = 0;
  const find = (needle: string, from = cur): number => {
    for (let i = from; i < lines.length; i++) if (lines[i].includes(needle)) return i;
    for (let i = 0; i < from && i < lines.length; i++) if (lines[i].includes(needle)) return i;
    return -1;
  };
  const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o);
  const text = (v: unknown): { value: string; raw: string; quoted: boolean } | null =>
    v === null ? { value: "null", raw: "null", quoted: false } : typeof v === "string" ? { value: v, raw: v === "" ? '""' : v, quoted: true } : typeof v === "number" || typeof v === "boolean" ? { value: String(v), raw: String(v), quoted: false } : null;
  const kvRow = (o: unknown) => isObj(o) && (typeof o.key === "string" || typeof o.secretKey === "string");
  const walk = (node: unknown, path: string[], ctx: number[]) => {
    if (Array.isArray(node)) {
      if (!node.length || !node.every(kvRow)) return;
      for (const o of node as Record<string, unknown>[]) {
        const key = String(o.key ?? o.secretKey);
        const s = text(o.value ?? o.secretValue ?? null);
        if (!s || !KEYISH.test(key)) continue;
        const li = find(JSON.stringify(key));
        const used: number[] = [];
        if (li >= 0) {
          used.push(li);
          cur = li + 1;
          if (s.value) {
            const vi = find(JSON.stringify(s.value).slice(1, -1), li);
            if (vi >= 0 && vi !== li && vi <= li + 3) {
              used.push(vi);
              cur = vi + 1;
            }
          }
        }
        out.push(entry(key, s.value, s.raw, s.quoted, used, ctx));
      }
      return;
    }
    if (!isObj(node)) return;
    for (const [k, v] of Object.entries(node)) {
      const li = find(JSON.stringify(k));
      if (li >= 0) cur = li + 1;
      if (Array.isArray(v) || isObj(v)) {
        walk(v, UPPER_KEY.test(k) ? [k] : [...path, k], li >= 0 ? [...ctx, li] : ctx);
        continue;
      }
      const s = text(v);
      if (!s) continue;
      const p = UPPER_KEY.test(k) ? [k] : [...path, ...k.split(".")].filter(Boolean);
      out.push(entry(p.join("."), s.value, s.raw, s.quoted, li >= 0 ? [li] : [], ctx, p));
    }
  };
  walk(data, [], []);
  return out;
}

/** Infisical's table as copied: KEY<tab>value per line, or a key line then its value line */
function readRows(lines: string[], alternating: boolean): Entry[] {
  const out: Entry[] = [];
  if (alternating) {
    const idx = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
    for (let j = 0; j + 1 < idx.length; j += 2) {
      const s = scalar(lines[idx[j + 1]]);
      out.push(entry(lines[idx[j]].trim(), s.value, s.raw, s.quoted, [idx[j], idx[j + 1]]));
    }
    return out;
  }
  lines.forEach((l, i) => {
    const cells = l.split("\t");
    if (cells.length < 2) return;
    const key = cells[0].trim();
    if (!KEYISH.test(key) || (key.toLowerCase() === "key" && cells[1].trim().toLowerCase() === "value")) return;
    const s = scalar(cells[1]);
    out.push(entry(key, s.value, s.raw, s.quoted, [i]));
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// URLs: parseUrl's, plus what it leaves out (jdbc:, clickhouse://, sqlserver://, cassandra://, +driver schemes)

type Parts = Partial<UrlParts> & { password?: string };

interface UrlRead {
  parts: Parts;
  /** the scheme as the value wrote it, without jdbc: (postgresql, rediss, https, "" for SQL Server's string) */
  scheme: string;
  /** the URL said the port (parseUrl fills a default one in) */
  explicitPort: boolean;
  http: boolean;
  note?: string;
}

const DB_SCHEMES = /^(postgres(ql)?|postgis|pgsql|cockroachdb|crdb|mysql|mariadb|mongodb(\+srv)?|rediss?|valkeys?|clickhouses?|ch|sqlserver|mssql|cassandra|scylla|sqlite|duckdb)$/i;

/** a value that reads as a connection URL (or SQL Server's connection string) */
function urlish(v: string): boolean {
  const t = v.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^(jdbc|sqlite|duckdb):/i.test(t) || (t.includes(";") && /(^|;)\s*(server|data source)\s*=/i.test(t));
}

/** a URL whose scheme is a database's (not http, which is any web address too) */
function dbUrl(v: string): boolean {
  const t = v.trim().replace(/^jdbc:/i, "");
  const s = /^([a-z][a-z0-9.-]*)(\+[a-z0-9.-]+)?:/i.exec(t);
  return (!!s && DB_SCHEMES.test(s[1] + (/^\+srv$/i.test(s[2] ?? "") ? "+srv" : ""))) || (t.includes(";") && /(^|;)\s*(server|data source)\s*=/i.test(t));
}

const dec = (x?: string) => {
  try {
    return decodeURIComponent(x ?? "");
  } catch {
    return x ?? "";
  }
};

function readUrl(raw: string, hint: Engine | null): UrlRead | null {
  let v = raw.trim();
  const jdbc = /^jdbc:/i.test(v);
  if (jdbc) v = v.slice(5);
  const sm = /^([a-z][a-z0-9.-]*)(\+[a-z0-9.-]+)?:\/\//i.exec(v);
  let scheme = sm ? sm[1].toLowerCase() : /^(sqlite|duckdb):/i.test(v) ? v.split(":")[0].toLowerCase() : "";
  if (sm) {
    // postgresql+asyncpg://, mysql+pymysql://: the driver part goes; mongodb+srv:// stays
    const srv = scheme === "mongodb" && /^\+srv$/i.test(sm[2] ?? "");
    if (srv) scheme = "mongodb+srv";
    const base = ({ postgis: "postgresql", pgsql: "postgresql", crdb: "cockroachdb" } as Record<string, string>)[scheme] ?? (srv ? "mongodb+srv" : scheme);
    v = base + v.slice(sm[0].length - 3);
  }
  const authority = (v.split("://")[1] ?? "").split(/[/?;]/)[0];
  const hostPart = authority.slice(authority.lastIndexOf("@") + 1);
  let explicitPort = /:\d+(,|$)/.test(hostPart);

  // SQL Server, JDBC's way: sqlserver://host[\instance][:port];databaseName=x;user=…;password=…
  const ss = /^(?:sqlserver|mssql):\/\/([^;/:\\@]*)(?:\\([^;:/]*))?(?::(\d+))?\/?(?:;(.*))?$/i.exec(v);
  if (ss) {
    const props = (ss[4] ?? "").split(";").filter((p) => p.includes("=")).map((kv) => {
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim().toLowerCase();
      const val = kv.slice(i + 1);
      return k === "databasename" || k === "database" ? `Database=${val}` : k === "user" || k === "username" ? `User Id=${val}` : `${kv.slice(0, i)}=${val}`;
    });
    v = [`Server=${ss[1]}${ss[2] ? "\\" + ss[2] : ""}${ss[3] ? "," + ss[3] : ""}`, ...props].join(";");
    explicitPort = !!ss[3];
  }
  // the URL shapes parseUrl doesn't read: user:password@host:port/database?query
  const gen = /^(clickhouses?|ch|sqlserver|mssql|cassandra|scylla):\/\/(?:([^@/:]*)(?::([^@]*))?@)?([^:/?]*)(?::(\d*))?(?:\/([^?]*))?(?:\?(.*))?$/i.exec(v);
  if (gen) {
    const s = gen[1].toLowerCase();
    const q = new URLSearchParams(gen[7] ?? "");
    const base = { user: dec(gen[2]), password: gen[3] === undefined ? undefined : dec(gen[3]), host: gen[4] };
    if (s === "cassandra" || s === "scylla") return { parts: { engine: "cassandra", ...base, port: gen[5] || String(PORTS.cassandra), database: dec(gen[6]) }, scheme, explicitPort, http: false };
    if (s === "sqlserver" || s === "mssql") return { parts: { engine: "mssql", ...base, port: gen[5] || String(PORTS.mssql), database: dec(gen[6]) }, scheme, explicitPort, http: false };
    // ClickHouse: ypacapy talks HTTP, so the native ports (9000, 9440 with TLS) read as the HTTP ones
    let tls = s === "clickhouses" || /^(1|true)$/i.test(q.get("secure") ?? "");
    let port = gen[5] || "";
    let note: string | undefined;
    if (port === "9000" || port === "9440") {
      note = `${port} is ClickHouse's native port; ypacapy uses HTTP on ${port === "9440" ? 8443 : 8123}`;
      tls = tls || port === "9440";
      port = port === "9440" ? "8443" : "8123";
    }
    return { parts: { engine: "clickhouse", ...base, tls, port: port || (tls ? "8443" : String(PORTS.clickhouse)), database: q.get("database") ?? dec((gen[6] ?? "").replace(/\/+$/, "")) }, scheme, explicitPort, http: false, note };
  }
  const current: Engine = hint === "clickhouse" || hint === "mariadb" ? hint : "postgres";
  const parts = parseUrl(v, current);
  if (!parts) return null;
  const http = /^https?$/.test(scheme);
  if (http && !parts.engine && (hint === "elasticsearch" || hint === "opensearch" || hint === "qdrant")) {
    parts.engine = hint;
    if (hint === "qdrant" && !explicitPort) parts.port = String(PORTS.qdrant);
  }
  if (!sm && !ss && parts.engine === "mssql") explicitPort = /(^|;)\s*(server|data source|address|addr)\s*=[^;]*,\s*\d+/i.test(v);
  return { parts, scheme: (jdbc ? "jdbc:" : "") + (ss ? "sqlserver" : scheme), explicitPort, http };
}

// ---------------------------------------------------------------------------------------------------------------
// Keys: which field a key fills and which group (connection) it belongs to

type Field = "host" | "port" | "user" | "password" | "database" | "url" | "engine" | "file" | "tls";
const LABEL: Record<Field, string> = { host: "Host", port: "Port", user: "User", password: "Password", database: "Database", url: "URL", engine: "Engine", file: "File", tls: "TLS" };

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
const IFFY = new Set(["SECRET", "NAME", "SCHEMA", "FILE", "PATH"]);

/** the words a prefix can hold that say "a database" */
const DB_WORDS = new Set(
  "DB DATABASE DATASOURCE DATASOURCES PG POSTGRES POSTGRESQL MYSQL MARIADB MONGO MONGODB REDIS VALKEY SQL MSSQL SQLSERVER CLICKHOUSE CH CASSANDRA SCYLLA CRDB COCKROACH COCKROACHDB ELASTIC ELASTICSEARCH ES OPENSEARCH QDRANT DUCKDB SQLITE SOURCE TARGET REPLICA PRIMARY READ WRITE WAREHOUSE DWH ANALYTICS LEGACY INITDB".split(" "),
);
/** prefixes that are never a database, whatever the port */
const NOT_DB = new Set("MAIL SMTP AWS PUSHER VITE APP LOG SESSION QUEUE BROADCAST CACHE FILESYSTEM MEMCACHED SENTRY STRIPE OAUTH JWT S3".split(" "));
/** a prefix word that names the engine */
const PREFIX_ENGINE: Record<string, Engine> = {
  PG: "postgres", POSTGRES: "postgres", POSTGRESQL: "postgres", MYSQL: "mysql", MARIADB: "mariadb", MONGO: "mongo", MONGODB: "mongo",
  REDIS: "redis", VALKEY: "redis", MSSQL: "mssql", SQLSERVER: "mssql", CLICKHOUSE: "clickhouse", CH: "clickhouse", CASSANDRA: "cassandra",
  SCYLLA: "cassandra", CRDB: "cockroach", COCKROACH: "cockroach", COCKROACHDB: "cockroach", ELASTIC: "elasticsearch", ELASTICSEARCH: "elasticsearch",
  ES: "elasticsearch", OPENSEARCH: "opensearch", QDRANT: "qdrant", DUCKDB: "duckdb", SQLITE: "sqlite",
};
/** ports that say an engine on their own. Not 9000 (ClickHouse native, but also gRPC, MinIO, PHP-FPM) nor 8443 (any HTTPS) */
const PORT_ENGINE: Record<number, Engine> = {
  5432: "postgres", 3306: "mysql", 1433: "mssql", 26257: "cockroach", 8123: "clickhouse", 9042: "cassandra",
  27017: "mongo", 6379: "redis", 9200: "elasticsearch", 9243: "elasticsearch", 6333: "qdrant", 6334: "qdrant",
};
/** prefix words a name doesn't keep: SOURCE_DB_ is "source", SPRING_DATASOURCE_ is "spring", POSTGRES_ is nothing */
const GENERIC = new Set([...Object.keys(PREFIX_ENGINE), "DB", "DATABASE", "DATASOURCE", "DATASOURCES", "DATA", "SQL", "INITDB", "ROOT", "CONNECTION", "CONN", "CONFIG", "CFG"]);
/** database words written glued to another: REPORTINGDATASOURCES, REDISCONFIG, MONGODBCONFIG. Longest first */
const GLUE = "DATASOURCES DATASOURCE ELASTICSEARCH POSTGRESQL CLICKHOUSE COCKROACH OPENSEARCH SQLSERVER CASSANDRA POSTGRES DATABASE MONGODB MARIADB SCYLLA VALKEY QDRANT DUCKDB SQLITE ELASTIC MSSQL MYSQL MONGO REDIS".split(" ");
/** what may follow a glued word at the front: REDISCONFIG, not REDISTRIBUTION */
const GLUE_TAIL = new Set(["CONFIG", "CFG", "CONN", "CONNECTION", "CLIENT", "SETTINGS", "OPTIONS", "SERVER", "CLUSTER", "DB"]);
/** a prefix word as its database word (REDISCONFIG is REDIS), and what's left of it ("CONFIG") */
function glued(w: string): { word: string; rest: string } | null {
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
function engineOf(v: string): Engine | null {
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

interface KeyInfo {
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
const words = (s: string) => [...s.matchAll(/[A-Z]?[a-z0-9]+|[A-Z0-9]+(?![a-z])/g)].map((m) => ({ w: m[0].toUpperCase(), at: m.index ?? 0 }));

function keyInfo(e: Entry): KeyInfo {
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

// ---------------------------------------------------------------------------------------------------------------
// Groups into candidates

interface Got {
  e: Entry;
  word: string;
  /** the value used, when it isn't the entry's own (host:port split) */
  value?: string;
}

const validPort = (v: string): number | undefined => {
  const n = Number(v.trim());
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : undefined;
};
const SSL_WORDS: Record<string, SslMode> = {
  disable: "disable", disabled: "disable", false: "disable", "0": "disable", no: "disable", off: "disable",
  prefer: "prefer", preferred: "prefer", allow: "prefer",
  require: "require", required: "require", true: "require", "1": "require", yes: "require", on: "require",
  "verify-ca": "verify-ca", verify_ca: "verify-ca", "verify-full": "verify-full", verify_full: "verify-full", verify_identity: "verify-full",
};
/** engines whose TLS is an SSL mode (the rest turn TLS on or off) */
const SSL_MODE_ENGINES = new Set<Engine | null>(["postgres", "cockroach", "mysql", "mariadb", null]);
const REST = new Set<Engine>(["elasticsearch", "opensearch", "qdrant"]);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const isIp = (h: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":");
const localish = (h: string) => /^(localhost|127\.0\.0\.1|::1|0\.0\.0\.0|host\.docker\.internal)$/i.test(h);

interface Built {
  cand: ImportCandidate;
  used: Entry[];
}

function buildGroup(entries: Entry[], infos: KeyInfo[], bare = false): Built | null {
  const got: Partial<Record<Field, Got>> = {};
  const iffy: { e: Entry; info: KeyInfo }[] = [];
  let rootPw: Entry | null = null;
  let docker = false;
  const pws = infos[0].words;
  // the prefix words as database words: ORDERS_REDISCONFIG_ holds REDIS
  const dws = pws.map((w) => glued(w)?.word ?? w);
  // the shortest prefix as written: MYSQL_ over MYSQL_ROOT_
  const prefix = infos.filter((i) => i.field).map((i) => i.prefix).sort((a, b) => a.length - b.length)[0] ?? infos[0].prefix;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const info = infos[i];
    docker ||= info.docker;
    let f = info.field;
    // a URL under any key but a password's is the URL
    if (f !== "password" && f !== "url" && f !== "tls" && f !== "port" && e.value.includes("://") && urlish(e.value)) f = "url";
    else if (!f && urlish(e.value) && dbUrl(e.value)) f = "url";
    if (!f) continue;
    if (f === "engine" && !engineOf(e.value)) continue;
    if (info.root) {
      rootPw = e;
      continue;
    }
    if (IFFY.has(info.word) && f !== "url") {
      iffy.push({ e, info });
      continue;
    }
    const prev = got[f];
    if (!prev || (prev.e.nullish && !e.nullish)) got[f] = { e, word: info.word };
  }
  // MYSQL_ROOT_PASSWORD: root's password, used when no other user is named
  if (rootPw && !got.user) {
    got.password = { e: rootPw, word: "PASSWORD" };
    got.user = { e: rootPw, word: "USER", value: "root" };
  }

  const val = (f: Field) => (got[f] ? got[f]!.value ?? got[f]!.e.value : "");
  const keyEngine = got.engine ? engineOf(got.engine.e.value) : null;
  const pw = dws.find((w) => PREFIX_ENGINE[w]);
  const prefixEngine = pw ? PREFIX_ENGINE[pw] : null;
  const url = got.url && !got.url.e.nullish ? readUrl(val("url"), keyEngine ?? prefixEngine) : null;
  if (got.url && !url) delete got.url;

  // host:port in one value (REDIS_ADDR=localhost:6379)
  const hp = got.host ? /^([^:/\s]+):(\d+)$/.exec(val("host")) : null;
  if (hp && got.host) {
    got.host = { ...got.host, value: hp[1] };
    if (!got.port) got.port = { e: got.host.e, word: "PORT", value: hp[2] };
  }

  // is it a connection at all?
  const has = (f: Field) => !!got[f] && !!val(f);
  const anyPw = !!got.password || !!url?.parts.password;
  const fileEngine = keyEngine && isFile(keyEngine);
  const isConn = has("host") || !!url || (has("database") && (has("user") || anyPw)) || (docker && (has("user") || has("database") || anyPw)) || (!!fileEngine && (has("database") || iffy.some((x) => x.info.field === "file")))
    // an engine key under a database prefix (DB_CONNECTION=sqlite, or mysql with DB_HOST=null): a connection that's
    // missing things, which the form or Review fills in. CACHE_STORE=redis and QUEUE_CONNECTION=redis aren't
    || (!!keyEngine && dws.some((w) => DB_WORDS.has(w)) && !NOT_DB.has(pws[0]));
  if (!isConn) return null;
  const explicitPort = got.port ? validPort(val("port")) : url?.explicitPort ? validPort(url.parts.port ?? "") : undefined;
  // a bare http(s) URL is any website unless parseUrl knew it (ClickHouse, Qdrant)
  // a port alone needs a login or a database beside it: MAILER_HOST + MAILER_PORT is a service, not a database
  const byPort = explicitPort !== undefined && !!PORT_ENGINE[explicitPort] && (has("user") || has("database") || anyPw);
  const dbish = (bare && !(url?.http && !url.parts.engine)) || dws.some((w) => DB_WORDS.has(w)) || !!keyEngine || byPort;
  if (pws.length && NOT_DB.has(pws[0]) && !(url && !url.http) && !keyEngine) return null;
  if (!(url && (!url.http || url.parts.engine)) && !dbish) return null;

  // the engine: the URL's scheme, an engine key, a prefix word, the port
  let engine: Engine | null = null;
  let why = "";
  const notes: Partial<Record<Field, string>> = {};
  if (url?.parts.engine) {
    engine = url.parts.engine;
    const k = got.url!.e.key;
    const where = k ? ` in ${k}` : " URL";
    if (url.http && engine === "clickhouse" && url.explicitPort) why = `port ${url.parts.port}${where}`;
    else if (url.http && (engine === keyEngine || engine === prefixEngine)) why = keyEngine ? `${got.engine!.e.key} is ${got.engine!.e.value}` : prefixWhy(prefix, pw!);
    else if (url.http) why = `${url.parts.host}${where}`;
    else if (!url.scheme) why = `SQL Server connection string${k ? where : ""}`;
    else why = `${url.scheme}://${where}`;
    if (url.parts.tls && !url.http) why += ", so TLS on";
    else if (url.http && url.parts.tls) why += `, https${where}, so TLS on`;
    if (url.note) notes.url = url.note;
  } else if (keyEngine) {
    engine = keyEngine;
    why = `${got.engine!.e.key} is ${got.engine!.e.value}`;
  } else if (prefixEngine) {
    engine = prefixEngine;
    why = prefixWhy(prefix, pw!);
  } else if (explicitPort !== undefined && PORT_ENGINE[explicitPort]) {
    engine = PORT_ENGINE[explicitPort];
    why = `port ${explicitPort}`;
  }
  if (keyEngine) notes.engine = `${got.engine!.e.value} means ${ENGINE_NAME[keyEngine]}`;

  // the fields that count only sometimes
  const used: Entry[] = [];
  const keys: ImportKey[] = [];
  const fileEng = !!engine && isFile(engine);
  for (const { e, info } of iffy) {
    const ok =
      info.word === "NAME" ? (has("host") || !!url) && !got.database
      : info.word === "SECRET" ? !got.password && (["host", "port", "user", "database", "url"] as Field[]).some(has)
      : info.word === "SCHEMA" ? (engine === "mysql" || engine === "mariadb") && !got.database
      : fileEng && !got.file;
    if (ok) got[info.field!] = { e, word: info.word };
  }
  // SQLite and DuckDB: the database is the file (Laravel's DB_DATABASE=/path/database.sqlite)
  if (fileEng && !got.file && got.database) {
    got.file = got.database;
    delete got.database;
  }

  // the fields: the URL's first, keys where the URL said nothing
  const p: Parts = url?.parts ?? {};
  const conn: Partial<Conn> = {};
  const pick = (f: "host" | "user" | "database" | "file", fromUrl?: string) => {
    if (fromUrl) return fromUrl;
    const v = val(f).trim();
    return v || undefined;
  };
  const host = pick("host", p.host);
  const user = pick("user", p.user);
  const database = pick("database", p.database);
  const file = pick("file", p.file);
  if (fileEng) {
    if (file) conn.file = file;
    if (p.readOnly) conn.readOnly = true;
  } else {
    if (host) conn.host = host;
    else if (docker) conn.host = "localhost";
    const port = url?.explicitPort ? validPort(p.port ?? "") : got.port ? validPort(val("port")) : validPort(p.port ?? "");
    if (port !== undefined) conn.port = port;
    else if (engine && PORTS[engine] && !(engine === "mongo" && p.srv) && !(engine === "mssql" && p.instance && !p.port)) conn.port = PORTS[engine];
    if (database && !REST.has(engine as Engine)) conn.database = database;
    let u = user;
    // the postgres image's own user, when the env names only its password
    if (!u && docker && engine === "postgres" && anyPw) u = "postgres";
    if (u) conn.user = u;
  }
  if (p.sslMode) conn.sslMode = p.sslMode;
  if (p.srv) conn.srv = true;
  if (p.authSource) conn.authSource = p.authSource;
  if (p.replicaSet) conn.replicaSet = p.replicaSet;
  if (p.readPref && p.readPref !== "primary") conn.readPref = p.readPref;
  if (p.instance) conn.instance = p.instance;
  if (p.readIntent) conn.readIntent = true;
  if (p.prefix) conn.pathPrefix = p.prefix.replace(/^\/+|\/+$/g, "") || undefined;
  if (p.tlsMode) conn.tls = p.tlsMode;
  else if (p.tls !== undefined) conn.tls = p.tls ? "on" : "off";
  if (got.tls && !got.tls.e.nullish) {
    const t = val("tls").trim().toLowerCase();
    const mode = SSL_WORDS[t];
    if (SSL_MODE_ENGINES.has(engine)) {
      if (mode && !conn.sslMode) conn.sslMode = mode;
    } else if (!conn.tls && mode) conn.tls = mode === "disable" ? "off" : "on";
  }

  // the password: the URL's, else the key's; a key that says null means none
  let password = p.password || undefined;
  let passwordNote: string | undefined;
  if (!password && got.password) {
    const e = got.password.e;
    if (e.nullish) {
      passwordNote = e.raw ? `${e.key}=${e.raw} means none` : `${e.key} is empty, so none`;
      notes.password = e.raw === "" ? "empty means none" : `${e.raw} means none`;
    } else password = e.value;
  }
  if (rootPw && got.password?.e === rootPw) notes.password = "root's password, so the user is root";

  // what it used, in text order
  const byEntry = new Map<Entry, { to: string; note?: string }>();
  (Object.keys(got) as Field[]).forEach((f) => {
    const g = got[f]!;
    if (f === "url" && !url) return;
    if (g.e === rootPw && f === "user") return;
    if (!byEntry.has(g.e)) byEntry.set(g.e, { to: LABEL[f], note: notes[f] ?? (g.value && f === "host" && hp ? "with the port" : undefined) });
  });
  for (const e of entries) {
    const k = byEntry.get(e);
    if (!k) continue;
    used.push(e);
    keys.push({ key: e.key, to: k.to, ...(k.note ? { note: k.note } : {}) });
  }

  const missing: string[] = [];
  if (!engine) missing.push("the engine");
  if (fileEng) {
    if (!conn.file) missing.push("the file");
  } else {
    if (!conn.host) missing.push("Host");
    if (conn.port === undefined && !engine) missing.push("Port");
  }
  const lines = [...new Set(used.flatMap((e) => [...e.ctx, ...e.lines]))].sort((a, b) => a - b);
  return {
    cand: { name: "", engine, why, conn, ...(password ? { password } : {}), ...(passwordNote ? { passwordNote } : {}), prefix, keys, missing, lines },
    used,
  };
}

/** "POSTGRES_ in the keys", "PG in the keys", "mongodb in the keys" */
function prefixWhy(prefix: string, word: string): string {
  if (prefix.includes(".")) return `${word.toLowerCase()} in the keys`;
  const at = prefix.toUpperCase().indexOf(word);
  const w = at >= 0 ? prefix.slice(at, at + word.length) : word;
  return `${w}${prefix.slice(at + word.length, at + word.length + 1) === "_" ? "_" : ""} in the keys`;
}

/** the name a candidate gets: the prefix, or for a generic prefix the database, the host, the engine */
function nameOf(c: ImportCandidate): string {
  let ws = words(c.prefix).map((x) => x.w);
  // a whole key as the prefix (ORDERS_MONGODBCONFIG_CONNECTIONURI, a URL found by its value): its last word is the field
  if (c.keys.length === 1 && c.keys[0].key === c.prefix && ws.length > 1) ws = ws.slice(0, -1);
  // glued words keep what isn't the database word: REPORTINGDATASOURCES is REPORTING, REDISCONFIG is nothing
  ws = ws.flatMap((w) => {
    const g = glued(w);
    if (!g || !g.rest) return [w];
    return GENERIC.has(g.rest) || GLUE_TAIL.has(g.rest) ? [g.word] : [g.rest, g.word];
  });
  let a = 0;
  let b = ws.length;
  while (b > a && GENERIC.has(ws[b - 1])) b--;
  while (a < b && GENERIC.has(ws[a])) a++;
  const own = slug(ws.slice(a, b).join("_"));
  if (own) return own;
  const db = c.conn.database;
  if (db && !/^\d+$/.test(db)) return slug(db) || "connection";
  if (c.conn.file) {
    const base = c.conn.file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "");
    if (slug(base)) return slug(base);
  }
  const host = (c.conn.host ?? "").split(",")[0].replace(/:\d+$/, "");
  // the host only names a bare URL; REDIS_HOST=cache-prod.internal reads better as "redis"
  if (!c.prefix && host && !isIp(host) && !localish(host)) return slug(host.split(".")[0]) || "connection";
  return c.engine ?? "connection";
}

// ---------------------------------------------------------------------------------------------------------------

/** Reads the text. Never throws: text that holds no connection gives an empty candidates list. */
export function parseImport(text: string): ImportResult {
  const norm = (text ?? "").replace(/\r\n?/g, "\n");
  const lines = norm.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const result: ImportResult = { format: "env", label: ".env", lines, lineTo: lines.map(() => -1), lineSecret: lines.map(() => ""), candidates: [], unused: [] };
  try {
    read(norm, result);
  } catch {
    // a reader tripped on something odd: what it found so far stands
  }
  return result;
}

function read(norm: string, r: ImportResult) {
  const { lines } = r;
  const as = (format: ImportFormat, label: string) => {
    r.format = format;
    r.label = label;
  };
  const body = lines.map((l, i) => ({ l: l.trim(), i })).filter((x) => x.l && !x.l.startsWith("#") && !x.l.startsWith("//"));
  if (!body.length) return;

  // a bare URL (or one per line)
  const bareUrl = (l: string) => {
    const v = l.replace(/^["']|["']$/g, "");
    return urlish(v) && (!/\s/.test(v) || !/:\/\//.test(v)) && !!readUrl(v, null);
  };
  if (body.every((x) => bareUrl(x.l))) {
    as("url", "URL");
    for (const x of body) {
      const e = entry("", x.l.replace(/^["']|["']$/g, ""), x.l, true, [x.i]);
      r.lineSecret[x.i] = readUrl(e.value, null)?.parts.password ?? "";
      addGroup(r, [e], [{ gid: "", prefix: "", words: [], field: "url", word: "URL", docker: false, root: false, secret: false }], true);
    }
    for (const c of r.candidates) c.keys = [];
    return finish(r, []);
  }

  let entries: Entry[] = [];
  const t = norm.trim();
  let json: unknown;
  if (/^[[{]/.test(t)) {
    try {
      json = JSON.parse(t);
    } catch {
      json = undefined;
    }
  }
  const tabRows = body.filter((x) => /^[A-Za-z_][A-Za-z0-9_.-]*\t/.test(lines[x.i].trimStart())).length;
  const envRows = body.filter((x) => /^(export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=/.test(x.l)).length;
  const yamlRows = body.filter((x) => /^(-\s|-$|("[^"]*"|'[^']*'|[^\s:#=][^:#=]*?)\s*:(\s|$))/.test(x.l)).length;
  const nonEmpty = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
  const alternating = nonEmpty.length >= 2 && nonEmpty.length % 2 === 0 && nonEmpty.every((i, j) => j % 2 === 1 || (UPPER_KEY.test(lines[i].trim()) && lines[i].includes("_")));
  if (json !== undefined && typeof json === "object" && json !== null) {
    as("json", "JSON");
    entries = readJson(json, lines);
  } else if (tabRows && tabRows * 2 >= body.length) {
    as("rows", "key and value rows");
    entries = readRows(lines, false);
  } else if (alternating && !envRows) {
    as("rows", "key and value rows");
    entries = readRows(lines, true);
  } else if (yamlRows > envRows) {
    as("yaml", "YAML");
    entries = readYaml(lines);
  } else {
    entries = readEnv(lines);
    const laravel = entries.some((e) => e.key === "APP_KEY" || e.key === "DB_CONNECTION");
    as("env", laravel ? "Laravel .env" : ".env");
  }

  // secrets, line by line, so the view can show them as dots
  const infos = entries.map(keyInfo);
  entries.forEach((e, i) => {
    let secret = infos[i].secret ? e.value : "";
    if (!secret && urlish(e.value)) {
      const u = readUrl(e.value, null);
      secret = u?.parts.password ?? "";
    }
    if (!secret) return;
    const parts = secret.split("\n");
    const vl = e.lines.length > 1 && parts.length === 1 ? [e.lines[e.lines.length - 1]] : e.lines;
    vl.forEach((li, j) => {
      if (!r.lineSecret[li] && parts[j]) r.lineSecret[li] = parts[j];
    });
  });

  // groups, in the order they first show up
  const groups = new Map<string, number[]>();
  entries.forEach((_, i) => {
    const g = infos[i].gid;
    groups.set(g, [...(groups.get(g) ?? []), i]);
  });
  for (const idx of groups.values()) addGroup(r, idx.map((i) => entries[i]), idx.map((i) => infos[i]));
  finish(r, entries);
}

/** a group as a candidate, when it is one; the lines it used point at it */
function addGroup(r: ImportResult, entries: Entry[], infos: KeyInfo[], bare = false) {
  const b = buildGroup(entries, infos, bare);
  if (!b) return;
  // the same connection under two keys (MONGODB_URI and MONGODB_CONNECTION_URI): one candidate holding both keys
  const same = r.candidates.findIndex((c) => sameConn(c, b.cand));
  if (same >= 0) {
    const c = r.candidates[same];
    c.keys.push(...b.cand.keys);
    c.lines = [...new Set([...c.lines, ...b.cand.lines])].sort((x, y) => x - y);
    for (const li of b.cand.lines) if (r.lineTo[li] === -1) r.lineTo[li] = same;
    return;
  }
  const n = r.candidates.length;
  r.candidates.push(b.cand);
  for (const li of b.cand.lines) if (r.lineTo[li] === -1) r.lineTo[li] = n;
}

/** two candidates that would save as the same connection: engine, every field and the password */
function sameConn(a: ImportCandidate, b: ImportCandidate): boolean {
  if (!a.engine || a.engine !== b.engine || (a.password ?? "") !== (b.password ?? "")) return false;
  const ka = Object.keys(a.conn) as (keyof Conn)[];
  const kb = Object.keys(b.conn) as (keyof Conn)[];
  return ka.length === kb.length && ka.every((k) => a.conn[k] === b.conn[k]);
}

/** names (each its own), and the keys nothing used */
function finish(r: ImportResult, entries: Entry[]) {
  const taken = new Set<string>();
  const bases = r.candidates.map(nameOf);
  const count = (s: string) => bases.filter((x) => x === s).length;
  for (const [i, c] of r.candidates.entries()) {
    let base = bases[i];
    // CHAT_MONGO_ and CHAT_REDIS_ are both "chat": chat_mongo and chat_redis read better than chat and chat_2
    if (count(base) > 1 && c.engine && !base.split("_").includes(c.engine)) base = `${base}_${c.engine}`;
    let name = base;
    for (let k = 2; taken.has(name); k++) name = `${base}_${k}`;
    taken.add(name);
    c.name = name;
  }
  const usedKeys = new Set(r.candidates.flatMap((c) => c.keys.map((k) => k.key)));
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e.key || usedKeys.has(e.key) || seen.has(e.key)) continue;
    seen.add(e.key);
    r.unused.push(e.key);
  }
}

// ---------------------------------------------------------------------------------------------------------------

const hostKey = (h?: string) => {
  const s = (h ?? "").trim().toLowerCase();
  return !s || s === "127.0.0.1" || s === "::1" || s === "[::1]" ? "localhost" : s;
};

/** The connection already on Home that a candidate is: same engine, host, port, database and user (or same file) */
export function dupeOf(c: ImportCandidate, conns: Conn[]): Conn | undefined {
  const e = c.engine;
  if (!e) return undefined;
  if (isFile(e)) {
    const f = (c.conn.file ?? "").trim();
    return f ? conns.find((x) => x.engine === e && (x.file ?? "").trim() === f) : undefined;
  }
  const port = c.conn.port ?? PORTS[e];
  return conns.find(
    (x) =>
      x.engine === e &&
      hostKey(x.host) === hostKey(c.conn.host) &&
      (x.port ?? PORTS[e]) === port &&
      (x.database ?? "").trim() === (c.conn.database ?? "").trim() &&
      (x.user ?? "").trim() === (c.conn.user ?? "").trim(),
  );
}

/** A candidate as a new connection to save (id ""), with the colour and security level a new one gets.
 * Only for a candidate whose engine is known. */
export function toConn(c: ImportCandidate, color: number, level: SecurityLevel): Conn {
  const engine = c.engine;
  if (!engine) throw new Error("toConn: the candidate has no engine yet");
  const f = c.conn;
  const base: Conn = { id: "", name: c.name, engine, color, level };
  if (isFile(engine)) return { ...base, file: (f.file ?? "").trim(), ...(engine === "duckdb" && f.readOnly ? { readOnly: true } : {}) };
  const host = f.host?.trim() || "localhost";
  const port = f.port ?? PORTS[engine];
  // Elasticsearch, OpenSearch and Qdrant: TLS is written even when off (missing reads as off)
  if (REST.has(engine)) {
    const tls: TlsMode = f.tls ?? (engine === "qdrant" ? "off" : "on");
    return { ...base, host, port, user: f.user || undefined, tls, ...(f.pathPrefix ? { pathPrefix: f.pathPrefix } : {}) };
  }
  const mongo = engine === "mongo";
  const out: Conn = {
    ...base,
    host,
    port: (mongo && f.srv) || (engine === "mssql" && f.instance && !f.port) ? undefined : port,
    database: f.database || undefined,
    user: f.user || undefined,
    sslMode: mongo || !f.sslMode || f.sslMode === "prefer" ? undefined : f.sslMode,
  };
  const tls = f.tls;
  if (mongo) Object.assign(out, { srv: f.srv || undefined, authSource: f.authSource || undefined, tls: tls || undefined, replicaSet: f.replicaSet || undefined, readPref: f.readPref && f.readPref !== "primary" ? f.readPref : undefined });
  else if (engine === "redis") out.tls = tls && tls !== "off" ? tls : undefined;
  else if (engine === "mssql") Object.assign(out, { instance: f.instance || undefined, tls: tls ?? "on", readIntent: f.readIntent || undefined });
  else if (engine === "clickhouse") out.tls = tls ?? (port === 8443 ? "on" : "off");
  else if (engine === "cassandra") out.tls = tls && tls !== "off" ? tls : undefined;
  // drop the fields left undefined, so the saved object stays small
  const loose = out as unknown as Record<string, unknown>;
  for (const k of Object.keys(loose)) if (loose[k] === undefined) delete loose[k];
  return out;
}

/** What the New connection form opens with after an import: the one connection, and what the note under its head says */
export interface ImportSeed {
  cand: ImportCandidate;
  /** ImportResult.label: "from a Laravel .env" */
  label: string;
  /** ImportResult.unused, for the note's Not used row */
  unused: string[];
}
