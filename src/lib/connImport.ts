// Import from the clipboard: finds connections in copied text. Reads .env lines (export, quotes, # comments),
// YAML (nested or flat), key and value rows as Infisical's web table copies them (KEY<tab>value), Infisical's JSON
// export ([{ key, value }]) and flat JSON objects, and connection URLs on their own or as any of those values.
// Keys are grouped by what comes before the part that names a field: DB_HOST and DB_PORT under DB_,
// SOURCE_DB_PASSWORD under SOURCE_DB_, database.host under database. Pure: no clipboard, no store.
// The readers are in import/readers.ts, the key words in import/vocab.ts, a group as a candidate in import/group.ts.

import type { Conn, Engine, SecurityLevel } from "../types";
import { PORTS, caps } from "./caps";
import { buildConn, draftTls, newDraft, type ConnDraft } from "./connDraft";
import { addrOf } from "./connSpec";
import { UPPER_KEY, entry, readEnv, readJson, readRows, readUrl, readYaml, urlish, type Entry } from "./import/readers";
import { keyInfo, type KeyInfo } from "./import/vocab";
import { buildGroup, nameOf } from "./import/group";

/** Which shape the text had. label is what the dialog says ("Laravel .env", "YAML", "key and value rows"). */
export type ImportFormat = "env" | "yaml" | "rows" | "json" | "url";

/** One key a connection used, for the "Show keys" list: the key, the field it filled, an optional why */
export interface ImportKey {
  key: string;
  /** the field's label as the form shows it: Engine, Host, Port, Database, User, Password, URL, File */
  to: string;
  /** e.g. "mysql means MySQL", "null means none" */
  note?: string;
}

/** A field a candidate should have and didn't find */
export type MissingField = "engine" | "file" | "host" | "port" | "database" | "user" | "password";
/** a missing field in the words the form uses */
export const MISSING_LABEL: Record<MissingField, string> = { engine: "the engine", file: "the file", host: "Host", port: "Port", database: "Database", user: "User", password: "Password" };

/** One connection found in the text */
export interface ImportCandidate {
  /** suggested name: the prefix in lower case (source, target, analytics), or the database name for a generic prefix
   * (DB_, DATABASE_, POSTGRES_, MYSQL_, REDIS_…; then the engine's word when there is no database) */
  name: string;
  /** null: couldn't tell; the row can't be saved before Review picks one */
  engine: Engine | null;
  /** why this engine, in a few words: "DB_CONNECTION is mysql", "port 3306", "rediss:// in REDIS_URL, so TLS on" */
  why: string;
  /** the fields it found, as a Conn holds them: host, port, database, user, file, srv, authSource, sslMode, tls… */
  conn: Partial<Conn>;
  /** undefined or "": no password (a missing key, an empty value, or null) */
  password?: string;
  /** DynamoDB with temporary keys: the session token, stored in the keychain (never on Conn) */
  sessionToken?: string;
  /** why there is no password when a key said so: "REDIS_PASSWORD=null means none" */
  passwordNote?: string;
  /** the prefix as written: "DB_", "SOURCE_DB_", "database", "" for a bare URL */
  prefix: string;
  keys: ImportKey[];
  /** fields it should have and didn't find; MISSING_LABEL has the words the form uses */
  missing: MissingField[];
  /** indexes into ImportResult.lines this connection was read from */
  lines: number[];
}

export interface ImportResult {
  format: ImportFormat;
  /** ".env", "Laravel .env", "YAML", "key and value rows", "JSON", "URL" */
  label: string;
  /** the text as lines, for the Clipboard text view */
  lines: string[];
  /** for each line: the index of the candidate it went to, or -1 when it wasn't used */
  lineTo: number[];
  /** for each line: the secret value in it (a password, an API key, anything under a key that reads as secret:
   * PASSWORD, PASS, PWD, SECRET, TOKEN, KEY), so the view can show it as dots. "" when there is none */
  lineSecret: string[];
  candidates: ImportCandidate[];
  /** keys that were read but didn't go to any connection (APP_KEY, MAIL_HOST) */
  unused: string[];
}

// ---------------------------------------------------------------------------------------------------------------

/** Reads the text. Never throws: text that holds no connection gives an empty candidates list. */
export function parseImport(text: string): ImportResult {
  const norm = (text ?? "").replace(/\r\n?/g, "\n");
  const lines = norm.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const result: ImportResult = { format: "env", label: ".env", lines, lineTo: lines.map(() => -1), lineSecret: lines.map(() => ""), candidates: [], unused: [] };
  try {
    read(norm, result);
  } catch {
    // a reader tripped on something odd: what it found so far stands
  }
  return result;
}

function read(norm: string, r: ImportResult) {
  const { lines } = r;
  const as = (format: ImportFormat, label: string) => {
    r.format = format;
    r.label = label;
  };
  const body = lines.map((l, i) => ({ l: l.trim(), i })).filter((x) => x.l && !x.l.startsWith("#") && !x.l.startsWith("//"));
  if (!body.length) return;

  // a bare URL (or one per line)
  const bareUrl = (l: string) => {
    const v = l.replace(/^["']|["']$/g, "");
    return urlish(v) && (!/\s/.test(v) || !/:\/\//.test(v)) && !!readUrl(v, null);
  };
  if (body.every((x) => bareUrl(x.l))) {
    as("url", "URL");
    for (const x of body) {
      const e = entry("", x.l.replace(/^["']|["']$/g, ""), x.l, true, [x.i]);
      r.lineSecret[x.i] = readUrl(e.value, null)?.parts.password ?? "";
      addGroup(r, [e], [{ gid: "", prefix: "", words: [], field: "url", word: "URL", docker: false, root: false, secret: false }], true);
    }
    for (const c of r.candidates) c.keys = [];
    return finish(r, []);
  }

  let entries: Entry[] = [];
  const t = norm.trim();
  let json: unknown;
  if (/^[[{]/.test(t)) {
    try {
      json = JSON.parse(t);
    } catch {
      json = undefined;
    }
  }
  const tabRows = body.filter((x) => /^[A-Za-z_][A-Za-z0-9_.-]*\t/.test(lines[x.i].trimStart())).length;
  const envRows = body.filter((x) => /^(export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=/.test(x.l)).length;
  // lines inside a quoted .env value that runs over lines (KEY='{ "a": 1 }' as JSON) aren't YAML rows
  const inEnvValue = new Set(envRows ? readEnv(lines).flatMap((e) => e.lines.slice(1)) : []);
  const yamlRows = body.filter((x) => !inEnvValue.has(x.i) && /^(-\s|-$|("[^"]*"|'[^']*'|[^\s:#=][^:#=]*?)\s*:(\s|$))/.test(x.l)).length;
  const nonEmpty = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
  const alternating = nonEmpty.length >= 2 && nonEmpty.length % 2 === 0 && nonEmpty.every((i, j) => j % 2 === 1 || (UPPER_KEY.test(lines[i].trim()) && lines[i].includes("_")));
  if (json !== undefined && typeof json === "object" && json !== null) {
    as("json", "JSON");
    entries = readJson(json, lines);
  } else if (tabRows && tabRows * 2 >= body.length) {
    as("rows", "key and value rows");
    entries = readRows(lines, false);
  } else if (alternating && !envRows) {
    as("rows", "key and value rows");
    entries = readRows(lines, true);
  } else if (yamlRows > envRows) {
    as("yaml", "YAML");
    entries = readYaml(lines);
  } else {
    entries = readEnv(lines);
    const laravel = entries.some((e) => e.key === "APP_KEY" || e.key === "DB_CONNECTION");
    as("env", laravel ? "Laravel .env" : ".env");
  }

  // secrets, line by line, so the view can show them as dots
  const infos = entries.map(keyInfo);
  entries.forEach((e, i) => {
    let secret = infos[i].secret ? e.value : "";
    if (!secret && urlish(e.value)) {
      const u = readUrl(e.value, null);
      secret = u?.parts.password ?? "";
    }
    if (!secret) return;
    const parts = secret.split("\n");
    const vl = e.lines.length > 1 && parts.length === 1 ? [e.lines[e.lines.length - 1]] : e.lines;
    vl.forEach((li, j) => {
      if (!r.lineSecret[li] && parts[j]) r.lineSecret[li] = parts[j];
    });
  });

  // groups, in the order they first show up
  const groups = new Map<string, number[]>();
  entries.forEach((_, i) => {
    const g = infos[i].gid;
    groups.set(g, [...(groups.get(g) ?? []), i]);
  });
  // MONGODB_DB_NAME beside MONGODB_USERNAME: a DB_ group that holds only its NAME joins the group before it
  // (SOURCE_DB_NAME beside SOURCE_DB_HOST stays where it is)
  for (const [g, idx] of groups) {
    const parent = g.endsWith("_DB") ? groups.get(g.slice(0, -3)) : undefined;
    if (!parent || !idx.every((i) => infos[i].word === "NAME")) continue;
    parent.push(...idx);
    parent.sort((a, b) => a - b);
    groups.delete(g);
  }
  for (const idx of groups.values()) addGroup(r, idx.map((i) => entries[i]), idx.map((i) => infos[i]));
  awsKeys(r, entries);
  finish(r, entries);
}

/** The AWS keys a DynamoDB connection takes, by the key's last words: [what the form calls it, the words] */
const AWS_FIELDS = [
  ["Region", /(^|_)(DEFAULT_)?REGION$/],
  ["Profile", /(^|_)PROFILE$/],
  ["Access key ID", /(^|_)ACCESS_KEY_ID$/],
  ["Secret access key", /(^|_)SECRET_ACCESS_KEY$/],
  ["Session token", /(^|_)SESSION_TOKEN$/],
] as const;

/**
 * DynamoDB: its region, profile and access key are AWS's keys (AWS_REGION, AWS_PROFILE, AWS_ACCESS_KEY_ID…), not its
 * group's, so each DynamoDB candidate takes them from the whole text: its own prefix's first (DYNAMODB_REGION), then
 * AWS_'s, then any engine word's (DYNAMO_, DDB_). Both halves of an access key make it sign in with the key; a
 * profile, with the profile.
 */
function awsKeys(r: ImportResult, entries: Entry[]) {
  const words = caps("dynamodb").aliases.map((a) => a.toUpperCase());
  r.candidates.forEach((c, n) => {
    if (addrOf(c.engine) !== "aws") return;
    const own = c.prefix.toUpperCase();
    const rank = (k: string) => (own && k.startsWith(own) ? 0 : k.startsWith("AWS_") ? 1 : words.some((w) => k.startsWith(`${w}_`)) ? 2 : 3);
    const found = new Map<(typeof AWS_FIELDS)[number][0], Entry>();
    for (const [to, re] of AWS_FIELDS) {
      const e = entries
        .filter((x) => !x.nullish && x.value && re.test(x.key.toUpperCase()) && rank(x.key.toUpperCase()) < 3)
        .sort((a, b) => rank(a.key.toUpperCase()) - rank(b.key.toUpperCase()))[0];
      if (e) found.set(to, e);
    }
    const id = found.get("Access key ID");
    const secret = found.get("Secret access key");
    const keys = !!id && !!secret;
    if (!keys) {
      found.delete("Access key ID");
      found.delete("Secret access key");
      found.delete("Session token");
    } else found.delete("Profile");
    if (!found.size) return;
    const region = found.get("Region");
    const profile = found.get("Profile");
    if (region) c.conn.region = region.value.trim();
    if (profile) c.conn.awsProfile = profile.value.trim();
    if (keys) {
      c.conn.awsAuth = "keys";
      c.conn.user = id.value.trim();
      c.password = secret.value;
      const token = found.get("Session token");
      if (token) c.sessionToken = token.value.trim();
    }
    for (const [to, e] of found) {
      if (c.keys.some((k) => k.key === e.key)) continue;
      c.keys.push({ key: e.key, to });
      c.lines = [...new Set([...c.lines, ...e.lines])].sort((a, b) => a - b);
      for (const li of e.lines) if (r.lineTo[li] === -1) r.lineTo[li] = n;
    }
  });
}

/** a group as a candidate, when it is one; the lines it used point at it */
function addGroup(r: ImportResult, entries: Entry[], infos: KeyInfo[], bare = false) {
  const b = buildGroup(entries, infos, bare);
  if (!b) return;
  // the same connection under two keys (MONGODB_URI and MONGODB_CONNECTION_URI): one candidate holding both keys
  const same = r.candidates.findIndex((c) => sameConn(c, b.cand));
  if (same >= 0) {
    const c = r.candidates[same];
    c.keys.push(...b.cand.keys);
    c.lines = [...new Set([...c.lines, ...b.cand.lines])].sort((x, y) => x - y);
    for (const li of b.cand.lines) if (r.lineTo[li] === -1) r.lineTo[li] = same;
    return;
  }
  const n = r.candidates.length;
  r.candidates.push(b.cand);
  for (const li of b.cand.lines) if (r.lineTo[li] === -1) r.lineTo[li] = n;
}

/** two candidates that would save as the same connection: engine, every field and the password */
function sameConn(a: ImportCandidate, b: ImportCandidate): boolean {
  if (!a.engine || a.engine !== b.engine || (a.password ?? "") !== (b.password ?? "") || (a.sessionToken ?? "") !== (b.sessionToken ?? "")) return false;
  const ka = Object.keys(a.conn) as (keyof Conn)[];
  const kb = Object.keys(b.conn) as (keyof Conn)[];
  return ka.length === kb.length && ka.every((k) => a.conn[k] === b.conn[k]);
}

/** names (each its own), and the keys nothing used */
function finish(r: ImportResult, entries: Entry[]) {
  const taken = new Set<string>();
  const bases = r.candidates.map(nameOf);
  const count = (s: string) => bases.filter((x) => x === s).length;
  for (const [i, c] of r.candidates.entries()) {
    let base = bases[i];
    // CHAT_MONGO_ and CHAT_REDIS_ are both "chat": chat_mongo and chat_redis read better than chat and chat_2
    if (count(base) > 1 && c.engine && !base.split("_").includes(c.engine)) base = `${base}_${c.engine}`;
    let name = base;
    for (let k = 2; taken.has(name); k++) name = `${base}_${k}`;
    taken.add(name);
    c.name = name;
  }
  const usedKeys = new Set(r.candidates.flatMap((c) => c.keys.map((k) => k.key)));
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e.key || usedKeys.has(e.key) || seen.has(e.key)) continue;
    seen.add(e.key);
    r.unused.push(e.key);
  }
}

// ---------------------------------------------------------------------------------------------------------------

const hostKey = (h?: string) => {
  const s = (h ?? "").trim().toLowerCase();
  return !s || s === "127.0.0.1" || s === "::1" || s === "[::1]" ? "localhost" : s;
};

/** The connection already on Home that a candidate is: same engine, host, port, database and user (or same file) */
export function dupeOf(c: ImportCandidate, conns: Conn[]): Conn | undefined {
  const e = c.engine;
  if (!e) return undefined;
  if (addrOf(e) === "file") {
    const f = (c.conn.file ?? "").trim();
    return f ? conns.find((x) => x.engine === e && (x.file ?? "").trim() === f) : undefined;
  }
  // DynamoDB has no host: the same endpoint, region, profile and access key
  if (addrOf(e) === "aws") {
    const t = (s?: string) => (s ?? "").trim();
    return conns.find((x) => x.engine === e && t(x.endpoint) === t(c.conn.endpoint) && t(x.region) === t(c.conn.region) && t(x.awsProfile) === t(c.conn.awsProfile) && t(x.user) === t(c.conn.user));
  }
  const port = c.conn.port ?? PORTS[e];
  return conns.find(
    (x) =>
      x.engine === e &&
      hostKey(x.host) === hostKey(c.conn.host) &&
      (x.port ?? PORTS[e]) === port &&
      (x.database ?? "").trim() === (c.conn.database ?? "").trim() &&
      (x.user ?? "").trim() === (c.conn.user ?? "").trim(),
  );
}

/** A candidate as a new connection to save (id ""), with the colour and security level a new one gets.
 * Only for a candidate whose engine is known. It's built as the New connection form builds it when the import fills it
 * (lib/connDraft.ts), so it keeps every field the form keeps. */
export function toConn(c: ImportCandidate, color: number, level: SecurityLevel): Conn {
  const engine = c.engine;
  if (!engine) throw new Error("toConn: the candidate has no engine yet");
  const d = newDraft({ ...c.conn, name: c.name, engine }, { color, imported: true, missing: c.missing, level });
  // drop the fields left undefined, so the saved object stays small
  return dropUndefined(buildConn(d, { id: "", tls: draftTls(d, false), cloud: !!d.cloudId }));
}

/** o without its fields that are undefined */
function dropUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** What the New connection form opens with after an import: the one connection, and what the note under its head says */
export interface ImportSeed {
  cand: ImportCandidate;
  /** ImportResult.label: "from a Laravel .env" */
  label: string;
  /** ImportResult.unused, for the note's Not used row */
  unused: string[];
  /** opened from a row's Review on the import list: the form saves nothing, and its changes go back to the row */
  review?: ImportReview;
  /** a Review from a .ypacapy file (ImportConns): its name, said where the clipboard's Review says the clipboard */
  file?: string;
}

/** What Review on the import list kept for a row: the form as it was at Back to the list, not saved yet */
export interface ReviewKept {
  /** the form's fields, so the row's Review opens on them again */
  draft: ConnDraft;
  /** the Password field as it was */
  password: string;
  /** the connection the list's Save stores, built as the form's Save builds it (id "": a new one) */
  conn: Conn;
  /** the password that Save stores (connSecret's save): "" or null stores none */
  secret: string | null;
  /** the SSH key passphrase or password that Save stores (sshSecretOf's save): null stores none */
  sshSecret?: string | null;
  /** DynamoDB's session token that Save stores (connSecret's sessionSave): null stores none */
  sessionToken?: string | null;
  /** what differs from the clipboard's values, as reviewChanges words it: "Name", "Host" */
  changed: string[];
}

/** A row's Review on the import list (preview .hallmark/preview/connect.html?show=rv-shop) */
export interface ImportReview {
  /** the row's place in the list, from 1, and the list's length: "Connection 1 of 2 from the clipboard" */
  n: number;
  of: number;
  /** the colour the list drew the row's tile in; the form starts with it */
  color: number;
  /** what an earlier Review kept for this row: the form opens on it instead of the clipboard's values */
  kept?: ReviewKept;
  /** the next row's name, for "Review redis next"; none on the last row */
  nextName?: string;
  /** the form is leaving (it has closed itself first): what it kept goes to the row (null: nothing differs from the
   *  clipboard's values, so the row drops what it kept). next: open the next row's Review */
  leave: (kept: ReviewKept | null, next: boolean) => void;
}
