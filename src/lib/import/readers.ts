// Import from the clipboard, reading: every format turns into entries (a key, its value, the lines it came from), in
// text order. And the URLs in the values.

import type { Engine } from "../../types";
import { ADO_SERVER, GEN_URL, MSSQL_JDBC, parseUrl, type UrlParts } from "../connUrl";
import { PORTS } from "../caps";
import { family } from "../engines";

/** one key and its value as the text holds it */
export interface Entry {
  key: string;
  /** the key split into a path: one part for KEY=value, more for database.host */
  path: string[];
  value: string;
  /** the value as written, for a note ("null", "\"\"") */
  raw: string;
  /** null, NULL, "", '' or nothing: no value */
  nullish: boolean;
  /** the lines the key and its value are on */
  lines: number[];
  /** the lines of the parents it sits under (YAML's database:, JSON's "database": {) */
  ctx: number[];
}

const KEYISH = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
export const UPPER_KEY = /^[A-Z][A-Z0-9_]*$/;

export function entry(key: string, value: string, raw: string, quoted: boolean, lines: number[], ctx: number[] = [], path?: string[]): Entry {
  // ${VAR:-default} (docker-compose): the default is the value
  const dflt = /^\$\{[A-Za-z_][A-Za-z0-9_]*:?-([^}]*)\}$/.exec(value);
  const v = dflt ? dflt[1] : value;
  const nullish = v === "" || (!quoted && /^(null|~)$/i.test(v));
  return { key, path: path ?? (key.includes(".") ? key.split(".").filter(Boolean) : [key]), value: nullish ? "" : v, raw, nullish, lines, ctx };
}

/** where a quote closes in s (a backslash escapes in double quotes), -1 when it doesn't */
function closeAt(s: string, q: string): number {
  for (let i = 0; i < s.length; i++) {
    if (q === '"' && s[i] === "\\") i++;
    else if (s[i] === q) return i;
  }
  return -1;
}

/** a scalar with its quotes taken off and an unquoted ` # comment` dropped */
function scalar(v: string): { value: string; raw: string; quoted: boolean } {
  const t = v.trim();
  const q = t[0];
  if (q === '"' || q === "'") {
    const end = closeAt(t.slice(1), q);
    const inner = end < 0 ? t.slice(1) : t.slice(1, end + 1);
    const value = q === '"' ? inner.replace(/\\(["\\])/g, "$1") : inner.replace(/''/g, "'");
    return { value, raw: q + inner + q, quoted: true };
  }
  const value = t.replace(/(^|\s+)#.*$/, "").trim();
  return { value, raw: value, quoted: false };
}

/** .env: KEY=value, export KEY=value, quotes (a quoted value may run over lines), # comments */
export function readEnv(lines: string[]): Entry[] {
  const out: Entry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(t);
    if (!m) continue;
    const used = [i];
    let rest = m[2];
    const q = rest[0];
    if ((q === '"' || q === "'") && closeAt(rest.slice(1), q) < 0) {
      // a quoted value over several lines (a key file): read on to its closing quote
      while (i + 1 < lines.length && closeAt(rest.slice(1), q) < 0) {
        i++;
        used.push(i);
        rest += "\n" + lines[i];
      }
    }
    const s = scalar(rest);
    out.push(entry(m[1], s.value, s.raw, s.quoted, used));
  }
  return out;
}

/** a YAML line without its comment (a # after a space, outside quotes) */
function yamlLine(t: string): string {
  let q = "";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === q) q = "";
    } else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(t[i - 1]))) return t.slice(0, i).trimEnd();
  }
  return t;
}

/** YAML, as config snippets use it: maps nested by indentation (flattened to database.host), flat KEY: value,
 *  and lists of KEY=value (docker-compose's environment:). Block scalars are skipped. */
export function readYaml(lines: string[]): Entry[] {
  const out: Entry[] = [];
  const stack: { indent: number; key: string; line: number }[] = [];
  // anchors (default: &default) and where they merge in (<<: *default), for Rails' database.yml
  const anchors = new Map<string, string[]>();
  const merges: { into: string[]; from: string; line: number; ctx: number[] }[] = [];
  let block = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const indent = /^\s*/.exec(line)![0].length;
    if (block >= 0) {
      if (indent > block) continue;
      block = -1;
    }
    let t = yamlLine(line.trim());
    if (!t || t === "---" || t === "...") continue;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const ctx = stack.map((s) => s.line);
    const parents = stack.map((s) => s.key);
    let at = indent;
    if (t === "-" || t.startsWith("- ")) {
      t = t.slice(1).trim();
      at = indent + 2;
      const kv = /^([A-Za-z_][A-Za-z0-9_.-]*)=(.*)$/.exec(scalar(t).value);
      if (kv) {
        const s = scalar(kv[2]);
        out.push(entry(kv[1], s.value, s.raw, s.quoted, [i], ctx));
        continue;
      }
      if (!t) continue;
    }
    const m = /^("[^"]*"|'[^']*'|[^\s:#"'][^:#]*?)\s*:(?:\s+(.*))?$/.exec(t);
    if (!m) continue;
    const key = m[1].replace(/^["']|["']$/g, "").trim();
    const v = (m[2] ?? "").trim();
    // a parent (database:), also one with an anchor (default: &default)
    if (!v || /^&\S+$/.test(v)) {
      if (v) anchors.set(v.slice(1), [...parents, key]);
      stack.push({ indent: at, key, line: i });
      continue;
    }
    if (key === "<<" && /^\*\S+$/.test(v)) {
      merges.push({ into: parents, from: v.slice(1), line: i, ctx });
      continue;
    }
    if (/^[|>][-+0-9]*$/.test(v)) {
      block = indent;
      continue;
    }
    if (key === "<<" || /^[[{]/.test(v)) continue;
    const s = scalar(v);
    // an env var's name (POSTGRES_USER: ops under environment:) stands alone; anything else hangs off its parents
    const path = UPPER_KEY.test(key) ? [key] : [...parents, ...key.split(".")].filter(Boolean);
    out.push(entry(path.join("."), s.value, s.raw, s.quoted, [i], ctx, path));
  }
  // what an anchor holds, copied in where it merges, unless the map sets it itself
  for (const m of merges) {
    const from = anchors.get(m.from);
    if (!from) continue;
    const own = new Set(out.filter((e) => e.path.length === m.into.length + 1 && m.into.every((k, j) => e.path[j] === k)).map((e) => e.path[m.into.length]));
    for (const e of out.slice()) {
      if (e.path.length !== from.length + 1 || !from.every((k, j) => e.path[j] === k) || own.has(e.path[from.length])) continue;
      out.push({ ...e, path: [...m.into, e.path[from.length]], lines: [m.line], ctx: m.ctx });
    }
  }
  return out;
}

/** JSON: Infisical's export ([{ key, value }] or secretKey/secretValue), a flat object, or nested objects */
export function readJson(data: unknown, lines: string[]): Entry[] {
  const out: Entry[] = [];
  let cur = 0;
  const find = (needle: string, from = cur): number => {
    for (let i = from; i < lines.length; i++) if (lines[i].includes(needle)) return i;
    for (let i = 0; i < from && i < lines.length; i++) if (lines[i].includes(needle)) return i;
    return -1;
  };
  const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o);
  const text = (v: unknown): { value: string; raw: string; quoted: boolean } | null =>
    v === null ? { value: "null", raw: "null", quoted: false } : typeof v === "string" ? { value: v, raw: v === "" ? '""' : v, quoted: true } : typeof v === "number" || typeof v === "boolean" ? { value: String(v), raw: String(v), quoted: false } : null;
  const kvRow = (o: unknown) => isObj(o) && (typeof o.key === "string" || typeof o.secretKey === "string");
  const walk = (node: unknown, path: string[], ctx: number[]) => {
    if (Array.isArray(node)) {
      if (!node.length || !node.every(kvRow)) return;
      for (const o of node as Record<string, unknown>[]) {
        const key = String(o.key ?? o.secretKey);
        const s = text(o.value ?? o.secretValue ?? null);
        if (!s || !KEYISH.test(key)) continue;
        const li = find(JSON.stringify(key));
        const used: number[] = [];
        if (li >= 0) {
          used.push(li);
          cur = li + 1;
          if (s.value) {
            const vi = find(JSON.stringify(s.value).slice(1, -1), li);
            if (vi >= 0 && vi !== li && vi <= li + 3) {
              used.push(vi);
              cur = vi + 1;
            }
          }
        }
        out.push(entry(key, s.value, s.raw, s.quoted, used, ctx));
      }
      return;
    }
    if (!isObj(node)) return;
    for (const [k, v] of Object.entries(node)) {
      const li = find(JSON.stringify(k));
      if (li >= 0) cur = li + 1;
      if (Array.isArray(v) || isObj(v)) {
        walk(v, UPPER_KEY.test(k) ? [k] : [...path, k], li >= 0 ? [...ctx, li] : ctx);
        continue;
      }
      const s = text(v);
      if (!s) continue;
      const p = UPPER_KEY.test(k) ? [k] : [...path, ...k.split(".")].filter(Boolean);
      out.push(entry(p.join("."), s.value, s.raw, s.quoted, li >= 0 ? [li] : [], ctx, p));
    }
  };
  walk(data, [], []);
  return out;
}

/** Infisical's table as copied: KEY<tab>value per line, or a key line then its value line */
export function readRows(lines: string[], alternating: boolean): Entry[] {
  const out: Entry[] = [];
  if (alternating) {
    const idx = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
    for (let j = 0; j + 1 < idx.length; j += 2) {
      const s = scalar(lines[idx[j + 1]]);
      out.push(entry(lines[idx[j]].trim(), s.value, s.raw, s.quoted, [idx[j], idx[j + 1]]));
    }
    return out;
  }
  lines.forEach((l, i) => {
    const cells = l.split("\t");
    if (cells.length < 2) return;
    const key = cells[0].trim();
    if (!KEYISH.test(key) || (key.toLowerCase() === "key" && cells[1].trim().toLowerCase() === "value")) return;
    const s = scalar(cells[1]);
    out.push(entry(key, s.value, s.raw, s.quoted, [i]));
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// URLs: parseUrl's, plus what it leaves out (jdbc:, +driver schemes)

export type Parts = Partial<UrlParts> & { password?: string; note?: string };

interface UrlRead {
  parts: Parts;
  /** the scheme as the value wrote it, without jdbc: (postgresql, rediss, https, "" for SQL Server's string) */
  scheme: string;
  /** the URL said the port (parseUrl fills a default one in) */
  explicitPort: boolean;
  http: boolean;
}

/** SQL Server's connection string with a port after the server (Server=host,1433) */
const ADO_PORT = new RegExp(ADO_SERVER.source + String.raw`[^;]*,\s*\d+`, ADO_SERVER.flags);

const DB_SCHEMES = /^(postgres(ql)?|postgis|pgsql|cockroachdb|crdb|mysql|mariadb|mongodb(\+srv)?|rediss?|valkeys?|clickhouses?|ch|sqlserver|mssql|cassandra|scylla|sqlite|duckdb)$/i;

/** a value that reads as a connection URL (or SQL Server's connection string) */
export function urlish(v: string): boolean {
  const t = v.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^(jdbc|sqlite|duckdb):/i.test(t) || (t.includes(";") && ADO_SERVER.test(t));
}

/** a URL whose scheme is a database's (not http, which is any web address too) */
export function dbUrl(v: string): boolean {
  const t = v.trim().replace(/^jdbc:/i, "");
  const s = /^([a-z][a-z0-9.-]*)(\+[a-z0-9.-]+)?:/i.exec(t);
  return (!!s && DB_SCHEMES.test(s[1] + (/^\+srv$/i.test(s[2] ?? "") ? "+srv" : ""))) || (t.includes(";") && ADO_SERVER.test(t));
}

export function readUrl(raw: string, hint: Engine | null): UrlRead | null {
  let v = raw.trim();
  const jdbc = /^jdbc:/i.test(v);
  if (jdbc) v = v.slice(5);
  const sm = /^([a-z][a-z0-9.-]*)(\+[a-z0-9.-]+)?:\/\//i.exec(v);
  let scheme = sm ? sm[1].toLowerCase() : /^(sqlite|duckdb):/i.test(v) ? v.split(":")[0].toLowerCase() : "";
  if (sm) {
    // postgresql+asyncpg://, mysql+pymysql://: the driver part goes; mongodb+srv:// stays
    const srv = scheme === "mongodb" && /^\+srv$/i.test(sm[2] ?? "");
    if (srv) scheme = "mongodb+srv";
    const base = ({ postgis: "postgresql", pgsql: "postgresql", crdb: "cockroachdb" } as Record<string, string>)[scheme] ?? (srv ? "mongodb+srv" : scheme);
    v = base + v.slice(sm[0].length - 3);
  }
  const authority = (v.split("://")[1] ?? "").split(/[/?;]/)[0];
  const hostPart = authority.slice(authority.lastIndexOf("@") + 1);
  let explicitPort = /:\d+(,|$)/.test(hostPart);
  // SQL Server, JDBC's way (sqlserver://host[\instance][:port];…): the port is the one after the host or instance
  const ss = MSSQL_JDBC.exec(v);
  if (ss) explicitPort = !!ss[3];
  const current: Engine = hint === "clickhouse" || hint === "mariadb" ? hint : "postgres";
  const parts = parseUrl(v, current);
  if (!parts) return null;
  const http = /^https?$/.test(scheme);
  if (http && !parts.engine && hint && family(hint).rest) {
    parts.engine = hint;
    if (hint === "qdrant" && !explicitPort) parts.port = String(PORTS.qdrant);
  }
  if (!sm && parts.engine === "mssql") explicitPort = ADO_PORT.test(v);
  // clickhouse://, cassandra://, sqlserver://user@host: the scheme as written, without jdbc:
  const own = !ss && GEN_URL.test(v);
  return { parts, scheme: (jdbc && !own ? "jdbc:" : "") + (ss ? "sqlserver" : scheme), explicitPort, http };
}
