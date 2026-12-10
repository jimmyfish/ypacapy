// Import from the clipboard, groups into candidates: a group's keys (and its URL) as one connection, and its name

import type { Conn, Engine, SslMode } from "../../types";
import type { ImportCandidate, ImportKey, MissingField } from "../connImport";
import { addrOf, connSpec, portless } from "../connSpec";
import { ENGINE_NAME, PORTS } from "../caps";
import { family } from "../engines";
import { myWire } from "../sql";
import { readUrl, urlish, dbUrl, type Entry, type Parts } from "./readers";
import { DB_WORDS, GENERIC, GLUE_TAIL, IFFY, LABEL, NOT_DB, PORT_ENGINE, PREFIX_ENGINE, engineOf, glued, words, type Field, type KeyInfo } from "./vocab";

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
/** TLS is an SSL mode (its TLS tab is sslMode's; no engine yet reads as PostgreSQL's); the rest turn TLS on or off */
const sslModeTls = (e: Engine | null | undefined) => e === null || (!!e && connSpec(e).tlsPanel.kind === "sslMode");

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const isIp = (h: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":");
const localish = (h: string) => /^(localhost|127\.0\.0\.1|::1|0\.0\.0\.0|host\.docker\.internal)$/i.test(h);

interface Built {
  cand: ImportCandidate;
  used: Entry[];
}

export function buildGroup(entries: Entry[], infos: KeyInfo[], bare = false): Built | null {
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
  const fileEngine = addrOf(keyEngine) === "file";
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
    if (url.http && connSpec(engine).read?.http && url.explicitPort) why = `port ${url.parts.port}${where}`;
    else if (url.http && (engine === keyEngine || engine === prefixEngine)) why = keyEngine ? `${got.engine!.e.key} is ${got.engine!.e.value}` : prefixWhy(prefix, pw!);
    else if (url.http) why = `${url.parts.host}${where}`;
    else if (!url.scheme) why = `SQL Server connection string${k ? where : ""}`;
    else why = `${url.scheme}://${where}`;
    if (url.parts.tls && !url.http) why += ", so TLS on";
    else if (url.http && url.parts.tls) why += `, https${where}, so TLS on`;
    if (url.parts.note) notes.url = url.parts.note;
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
  const fileEng = addrOf(engine) === "file";
  // DynamoDB: no host, port or database. DYNAMODB_ENDPOINT (a URL, or a host and port) is DynamoDB Local's endpoint;
  // the region, profile and access key come from the AWS_ keys around it (connImport's awsKeys)
  const aws = addrOf(engine) === "aws";
  for (const { e, info } of iffy) {
    const ok =
      info.word === "NAME" ? (has("host") || !!url) && !got.database
      : info.word === "SECRET" ? !got.password && (["host", "port", "user", "database", "url"] as Field[]).some(has)
      : info.word === "SCHEMA" ? myWire(engine) && !got.database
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
  } else if (aws) {
    const port = got.port ? validPort(val("port")) : undefined;
    const endpoint = url ? val("url").trim() : host ? `http://${host}${port ? `:${port}` : ""}` : "";
    if (endpoint) conn.endpoint = endpoint;
  } else {
    if (host) conn.host = host;
    else if (docker) conn.host = "localhost";
    const port = url?.explicitPort ? validPort(p.port ?? "") : got.port ? validPort(val("port")) : validPort(p.port ?? "");
    if (port !== undefined) conn.port = port;
    else if (engine && PORTS[engine] && !portless(engine, p)) conn.port = PORTS[engine];
    if (database && !(engine && family(engine).rest)) conn.database = database;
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
  if (p.oracleSid) conn.oracleSid = true;
  if (p.descriptor) conn.descriptor = p.descriptor;
  if (p.prefix) conn.pathPrefix = p.prefix.replace(/^\/+|\/+$/g, "") || undefined;
  if (p.tlsMode) conn.tls = p.tlsMode;
  else if (p.tls !== undefined) conn.tls = p.tls ? "on" : "off";
  if (got.tls && !got.tls.e.nullish) {
    const t = val("tls").trim().toLowerCase();
    const mode = SSL_WORDS[t];
    if (sslModeTls(engine)) {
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
    // DynamoDB's URL or host is its endpoint; its database, user and password aren't keys it takes from here
    if (aws && f !== "url" && f !== "host" && f !== "port" && f !== "engine") return;
    const to = aws && f !== "engine" ? "Endpoint" : LABEL[f];
    if (!byEntry.has(g.e)) byEntry.set(g.e, { to, note: notes[f] ?? (g.value && f === "host" && hp ? "with the port" : undefined) });
  });
  for (const e of entries) {
    const k = byEntry.get(e);
    if (!k) continue;
    used.push(e);
    keys.push({ key: e.key, to: k.to, ...(k.note ? { note: k.note } : {}) });
  }

  const missing: MissingField[] = [];
  if (!engine) missing.push("engine");
  if (fileEng) {
    if (!conn.file) missing.push("file");
  } else if (!aws) {
    if (!conn.host) missing.push("host");
    if (conn.port === undefined && !engine) missing.push("port");
  }
  const lines = [...new Set(used.flatMap((e) => [...e.ctx, ...e.lines]))].sort((a, b) => a - b);
  // DynamoDB's secret is an AWS key's, found beside it (connImport's awsKeys), never a DB_PASSWORD
  if (aws) {
    password = undefined;
    passwordNote = undefined;
  }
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
export function nameOf(c: ImportCandidate): string {
  let ws = words(c.prefix).map((x) => x.w);
  // a whole key as the prefix (ORDERS_MONGODBCONFIG_CONNECTIONURI, a URL found by its value): its last word is the field
  if (c.keys.length === 1 && c.keys[0].key === c.prefix && ws.length > 1) ws = ws.slice(0, -1);
  // glued words keep what isn't the database word: REPORTINGDATASOURCES is REPORTING, REDISCONFIG is nothing
  ws = ws.flatMap((w) => {
    const g = glued(w);
    if (!g?.rest) return [w];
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
