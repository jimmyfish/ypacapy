// The connection dialog's form as data: where its fields start, what a URL typed into it changes, and the Conn it
// saves. Pure: no React, no store. ConnectModal edits a draft; the clipboard import (connImport's toConn) saves one
// built the same way, so an import keeps every field the dialog keeps.

import type { Conn, Engine, SecurityLevel, TlsMode } from "../types";
import type { MissingField } from "./connImport";
import type { UrlParts } from "./connUrl";
import { PORTS, isFile } from "./caps";
import { family } from "./engines";
import { portless, tlsDefault } from "./connRules";
import { pgWire } from "./sql";

/** The form as typed: a Conn's own fields, every one there. The numbers are their text, and TLS is "" until one is
 *  picked (tlsNow is what it will be). The guard's level, what it asks about, the warnings and the three-way switches
 *  keep their own state, shaped as the Options rows take them */
export type ConnDraft = Required<
  Pick<Conn, "name" | "engine" | "color" | "group" | "file" | "host" | "database" | "user" | "sslMode" | "sslCa" | "appName" | "srv" | "authSource" | "tlsCert" | "tlsKey" | "replicaSet" | "readPref" | "direct" | "keySep" | "cloudId" | "auth" | "pathPrefix" | "instance" | "readIntent" | "readOnly" | "extensions" | "datacenter" | "consistency">
> &
  Record<"port" | "rowLimit" | "statementTimeout" | "connectTimeout" | "serverCheck" | "scanCount", string> & { tls: TlsMode | "" };

/** A REST engine's form; null for any other */
export const restForm = (e: Engine | undefined) => family(e).rest?.form ?? null;

/** the engines that tell the server an application name (Advanced) */
export const namesApp = (e: Engine) => pgWire(e) || e === "mongo" || e === "redis" || e === "mssql";

const optStr = (s: string) => s.trim() || undefined;

export const optNum = (s: string) => (s.trim() && Number(s) > 0 ? Number(s) : undefined);

/** A saved number as its field shows it: empty when missing (or 0) */
export const numText = (n?: number) => (n ? String(n) : "");

/**
 * Where the fields start: seed is the connection being edited, or what an import found. conn: the connection being
 * edited (its colour, group, limits and sign-in win). color: a new one's colour. group: where a group's menu or New
 * connection card starts it. imported: filled from the clipboard; missing: what the clipboard didn't have.
 */
export function newDraft(seed: Partial<Conn>, o: { conn?: Conn; color: number; group?: string; imported?: boolean; missing?: readonly MissingField[] }): ConnDraft {
  const { conn } = o;
  const engine: Engine = seed.engine ?? "postgres";
  const miss = new Set(o.missing);
  return {
    name: seed.name ?? "",
    engine,
    color: conn?.color ?? o.color,
    // Home groups it under this name; a group's menu or New connection card starts it there
    group: conn?.group ?? o.group ?? "",
    file: seed.file ?? "",
    // a Host or Port the clipboard didn't have starts empty, so its mark shows something's to fill in. A SQL Server
    // named instance without a port starts empty too: SQL Server Browser gives it
    host: seed.host ?? (miss.has("host") ? "" : "localhost"),
    port: String(seed.port ?? (miss.has("host") || miss.has("port") || portless(engine, { instance: seed.instance }) ? "" : PORTS[engine] ?? "")),
    database: seed.database ?? "",
    user: seed.user ?? "",
    rowLimit: numText(conn?.rowLimit),
    statementTimeout: numText(conn?.statementTimeout),
    sslMode: seed.sslMode ?? "prefer",
    sslCa: seed.sslCa ?? "",
    appName: seed.appName ?? "",
    connectTimeout: numText(seed.connectTimeout),
    // MongoDB
    srv: !!seed.srv,
    authSource: seed.authSource ?? "",
    tls: seed.tls ?? "",
    tlsCert: seed.tlsCert ?? "",
    // CockroachDB: the client certificate's key (the certificate is tlsCert)
    tlsKey: seed.tlsKey ?? "",
    replicaSet: seed.replicaSet ?? "",
    readPref: seed.readPref ?? "primary",
    direct: !!seed.direct,
    serverCheck: numText(seed.serverCheck),
    // Redis
    keySep: seed.keySep ?? ":",
    scanCount: numText(seed.scanCount),
    // Elasticsearch and OpenSearch
    cloudId: seed.cloudId ?? "",
    auth:
      // an imported Qdrant signs in with its API key: it has no password sign-in
      seed.auth ?? (o.imported && restForm(engine)?.password === false ? "key" : conn && restForm(conn.engine)?.password && !conn.user ? "none" : "basic"),
    pathPrefix: seed.pathPrefix ?? "",
    // SQL Server
    instance: seed.instance ?? "",
    readIntent: !!seed.readIntent,
    // DuckDB: the file read only, and extensions downloaded on their own
    readOnly: !!seed.readOnly,
    extensions: !!seed.extensions,
    // Cassandra
    datacenter: seed.datacenter ?? "",
    consistency: seed.consistency ?? "LOCAL_ONE",
  };
}

/** TLS as it will be, when it wasn't set. savedRest: editing a connection saved as a REST engine. SQL Server: Encrypt
 *  on, as its drivers do since ODBC 18. A REST engine: its own for a new connection; a saved one without it is off.
 *  Redis and Cassandra: off until picked (redis://; a CA file doesn't turn Cassandra's on). MongoDB and the rest: on
 *  with an SRV record or a certificate. */
export const draftTls = (d: ConnDraft, savedRest: boolean): TlsMode =>
  d.tls || tlsDefault(d.engine, { port: Number(d.port) || undefined, srv: d.srv, sslCa: d.sslCa, tlsCert: d.tlsCert }, savedRest);

/**
 * What a URL typed into the dialog changes in the fields, d being the fields as they were (its engine the one picked
 * before the URL; the URL's own engine is picked apart). null: an http(s) URL on an engine that has none, which
 * changes nothing. A pathPrefix in the patch: the URL is a REST engine's address, so the Cloud ID goes.
 */
export function urlPatch(p: Partial<UrlParts>, d: ConnDraft): Partial<ConnDraft> | null {
  if (p.engine === "sqlite") return { file: p.file ?? "" };
  if (p.engine === "duckdb") return { file: p.file ?? "", readOnly: !!p.readOnly };
  // the engine's own fields, then what every server URL has
  const f: Partial<ConnDraft> =
    p.engine === "mongo"
      ? { srv: !!p.srv, authSource: p.authSource ?? "", replicaSet: p.replicaSet ?? "", readPref: p.readPref ?? "primary" }
      : p.engine === "mssql"
        ? { instance: p.instance ?? "", tls: p.tlsMode ?? "on", readIntent: !!p.readIntent }
        : {};
  // http(s)://: Elasticsearch, OpenSearch or Qdrant's address with its path prefix; on another engine it is not one
  if (p.prefix !== undefined) {
    if (!restForm(d.engine) && !restForm(p.engine)) return null;
    f.pathPrefix = p.prefix;
  }
  // rediss:// or https:// (Redis, ClickHouse, the REST engines): TLS on; a TLS mode picked before stays when the
  // scheme agrees
  if (p.tls !== undefined && !p.tlsMode) f.tls = p.tls ? (d.tls === "insecure" ? "insecure" : "on") : "off";
  return { ...f, user: p.user ?? "", host: p.host ?? "", port: p.port ?? "", database: p.database ?? "", ...(p.sslMode ? { sslMode: p.sslMode } : {}) };
}

/** What a connection keeps from the Options rows beside the fields: the level, what the guard asks about, Strict's
 *  Touch ID and unlock window, and the three-way switches (heartbeat, history, the SQL warnings) */
export type ConnOptions = { level: SecurityLevel } & Pick<Conn, "protect" | "touchId" | "unlockWindow" | "heartbeat" | "keepHistory" | "warnBigLimit" | "warnUpdateAll">;

/** what an engine keeps beside the fields every server connection has; null: nothing (a file or REST engine builds
 *  its own branch) */
const ownFields: Record<Engine, ((d: ConnDraft, tls: TlsMode) => Partial<Conn>) | null> = {
  postgres: null,
  mysql: null,
  mariadb: null,
  sqlite: null,
  duckdb: null,
  elasticsearch: null,
  opensearch: null,
  qdrant: null,
  mongo: (d) => ({
    srv: d.srv || undefined,
    authSource: optStr(d.authSource),
    tls: d.tls || undefined,
    tlsCert: optStr(d.tlsCert),
    replicaSet: optStr(d.replicaSet),
    readPref: d.readPref === "primary" ? undefined : d.readPref,
    direct: d.direct || undefined,
    serverCheck: optNum(d.serverCheck),
  }),
  redis: (d) => ({
    tls: d.tls && d.tls !== "off" ? d.tls : undefined,
    tlsCert: optStr(d.tlsCert),
    keySep: d.keySep === ":" ? undefined : d.keySep,
    scanCount: optNum(d.scanCount),
  }),
  // TLS written even when on: the dialog reads a missing one as on
  mssql: (d, tls) => ({ instance: optStr(d.instance), tls, readIntent: d.readIntent || undefined }),
  cockroach: (d) => ({ tlsCert: optStr(d.tlsCert), tlsKey: optStr(d.tlsKey) }),
  clickhouse: (_, tls) => ({ tls }),
  cassandra: (d, tls) => ({
    tls: tls === "off" ? undefined : tls,
    tlsCert: optStr(d.tlsCert),
    datacenter: optStr(d.datacenter),
    consistency: d.consistency === "LOCAL_ONE" ? undefined : d.consistency,
  }),
};

/** The form as the Conn it saves. id: "" for a new one. tls: TLS as it will be (draftTls). cloud: the Cloud ID stands
 *  in for Host and Port (Elasticsearch only) */
export function buildConn(d: ConnDraft, o: ConnOptions & { id: string; tls: TlsMode; cloud: boolean }): Conn {
  const { engine } = d;
  // a file on this Mac (SQLite, DuckDB): no host, password or network
  const lite = isFile(engine);
  const sql = family(engine).family === "sql";
  const cloudOn = o.cloud && engine === "elasticsearch";
  return {
    id: o.id,
    name: d.name.trim(),
    engine,
    color: d.color,
    group: d.group.trim() || undefined,
    level: o.level,
    protect: o.protect,
    touchId: o.touchId,
    unlockWindow: o.unlockWindow,
    rowLimit: optNum(d.rowLimit),
    statementTimeout: optNum(d.statementTimeout),
    heartbeat: lite ? undefined : o.heartbeat,
    keepHistory: o.keepHistory,
    warnBigLimit: sql ? o.warnBigLimit : undefined,
    warnUpdateAll: sql ? o.warnUpdateAll : undefined,
    ...(lite
      ? { file: d.file.trim(), ...(engine === "duckdb" ? { readOnly: d.readOnly || undefined, extensions: d.extensions || undefined } : {}) }
      : restForm(engine)
        ? {
            host: d.host.trim() || "localhost",
            port: Number(d.port) || PORTS[engine],
            user: d.auth === "basic" ? d.user.trim() || undefined : undefined,
            auth: d.auth === "basic" ? undefined : d.auth,
            // the Cloud ID's address is https; a cluster's own is what TLS says (written even when off: missing reads as off)
            tls: o.tls,
            sslCa: optStr(d.sslCa),
            tlsCert: optStr(d.tlsCert),
            cloudId: cloudOn ? optStr(d.cloudId) : undefined,
            pathPrefix: optStr(d.pathPrefix.replace(/^\/+|\/+$/g, "")),
            connectTimeout: optNum(d.connectTimeout),
          }
        : {
            host: d.host.trim() || "localhost",
            // SQL Server: a named instance without a port asks SQL Server Browser for it
            port: portless(engine, { srv: d.srv, instance: d.instance, port: d.port }) ? undefined : Number(d.port) || PORTS[engine],
            database: d.database.trim() || undefined,
            user: d.user.trim() || undefined,
            sslMode: engine === "mongo" || d.sslMode === "prefer" ? undefined : d.sslMode,
            sslCa: optStr(d.sslCa),
            appName: namesApp(engine) ? optStr(d.appName) : undefined,
            connectTimeout: optNum(d.connectTimeout),
            ...ownFields[engine]?.(d, o.tls),
          }),
  };
}
