// What engine modules share: the facts a SQL engine has unless it says otherwise, and the connection pieces a kind of
// engine is built from (a SQL engine over the network, a file on this Mac, a REST engine), and the bits of a URL every
// reader takes apart. Imports only leaves (lib/dialect.ts), so the engine modules and the registry stay leaves too:
// lib/caps.ts, lib/sql.ts and lib/engines.ts read the registry without a cycle.

import type { Conn, SslMode, TlsMode } from "../../types";
import type { UrlParts } from "../connUrl";
import { PLAIN_SQL } from "../dialect";
import type { ConnSpec, RestForm, TlsInputs } from "./types";

// ---------- facts ----------

/** what a SQL engine is unless it says otherwise */
export const SQL = { family: "sql", row: "row", limitCountsReads: false, regionIsSchema: false, consistentReads: false, notesTimed: false, lang: "SQL", readOnly: null, diagram: true, dbIsSchema: false, tree: "schema", db: "Database", system: [], matviewsIn: "tables", schemaPick: false, functions: "Functions", leaf: "table", treeWords: { objects: "tables, views and functions", names: "table, view and function names" }, paging: "offset", tlsTab: "SSL", help: {}, matview: "view", cancelled: null, closed: null, stop: null, timedOut: null, queries: undefined, write: undefined, wire: null, defaultSchema: "public", schemes: [], schemeAliases: [], sql: PLAIN_SQL } as const;
/** engines with a sidebar of their own: none of the SQL questions are asked of them, but each answers */
export const OWN = { ...SQL, sql: undefined, diagram: false, dialect: "sql", columnTypes: [], tlsTab: "TLS" } as const;

export const MY_TYPES = ["tinyint", "int", "bigint", "decimal(12,2)", "double", "varchar(255)", "char(3)", "text", "boolean", "date", "datetime", "timestamp", "json", "blob"];
export const PG_TYPES = ["int2", "int4", "int8", "numeric(12,2)", "real", "float8", "text", "varchar(255)", "char(3)", "bool", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "json", "jsonb", "bytea"];
export const ROLLS_BACK = "Stopping rolls back the statement it's on. Statements before it stay done.";

// ---------- connections ----------

export const optStr = (s: string) => s.trim() || undefined;

export const optNum = (s: string) => (s.trim() && Number(s) > 0 ? Number(s) : undefined);

/** a URL's user@host:port as it writes it: the user encoded, each part only when there is one */
export const authority = (p: { user: string; host: string; port: string }) => `${p.user ? `${encodeURIComponent(p.user)}@` : ""}${p.host}${p.port ? `:${p.port}` : ""}`;

// MySQL spells the modes its own way in a URL (ssl-mode=VERIFY_IDENTITY)
const MY_SSL: Record<SslMode, string> = { disable: "DISABLED", prefer: "PREFERRED", require: "REQUIRED", "verify-ca": "VERIFY_CA", "verify-full": "VERIFY_IDENTITY" };

/** postgresql://user@host:port/db (CockroachDB's and Supabase's too) on PostgreSQL's wire; mysql://… or mariadb://… on
 *  MySQL's, its scheme the engine's */
const sqlUrl =
  (wire: "pg" | "my") =>
  (p: UrlParts): string => {
    const q = p.sslMode === "prefer" ? "" : wire === "my" ? `?ssl-mode=${MY_SSL[p.sslMode]}` : `?sslmode=${p.sslMode}`;
    return `${wire === "my" ? p.engine : "postgresql"}://${authority(p)}${p.database ? `/${encodeURIComponent(p.database)}` : ""}${q}`;
  };

/** TLS on with an SRV record or a certificate */
export const certTls = (f: TlsInputs): TlsMode => (f.srv || f.sslCa || f.tlsCert ? "on" : "off");

/** the port and the database after it: ":5432 / shop" */
export const portDb = (c: Conn, port: string) => `${port}${c.database ? ` / ${c.database}` : ""}`;

export const TLS_OFF = (t: TlsMode) => t === "off";

/** a SQL engine over the network, with an SSL mode, on PostgreSQL's wire or MySQL's */
export const sqlNet = (wire: "pg" | "my") =>
  ({ addr: "net", tlsDefault: certTls, appName: false, url: { word: "URL", build: sqlUrl(wire) }, tail: portDb, tlsPanel: { kind: "sslMode" } }) as const satisfies Partial<ConnSpec>;

/** a REST engine (Elasticsearch, OpenSearch, Qdrant): http(s)://host:port/prefix, its TLS for a new connection from
 *  its form (a saved one without it is off), the path prefix in Advanced */
export const restConn = (form: RestForm): ConnSpec => ({
  addr: "rest",
  form,
  draft: (seed) => ({ pathPrefix: seed.pathPrefix ?? "" }),
  tlsDefault: (_, saved) => (saved ? "off" : form.newTls),
  appName: false,
  url: {
    word: "URL",
    build: (p) => {
      const prefix = (p.prefix ?? "").trim().replace(/^\/+|\/+$/g, "");
      return `http${p.tls ? "s" : ""}://${authority(p)}${prefix ? `/${prefix}` : ""}`;
    },
  },
  tail: (c, port) => `${port}${c.pathPrefix?.trim() ? `/${c.pathPrefix.trim().replace(/^\/+|\/+$/g, "")}` : ""}`,
  blocks: { advanced: "pathPrefix" },
  tlsPanel: { kind: "rest" },
});

/** a file on this Mac (SQLite, DuckDB): no network, so no TLS; never asked about a port */
export const FILE = { addr: "file", tlsDefault: certTls, appName: false, tail: portDb, test: { testing: (c: Conn) => `Opening ${c.file ?? ""}` }, tlsPanel: { kind: "file" } } as const satisfies Partial<ConnSpec>;

// ---------- reading a URL ----------

/** a URL part decoded; text that isn't valid percent-encoding stays as typed */
export function dec(x?: string): string {
  try {
    return decodeURIComponent(x ?? "");
  } catch {
    return x ?? "";
  }
}

/** a URL's user:password@ (both optional), as regex source: two groups */
export const LOGIN = "(?:([^@/:]*)(?::([^@]*))?@)?";
/** a URL's user:password@host:port, as regex source: four groups (user, password, host, port) */
export const AUTHORITY = String.raw`${LOGIN}([^:/?]*)(?::(\d*))?`;
/** the user and the password from LOGIN's groups, the user's at i; no password when the URL has none */
export const login = (x: RegExpMatchArray, i: number) => ({ user: dec(x[i]), password: x[i + 1] === undefined ? undefined : dec(x[i + 1]) });

/** schemes as a regex alternation */
export const schemeAlt = (schemes: readonly string[]) => schemes.map((x) => x.replace(/[+.]/g, "\\$&")).join("|");

/** user:password@host:port/database?query on these schemes: ClickHouse's native URLs, SQL Server's and Cassandra's.
 *  Groups: the scheme, the four of AUTHORITY, the database, the query */
export const genUrl = (schemes: readonly string[]) => new RegExp(String.raw`^(${schemeAlt(schemes)}):\/\/${AUTHORITY}(?:\/([^?]*))?(?:\?(.*))?$`, "i");
