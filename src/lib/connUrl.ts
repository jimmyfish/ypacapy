// A connection's address: its default port, where its server is as one line, and its fields as a URL (or SQL
// Server's connection string) and back for the connection dialog's URL field.

import type { Conn, Engine, TlsMode, ReadPref, SslMode } from "../types";
import { family } from "./engines";
import { PORTS } from "./caps";
import { myWire } from "./sql";


/** The port a connection reaches: its own, else its engine's default */
export const portOf = (c: Conn) => c.port ?? PORTS[c.engine];

/** an engine's default port as a URL field holds it */
const defaultPort = (e: Engine) => String(PORTS[e] ?? "");

/** SQL Server: `host\instance` when a named instance stands where the port would (SQL Server Browser gives it) */
export function namedInstance(c: Conn): string | null {
  return c.engine === "mssql" && c.instance?.trim() && !c.port ? `${c.host || "localhost"}\\${c.instance.trim()}` : null;
}

/** Where the server is, in one line: host:port, host\instance, or the host alone for an SRV name or a seed list */
export function serverOf(c: Conn): string {
  const host = c.host || "localhost";
  if (c.engine === "mongo" && (c.srv || host.includes(","))) return host;
  return namedInstance(c) ?? `${host}:${portOf(c)}`;
}

export const READ_PREFS: [ReadPref, string][] = [
  ["primary", "Primary"],
  ["primaryPreferred", "Primary, or a secondary if it is down"],
  ["secondary", "Secondary"],
  ["secondaryPreferred", "Secondary, or the primary if none is up"],
  ["nearest", "Nearest"],
];

/** a URL part decoded; text that isn't valid percent-encoding stays as typed */
export function dec(x?: string): string {
  try {
    return decodeURIComponent(x ?? "");
  } catch {
    return x ?? "";
  }
}

/** a URL's user:password@ (both optional), as regex source: two groups */
const LOGIN = String.raw`(?:([^@/:]*)(?::([^@]*))?@)?`;
/** a URL's user:password@host:port, as regex source: four groups (user, password, host, port) */
const AUTHORITY = String.raw`${LOGIN}([^:/?]*)(?::(\d*))?`;
/** the user and the password from LOGIN's groups, the user's at i; no password when the URL has none */
const login = (x: RegExpMatchArray, i: number) => ({ user: dec(x[i]), password: x[i + 1] === undefined ? undefined : dec(x[i + 1]) });
/** user@host:port as a URL writes it: the user encoded, each part only when there is one */
const authority = (p: { user: string; host: string; port: string }) => `${p.user ? encodeURIComponent(p.user) + "@" : ""}${p.host}${p.port ? ":" + p.port : ""}`;

/** key=value;… with a Server, Data Source, Address or Addr key: SQL Server's connection string */
export const ADO_SERVER = /(^|;)\s*(server|data source|address|addr)\s*=/i;

/** SQL Server: an ADO.NET connection string; a named instance goes after a backslash, a port after a comma */
function adoString(p: UrlParts): string {
  const inst = p.instance?.trim();
  const server = `Server=tcp:${p.host}${inst ? "\\" + inst : ""}${p.port ? "," + p.port : ""}`;
  return [server, p.database && `Database=${p.database}`, p.user && `User Id=${p.user}`, `Encrypt=${p.tlsMode === "off" ? "False" : "True"}`, p.tlsMode === "insecure" && "TrustServerCertificate=True", p.readIntent && "ApplicationIntent=ReadOnly"]
    .filter(Boolean)
    .join(";");
}

/** SQL Server's connection string read back: Server (or Data Source) as host\instance,port, and the keys ypacapy has fields for */
function parseAdo(t: string): Partial<UrlParts> & { password?: string } {
  const kv: Record<string, string> = {};
  for (const part of t.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) kv[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim().replace(/^\{(.*)\}$/, "$1");
  }
  const sv = (kv.server || kv["data source"] || kv.address || kv.addr || "").replace(/^tcp:/i, "").match(/^([^\\,]*)(?:\\([^,]*))?(?:,(\d+))?$/) ?? [];
  const enc = (kv.encrypt || "true").toLowerCase();
  const trust = ["true", "yes"].includes((kv.trustservercertificate || "").toLowerCase());
  return {
    engine: "mssql",
    host: sv[1] || "",
    instance: sv[2] || "",
    port: sv[3] || (sv[2] ? "" : defaultPort("mssql")),
    database: kv.database || kv["initial catalog"] || "",
    user: kv["user id"] || kv.uid || kv.user || "",
    password: kv.password ?? kv.pwd,
    tlsMode: ["false", "no", "optional"].includes(enc) ? "off" : trust ? "insecure" : "on",
    readIntent: (kv.applicationintent || "").toLowerCase() === "readonly",
  };
}

export interface UrlParts {
  engine: Engine;
  host: string;
  port: string;
  user: string;
  database: string;
  file: string;
  sslMode: SslMode;
  /** MongoDB */
  srv: boolean;
  authSource: string;
  replicaSet: string;
  readPref: ReadPref;
  /** Redis: rediss://. Elasticsearch and OpenSearch: https:// */
  tls: boolean;
  /** Elasticsearch and OpenSearch: the path prefix */
  prefix?: string;
  /** SQL Server: the named instance, Encrypt and ApplicationIntent=ReadOnly */
  instance?: string;
  tlsMode?: TlsMode;
  readIntent?: boolean;
  /** DuckDB: ?access_mode=read_only */
  readOnly?: boolean;
}

// MySQL spells the modes its own way in a URL (ssl-mode=VERIFY_IDENTITY)
const MY_SSL: Record<SslMode, string> = { disable: "DISABLED", prefer: "PREFERRED", require: "REQUIRED", "verify-ca": "VERIFY_CA", "verify-full": "VERIFY_IDENTITY" };
const SSL_ALIASES: Record<string, SslMode> = {
  disable: "disable", disabled: "disable", prefer: "prefer", preferred: "prefer", require: "require", required: "require",
  "verify-ca": "verify-ca", verify_ca: "verify-ca", "verify-full": "verify-full", verify_identity: "verify-full",
};

/** The connection as a URL: postgresql://user@host:port/db (CockroachDB's too), mysql://… or mariadb://…, sqlite:path,
 *  duckdb:path (?access_mode=read_only when it opens read only, as DuckDB's own clients write it). Never carries the password. */
export function connUrl(p: UrlParts): string {
  if (p.engine === "sqlite") return `sqlite:${p.file}`;
  if (p.engine === "duckdb") return `duckdb:${p.file}${p.readOnly ? "?access_mode=read_only" : ""}`;
  if (p.engine === "mssql") return adoString(p);
  const enc = encodeURIComponent;
  // Elasticsearch, OpenSearch and Qdrant: http:// or https:// (TLS on), the path prefix after the port
  if (family(p.engine).rest) {
    const prefix = (p.prefix ?? "").trim().replace(/^\/+|\/+$/g, "");
    return `http${p.tls ? "s" : ""}://${authority(p)}${prefix ? "/" + prefix : ""}`;
  }
  // ClickHouse: http:// or https:// (TLS on) to the HTTP port; the database rides as ?database=, as its HTTP interface takes it
  if (p.engine === "clickhouse") return `http${p.tls ? "s" : ""}://${authority(p)}/${p.database ? "?database=" + enc(p.database) : ""}`;
  // Redis: redis:// or rediss:// (TLS on); the database is the number after the slash
  if (p.engine === "redis") return `redis${p.tls ? "s" : ""}://${authority(p)}${p.database ? "/" + p.database : ""}`;
  // MongoDB: mongodb:// or mongodb+srv:// (no port); a seed list stays as typed; the rest rides in the query string
  if (p.engine === "mongo") {
    const qs = [["authSource", p.authSource], ["replicaSet", p.replicaSet], ["readPreference", p.readPref === "primary" ? "" : p.readPref]].filter(([, v]) => v).map(([k, v]) => `${k}=${enc(v)}`).join("&");
    const port = p.srv || p.host.includes(",") ? "" : p.port;
    return `mongodb${p.srv ? "+srv" : ""}://${authority({ ...p, port })}/${p.database ? enc(p.database) : ""}${qs ? "?" + qs : ""}`;
  }
  const q = p.sslMode === "prefer" ? "" : myWire(p.engine) ? `?ssl-mode=${MY_SSL[p.sslMode]}` : `?sslmode=${p.sslMode}`;
  return `${myWire(p.engine) ? p.engine : "postgresql"}://${authority(p)}${p.database ? "/" + enc(p.database) : ""}${q}`;
}

/** The SQL engine a URL is for. CockroachDB's URLs are postgresql:// ones: cockroachdb://, its port (26257) or a
 * CockroachDB Cloud host tells it apart. mariadb:// is MariaDB; mysql:// is MySQL, unless MariaDB is picked: MariaDB
 * takes mysql:// URLs too, so one doesn't switch it. */
function sqlEngine(scheme: string, host: string, port: string | undefined, current: Engine): Engine {
  if (/^mariadb$/i.test(scheme)) return "mariadb";
  if (/^mysql$/i.test(scheme)) return current === "mariadb" ? "mariadb" : "mysql";
  return /^cockroachdb$/i.test(scheme) || port === "26257" || /\.cockroachlabs\.cloud$/i.test(host) ? "cockroach" : "postgres";
}

/** SQL Server, JDBC's way: sqlserver://host[\instance][:port];databaseName=x;user=…;password=… */
export const MSSQL_JDBC = /^(?:sqlserver|mssql):\/\/([^;/:\\@]*)(?:\\([^;:/]*))?(?::(\d+))?\/?(?:;(.*))?$/i;
/** user:password@host:port/database?query: ClickHouse's native URLs, SQL Server's and Cassandra's */
export const GEN_URL = new RegExp(String.raw`^(clickhouses?|ch|sqlserver|mssql|cassandra|scylla):\/\/${AUTHORITY}(?:\/([^?]*))?(?:\?(.*))?$`, "i");
/** mongodb:// and mongodb+srv://: the host part holds a seed list, ports and all */
const MONGO_URL = new RegExp(String.raw`^mongodb(\+srv)?:\/\/${LOGIN}([^/?]*)(?:\/([^?]*))?(?:\?(.*))?$`, "i");
const HTTP_URL = new RegExp(String.raw`^(https?):\/\/${AUTHORITY}(?:\/([^?]*))?`, "i");
const REDIS_URL = new RegExp(String.raw`^(rediss?|valkeys?):\/\/${AUTHORITY}(?:\/(\d*))?`, "i");
const SQL_URL = new RegExp(String.raw`^(postgres(?:ql)?|mysql|mariadb|cockroachdb):\/\/${AUTHORITY}(?:\/([^?]*))?(?:\?(.*))?$`, "i");

/** SQL Server's connection string with a port after the server (Server=host,1433) */
const ADO_PORT = new RegExp(ADO_SERVER.source + String.raw`[^;]*,\s*\d+`, ADO_SERVER.flags);

/** a URL's scheme and what may sit after it before :// (postgresql+asyncpg, mongodb+srv) */
const SCHEME = /^([a-z][a-z0-9.-]*)(\+[a-z0-9.-]+)?:\/\//i;
/** schemes other clients write for an engine ypacapy reads under another */
const SCHEME_ALIAS: Record<string, string> = { postgis: "postgresql", pgsql: "postgresql", crdb: "cockroachdb" };

/** A URL as other clients write it, put the way parseUrl reads it: jdbc: goes; postgresql+asyncpg://, mysql+pymysql://:
 *  the driver part goes (mongodb+srv:// stays); postgis:// and pgsql:// are postgresql://, crdb:// is cockroachdb://.
 *  scheme: as the value wrote it, without jdbc: or the driver ("" for SQL Server's string); hier: it has :// */
export function normUrl(raw: string): { url: string; jdbc: boolean; scheme: string; hier: boolean } {
  let v = raw.trim();
  const jdbc = /^jdbc:/i.test(v);
  if (jdbc) v = v.slice(5);
  const sm = SCHEME.exec(v);
  let scheme = sm ? sm[1].toLowerCase() : /^(sqlite|duckdb):/i.test(v) ? v.split(":")[0].toLowerCase() : "";
  if (sm) {
    // postgresql+asyncpg://, mysql+pymysql://: the driver part goes; mongodb+srv:// stays
    const srv = scheme === "mongodb" && /^\+srv$/i.test(sm[2] ?? "");
    if (srv) scheme = "mongodb+srv";
    const base = SCHEME_ALIAS[scheme] ?? scheme;
    v = base + v.slice(sm[0].length - 3);
  }
  return { url: v, jdbc, scheme, hier: !!sm };
}

/** Whether a URL (as normUrl gives it) wrote its port, which parseUrl fills in when it didn't: after the host (or in a
 *  seed list), after a SQL Server JDBC URL's host or instance, after a connection string's server */
export function portWritten(url: string, hier: boolean, engine: Engine | undefined): boolean {
  // SQL Server, JDBC's way (sqlserver://host[\instance][:port];…): the port is the one after the host or instance
  const ss = MSSQL_JDBC.exec(url);
  if (ss) return !!ss[3];
  if (!hier && engine === "mssql") return ADO_PORT.test(url);
  const authority = (url.split("://")[1] ?? "").split(/[/?;]/)[0];
  return /:\d+(,|$)/.test(authority.slice(authority.lastIndexOf("@") + 1));
}

/** Reads a typed or pasted URL back into fields; a password in it is returned separately. Null when it is not one.
 *  It reads what other clients write too (normUrl: jdbc:, a +driver, postgis://, pgsql://, crdb://).
 *  `current` is the engine picked in the dialog: an http(s) URL reads as ClickHouse's when it's picked.
 *  note: what the reading changed, to tell the user (ClickHouse's native port read as its HTTP one). */
export function parseUrl(v: string, current: Engine): (Partial<UrlParts> & { password?: string; note?: string }) | null {
  const t = normUrl(v).url;
  // SQL Server, JDBC's way: read as the connection string it says
  const ss = MSSQL_JDBC.exec(t);
  if (ss) {
    const props = (ss[4] ?? "").split(";").filter((p) => p.includes("=")).map((kv) => {
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim().toLowerCase();
      const val = kv.slice(i + 1);
      return k === "databasename" || k === "database" ? `Database=${val}` : k === "user" || k === "username" ? `User Id=${val}` : `${kv.slice(0, i)}=${val}`;
    });
    return parseAdo([`Server=${ss[1]}${ss[2] ? "\\" + ss[2] : ""}${ss[3] ? "," + ss[3] : ""}`, ...props].join(";"));
  }
  const gen = GEN_URL.exec(t);
  if (gen) {
    const s = gen[1].toLowerCase();
    const q = new URLSearchParams(gen[7] ?? "");
    const base = { ...login(gen, 2), host: gen[4] };
    if (s === "cassandra" || s === "scylla") return { engine: "cassandra", ...base, port: gen[5] || defaultPort("cassandra"), database: dec(gen[6]) };
    if (s === "sqlserver" || s === "mssql") return { engine: "mssql", ...base, port: gen[5] || defaultPort("mssql"), database: dec(gen[6]) };
    // ClickHouse: ypacapy talks HTTP, so the native ports (9000, 9440 with TLS) read as the HTTP ones
    let tls = s === "clickhouses" || /^(1|true)$/i.test(q.get("secure") ?? "");
    let port = gen[5] || "";
    let note: string | undefined;
    if (port === "9000" || port === "9440") {
      note = `${port} is ClickHouse's native port; ypacapy uses HTTP on ${port === "9440" ? 8443 : 8123}`;
      tls = tls || port === "9440";
      port = port === "9440" ? "8443" : "8123";
    }
    return { engine: "clickhouse", ...base, tls, port: port || (tls ? "8443" : defaultPort("clickhouse")), database: q.get("database") ?? dec((gen[6] ?? "").replace(/\/+$/, "")), ...(note ? { note } : {}) };
  }
  if (/^sqlite:/i.test(t)) return { engine: "sqlite", file: t.replace(/^sqlite:(\/\/)?/i, "") };
  if (/^duckdb:/i.test(t)) {
    const [file, qs] = t.replace(/^duckdb:(\/\/)?/i, "").split("?");
    return { engine: "duckdb", file, readOnly: (new URLSearchParams(qs ?? "").get("access_mode") ?? "").toLowerCase() === "read_only" };
  }
  // key=value;key=value with a Server or Data Source key: SQL Server's connection string
  if (ADO_SERVER.test(t)) return parseAdo(t);
  const mg = t.match(MONGO_URL);
  if (mg) {
    const hosts = mg[4] ?? "";
    // one host with its port splits into Host and Port; a seed list stays whole in Host
    const one = !hosts.includes(",") ? /^(.*?)(?::(\d+))?$/.exec(hosts) : null;
    const q = new URLSearchParams(mg[6] ?? "");
    const rp = q.get("readPreference");
    return {
      engine: "mongo",
      srv: !!mg[1],
      ...login(mg, 2),
      host: one ? one[1] : hosts,
      port: one?.[2] ?? (mg[1] ? "" : defaultPort("mongo")),
      database: dec(mg[5]),
      authSource: q.get("authSource") ?? "",
      replicaSet: q.get("replicaSet") ?? "",
      readPref: READ_PREFS.some(([v]) => v === rp) ? (rp as ReadPref) : "primary",
    };
  }
  // http(s)://: Elasticsearch or OpenSearch (the engine picked stays), or Qdrant on 6333 or Qdrant Cloud; the path is
  // the prefix. Without a port, Qdrant's own (the dialog keeps it when Qdrant is picked)
  const hs = t.match(HTTP_URL);
  if (hs) {
    // ClickHouse: picked, its HTTP ports (8123, 8443) or a ClickHouse Cloud host; the database from ?database=
    if (current === "clickhouse" || hs[5] === "8123" || hs[5] === "8443" || /\.clickhouse\.cloud$/i.test(hs[4])) {
      const tls = /s$/i.test(hs[1]);
      const q = new URLSearchParams(t.split("?")[1] ?? "");
      return { engine: "clickhouse", tls, ...login(hs, 2), host: hs[4], port: hs[5] || (tls ? "8443" : defaultPort("clickhouse")), database: q.get("database") ?? "" };
    }
    const qd = hs[5] === "6333" || /\.cloud\.qdrant\.io$/i.test(hs[4]);
    return { ...(qd ? { engine: "qdrant" as const } : {}), tls: /s$/i.test(hs[1]), ...login(hs, 2), host: hs[4], port: hs[5] || defaultPort(qd ? "qdrant" : "elasticsearch"), prefix: hs[6] ?? "" };
  }
  const rd = t.match(REDIS_URL);
  if (rd) {
    return { engine: "redis", tls: /s$/i.test(rd[1]), ...login(rd, 2), host: rd[4], port: rd[5] || defaultPort("redis"), database: rd[6] ?? "" };
  }
  const m = t.match(SQL_URL);
  if (!m) return null;
  const q = new URLSearchParams(m[7] ?? "");
  const ssl = SSL_ALIASES[(q.get("sslmode") ?? q.get("ssl-mode") ?? "").toLowerCase()];
  return {
    engine: sqlEngine(m[1], m[4], m[5], current),
    ...login(m, 2),
    host: m[4],
    port: m[5] ?? "",
    database: dec(m[6]),
    ...(ssl ? { sslMode: ssl } : {}),
  };
}

