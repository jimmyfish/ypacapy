// A connection's address: its default port, where its server is as one line, and its fields as a URL (or SQL
// Server's connection string) and back for the connection dialog's URL field and the clipboard import. Each engine
// reads its own strings (its module's read.parse); a URL on a scheme engines share is read here, and its engine is
// the one whose host or port says so (read.sniff), or the one picked.

import type { Conn, Engine, TlsMode, SslMode } from "../types";
import type { ConnDraft } from "./connDraft";
import { ENGINES, PORTS, SCHEME_ENGINE, caps } from "./caps";
import { addrOf, connSpec } from "./connSpec";
import { AUTHORITY, dec, genUrl, login, schemeAlt } from "./engine/kit";
import { ADO_SERVER, MSSQL_JDBC } from "./engine/mssql";

export { connUrl } from "./connSpec";
export { dec } from "./engine/kit";
export { READ_PREFS } from "./engine/mongo";
export { ADO_SERVER, MSSQL_JDBC } from "./engine/mssql";

/** The port a connection reaches: its own, else its engine's default */
export const portOf = (c: Conn) => c.port ?? PORTS[c.engine];

/** an engine's default port as a URL field holds it; with TLS, the port its TLS tab picks (ClickHouse's HTTPS) */
const defaultPort = (e: Engine, tls = false) => {
  const panel = connSpec(e).tlsPanel;
  return (tls && panel.kind === "tls" && panel.ports?.[1]) || String(PORTS[e] ?? "");
};

/** Where the server is, in one line: host:port, host\instance, or the host alone for an SRV name or a seed list */
export const serverOf = (c: Conn): string => connSpec(c.engine).noPort?.(c) ?? `${c.host || "localhost"}:${portOf(c)}`;

/**
 * A connection's address as its URL writes and reads it: the dialog's fields of the same names (ConnDraft), with TLS
 * as on or off and the path prefix under the URL's own names. urlParts (connDraft.ts) builds one from the fields.
 * Optional, as only some engines' URLs carry them: SQL Server's named instance and ApplicationIntent=ReadOnly,
 * DuckDB's ?access_mode=read_only, Oracle's SID (the database is one, not a service name) and a TNS descriptor pasted
 * whole, used as written.
 */
export type UrlParts = Pick<ConnDraft, "engine" | "host" | "port" | "user" | "database" | "file" | "sslMode" | "srv" | "authSource" | "replicaSet" | "readPref"> &
  Partial<Pick<ConnDraft, "instance" | "readIntent" | "readOnly" | "oracleSid" | "descriptor">> & {
    /** Redis: rediss://. Elasticsearch and OpenSearch: https:// */
    tls: boolean;
    /** Elasticsearch and OpenSearch: the path prefix */
    prefix?: string;
    /** SQL Server: Encrypt */
    tlsMode?: TlsMode;
  };

/** A URL read back into fields: the password apart (it goes to the keychain field), and note: what the reading changed,
 *  to tell the user (ClickHouse's native port read as its HTTP one) */
export type ParsedUrl = Partial<UrlParts> & { password?: string; note?: string };

const SSL_ALIASES: Record<string, SslMode> = {
  disable: "disable", disabled: "disable", prefer: "prefer", preferred: "prefer", require: "require", required: "require",
  "verify-ca": "verify-ca", verify_ca: "verify-ca", "verify-full": "verify-full", verify_identity: "verify-full",
};

/** the engine a URL's scheme is (as caps lists them) */
const schemeEngine = (s: string): Engine | undefined => SCHEME_ENGINE.get(s.toLowerCase());
/** the schemes of these engines */
const schemesOf = (es: readonly Engine[]) => es.flatMap((e) => caps(e).schemes);

/** user:password@host:port/database?query: ClickHouse's native URLs, SQL Server's and Cassandra's, as the import keeps
 *  their scheme as written */
export const GEN_URL = genUrl(schemesOf(["clickhouse", "mssql", "cassandra"]));
const HTTP_URL = new RegExp(String.raw`^(https?):\/\/${AUTHORITY}(?:\/([^?]*))?`, "i");
/** the SQL engines on a shared wire: PostgreSQL's (CockroachDB, Supabase) and MySQL's (MariaDB) */
const SQL_URL = new RegExp(String.raw`^(${schemeAlt(schemesOf(ENGINES.filter((e) => caps(e).wire)))}):\/\/${AUTHORITY}(?:\/([^?]*))?(?:\?(.*))?$`, "i");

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
  const own = engine && connSpec(engine).read?.portWritten;
  if (own) return own(url);
  // SQL Server, JDBC's way (sqlserver://host[\instance][:port];…): the port is the one after the host or instance
  const ss = MSSQL_JDBC.exec(url);
  if (ss) return !!ss[3];
  if (!hier && engine === "mssql") return ADO_PORT.test(url);
  const authority = (url.split("://")[1] ?? "").split(/[/?;]/)[0];
  return /:\d+(,|$)/.test(authority.slice(authority.lastIndexOf("@") + 1));
}

/**
 * The engine a URL on a shared scheme is, of the engines that share it: the one picked where it picks first (ClickHouse
 * for http), one whose host or port says so (CockroachDB's 26257, a Supabase host; first-pickers' tried first), the
 * one picked where it picks last (Supabase, MariaDB: a mysql:// URL doesn't switch it), else `own`, the scheme's.
 */
function claimed(sharing: readonly Engine[], host: string, port: string | undefined, current: Engine, own: Engine | undefined): Engine | undefined {
  const picks = (e: Engine) => connSpec(e).read?.picks;
  const first = sharing.filter((e) => picks(e) === "first");
  if (first.includes(current)) return current;
  const sniffed = [...first, ...sharing.filter((e) => !first.includes(e))].find((e) => connSpec(e).read?.sniff?.(host, port));
  return sniffed ?? (sharing.includes(current) && picks(current) === "last" ? current : own);
}

/** Reads a typed or pasted URL back into fields; a password in it is returned separately. Null when it is not one.
 *  It reads what other clients write too (normUrl: jdbc:, a +driver, postgis://, pgsql://, crdb://).
 *  `current` is the engine picked in the dialog: an http(s) URL reads as ClickHouse's when it's picked.
 *  note: what the reading changed, to tell the user (ClickHouse's native port read as its HTTP one). */
export function parseUrl(v: string, current: Engine): ParsedUrl | null {
  const t = normUrl(v).url;
  // each engine's own strings, in list order (Oracle's descriptor and Easy Connect, SQL Server's connection string)
  for (const e of ENGINES) {
    const own = connSpec(e).read?.parse?.(t, e === current);
    if (own) return own;
  }
  // http(s)://: Elasticsearch or OpenSearch (the engine picked stays), or the engine its host or port says (Qdrant on
  // 6333, ClickHouse's HTTP ports, their clouds); the path is the prefix. Without a port, the engine's own (the dialog
  // keeps Qdrant's when it's picked)
  const hs = t.match(HTTP_URL);
  if (hs) {
    const tls = /s$/i.test(hs[1]);
    const e = claimed(ENGINES.filter((x) => addrOf(x) === "rest" || connSpec(x).read?.http), hs[4], hs[5], current, undefined);
    // an engine of its own over http (ClickHouse): the database from ?database=
    if (e && addrOf(e) !== "rest") {
      const q = new URLSearchParams(t.split("?")[1] ?? "");
      return { engine: e, tls, ...login(hs, 2), host: hs[4], port: hs[5] || defaultPort(e, tls), database: q.get("database") ?? "" };
    }
    return { ...(e ? { engine: e } : {}), tls, ...login(hs, 2), host: hs[4], port: hs[5] || defaultPort(e ?? "elasticsearch"), prefix: hs[6] ?? "" };
  }
  // postgresql:// and mysql:// are their wire's: the engine its host or port says, or the one picked (sqlEngine's
  // rules, as claimed reads them); cockroachdb:// or mariadb:// is that engine's own
  const m = t.match(SQL_URL);
  if (!m) return null;
  const own = schemeEngine(m[1]) ?? "postgres";
  const wire = caps(own).wire;
  const base = ENGINES.find((e) => caps(e).wire === wire);
  const q = new URLSearchParams(m[7] ?? "");
  const ssl = SSL_ALIASES[(q.get("sslmode") ?? q.get("ssl-mode") ?? "").toLowerCase()];
  return {
    engine: own === base ? (claimed(ENGINES.filter((e) => caps(e).wire === wire), m[4], m[5], current, own) ?? own) : own,
    ...login(m, 2),
    host: m[4],
    port: m[5] ?? "",
    database: dec(m[6]),
    ...(ssl ? { sslMode: ssl } : {}),
  };
}
