/**
 * The SQL editor's autocomplete: what fits at the caret, and the names that match what is typed.
 *
 * Nothing here queries the database. Table names come from the schema tree the sidebar already loaded;
 * columns come from the session's cache, which `loadColumns` fills with one catalog read per table.
 * A keystroke scans the statement around the caret and filters short lists in memory.
 */
import type { ColumnsEntry, Engine, TreeTable } from "../types";
import { estimate } from "./cells";
import { quoteIdent } from "./sql";
import { KEYWORDS, runs } from "./dialect";
import { caps } from "./caps";

/** a table the statement names, with its alias; `known` once it matches a loaded schema's table */
export interface Ref {
  schema: string;
  table: string;
  alias: string | null;
  known: boolean;
}

interface Base {
  /** the part of a name typed so far, and where it starts in the text */
  word: string;
  wordStart: number;
  /** the name before a dot: an alias, a table or a schema */
  qual: string | null;
  /** right after from, join, update, into or table */
  afterKw: boolean;
}

export type Ctx = (Base & { mode: "tables"; schema: string }) | (Base & { mode: "columns"; tables: Ref[] });

export interface Source {
  engine: Engine;
  /** the open schema: unqualified names live here */
  schema: string;
  /** every schema of the database, loaded or not */
  schemas: string[];
  /** a loaded schema's tables and views; undefined while it is not loaded */
  tables(schema: string): TreeTable[] | undefined;
  columns(schema: string, table: string): ColumnsEntry | undefined;
}

export interface Item {
  key: string;
  name: string;
  kind: "table" | "view" | "schema" | "column";
  /** column type, row estimate, "view" or "schema" */
  meta: string;
  /** the alias or table a column belongs to, when the statement names more than one */
  src?: string;
  primary?: boolean;
  /** what goes into the text, quoted when it has to be */
  insert: string;
}

export interface Suggest {
  head: { label: "Tables in" | "Columns of"; parts: { name: string; alias: string | null }[] };
  items: Item[];
  /** matches before the cut to MAX_ITEMS */
  total: number;
  /** tables whose columns are being read */
  waiting: string[];
  /** the schema named before the dot is not loaded yet */
  notLoaded: string | null;
  /** tables whose columns nobody asked for yet: the editor asks the store */
  missing: { schema: string; table: string }[];
  /** the lowercased word, for marking the match */
  word: string;
}

export const MAX_ITEMS = 50;

const rows = (n: number | null) => {
  const e = estimate(n);
  return e ? `${e} rows` : "";
};

const TABLE_KW = new Set(["from", "join", "update", "into", "table"]);
const CLAUSE = new Set(["select", "from", "join", "where", "on", "by", "having", "set", "update", "into", "table", "returning", "using", "limit", "offset", "values", "and", "or", "when", "then", "else"]);
const NO_COLUMNS = new Set(["limit", "offset", "values", "into", "table", "update", "from", "join"]);

interface Tok {
  t: string;
  lo: string;
  pos: number;
  end: number;
}

const PIECE = /"(?:[^"]|"")*"|`[^`]*`|[A-Za-z_][\w$]*|\d[\w.]*|\S/g;

/** words and punctuation outside strings and comments; keywords: the dialect's (its own count too) */
function tokens(src: string, keywords?: ReadonlySet<string>): Tok[] {
  const out: Tok[] = [];
  let pos = 0;
  for (const [cls, t] of runs(src, keywords)) {
    if (cls !== "q-c" && cls !== "q-s") {
      PIECE.lastIndex = 0;
      for (let m = PIECE.exec(t); m; m = PIECE.exec(t)) out.push({ t: m[0], lo: m[0].toLowerCase(), pos: pos + m.index, end: pos + m.index + m[0].length });
    }
    pos += t.length;
  }
  return out;
}

const unquote = (t: string) => (t[0] === '"' ? t.slice(1, -1).replace(/""/g, '"') : t[0] === "`" ? t.slice(1, -1).replace(/``/g, "`") : t);
const isName = (k: Tok | undefined, keywords: ReadonlySet<string> = KEYWORDS): k is Tok => !!k && (k.t[0] === '"' || k.t[0] === "`" || (/^[A-Za-z_]/.test(k.t) && !keywords.has(k.lo)));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function findSchema(src: Source, name: string): string | null {
  return src.schemas.find((s) => s === name) ?? src.schemas.find((s) => same(s, name)) ?? null;
}

function findTable(src: Pick<Source, "tables">, schema: string, name: string): string | null {
  const ts = src.tables(schema);
  if (!ts) return null;
  return (ts.find((t) => t.name === name) ?? ts.find((t) => same(t.name, name)))?.name ?? null;
}

/** What fits at the caret, or null when nothing should come up (a string, a comment, an alias, a selection). */
export function completeContext(text: string, at: number, src: Source): Ctx | null {
  const keywords = caps(src.engine).sql?.keywords ?? KEYWORDS;
  const named = (k: Tok | undefined): k is Tok => isName(k, keywords);
  // the statement around the caret; nothing inside a string or a comment
  let pos = 0;
  let start = 0;
  let end = text.length;
  for (const [cls, t] of runs(text, keywords)) {
    const next = pos + t.length;
    if (!cls) {
      for (let i = t.indexOf(";"); i >= 0; i = t.indexOf(";", i + 1)) {
        const p = pos + i;
        if (p < at) start = p + 1;
        else if (end === text.length) end = p;
      }
    } else if ((cls === "q-c" || cls === "q-s") && pos < at && at <= next) {
      const closed = at === next && (cls === "q-s" ? t.length > 1 && t.endsWith(t[0]) : t.startsWith("/*") && t.length > 3 && t.endsWith("*/"));
      if (!closed) return null;
    }
    pos = next;
  }
  const stmt = text.slice(start, end);
  const rel = at - start;
  const before = stmt.slice(0, rel);
  if (/[\w$]/.test(stmt[rel] ?? "")) return null; // the caret is inside a word
  const m = /(?:([A-Za-z_][\w$]*|"(?:[^"]|"")+"|`[^`]+`)\.)?([A-Za-z_][\w$]*)?$/.exec(before)!;
  const word = m[2] ?? "";
  const qual = m[1] ? unquote(m[1]) : null;
  const from = rel - m[0].length;
  if (from > 0 && /[\w$."`]/.test(before[from - 1])) return null; // 12abc, a.b.c
  const toks = tokens(stmt, keywords);
  const prior = toks.filter((k) => k.end <= from);
  const prev = prior[prior.length - 1];

  // the tables the statement names: from a x, b y / join c z / update d / into e
  const refs: Ref[] = [];
  for (let i = 0; i < toks.length; i++) {
    if (!TABLE_KW.has(toks[i].lo)) continue;
    let j = i + 1;
    for (;;) {
      const a = toks[j];
      if (!named(a)) break;
      let schema = src.schema;
      let table = unquote(a.t);
      let last = a;
      const b = toks[j + 2];
      if (toks[j + 1]?.t === "." && named(b)) {
        schema = findSchema(src, table) ?? table;
        table = unquote(b.t);
        last = b;
        j += 3;
      } else j += 1;
      if (last.end === rel || toks[j]?.t === ".") break; // still being typed
      let alias: string | null = null;
      if (toks[j]?.lo === "as") j++;
      const c = toks[j];
      if (named(c) && c.end !== rel) {
        alias = unquote(c.t);
        j++;
      }
      const found = findTable(src, schema, table);
      refs.push({ schema, table: found ?? table, alias, known: !!found });
      if (toks[i].lo === "from" && toks[j]?.t === ",") {
        j++;
        continue;
      }
      break;
    }
  }
  let clause: string | null = null;
  for (let i = prior.length - 1; i >= 0; i--)
    if (CLAUSE.has(prior[i].lo)) {
      clause = prior[i].lo;
      break;
    }

  const base: Base = { word, wordStart: at - word.length, qual, afterKw: !!prev && TABLE_KW.has(prev.lo) && !qual };
  if (qual !== null) {
    const r = refs.find((x) => x.alias !== null && same(x.alias, qual)) ?? refs.find((x) => same(x.table, qual));
    if (r) return { ...base, mode: "columns", tables: [r] };
    const schema = findSchema(src, qual);
    if (schema) return { ...base, mode: "tables", schema };
    const t = findTable(src, src.schema, qual);
    if (t) return { ...base, mode: "columns", tables: [{ schema: src.schema, table: t, alias: null, known: true }] };
    return null;
  }
  if (!prev) return null;
  if (TABLE_KW.has(prev.lo) || (prev.t === "," && clause === "from")) return { ...base, mode: "tables", schema: src.schema };
  if (prev.lo === "as" || (clause && TABLE_KW.has(clause) && named(prev))) return null; // naming an alias
  if (!clause || NO_COLUMNS.has(clause)) return null;
  return { ...base, mode: "columns", tables: refs };
}

/** a name as it must be written: bare when it can be, quoted otherwise. Where unquoted names fold (its dialect's fold) only a
 *  name already in the folded case goes bare: PostgreSQL's orders, but "Orders" quoted. Oracle keeps an unquoted name
 *  in capitals, so INVOICES goes in as invoices (the way people write it, and the same name); invoices, stored as
 *  typed, is quoted */
export function sqlName(engine: Engine, name: string): string {
  const sql = caps(engine).sql;
  const fold = sql?.fold;
  const keyword = (sql?.keywords ?? KEYWORDS).has(name.toLowerCase());
  if (fold === "upper") return /^[A-Z][A-Z0-9_$#]*$/.test(name) && !keyword ? name.toLowerCase() : quoteIdent(engine, name);
  const bare = fold === "lower" ? /^[a-z_][a-z0-9_$]*$/ : /^[A-Za-z_][A-Za-z0-9_$]*$/;
  return bare.test(name) && !keyword ? name : quoteIdent(engine, name);
}

/** The names that fit the context and match the word: names that start with it first, then names that contain it. */
export function suggest(ctx: Ctx, src: Source): Suggest | null {
  const w = ctx.word.toLowerCase();
  const all: Item[] = [];
  const waiting: string[] = [];
  const missing: { schema: string; table: string }[] = [];
  let notLoaded: string | null = null;
  let head: Suggest["head"];
  if (ctx.mode === "tables") {
    head = { label: "Tables in", parts: [{ name: ctx.schema, alias: null }] };
    const ts = src.tables(ctx.schema);
    if (!ts) notLoaded = ctx.schema;
    else
      for (const t of ts) {
        const view = t.kind === "view" || t.kind === "matview";
        all.push({ key: `t:${t.name}`, name: t.name, kind: view ? "view" : "table", meta: view ? (t.kind === "matview" ? "matview" : "view") : rows(t.estimate), insert: sqlName(src.engine, t.name) });
      }
    if (ctx.qual === null)
      for (const s of src.schemas) if (s !== ctx.schema) all.push({ key: `s:${s}`, name: s, kind: "schema", meta: "schema", insert: `${sqlName(src.engine, s)}.` });
  } else {
    const seen = new Set<string>();
    const known = ctx.tables.filter((t) => {
      const k = `${t.alias ?? ""}|${t.schema}.${t.table}`;
      if (!t.known || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!known.length) return null;
    head = { label: "Columns of", parts: known.map((t) => ({ name: t.table, alias: t.alias })) };
    for (const t of known) {
      const c = src.columns(t.schema, t.table);
      if (!c) missing.push({ schema: t.schema, table: t.table });
      if (!c || c.state === "loading") {
        waiting.push(t.table);
        continue;
      }
      if (c.state === "error") continue;
      for (const col of c.cols)
        all.push({ key: `c:${t.alias ?? t.table}.${col.name}`, name: col.name, kind: "column", meta: col.type, primary: col.primary, src: known.length > 1 ? (t.alias ?? t.table) : undefined, insert: sqlName(src.engine, col.name) });
    }
  }
  const pre: Item[] = [];
  const mid: Item[] = [];
  for (const it of all) {
    const n = it.name.toLowerCase();
    if (!w || n.startsWith(w)) pre.push(it);
    else if (n.includes(w)) mid.push(it);
  }
  return { head, items: pre.concat(mid).slice(0, MAX_ITEMS), total: pre.length + mid.length, waiting, notLoaded, missing, word: w };
}

/** DynamoDB: a select in the editor that would read its table with a scan, said before it runs. attrs: what the where
 *  filters on that isn't a key; key: the table's partition key, which the where doesn't give with = (or IN) */
export type ScanHint = { kind: "scan"; table: string; attrs: string[]; key: string } | { kind: "load"; schema: string; table: string };

// PartiQL's words in a where that aren't attributes: `"gift" is missing`
const NOT_ATTRS = new Set(["missing"]);

/**
 * The first select in the text that reads a table (not an index: `"orders"."by_status"` is the person's pick) by a
 * where that doesn't give the table's partition key with = or IN. Only what autocomplete knows is used: the tree's
 * tables and the columns cache (table_columns sends the partition key first, then the sort key, both primary). A
 * table whose columns aren't cached comes back as `load`; null: nothing to say. Rust decides for real when it runs.
 */
export function scanHint(text: string, src: Pick<Source, "schema" | "tables" | "columns">): ScanHint | null {
  const all = tokens(text);
  const stmts: Tok[][] = [[]];
  for (const k of all) {
    if (k.t === ";") stmts.push([]);
    else stmts[stmts.length - 1].push(k);
  }
  for (const toks of stmts) {
    if (toks[0]?.lo !== "select") continue;
    // the from and the where at the statement's own level, not in a subquery or a function's parentheses
    let depth = 0, from = -1, where = -1;
    toks.forEach((k, i) => {
      if (k.t === "(") depth++;
      else if (k.t === ")") depth = Math.max(0, depth - 1);
      else if (depth === 0 && k.lo === "from" && from < 0) from = i;
      else if (depth === 0 && k.lo === "where" && from >= 0 && where < 0) where = i;
    });
    const name = toks[from + 1];
    if (from < 0 || where < 0 || !isName(name) || toks[from + 2]?.t === ".") continue;
    const table = findTable(src, src.schema, unquote(name.t));
    if (!table) continue;
    const cols = src.columns(src.schema, table);
    if (!cols || cols.state === "loading") return cols ? null : { kind: "load", schema: src.schema, table };
    if (cols.state === "error") continue;
    const keys = cols.cols.filter((c) => c.primary).map((c) => c.name);
    const key = keys[0];
    if (!key) continue;
    // the where's top-level conjuncts: an attribute given with = or IN in one of them is a Query's key
    const cond = toks.slice(where + 1);
    const eq = new Set<string>();
    const named: string[] = [];
    let d = 0, start = true, or = false;
    cond.forEach((k, i) => {
      if (k.t === "(") d++;
      else if (k.t === ")") d = Math.max(0, d - 1);
      if (d === 0 && k.lo === "or") or = true;
      const prev = cond[i - 1];
      const next = cond[i + 1];
      if (isName(k) && !NOT_ATTRS.has(k.lo) && next?.t !== "(" && prev?.t !== ".") {
        const attr = unquote(k.t);
        if (!named.includes(attr)) named.push(attr);
        if (start && d === 0 && (next?.t === "=" || next?.lo === "in")) eq.add(attr);
      }
      start = d === 0 && (k.lo === "and" || k.lo === "where");
    });
    if (eq.has(key) && !or) return null;
    return { kind: "scan", table, attrs: named.filter((a) => !keys.includes(a)), key };
  }
  return null;
}
