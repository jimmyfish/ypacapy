// The connection dialog's form as data: where its fields start, what a URL typed into it changes, and the Conn it
// saves. Pure: no React, no store. ConnectModal edits a draft; the clipboard import (connImport's toConn) saves one
// built the same way, so an import keeps every field the dialog keeps.

import type { Conn, Consistency, Engine, OraclePrivilege, SecurityLevel, SshAuth, SshTunnel, TlsMode } from "../types";
import type { MissingField } from "./connImport";
import type { UrlParts } from "./connUrl";
import type { Addr } from "./engine/types";
import { caps, ENGINES, PORTS } from "./caps";
import { family, kindsOf } from "./engines";
import { addrOf, connSpec, portless, tlsDefault } from "./connSpec";
import { optNum, optStr } from "./engine/kit";

/** The form as typed: a Conn's own fields, every one there. The numbers are their text, and TLS is "" until one is
 *  picked (tlsNow is what it will be). The Options rows beside them are `opts`, shaped as those rows take them */
export type ConnDraft = Required<
  Pick<Conn, "name" | "engine" | "color" | "group" | "file" | "host" | "database" | "user" | "sslMode" | "sslCa" | "appName" | "srv" | "authSource" | "tlsCert" | "tlsKey" | "replicaSet" | "readPref" | "direct" | "keySep" | "cloudId" | "auth" | "pathPrefix" | "instance" | "readIntent" | "readOnly" | "extensions" | "datacenter" | "awsAuth" | "awsProfile" | "region" | "endpoint" | "oracleSid" | "descriptor">
> &
  Record<"port" | "connectTimeout" | "serverCheck" | "scanCount", string> & { tls: TlsMode | ""; opts: ConnOptions; privilege: OraclePrivilege | ""; ssh: SshDraft; sshSecret: string; sessionToken: string };

/** The SSH tab as typed: the port is its text, a missing key file or Host entry is "". */
export type SshDraft = { enabled: boolean; host: string; port: string; user: string; auth: SshAuth; keyFile: string; configHost: string };

/** Where the SSH tab starts: the connection's tunnel as saved, else off, port 22, signing in with a key file */
export const sshDraftOf = (s?: SshTunnel): SshDraft => ({
  enabled: !!s?.enabled,
  host: s?.host ?? "",
  port: String(s?.port ?? 22),
  user: s?.user ?? "",
  auth: s?.auth ?? "key",
  keyFile: s?.keyFile ?? "",
  configHost: s?.configHost ?? "",
});

/** What a connection saves of its SSH tab: missing while it's off and empty. Off with a server typed keeps it, and
 *  connects directly. Port 22 isn't written (missing = 22) */
export function sshOf(d: SshDraft): SshTunnel | undefined {
  if (!d.enabled && !d.host.trim()) return undefined;
  const port = Number(d.port) || 22;
  return { enabled: d.enabled, host: d.host.trim(), port: port === 22 ? undefined : port, user: d.user.trim(), auth: d.auth, keyFile: optStr(d.keyFile), configHost: optStr(d.configHost) };
}

/** What Save and Test send of the SSH secret (the key passphrase or the SSH password) */
export interface SshSecret {
  /** what Save stores: null keeps the keychain's, "" clears it */
  save: string | null;
  /** what Test signs in with: null, the keychain's */
  test: string | null;
}

/**
 * The SSH secret Save and Test send, from the SSH tab as d has it. conn: the connection being edited; its field starts
 * empty, Unchanged. The SSH agent keeps nothing, so an edit that moves to it clears what was kept; moving between a key
 * file and a password with the field left empty clears it too (a passphrase is no password). A file or AWS engine
 * has no tunnel: nothing changes.
 */
export function sshSecretOf(d: ConnDraft, conn?: Conn): SshSecret {
  const addr = addrOf(d.engine);
  if (addr === "file" || addr === "aws") return { save: null, test: null };
  const typed = d.ssh.auth === "agent" ? "" : d.sshSecret;
  const was = conn?.ssh?.auth;
  const cleared = !!was && was !== "agent" && was !== d.ssh.auth;
  return { save: typed || (cleared ? "" : null), test: typed || null };
}

/** The draft's fields an engine's spec starts (its draft): every field the form shares is set in newDraft itself */
export type EngineDraft = Omit<ConnDraft, "name" | "engine" | "color" | "group" | "file" | "host" | "port" | "database" | "user" | "sslMode" | "sslCa" | "appName" | "connectTimeout" | "tls" | "tlsCert" | "auth" | "opts" | "ssh" | "sshSecret">;

/** Every engine's own fields with nothing seeded, as its draft starts them: each engine's draft sets its own over
 *  these, so a field no engine's draft sets is still in the draft, and a field missing here is a type error */
const ENGINE_DRAFT_START = {
  srv: false, authSource: "", replicaSet: "", readPref: "primary", direct: false, serverCheck: "",
  keySep: ":", scanCount: "",
  pathPrefix: "", cloudId: "",
  instance: "", readIntent: false,
  readOnly: false, extensions: false,
  tlsKey: "",
  datacenter: "",
  awsAuth: "profile", awsProfile: "", region: "", endpoint: "", sessionToken: "",
  oracleSid: false, descriptor: "", privilege: "",
} as const satisfies EngineDraft;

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
    heartbeat: addrOf(e) === "file" ? undefined : fromTri(o.heartbeat),
    keepHistory: fromTri(o.keepHistory),
    warnBigLimit: sql ? fromTri(o.warn.limit) : undefined,
    warnUpdateAll: sql && !spec.noUpdateAll ? fromTri(o.warn.update) : undefined,
    consistency: spec.consistency && o.consistency !== "LOCAL_ONE" ? o.consistency : undefined,
    // DynamoDB: missing reads eventually consistent
    strongReads: caps(e).itemReads?.consistent && o.strongReads ? true : undefined,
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
export function newDraft(seed: Partial<Conn>, o: { conn?: Conn; color: number; group?: string; imported?: boolean; missing?: readonly MissingField[]; level: SecurityLevel; sessionToken?: string }): ConnDraft {
  const { conn } = o;
  const engine: Engine = seed.engine ?? "postgres";
  const miss = new Set(o.missing);
  const form = (e: Engine | undefined) => (e ? connSpec(e).form : undefined);
  // every engine's own fields (its spec's draft), so picking another engine keeps what was typed: MongoDB's, Redis's,
  // SQL Server's, DuckDB's, Cassandra's, DynamoDB's, Oracle's, CockroachDB's key, a REST engine's path prefix and
  // Elastic Cloud's ID. Every field of the draft is in one of them or below
  const own: EngineDraft = { ...ENGINE_DRAFT_START };
  for (const e of ENGINES) Object.assign(own, connSpec(e).draft?.(seed));
  return {
    ...own,
    sessionToken: o.sessionToken ?? own.sessionToken,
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
    tls: seed.tls ?? "",
    tlsCert: seed.tlsCert ?? "",
    auth:
      // an imported Qdrant signs in with its API key: it has no password sign-in
      seed.auth ?? (o.imported && form(engine)?.password === false ? "key" : conn && form(conn.engine)?.password && !conn.user ? "none" : "basic"),
    // what the guard asks about, the limits and switches: the edited connection's, else a new one's
    opts: optionsOf(conn, engine, o.level),
    // the SSH tab; its secret starts empty (an edit's is Unchanged, like the password)
    ssh: sshDraftOf(seed.ssh),
    sshSecret: "",
  };
}

/** TLS as it will be, when it wasn't set. savedRest: editing a connection saved as a REST engine. SQL Server: Encrypt
 *  on, as its drivers do since ODBC 18. A REST engine: its own for a new connection; a saved one without it is off.
 *  Redis and Cassandra: off until picked (redis://; a CA file doesn't turn Cassandra's on). MongoDB and the rest: on
 *  with an SRV record or a certificate. */
export const draftTls = (d: ConnDraft, savedRest: boolean): TlsMode =>
  d.tls || tlsDefault(d.engine, { port: Number(d.port) || undefined, srv: d.srv, sslCa: d.sslCa, tlsCert: d.tlsCert }, savedRest);

/** The fields as the URL field builds its URL from them (connUrl). tls: TLS as it will be (draftTls); the URL says
 *  only on or off, and SQL Server's and Oracle's strings the mode. A REST engine signed in with an API key or nothing
 *  writes no user. */
export const urlParts = (d: ConnDraft, tls: TlsMode): UrlParts => ({
  engine: d.engine,
  host: d.host,
  port: d.port,
  user: addrOf(d.engine) === "rest" && d.auth !== "basic" ? "" : d.user,
  database: d.database,
  file: d.file,
  sslMode: d.sslMode,
  srv: d.srv,
  authSource: d.authSource,
  replicaSet: d.replicaSet,
  readPref: d.readPref,
  tls: tls !== "off",
  prefix: d.pathPrefix,
  instance: d.instance,
  tlsMode: tls,
  readIntent: d.readIntent,
  readOnly: d.readOnly,
  oracleSid: d.oracleSid,
  descriptor: d.descriptor,
});

/** What Save and Test send of a connection's secrets (connSecret) */
export interface ConnSecret {
  /** the password Save stores: null keeps the keychain's, "" stores none */
  save: string | null;
  /** the password Test signs in with: null, none */
  test: string | null;
  /** DynamoDB's session token Save stores: null keeps the keychain's, "" clears it */
  sessionSave: string | null;
  /** DynamoDB's session token Test signs in with: null uses the keychain's (if saved) */
  sessionTest: string | null;
}

/**
 * What Save and Test send of a connection's secrets, from the fields as d has them. conn: the connection being
 * edited; password: the Password field as typed (an edit starts it empty, Unchanged).
 *
 * Save: a new connection without a password stores none; an edit keeps the keychain's when the field is empty. A file
 * on this Mac (SQLite, DuckDB) has no password, so nothing changes in the keychain. DynamoDB with a profile keeps no
 * secret: one kept from an access key goes. Test: a DynamoDB profile signs in with no secret of ypacapy's.
 *
 * The session token (Rust keeps it in the keychain, never on Conn: null keeps it, "" deletes it): a profile has none,
 * so one kept from an access key goes; on an edit, a new secret typed without a token drops the old secret's token.
 */
export function connSecret(d: ConnDraft, o: { conn?: Conn; password: string }): ConnSecret {
  const { conn, password } = o;
  const addr = addrOf(d.engine);
  const aws = addr === "aws";
  const profile = aws && d.awsAuth !== "keys";
  const keptKeys = conn?.awsAuth === "keys";
  const typedToken = d.sessionToken.trim();
  return {
    save: addr === "file" ? null : profile ? (conn ? (keptKeys ? "" : null) : "") : password || (conn ? null : ""),
    test: profile ? null : password || null,
    sessionSave: !aws ? null : profile ? (conn && keptKeys ? "" : null) : typedToken || (conn && password ? "" : null),
    sessionTest: !aws || profile ? null : typedToken || null,
  };
}

/**
 * What a URL typed into the dialog changes in the fields, d being the fields as they were (its engine the one picked
 * before the URL; the URL's own engine is picked apart). null: an http(s) URL on an engine that has none, which
 * changes nothing. A pathPrefix in the patch: the URL is a REST engine's address, so the Cloud ID goes.
 */
export function urlPatch(p: Partial<UrlParts>, d: ConnDraft): Partial<ConnDraft> | null {
  // the engine's own fields, then what every server URL has; a file (SQLite, DuckDB) has only its own
  const f: Partial<ConnDraft> = { ...(p.engine && connSpec(p.engine).url?.fields?.(p)) };
  if (addrOf(p.engine) === "file") return f;
  // http(s)://: Elasticsearch, OpenSearch or Qdrant's address with its path prefix; on another engine it is not one
  if (p.prefix !== undefined) {
    if (addrOf(d.engine) !== "rest" && addrOf(p.engine) !== "rest") return null;
    f.pathPrefix = p.prefix;
  }
  // rediss:// or https:// (Redis, ClickHouse, the REST engines): TLS on; a TLS mode picked before stays when the
  // scheme agrees
  if (p.tls !== undefined && !p.tlsMode) f.tls = p.tls ? (d.tls === "insecure" ? "insecure" : "on") : "off";
  // a connection string that carries no user (Oracle's Easy Connect) keeps the User typed
  const user = p.user ?? (connSpec(p.engine ?? d.engine).url?.noUser ? d.user : "");
  return { ...f, user, host: p.host ?? "", port: p.port ?? "", database: p.database ?? "", ...(p.sslMode ? { sslMode: p.sslMode } : {}) };
}

/** What a connection saves of where its server is, by its spec's addr: its own fields after these. o: buildConn's;
 *  cloudOn: the Cloud ID stands in for Host and Port */
const addressOf: Record<Addr, (d: ConnDraft, o: { tls: TlsMode }, cloudOn: boolean) => Partial<Conn>> = {
  // a file on this Mac (SQLite, DuckDB): no host, password or network
  file: (d, o) => ({ file: d.file.trim(), ...connSpec(d.engine).own?.(d, o.tls) }),
  // AWS signs it in (DynamoDB): no host, port or database, only its own fields
  aws: (d, o) => ({ connectTimeout: optNum(d.connectTimeout), ...connSpec(d.engine).own?.(d, o.tls) }),
  rest: (d, o, cloudOn) => ({
    host: d.host.trim() || "localhost",
    port: Number(d.port) || PORTS[d.engine],
    user: d.auth === "basic" ? d.user.trim() || undefined : undefined,
    auth: d.auth === "basic" ? undefined : d.auth,
    // the Cloud ID's address is https; a cluster's own is what TLS says (written even when off: missing reads as off)
    tls: o.tls,
    sslCa: optStr(d.sslCa),
    tlsCert: optStr(d.tlsCert),
    cloudId: cloudOn ? optStr(d.cloudId) : undefined,
    pathPrefix: optStr(d.pathPrefix.replace(/^\/+|\/+$/g, "")),
    connectTimeout: optNum(d.connectTimeout),
  }),
  net: (d, o) => {
    const spec = connSpec(d.engine);
    return {
      host: d.host.trim() || "localhost",
      // SQL Server: a named instance without a port asks SQL Server Browser for it
      port: portless(d.engine, { srv: d.srv, instance: d.instance, port: d.port }) ? undefined : Number(d.port) || PORTS[d.engine],
      database: d.database.trim() || undefined,
      user: d.user.trim() || undefined,
      // missing reads as Prefer; an engine with its own (Supabase: Require) always says it
      sslMode: d.sslMode === "prefer" && !spec.sslMode ? undefined : d.sslMode,
      sslCa: optStr(d.sslCa),
      appName: spec.appName ? optStr(d.appName) : undefined,
      connectTimeout: optNum(d.connectTimeout),
      ...spec.own?.(d, o.tls),
    };
  },
};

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
    ...addressOf[spec.addr](d, o, cloudOn),
    // a file on this Mac and AWS's HTTPS have nothing to tunnel
    ssh: spec.addr === "file" || spec.addr === "aws" ? undefined : sshOf(d.ssh),
  };
}

/** The fields Review's note names on their own, in the form's order, with their label */
const REVIEW_FIELDS: [keyof ConnDraft, string][] = [["name", "Name"], ["color", "Color"], ["group", "Group"], ["engine", "Engine"], ["file", "File"], ["host", "Host"], ["port", "Port"], ["user", "User"]];

/**
 * What Review on the import list changed, as the note and the list's row say it: "Name", "Host", "Password", the
 * database field by its label (dbLabel: "Database", "Service name"), and "other settings" for anything else in the
 * form (the Options, SSL and Advanced tabs, an engine's own fields). Empty: it's the clipboard's values still.
 * origin: the form as the clipboard filled it; passwordChanged: the Password field differs from the clipboard's.
 */
export function reviewChanges(origin: ConnDraft, d: ConnDraft, passwordChanged: boolean, dbLabel: string): string[] {
  const out = REVIEW_FIELDS.filter(([k]) => d[k] !== origin[k]).map(([, l]) => l);
  if (passwordChanged) out.push("Password");
  if (d.database !== origin.database) out.push(dbLabel);
  const named = new Set<keyof ConnDraft>([...REVIEW_FIELDS.map(([k]) => k), "database"]);
  const rest = (x: ConnDraft) => JSON.stringify(Object.keys(x).filter((k) => !named.has(k as keyof ConnDraft)).sort().map((k) => [k, x[k as keyof ConnDraft]]));
  if (rest(d) !== rest(origin)) out.push("other settings");
  return out;
}
