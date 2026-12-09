// A connection's address: its default port, where its server is as one line, and its fields as a URL (or SQL
// Server's connection string) and back for the connection dialog's URL field.

import type { Conn, Engine, TlsMode, ReadPref, SslMode } from "../types";
import { ENGINES, PORTS, SCHEME_ENGINE, caps } from "./caps";
import { connSpec } from "./connSpec";
import { isSupabaseHost } from "./supabase";

export { connUrl } from "./connSpec";

/** The port a connection reaches: its own, else its engine's default */
export const portOf = (c: Conn) => c.port ?? PORTS[c.engine];

/** an engine's default port as a URL field holds it */
const defaultPort = (e: Engine) => String(PORTS[e] ?? "");

/** Where the server is, in one line: host:port, host\instance, or the host alone for an SRV name or a seed list */
export const serverOf = (c: Conn): string => connSpec(c.engine).noPort?.(c) ?? `${c.host || "localhost"}:${portOf(c)}`;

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
const LOGIN = "(?:([^@/:]*)(?::([^@]*))?@)?";
/** a URL's user:password@host:port, as regex source: four groups (user, password, host, port) */
const AUTHORITY = String.raw`${LOGIN}([^:/?]*)(?::(\d*))?`;
/** the user and the password from LOGIN's groups, the user's at i; no password when the URL has none */
const login = (x: RegExpMatchArray, i: number) => ({ user: dec(x[i]), password: x[i + 1] === undefined ? undefined : dec(x[i + 1]) });

/** key=value;… with a Server, Data Source, Address or Addr key: SQL Server's connection string */
export const ADO_SERVER = /(^|;)\s*(server|data source|address|addr)\s*=/i;

/** SQL Server's connection string read back: Server (or Data Source) as host\instance,port, and the keys ypacapy has fields for */
function parseAdo(t: string): ParsedUrl {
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
  /** Oracle: the database is a SID, not a service name; a TNS descriptor pasted whole, used as written */
  oracleSid?: boolean;
  descriptor?: string;
}

/** A URL read back into fields: the password apart (it goes to the keychain field), and note: what the reading changed,
 *  to tell the user (ClickHouse's native port read as its HTTP one) */
export type ParsedUrl = Partial<UrlParts> & { password?: string; note?: string };

const SSL_ALIASES: Record<string, SslMode> = {
  disable: "disable", disabled: "disable", prefer: "prefer", preferred: "prefer", require: "require", required: "require",
  "verify-ca": "verify-ca", verify_ca: "verify-ca", "verify-full": "verify-full", verify_identity: "verify-full",
};

/** The SQL engine a URL is for. Supabase's are postgresql:// ones on a Supabase host (a pooler or db.<ref>.supabase.co),
 * or any postgresql:// one while Supabase is picked, as MariaDB keeps mysql:// ones.
 * CockroachDB's URLs are postgresql:// ones: cockroachdb://, its port (26257) or a
 * CockroachDB Cloud host tells it apart. mariadb:// is MariaDB; mysql:// is MySQL, unless MariaDB is picked: MariaDB
 * takes mysql:// URLs too, so one doesn't switch it. */
function sqlEngine(scheme: string, host: string, port: string | undefined, current: Engine): Engine {
  const e = schemeEngine(scheme);
  if (e === "mysql") return current === "mariadb" ? "mariadb" : "mysql";
  if (e === "postgres")
    return port === "26257" || /\.cockroachlabs\.cloud$/i.test(host) ? "cockroach" : isSupabaseHost(host) || current === "supabase" ? "supabase" : "postgres";
  return e ?? "postgres";
}

/** the engine a URL's scheme is (as caps lists them) */
const schemeEngine = (s: string): Engine | undefined => SCHEME_ENGINE.get(s.toLowerCase());
/** the schemes of these engines, as a regex alternation */
const schemesOf = (es: readonly Engine[]) => es.flatMap((e) => caps(e).schemes).map((x) => x.replace(/[+.]/g, "\\$&")).join("|");

/** SQL Server, JDBC's way: sqlserver://host[\instance][:port];databaseName=x;user=…;password=… */
export const MSSQL_JDBC = new RegExp(String.raw`^(?:${schemesOf(["mssql"])}):\/\/([^;/:\\@]*)(?:\\([^;:/]*))?(?::(\d+))?\/?(?:;(.*))?$`, "i");
/** user:password@host:port/database?query: ClickHouse's native URLs, SQL Server's and Cassandra's */
export const GEN_URL = new RegExp(String.raw`^(${schemesOf(["clickhouse", "mssql", "cassandra"])}):\/\/${AUTHORITY}(?:\/([^?]*))?(?:\?(.*))?$`, "i");
/** mongodb:// and mongodb+srv://: the host part holds a seed list, ports and all */
const MONGO_URL = new RegExp(String.raw`^(${schemesOf(["mongo"])}):\/\/${LOGIN}([^/?]*)(?:\/([^?]*))?(?:\?(.*))?$`, "i");
const HTTP_URL = new RegExp(String.raw`^(https?):\/\/${AUTHORITY}(?:\/([^?]*))?`, "i");
/** redis://, rediss://, and Valkey's own */
const REDIS_URL = new RegExp(String.raw`^(${schemesOf(["redis"])}):\/\/${AUTHORITY}(?:\/(\d*))?`, "i");
/** the SQL engines on a shared wire: PostgreSQL's (CockroachDB) and MySQL's (MariaDB) */
const SQL_URL = new RegExp(String.raw`^(${schemesOf(ENGINES.filter((e) => caps(e).wire))}):\/\/${AUTHORITY}(?:\/([^?]*))?(?:\?(.*))?$`, "i");

/** SQL Server's connection string with a port after the server (Server=host,1433) */
const ADO_PORT = new RegExp(ADO_SERVER.source + String.raw`[^;]*,\s*\d+`, ADO_SERVER.flags);

/** a URL's scheme and what may sit after it before :// (postgresql+asyncpg, mongodb+srv) */
const SCHEME = /^([a-z][a-z0-9.-]*)(\+[a-z0-9.-]+)?:\/\//i;
/** schemes other clients write for an engine, as the one ypacapy reads it under (caps' schemeAliases) */
const SCHEME_ALIAS = new Map(ENGINES.flatMap((e) => caps(e).schemeAliases.map((a) => [a, caps(e).schemes[0]] as const)));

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
    const base = SCHEME_ALIAS.get(scheme) ?? scheme;
    v = base + v.slice(sm[0].length - 3);
  }
  return { url: v, jdbc, scheme, hier: !!sm };
}

/** Whether a URL (as normUrl gives it) wrote its port, which parseUrl fills in when it didn't: after the host (or in a
 *  seed list), after a SQL Server JDBC URL's host or instance, after a connection string's server */
export function portWritten(url: string, hier: boolean, engine: Engine | undefined): boolean {
  // an engine that reads its own strings (Oracle: Easy Connect, a descriptor's (PORT=…) or JDBC's host:port:SID)
  const own = engine && connSpec(engine).url?.portWritten;
  if (own) return own(url);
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
export function parseUrl(v: string, current: Engine): ParsedUrl | null {
  const t = normUrl(v).url;
  // an engine's own strings first, the ones the readers below don't know (Oracle's descriptor and Easy Connect)
  for (const e of ENGINES) {
    const own = connSpec(e).url?.parse?.(t, e === current);
    if (own) return own;
  }
  // SQL Server, JDBC's way: read as the connection string it says
  const ss = MSSQL_JDBC.exec(t);
  if (ss) {
    const props = (ss[4] ?? "").split(";").filter((p) => p.includes("=")).map((kv) => {
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim().toLowerCase();
      const val = kv.slice(i + 1);
      return k === "databasename" || k === "database" ? `Database=${val}` : k === "user" || k === "username" ? `User Id=${val}` : `${kv.slice(0, i)}=${val}`;
    });
    return parseAdo([`Server=${ss[1]}${ss[2] ? `\\${ss[2]}` : ""}${ss[3] ? `,${ss[3]}` : ""}`, ...props].join(";"));
  }
  const gen = GEN_URL.exec(t);
  if (gen) {
    const s = gen[1].toLowerCase();
    const e = schemeEngine(s);
    const q = new URLSearchParams(gen[7] ?? "");
    const base = { ...login(gen, 2), host: gen[4] };
    if (e === "cassandra" || e === "mssql") return { engine: e, ...base, port: gen[5] || defaultPort(e), database: dec(gen[6]) };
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
    const srv = /\+srv$/i.test(mg[1]);
    return {
      engine: "mongo",
      srv,
      ...login(mg, 2),
      host: one ? one[1] : hosts,
      port: one?.[2] ?? (srv ? "" : defaultPort("mongo")),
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

