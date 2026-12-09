// The connection dialog's form as data: where its fields start, what a URL typed into it changes, and the Conn it
// saves. Pure: no React, no store. ConnectModal edits a draft; the clipboard import (connImport's toConn) saves one
// built the same way, so an import keeps every field the dialog keeps.

import type { Conn, Consistency, Engine, OraclePrivilege, SecurityLevel, TlsMode } from "../types";
import type { MissingField } from "./connImport";
import type { UrlParts } from "./connUrl";
import { PORTS, isFile } from "./caps";
import { family, kindsOf } from "./engines";
import { connSpec, optNum, portless, tlsDefault } from "./connSpec";

/** The form as typed: a Conn's own fields, every one there. The numbers are their text, and TLS is "" until one is
 *  picked (tlsNow is what it will be). The Options rows beside them are `opts`, shaped as those rows take them */
export type ConnDraft = Required<
  Pick<Conn, "name" | "engine" | "color" | "group" | "file" | "host" | "database" | "user" | "sslMode" | "sslCa" | "appName" | "srv" | "authSource" | "tlsCert" | "tlsKey" | "replicaSet" | "readPref" | "direct" | "keySep" | "cloudId" | "auth" | "pathPrefix" | "instance" | "readIntent" | "readOnly" | "extensions" | "datacenter" | "awsAuth" | "awsProfile" | "region" | "endpoint" | "sessionToken" | "oracleSid" | "descriptor">
> &
  Record<"port" | "connectTimeout" | "serverCheck" | "scanCount", string> & { tls: TlsMode | ""; opts: ConnOptions; privilege: OraclePrivilege | "" };

/** A REST engine's form; null for any other */
export const restForm = (e: Engine | undefined) => family(e).rest?.form ?? null;

const optStr = (s: string) => s.trim() || undefined;

export { optNum };

/** A per-connection switch that may follow Settings: missing = "app" (Use Settings). */
export type Tri = "app" | "on" | "off";

export const tri = (b?: boolean): Tri => (b === undefined ? "app" : b ? "on" : "off");

export const fromTri = (t: Tri) => (t === "app" ? undefined : t === "on");

/** What a connection's Low and Strict ask about, and Strict's Touch ID and unlock window, in its Options. */
export interface Protection {
  touchId: boolean;
  /** seconds it stays unlocked after the passphrase; 0 asks every time */
  window: number;
  /** the statements to ask about, every kind in STATEMENTS order when never changed */
  list: string[];
}

/** What a connection's guard starts from: as saved; a new one (of engine e) lists every kind */
export const protectionOf = (c: Conn | undefined, e: Engine): Protection => ({ touchId: !!c?.touchId, window: c?.unlockWindow ?? 0, list: c?.protect ?? kindsOf(e) });

/** a What to protect list as stored: missing when it holds every kind */
export const storedList = (l: string[], e: Engine) => (l.length === kindsOf(e).length ? undefined : l);

/** Touch ID and the unlock window mean something only under Strict: what a connection saves of them at level l */
export const strictOnly = (l: SecurityLevel, p: Protection) => ({ touchId: (l === "strict" && p.touchId) || undefined, unlockWindow: l === "strict" && p.window ? p.window : undefined });

/** The warnings a SQL connection asks before a run, whatever its level; "app" follows Settings › Security. */
export interface Warn {
  limit: Tri;
  update: Tri;
}

/** A connection's warnings as saved; a new one follows Settings */
export const warnOf = (c?: Conn): Warn => ({ limit: tri(c?.warnBigLimit), update: tri(c?.warnUpdateAll) });

/** The Options rows as the form holds them: the level, what the guard asks about, the SQL warnings, the row limit and
 *  statement timeout as typed (empty uses Global), the three-way switches and Cassandra's consistency. The
 *  connection dialog keeps them in its draft; Settings › Connection saves them as they change */
export interface ConnOptions {
  level: SecurityLevel;
  protection: Protection;
  warn: Warn;
  rowLimit: string;
  statementTimeout: string;
  heartbeat: Tri;
  keepHistory: Tri;
  consistency: Consistency;
  /** DynamoDB's Reads: strongly consistent where a query tab starts */
  strongReads: boolean;
}

/** Where the Options rows start: c as saved; a new one (no c) at `level`, asking about every kind of engine e */
export const optionsOf = (c: Conn | undefined, e: Engine, level: SecurityLevel): ConnOptions => ({
  level: c?.level ?? level,
  protection: protectionOf(c, e),
  warn: warnOf(c),
  rowLimit: numText(c?.rowLimit),
  statementTimeout: numText(c?.statementTimeout),
  heartbeat: tri(c?.heartbeat),
  keepHistory: tri(c?.keepHistory),
  consistency: c?.consistency ?? "LOCAL_ONE",
  strongReads: !!c?.strongReads,
});

/** What a connection of engine e saves of its Options rows */
export function savedOptions(o: ConnOptions, e: Engine): Partial<Conn> {
  const sql = family(e).family === "sql";
  const spec = connSpec(e);
  return {
    level: o.level,
    protect: storedList(o.protection.list, e),
    // Touch ID and the unlock window mean something only under Strict
    ...strictOnly(o.level, o.protection),
    rowLimit: optNum(o.rowLimit),
    statementTimeout: optNum(o.statementTimeout),
    // a file on this Mac (SQLite, DuckDB) has nothing to keep open
    heartbeat: isFile(e) ? undefined : fromTri(o.heartbeat),
    keepHistory: fromTri(o.keepHistory),
    warnBigLimit: sql ? fromTri(o.warn.limit) : undefined,
    warnUpdateAll: sql && !spec.noUpdateAll ? fromTri(o.warn.update) : undefined,
    consistency: spec.consistency && o.consistency !== "LOCAL_ONE" ? o.consistency : undefined,
    // DynamoDB: missing reads eventually consistent
    strongReads: spec.reads && o.strongReads ? true : undefined,
  };
}

/** A saved number as its field shows it: empty when missing (or 0) */
export const numText = (n?: number) => (n ? String(n) : "");

/**
 * Where the fields start: seed is the connection being edited, or what an import found. conn: the connection being
 * edited (its colour, group, limits and sign-in win). color: a new one's colour. group: where a group's menu or New
 * connection card starts it. imported: filled from the clipboard; missing: what the clipboard didn't have. level: a
 * new one's security level.
 */
export function newDraft(seed: Partial<Conn>, o: { conn?: Conn; color: number; group?: string; imported?: boolean; missing?: readonly MissingField[]; level: SecurityLevel }): ConnDraft {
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
    // missing is the engine's own (Supabase: Require), else Prefer
    sslMode: seed.sslMode ?? connSpec(engine).sslMode ?? "prefer",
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
    // DynamoDB: a profile unless it was saved with an access key; the session token is never read back (the keychain
    // keeps it), so an edit starts it empty: Unchanged
    awsAuth: seed.awsAuth ?? "profile",
    awsProfile: seed.awsProfile ?? "",
    region: seed.region ?? "",
    endpoint: seed.endpoint ?? "",
    sessionToken: seed.sessionToken ?? "",
    // Oracle: a SID, not a service name; a pasted descriptor, used as written; Sign in as ("" a normal user)
    oracleSid: !!seed.oracleSid,
    descriptor: seed.descriptor ?? "",
    privilege: seed.privilege ?? "",
    // what the guard asks about, the limits and switches: the edited connection's, else a new one's
    opts: optionsOf(conn, engine, o.level),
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
  // the engine's own fields, then what every server URL has; a file (SQLite, DuckDB) has only its own
  const f: Partial<ConnDraft> = { ...(p.engine && connSpec(p.engine).url?.fields?.(p)) };
  if (isFile(p.engine)) return f;
  // http(s)://: Elasticsearch, OpenSearch or Qdrant's address with its path prefix; on another engine it is not one
  if (p.prefix !== undefined) {
    if (!restForm(d.engine) && !restForm(p.engine)) return null;
    f.pathPrefix = p.prefix;
  }
  // rediss:// or https:// (Redis, ClickHouse, the REST engines): TLS on; a TLS mode picked before stays when the
  // scheme agrees
  if (p.tls !== undefined && !p.tlsMode) f.tls = p.tls ? (d.tls === "insecure" ? "insecure" : "on") : "off";
  // a connection string that carries no user (Oracle's Easy Connect) keeps the User typed
  const user = p.user ?? (connSpec(p.engine ?? d.engine).url?.noUser ? d.user : "");
  return { ...f, user, host: p.host ?? "", port: p.port ?? "", database: p.database ?? "", ...(p.sslMode ? { sslMode: p.sslMode } : {}) };
}

/** The form as the Conn it saves. id: "" for a new one. tls: TLS as it will be (draftTls). cloud: the Cloud ID stands
 *  in for Host and Port (where the engine takes one: Elasticsearch) */
export function buildConn(d: ConnDraft, o: { id: string; tls: TlsMode; cloud: boolean }): Conn {
  const { engine } = d;
  const spec = connSpec(engine);
  const cloudOn = o.cloud && !!spec.cloud;
  return {
    id: o.id,
    name: d.name.trim(),
    engine,
    color: d.color,
    group: d.group.trim() || undefined,
    level: d.opts.level,
    ...savedOptions(d.opts, engine),
    // a file on this Mac (SQLite, DuckDB): no host, password or network
    ...(isFile(engine)
      ? { file: d.file.trim(), ...spec.own?.(d, o.tls) }
      : spec.aws
        ? // AWS signs it in (DynamoDB): no host, port or database, only its own fields
          { connectTimeout: optNum(d.connectTimeout), ...spec.own?.(d, o.tls) }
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
            // missing reads as Prefer; an engine with its own (Supabase: Require) always says it
            sslMode: d.sslMode === "prefer" && !spec.sslMode ? undefined : d.sslMode,
            sslCa: optStr(d.sslCa),
            appName: spec.appName ? optStr(d.appName) : undefined,
            connectTimeout: optNum(d.connectTimeout),
            ...spec.own?.(d, o.tls),
          }),
  };
}
