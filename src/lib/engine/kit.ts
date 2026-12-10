// What engine modules share: the facts every engine, and every SQL engine, has unless it says otherwise, and the connection pieces a kind of
// engine is built from (a SQL engine over the network, a file on this Mac, a REST engine), and the bits of a URL every
// reader takes apart. Imports only leaves (lib/dialect.ts), so the engine modules and the registry stay leaves too:
// lib/caps.ts, lib/sql.ts and lib/engines.ts read the registry without a cycle.

import type { Conn, Engine, SslMode, TlsMode } from "../../types";
import { ENGINE_FACTS } from "../../bindings/engineFacts";
import type { UrlParts } from "../connUrl";
import { PLAIN_SQL } from "../dialect";
import type { ColType, ConnSpec, EngineCaps, RelationalCaps, RestForm, SchemaTreeCaps, TlsInputs } from "./types";

// ---------- facts ----------

/** what every engine is unless it says otherwise */
export const BASE = { readOnly: null, diagram: false, scope: "schemas", db: "Database", paging: "offset", tlsTab: "TLS", help: {}, cancelled: null, closed: null, stop: null, timedOut: null, queries: undefined, write: undefined, wire: null, schemes: [], schemeAliases: [], dialect: "sql", columnTypes: [] } as const satisfies Partial<EngineCaps>;
/** Rust's rows (src/bindings/engineFacts.ts), for an engine module that reads one more than its caps' share */
export { ENGINE_FACTS };
/** what Rust's row for the engine says (EngineSpec, written to src/bindings/engineFacts.ts by `cargo test`): its name,
 *  its default port (none for a file on this Mac) and the wire it shares. An engine module spreads it into its caps
 *  after BASE or SQL, so these are never typed twice */
export const facts = (e: Engine) => {
  const f = ENGINE_FACTS[e];
  return { name: f.name, port: f.port ?? undefined, wire: f.wire };
};
/** the schema tree a SQL engine has unless it says otherwise */
export const SQL_TREE = { leaf: "table", words: { objects: "tables, views and functions", names: "table, view and function names" }, system: [] } as const satisfies SchemaTreeCaps;
/** what only the SQL family has, as a SQL engine has it unless it says otherwise */
export const RELATIONAL = { matview: "view", matviewsIn: "tables", functions: "Functions", defaultSchema: "public" } as const satisfies RelationalCaps;
/** what a SQL engine is unless it says otherwise */
export const SQL = { ...BASE, family: "sql", lang: "SQL", diagram: true, tlsTab: "SSL", sql: PLAIN_SQL, schemaTree: SQL_TREE, relational: RELATIONAL } as const;
/** a SQL engine's schema tree, with what it says otherwise */
export const sqlTree = (own: Partial<SchemaTreeCaps>): SchemaTreeCaps => ({ ...SQL_TREE, ...own });
/** what only the SQL family has, with what the engine says otherwise */
export const relational = (own: Partial<RelationalCaps>): RelationalCaps => ({ ...RELATIONAL, ...own });

// the column editor's types (T29). unsigned is MySQL's and MariaDB's (PostgreSQL has none), so their integers come both ways
export const MY_TYPES: readonly ColType[] = ["tinyint", "tinyint unsigned", ["int", "integer"], ["int unsigned", "integer unsigned"], "bigint", "bigint unsigned", ["decimal(12,2)", "numeric(12,2)"], "double", "varchar(255)", "char(3)", "text", ["boolean", "tinyint(1)", "bool"], "date", "datetime", "timestamp", "json", "blob"];
// a column shows format_type's name (bigint, timestamp with time zone): each type lists its other spellings, so int8
// finds bigint and a timestamp with time zone column ticks timestamptz
export const PG_TYPES: readonly ColType[] = [
  ["smallint", "int2"], ["integer", "int4", "int"], ["bigint", "int8"], ["numeric(12,2)", "decimal(12,2)"], ["real", "float4"], ["double precision", "float8"], "text",
  ["varchar(255)", "character varying(255)"], ["char(3)", "character(3)"], ["boolean", "bool"], "date", ["time", "time without time zone"],
  ["timestamp", "timestamp without time zone"], ["timestamptz", "timestamp with time zone"], "interval", "uuid", "json", "jsonb", "bytea",
];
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

/** a CA or client certificate file is given: a path of only spaces isn't one (conns::Conn::tls_mode trims too) */
export const certSet = (f: TlsInputs) => !!(f.sslCa?.trim() || f.tlsCert?.trim());
/** TLS on with an SRV record or a certificate */
export const certTls = (f: TlsInputs): TlsMode => (f.srv || certSet(f) ? "on" : "off");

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

/** Whether a URL wrote a port after its host (or in a seed list): host:port in its authority */
export function portAfterHost(url: string): boolean {
  const authority = (url.split("://")[1] ?? "").split(/[/?;]/)[0];
  return /:\d+(,|$)/.test(authority.slice(authority.lastIndexOf("@") + 1));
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
