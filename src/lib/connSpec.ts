// Each engine's connection in one place: the TLS it gets when none is picked, when it has no port, whether it tells
// the server an application name, its address as a URL and as one line, the fields it keeps of its own, and the
// blocks and TLS panel the connection dialog shows for it. One row per engine, so the compiler asks for each. Pure:
// no React, no store; components/ConnBlocks.tsx draws the blocks named here.

import type { Conn, Engine, SslMode, TlsMode } from "../types";
import type { ConnDraft } from "./connDraft";
import type { UrlParts } from "./connUrl";
import { family } from "./engines";
import { myWire } from "./sql";
import { SUPABASE_SSL_HELP } from "./supabase";

export interface TlsInputs {
  port?: number;
  srv?: boolean;
  sslCa?: string;
  tlsCert?: string;
}

/** an engine's own fields in the connection dialog, as components/ConnBlocks.tsx draws them */
export type ConnBlock = "instance" | "datacenter" | "mongoAuth" | "duckReadOnly" | "duckExtensions" | "readIntent" | "pathPrefix" | "mongoReads" | "redisKeys" | "supabaseHost";

/** The dialog's TLS (or SSL) tab. file: nothing to secure. none: nothing to pick, and why (DynamoDB). rest: a REST engine's, in its form's words. sslMode:
 *  PostgreSQL's and MySQL's modes with a CA file (CockroachDB adds its client certificate and key; note: a line under
 *  the CA file, Supabase's). tls: off and on,
 *  with its help, the CA file's placeholder (off while caOff says so), the client certificate's help where the
 *  server can ask for one, and the two ports TLS picks between (ClickHouse's HTTP and HTTPS) */
export type TlsPanel =
  | { kind: "file" }
  | { kind: "none"; text: string }
  | { kind: "rest" }
  | { kind: "sslMode"; clientKey?: boolean; note?: string }
  | {
      kind: "tls";
      label?: string;
      choices?: readonly [TlsMode, string][];
      help: string;
      ca: string;
      caOff?: (tls: TlsMode) => boolean;
      cert?: string;
      ports?: readonly [off: string, on: string];
    };

export interface ConnSpec {
  /** The TLS it gets when none is picked; saved: an existing connection being edited */
  tlsDefault: (f: TlsInputs, saved: boolean) => TlsMode;
  /** the port is left out (a MongoDB SRV record, a SQL Server named instance without a port) */
  portless?: (f: { srv?: boolean; instance?: string; port?: number | string }) => boolean;
  /** it tells the server an application name (Advanced) */
  appName: boolean;
  /** its address as a URL (or SQL Server's connection string), and what the dialog calls it; null: it has none
   *  (CQL's native protocol) */
  url: { word: "URL" | "connection string"; build: (p: UrlParts) => string } | null;
  /** what a URL typed into the dialog sets of its own fields */
  fromUrl?: (p: Partial<UrlParts>) => Partial<ConnDraft>;
  /** where its server is, in one line, where host:port isn't it (an SRV name, a seed list, host\instance) */
  noPort?: (c: Conn) => string | null;
  /** what follows the host on Home's card: the port (":5432") and what the engine adds after it */
  tail: (c: Conn, port: string) => string;
  /** the fields it saves of its own, beside the ones every connection of its kind has */
  own?: (d: ConnDraft, tls: TlsMode) => Partial<Conn>;
  /** a file on this Mac: the File field's placeholder and its Choose dialog's title */
  file?: { placeholder: string; title: string };
  /** Host's, User's, the database field's and Name's placeholders */
  placeholder?: { host?: string; user?: string; db?: string; name?: string };
  /** the SSL mode a connection without one has (Supabase: Require); missing: Prefer. A connection of an engine with
   *  its own saves its mode even when it's Prefer, since missing reads as this one */
  sslMode?: SslMode;
  /** what picking the engine in the dialog fills in, from the fields as they are (Supabase: Require and postgres) */
  picked?: (d: ConnDraft) => Partial<ConnDraft>;
  /** the database field takes digits only (Redis's numbered databases) */
  dbDigits?: boolean;
  /** Host can be a DNS seed list name (MongoDB's SRV record), with no port */
  srv?: boolean;
  /** Elastic Cloud's Cloud ID can stand in for Host and Port (the Connection type's third choice) */
  cloud?: boolean;
  /** Options has its consistency level (Cassandra) */
  consistency?: boolean;
  /** Options has Reads, eventually or strongly consistent (DynamoDB) */
  reads?: boolean;
  /** an UPDATE can't change every row, so there's no warning about one without WHERE (a PartiQL update names one
   *  item by its whole key) */
  noUpdateAll?: boolean;
  /** AWS signs it in: the dialog shows a profile or an access key, a region and an endpoint in place of Host, Port,
   *  User, Password and the database (DynamoDB) */
  aws?: boolean;
  /** Home's card: where it is and what follows, where that isn't host:port (DynamoDB's region and profile) */
  address?: (c: Conn) => [string, string];
  /** its own fields: after Host and Port, after the database, after the file, and in Advanced */
  blocks?: { host?: ConnBlock; db?: ConnBlock; file?: ConnBlock; advanced?: ConnBlock };
  /** the TLS (or SSL) tab */
  tlsPanel: TlsPanel;
}

const optStr = (s: string) => s.trim() || undefined;

export const optNum = (s: string) => (s.trim() && Number(s) > 0 ? Number(s) : undefined);

/** a URL's user@host:port as it writes it: the user encoded, each part only when there is one */
const authority = (p: { user: string; host: string; port: string }) => `${p.user ? `${encodeURIComponent(p.user)}@` : ""}${p.host}${p.port ? `:${p.port}` : ""}`;

// MySQL spells the modes its own way in a URL (ssl-mode=VERIFY_IDENTITY)
const MY_SSL: Record<SslMode, string> = { disable: "DISABLED", prefer: "PREFERRED", require: "REQUIRED", "verify-ca": "VERIFY_CA", "verify-full": "VERIFY_IDENTITY" };

/** SQL Server: an ADO.NET connection string; a named instance goes after a backslash, a port after a comma */
function adoString(p: UrlParts): string {
  const inst = p.instance?.trim();
  const server = `Server=tcp:${p.host}${inst ? `\\${inst}` : ""}${p.port ? `,${p.port}` : ""}`;
  return [server, p.database && `Database=${p.database}`, p.user && `User Id=${p.user}`, `Encrypt=${p.tlsMode === "off" ? "False" : "True"}`, p.tlsMode === "insecure" && "TrustServerCertificate=True", p.readIntent && "ApplicationIntent=ReadOnly"]
    .filter(Boolean)
    .join(";");
}

/** postgresql://user@host:port/db (CockroachDB's too), mysql://… or mariadb://… */
function sqlUrl(p: UrlParts): string {
  const q = p.sslMode === "prefer" ? "" : myWire(p.engine) ? `?ssl-mode=${MY_SSL[p.sslMode]}` : `?sslmode=${p.sslMode}`;
  return `${myWire(p.engine) ? p.engine : "postgresql"}://${authority(p)}${p.database ? `/${encodeURIComponent(p.database)}` : ""}${q}`;
}

/** TLS on with an SRV record or a certificate */
const certTls = (f: TlsInputs): TlsMode => (f.srv || f.sslCa || f.tlsCert ? "on" : "off");

/** the port and the database after it: ":5432 / shop" */
const portDb = (c: Conn, port: string) => `${port}${c.database ? ` / ${c.database}` : ""}`;

const TLS_OFF = (t: TlsMode) => t === "off";

/** SQL Server's Encrypt: off still encrypts the sign-in, as SQL Server's own clients do */
const MS_ENCRYPT: [TlsMode, string][] = [["off", "Off, only the sign-in is encrypted"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

/** a SQL engine over the network, with an SSL mode */
const SQL_NET = { tlsDefault: certTls, appName: false, url: { word: "URL", build: sqlUrl }, tail: portDb, tlsPanel: { kind: "sslMode" } } as const satisfies Partial<ConnSpec>;

/** a REST engine (Elasticsearch, OpenSearch, Qdrant): http(s)://host:port/prefix, its TLS for a new connection from
 *  its form (a saved one without it is off), the path prefix in Advanced */
const rest = (e: Engine): ConnSpec => ({
  tlsDefault: (_, saved) => (saved ? "off" : (family(e).rest?.form.newTls ?? "off")),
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
const FILE = { tlsDefault: certTls, appName: false, tail: portDb, tlsPanel: { kind: "file" } } as const satisfies Partial<ConnSpec>;

/** AWS's regions, as the Region field lists them: [code, where]. The first ones are the preview's; a saved region
 *  that isn't here still shows: the field adds it */
export const AWS_REGIONS: readonly (readonly [string, string])[] = [
  ["ap-southeast-1", "Singapore"],
  ["ap-southeast-3", "Jakarta"],
  ["ap-southeast-2", "Sydney"],
  ["ap-northeast-1", "Tokyo"],
  ["us-east-1", "N. Virginia"],
  ["us-west-2", "Oregon"],
  ["eu-west-1", "Ireland"],
  ["eu-central-1", "Frankfurt"],
  ["ap-southeast-5", "Malaysia"],
  ["ap-southeast-7", "Thailand"],
  ["ap-southeast-4", "Melbourne"],
  ["ap-east-1", "Hong Kong"],
  ["ap-northeast-2", "Seoul"],
  ["ap-northeast-3", "Osaka"],
  ["ap-south-1", "Mumbai"],
  ["ap-south-2", "Hyderabad"],
  ["us-east-2", "Ohio"],
  ["us-west-1", "N. California"],
  ["ca-central-1", "Canada"],
  ["ca-west-1", "Calgary"],
  ["mx-central-1", "Mexico"],
  ["sa-east-1", "São Paulo"],
  ["eu-west-2", "London"],
  ["eu-west-3", "Paris"],
  ["eu-central-2", "Zurich"],
  ["eu-north-1", "Stockholm"],
  ["eu-south-1", "Milan"],
  ["eu-south-2", "Spain"],
  ["il-central-1", "Tel Aviv"],
  ["me-central-1", "UAE"],
  ["me-south-1", "Bahrain"],
  ["af-south-1", "Cape Town"],
];

/** DynamoDB's region as a line says it: the field's, else the profile's own (an access key has none of its own) */
export const awsRegion = (c: Pick<Conn, "region" | "awsAuth">) => c.region?.trim() || (c.awsAuth === "keys" ? "no region" : "the profile's region");

const SPEC: Record<Engine, ConnSpec> = {
  postgres: { ...SQL_NET, appName: true },
  mysql: SQL_NET,
  mariadb: SQL_NET,
  // Supabase: PostgreSQL behind its poolers. Require, as Supabase asks; the database is postgres; the line under Host
  // says which way in Host and Port are, and the SSL tab what Supabase needs
  supabase: {
    ...SQL_NET,
    appName: true,
    sslMode: "require",
    picked: (d) => ({ ...(d.sslMode === "prefer" ? { sslMode: "require" } : {}), ...(d.database.trim() ? {} : { database: "postgres" }) }),
    placeholder: { host: "aws-0-<region>.pooler.supabase.com", user: "postgres.<project ref>", db: "postgres" },
    blocks: { host: "supabaseHost" },
    tlsPanel: { kind: "sslMode", note: SUPABASE_SSL_HELP },
  },
  cockroach: {
    ...SQL_NET,
    appName: true,
    // the client certificate's key (the certificate is tlsCert)
    own: (d) => ({ tlsCert: optStr(d.tlsCert), tlsKey: optStr(d.tlsKey) }),
    tlsPanel: { kind: "sslMode", clientKey: true },
  },
  sqlite: {
    ...FILE,
    url: { word: "URL", build: (p) => `sqlite:${p.file}` },
    fromUrl: (p) => ({ file: p.file ?? "" }),
    file: { placeholder: "~/data/analytics.sqlite", title: "Choose an SQLite database" },
  },
  // duckdb:path, ?access_mode=read_only when it opens read only, as DuckDB's own clients write it
  duckdb: {
    ...FILE,
    url: { word: "URL", build: (p) => `duckdb:${p.file}${p.readOnly ? "?access_mode=read_only" : ""}` },
    fromUrl: (p) => ({ file: p.file ?? "", readOnly: !!p.readOnly }),
    // the file read only, and extensions downloaded on their own
    own: (d) => ({ readOnly: d.readOnly || undefined, extensions: d.extensions || undefined }),
    file: { placeholder: "~/data/funnels.duckdb", title: "Choose a DuckDB database" },
    blocks: { file: "duckReadOnly", advanced: "duckExtensions" },
  },
  // SQL Server: Encrypt on, as its drivers do since ODBC 18
  mssql: {
    tlsDefault: () => "on",
    portless: (f) => !!f.instance?.trim() && !f.port,
    appName: true,
    url: { word: "connection string", build: adoString },
    fromUrl: (p) => ({ instance: p.instance ?? "", tls: p.tlsMode ?? "on", readIntent: !!p.readIntent }),
    // `host\instance` when a named instance stands where the port would (SQL Server Browser gives it)
    noPort: (c) => (c.instance?.trim() && !c.port ? `${c.host || "localhost"}\\${c.instance.trim()}` : null),
    tail: portDb,
    // TLS written even when on: the dialog reads a missing one as on
    own: (d, tls) => ({ instance: optStr(d.instance), tls, readIntent: d.readIntent || undefined }),
    blocks: { host: "instance", advanced: "readIntent" },
    tlsPanel: {
      kind: "tls",
      label: "Encrypt",
      choices: MS_ENCRYPT,
      help: "Azure SQL needs On. A server with its own self-signed certificate needs its CA file, or the last choice.",
      ca: "~/certs/sqlserver-ca.pem",
      caOff: (t) => t !== "on",
    },
  },
  // ClickHouse: over its HTTP interface, http on 8123 or https on 8443; the database rides as ?database=, as its HTTP
  // interface takes it. TLS on for its HTTPS port or a certificate
  clickhouse: {
    tlsDefault: (f) => (f.port === 8443 || f.sslCa || f.tlsCert ? "on" : "off"),
    appName: false,
    url: { word: "URL", build: (p) => `http${p.tls ? "s" : ""}://${authority(p)}/${p.database ? `?database=${encodeURIComponent(p.database)}` : ""}` },
    tail: portDb,
    own: (_, tls) => ({ tls }),
    placeholder: { user: "default", db: "default" },
    tlsPanel: { kind: "tls", help: "On uses https, on port 8443. ClickHouse Cloud needs it.", ca: "~/certs/clickhouse-ca.pem", caOff: TLS_OFF, ports: ["8123", "8443"] },
  },
  // Cassandra: TLS off until picked (a CA file doesn't turn it on); CQL's native protocol has no URL
  cassandra: {
    tlsDefault: () => "off",
    appName: false,
    url: null,
    tail: portDb,
    own: (d, tls) => ({
      tls: tls === "off" ? undefined : tls,
      tlsCert: optStr(d.tlsCert),
      datacenter: optStr(d.datacenter),
    }),
    consistency: true,
    blocks: { db: "datacenter" },
    tlsPanel: {
      kind: "tls",
      help: "On when the cluster has client_encryption_options enabled. Same port, 9042. Astra DB's secure connect bundle isn't in yet.",
      ca: "~/certs/cassandra-ca.pem",
      caOff: TLS_OFF,
      cert: "A file with the certificate and its key. Needed only when the cluster asks for one.",
    },
  },
  // DynamoDB: AWS signs it in, with a profile from ~/.aws or an access key; one region per connection, an endpoint only
  // for DynamoDB Local or LocalStack. Always HTTPS on AWS, so nothing to pick on the TLS tab; no URL of its own
  dynamodb: {
    tlsDefault: () => "on",
    appName: false,
    url: null,
    // the endpoint it talks to, or the region on AWS
    noPort: (c) => c.endpoint?.trim() || `DynamoDB in ${awsRegion(c)}`,
    tail: () => "",
    own: (d) => {
      const keys = d.awsAuth === "keys";
      return {
        awsAuth: keys ? "keys" : undefined,
        awsProfile: keys ? undefined : optStr(d.awsProfile),
        // the access key ID is the user; its secret is the password, in the keychain
        user: keys ? optStr(d.user) : undefined,
        // only travels to Rust (Test, Save), which keeps it in the keychain
        sessionToken: keys ? optStr(d.sessionToken) : undefined,
        region: optStr(d.region),
        endpoint: optStr(d.endpoint),
      };
    },
    placeholder: { name: "shop_dynamo" },
    reads: true,
    noUpdateAll: true,
    aws: true,
    // the endpoint (DynamoDB Local), or the region and who signs in: a profile's name, or an access key
    address: (c) => (c.endpoint?.trim() ? [c.endpoint.trim(), ""] : [c.region?.trim() || "Profile's region", c.awsAuth === "keys" ? " / access key" : ` / ${c.awsProfile?.trim() || "default"}`]),
    tlsPanel: { kind: "none", text: "DynamoDB on AWS is always HTTPS, checked against the system's certificates. An http:// Endpoint, like DynamoDB Local's, has no TLS." },
  },
  // MongoDB: mongodb:// or mongodb+srv:// (no port); a seed list stays as typed; the rest rides in the query string
  mongo: {
    tlsDefault: certTls,
    portless: (f) => !!f.srv,
    appName: true,
    url: {
      word: "URL",
      build: (p) => {
        const enc = encodeURIComponent;
        const qs = [["authSource", p.authSource], ["replicaSet", p.replicaSet], ["readPreference", p.readPref === "primary" ? "" : p.readPref]].filter(([, v]) => v).map(([k, v]) => `${k}=${enc(v)}`).join("&");
        const port = p.srv || p.host.includes(",") ? "" : p.port;
        return `mongodb${p.srv ? "+srv" : ""}://${authority({ ...p, port })}/${p.database ? enc(p.database) : ""}${qs ? `?${qs}` : ""}`;
      },
    },
    fromUrl: (p) => ({ srv: !!p.srv, authSource: p.authSource ?? "", replicaSet: p.replicaSet ?? "", readPref: p.readPref ?? "primary" }),
    // an SRV name or a seed list: the host alone
    noPort: (c) => {
      const host = c.host || "localhost";
      return c.srv || host.includes(",") ? host : null;
    },
    tail: portDb,
    own: (d) => ({
      // no SSL mode: TLS says it
      sslMode: undefined,
      srv: d.srv || undefined,
      authSource: optStr(d.authSource),
      tls: d.tls || undefined,
      tlsCert: optStr(d.tlsCert),
      replicaSet: optStr(d.replicaSet),
      readPref: d.readPref === "primary" ? undefined : d.readPref,
      direct: d.direct || undefined,
      serverCheck: optNum(d.serverCheck),
    }),
    srv: true,
    blocks: { db: "mongoAuth", advanced: "mongoReads" },
    tlsPanel: {
      kind: "tls",
      help: "An SRV record turns TLS on. Atlas requires it.",
      ca: "~/certs/ca.pem",
      cert: "For X.509 sign-in: one file with the certificate and its key. Leave the user and password empty.",
    },
  },
  // Redis: redis:// or rediss:// (TLS on, off until picked); the database is the number after the slash
  redis: {
    tlsDefault: () => "off",
    appName: true,
    url: { word: "URL", build: (p) => `redis${p.tls ? "s" : ""}://${authority(p)}${p.database ? `/${p.database}` : ""}` },
    // the database is a number, shown as db0
    tail: (c, port) => `${port} / db${c.database?.trim() || "0"}`,
    own: (d) => ({
      tls: d.tls && d.tls !== "off" ? d.tls : undefined,
      tlsCert: optStr(d.tlsCert),
      keySep: d.keySep === ":" ? undefined : d.keySep,
      scanCount: optNum(d.scanCount),
    }),
    placeholder: { db: "0" },
    dbDigits: true,
    blocks: { advanced: "redisKeys" },
    tlsPanel: {
      kind: "tls",
      help: "On uses rediss://. ElastiCache with encryption in transit requires it.",
      ca: "~/certs/ca.pem",
      cert: "A file with the certificate and its key. Needed only when the server asks for one.",
    },
  },
  elasticsearch: { ...rest("elasticsearch"), cloud: true },
  opensearch: rest("opensearch"),
  qdrant: rest("qdrant"),
};

/** An engine's row */
export const connSpec = (e: Engine): ConnSpec => SPEC[e];

/** The TLS a connection gets when none is picked. saved: an existing connection being edited */
export const tlsDefault = (engine: Engine, f: TlsInputs, saved: boolean): TlsMode => SPEC[engine].tlsDefault(f, saved);

/** The port is left out: a MongoDB SRV record, or a SQL Server named instance without a port */
export const portless = (engine: Engine, f: { srv?: boolean; instance?: string; port?: number | string }): boolean => !!SPEC[engine].portless?.(f);

/** The connection as a URL (SQL Server's as a connection string); "" for an engine without one. Never carries the
 *  password. */
export const connUrl = (p: UrlParts): string => SPEC[p.engine].url?.build(p) ?? "";
