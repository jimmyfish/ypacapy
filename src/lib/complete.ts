/**
 * The SQL editor's autocomplete: what fits at the caret, and the names that match what is typed.
 *
 * Nothing here queries the database. Table names come from the schema tree the sidebar already loaded;
 * columns come from the session's cache, which `loadColumns` fills with one catalog read per table.
 * A keystroke scans the statement around the caret and filters short lists in memory. An enum column's labels come
 * with its columns (one read per table), so after `o.status =` the list offers them, and a quoted value the enum
 * doesn't have is marked.
 */
import type { ColumnBrief, ColumnsEntry, Engine, TreeTable } from "../types";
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

export type Ctx =
  | (Base & { mode: "tables"; schema: string })
  | (Base & { mode: "columns"; tables: Ref[] })
  | (Base & {
      /** an enum column's labels, after `col =`, `<>`, `!=` or `in (`: the column as written, its name and qualifier */
      mode: "values";
      tables: Ref[];
      label: string;
      column: string;
      colQual: string | null;
      /** the labels already in the in (…) list */
      listed: string[];
      /** a pick replaces from wordStart (the opening quote, when typed) to here */
      end: number;
    });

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
  kind: "table" | "view" | "schema" | "column" | "value";
  /** column type, row estimate, "view" or "schema" */
  meta: string;
  /** the alias or table a column belongs to, when the statement names more than one */
  src?: string;
  primary?: boolean;
  /** what goes into the text, quoted when it has to be */
  insert: string;
}

export interface Suggest {
  head: { label: "Tables in" | "Columns of" | "Values of"; parts: { name: string; alias: string | null }[] };
  /** the head's count when it's not "k of n": an enum's type name while nothing is filtered out */
  count?: string;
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

export interface Tok {
  t: string;
  lo: string;
  pos: number;
  end: number;
  /** with `all`: the run's class (q-tb a table name, q-s a string, q-v a variable) */
  cls?: string;
}

const PIECE = /"(?:[^"]|"")*"|`[^`]*`|[A-Za-z_][\w$]*|\d[\w.]*|\S/g;

/** words and punctuation outside strings and comments; keywords: the dialect's (its own count too). all: a string
 *  is one token `'` and a variable one token `?`, and each token has its run's class */
export function tokens(src: string, keywords?: ReadonlySet<string>, all = false): Tok[] {
  const out: Tok[] = [];
  let pos = 0;
  for (const [cls, t] of runs(src, keywords)) {
    if (all && (cls === "q-s" || cls === "q-v")) {
      const k = cls === "q-s" ? "'" : "?";
      out.push({ t: k, lo: k, pos, end: pos + t.length, cls });
    } else if (cls !== "q-c" && cls !== "q-s") {
      PIECE.lastIndex = 0;
      for (let m = PIECE.exec(t); m; m = PIECE.exec(t)) out.push({ t: m[0], lo: m[0].toLowerCase(), pos: pos + m.index, end: pos + m.index + m[0].length, ...(all ? { cls } : {}) });
    }
    pos += t.length;
  }
  return out;
}

export const unquote = (t: string) => (t[0] === '"' ? t.slice(1, -1).replace(/""/g, '"') : t[0] === "`" ? t.slice(1, -1).replace(/``/g, "`") : t);
export const isName = (k: Tok | undefined, keywords: ReadonlySet<string> = KEYWORDS): k is Tok => !!k && (k.t[0] === '"' || k.t[0] === "`" || (/^[A-Za-z_]/.test(k.t) && !keywords.has(k.lo)));
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function findSchema(src: Source, name: string): string | null {
  return src.schemas.find((s) => s === name) ?? src.schemas.find((s) => same(s, name)) ?? null;
}

export function findTable(src: Pick<Source, "tables">, schema: string, name: string): string | null {
  const ts = src.tables(schema);
  if (!ts) return null;
  return (ts.find((t) => t.name === name) ?? ts.find((t) => same(t.name, name)))?.name ?? null;
}

type Named = (k: Tok | undefined) => k is Tok;

/** the tables the statement names: from a x, b y / join c z / update d / into e. rel: the caret, where a name is
 *  still being typed (-1: none) */
export function tableRefs(toks: Tok[], src: Source, named: Named, rel: number): Ref[] {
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
  return refs;
}

/** a comparison with a column: the column's name and qualifier, where it's written, and the in-list's "(" (-1: none) */
interface Cmp {
  qual: string | null;
  name: string;
  from: number;
  to: number;
  paren: number;
}

const near = (a: Tok, b: Tok) => a.end === b.pos;

/** the column toks[k] ends: `status`, `o.status`; not a function or a longer path */
function columnAt(toks: Tok[], k: number, named: Named, paren: number): Cmp | null {
  const c = toks[k];
  if (!named(c)) return null;
  const q = toks[k - 1]?.t === "." ? toks[k - 2] : undefined;
  if (toks[k - 1]?.t === "." && (!named(q) || toks[k - 3]?.t === ".")) return null;
  return { qual: q ? unquote(q.t) : null, name: unquote(c.t), from: (q ?? c).pos, to: c.end, paren };
}

/** the column compared with what follows toks[n - 1]: `col =`, `col <>`, `col !=`, `col in (`, `col in (…,` */
function leftColumn(toks: Tok[], n: number, named: Named): Cmp | null {
  let k = n - 1;
  const t = toks[k];
  if (!t) return null;
  let paren = -1;
  if (t.t === "(" || t.t === ",") {
    for (let d = 0; k >= 0; k--) {
      if (toks[k].t === ")") d++;
      else if (toks[k].t === "(" && d-- === 0) break;
    }
    if (k < 1 || toks[k - 1].lo !== "in") return null;
    paren = k;
    k -= toks[k - 2]?.lo === "not" ? 3 : 2;
  } else if (t.t === "=") {
    const p = toks[k - 1];
    if (p && near(p, t) && (p.t === "<" || p.t === ">")) return null;
    k -= p && near(p, t) && p.t === "!" ? 2 : 1;
  } else if (t.t === ">" && toks[k - 1]?.t === "<" && near(toks[k - 1], t)) k -= 2;
  else return null;
  return columnAt(toks, k, named, paren);
}

/** the column compared with what comes before toks[j]: `= o.status`, `<> status`, `!= status` */
function rightColumn(toks: Tok[], j: number, named: Named): Cmp | null {
  const t = toks[j];
  const u = toks[j + 1];
  let k: number;
  if (t?.t === "=") k = j + 1;
  else if (t && u && near(t, u) && ((t.t === "!" && u.t === "=") || (t.t === "<" && u.t === ">"))) k = j + 2;
  else return null;
  if (toks[k + 1]?.t === ".") k += 2;
  if (toks[k + 1]?.t === "(" || toks[k + 1]?.t === ".") return null;
  return columnAt(toks, k, named, -1);
}

/** the column `qual.name` names among the statement's tables, or the tables whose columns aren't read yet */
function findColumn(src: Pick<Source, "schema" | "tables" | "columns">, refs: Ref[], qual: string | null, name: string): { ref: Ref; col: ColumnBrief } | Ref[] {
  let cands = refs;
  if (qual !== null) {
    const r = refs.find((x) => x.alias !== null && same(x.alias, qual)) ?? refs.find((x) => same(x.table, qual));
    const t = r ? null : findTable(src, src.schema, qual);
    cands = r ? [r] : t ? [{ schema: src.schema, table: t, alias: null, known: true }] : [];
  }
  const pending: Ref[] = [];
  for (const r of cands) {
    if (!r.known) continue;
    const c = src.columns(r.schema, r.table);
    if (!c || c.state === "loading") pending.push(r);
    else if (c.state === "loaded") {
      const col = c.cols.find((x) => x.name === name) ?? c.cols.find((x) => same(x.name, name));
      if (col) return { ref: r, col };
    }
  }
  return pending;
}

const enumOf = (col: ColumnBrief) => (col.enumValues?.length ? col.enumValues : null);
const quoteLabel = (v: string) => `'${v.replace(/'/g, "''")}'`;
const STR = /'((?:[^']|'')*)'/g;

/** What fits at the caret, or null when nothing should come up (a comment, an alias, a selection, a string that
 *  isn't an enum's value). */
export function completeContext(text: string, at: number, src: Source): Ctx | null {
  const keywords = caps(src.engine).sql?.keywords ?? KEYWORDS;
  const named = (k: Tok | undefined): k is Tok => isName(k, keywords);
  // the statement around the caret; nothing inside a comment, nor in a string but an enum's value
  let pos = 0;
  let start = 0;
  let end = text.length;
  let quote = -1;
  let quoteEnd = at;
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
      if (!closed) {
        if (cls !== "q-s" || t[0] !== "'") return null;
        quote = pos;
        // closed right after the rest of a word: a pick replaces the whole string
        if (t.length > 1 && /^[^\s']*'$/.test(text.slice(at, next))) quoteEnd = next;
      }
    }
    pos = next;
  }
  const stmt = text.slice(start, end);
  const rel = at - start;
  const toks = tokens(stmt, keywords);
  const refs = tableRefs(toks, src, named, rel);

  // an enum column's labels: after the comparison, or in the quote just after it
  const values = (q: number, word: string, end: number): Ctx | null => {
    const prior = toks.filter((k) => k.end <= q);
    const prev = prior[prior.length - 1];
    if (!prev || stmt.slice(prev.end, q).trim()) return null;
    const cmp = leftColumn(prior, prior.length, named);
    if (!cmp) return null;
    const found = findColumn(src, refs, cmp.qual, cmp.name);
    if (Array.isArray(found) ? !found.length : !enumOf(found.col)) return null;
    const listed = cmp.paren < 0 ? [] : [...stmt.slice(prior[cmp.paren].end, q).matchAll(STR)].map((x) => x[1].replace(/''/g, "'"));
    const label = stmt.slice(cmp.from, cmp.to);
    return { word, wordStart: start + q, qual: null, afterKw: false, mode: "values", tables: refs, label, column: cmp.name, colQual: cmp.qual, listed, end };
  };
  if (quote >= 0) {
    const word = text.slice(quote + 1, at);
    return /['\n]/.test(word) ? null : values(quote - start, word, quoteEnd);
  }

  const before = stmt.slice(0, rel);
  if (/[\w$]/.test(stmt[rel] ?? "")) return null; // the caret is inside a word
  const m = /(?:([A-Za-z_][\w$]*|"(?:[^"]|"")+"|`[^`]+`)\.)?([A-Za-z_][\w$]*)?$/.exec(before)!;
  const word = m[2] ?? "";
  const qual = m[1] ? unquote(m[1]) : null;
  const from = rel - m[0].length;
  if (from > 0 && /[\w$."`]/.test(before[from - 1])) return null; // 12abc, a.b.c
  if (!m[0]) {
    const v = values(rel, "", at);
    if (v) return v;
  }
  const prior = toks.filter((k) => k.end <= from);
  const prev = prior[prior.length - 1];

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
  let labels: string[] | null = null;
  let type = "";
  if (ctx.mode === "values") {
    head = { label: "Values of", parts: [{ name: ctx.label, alias: null }] };
    const found = findColumn(src, ctx.tables, ctx.colQual, ctx.column);
    if (Array.isArray(found)) {
      if (!found.length) return null;
      for (const r of found) {
        if (!src.columns(r.schema, r.table)) missing.push({ schema: r.schema, table: r.table });
        waiting.push(r.table);
      }
    } else {
      labels = enumOf(found.col);
      if (!labels) return null;
      type = found.col.type;
      for (const v of labels) if (!ctx.listed.includes(v)) all.push({ key: `v:${v}`, name: v, kind: "value", meta: "", insert: quoteLabel(v) });
    }
  } else if (ctx.mode === "tables") {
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
  const total = pre.length + mid.length;
  // an enum's list counts against all its labels: the type's name while none is left out
  const count = labels ? (total === labels.length ? type : `${total} of ${labels.length}`) : undefined;
  return { head, count, items: pre.concat(mid).slice(0, MAX_ITEMS), total, waiting, notLoaded, missing, word: w };
}

/** the statements of the text, as [start, end) between the semicolons outside strings and comments */
export function statements(text: string, keywords: ReadonlySet<string>): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  let pos = 0;
  for (const [cls, t] of runs(text, keywords)) {
    if (!cls)
      for (let i = t.indexOf(";"); i >= 0; i = t.indexOf(";", i + 1)) {
        out.push([start, pos + i]);
        start = pos + i + 1;
      }
    pos += t.length;
  }
  out.push([start, text.length]);
  return out;
}

/** the column a value at `at` is compared with: `o.status = :status`, `:status = o.status`, `o.status in (…, :status)`;
 *  null when it isn't a plain comparison to a known column. A table whose columns aren't read yet gives the name as
 *  written (the caller can load them) */
export function comparedColumn(text: string, at: number, src: Source): { schema: string; table: string; column: string } | null {
  const keywords = caps(src.engine).sql?.keywords ?? KEYWORDS;
  const named = (k: Tok | undefined): k is Tok => isName(k, keywords);
  const [start, end] = statements(text, keywords).find(([, e]) => at <= e) ?? [0, text.length];
  const stmt = text.slice(start, end);
  const rel = at - start;
  const toks = tokens(stmt, keywords);
  // the value: the tokens from `at` that touch each other (`:status`, `$1`, `@p`)
  const i = toks.findIndex((k) => k.end > rel);
  if (i < 0) return null;
  let j = i + 1;
  while (toks[j] && near(toks[j - 1], toks[j]) && !/^[=<>!,()]$/.test(toks[j].t)) j++;
  const cmp = leftColumn(toks, i, named) ?? rightColumn(toks, j, named);
  if (!cmp) return null;
  const found = findColumn(src, tableRefs(toks, src, named, -1), cmp.qual, cmp.name);
  if (!Array.isArray(found)) return { schema: found.ref.schema, table: found.ref.table, column: found.col.name };
  return found.length === 1 ? { schema: found[0].schema, table: found[0].table, column: cmp.name } : null;
}

/** an edit distance (Damerau-Levenshtein, adjacent swaps count one), case ignored */
export function distance(a: string, b: string): number {
  a = a.toLowerCase();
  b = b.toLowerCase();
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** the label closest to value, 2 edits at most and closer than every other; null when none is */
export function closestLabel(value: string, labels: string[]): string | null {
  let best: string | null = null;
  let min = 3;
  let tie = false;
  for (const l of labels) {
    const n = distance(value, l);
    if (n < min) [best, min, tie] = [l, n, false];
    else if (n === min) tie = true;
  }
  return tie ? null : best;
}

/** quoted values compared with an enum column (=, <>, !=, in (…)) that aren't one of its labels. from/to cover the
 *  quotes; fix: the closest label. Only columns already read count: this reads nothing */
export function enumMistakes(text: string, src: Source): { from: number; to: number; value: string; type: string; fix: string | null }[] {
  const out: { from: number; to: number; value: string; type: string; fix: string | null }[] = [];
  if (!text.includes("'")) return out;
  const keywords = caps(src.engine).sql?.keywords ?? KEYWORDS;
  const named = (k: Tok | undefined): k is Tok => isName(k, keywords);
  for (const [start, end] of statements(text, keywords)) {
    const stmt = text.slice(start, end);
    if (!stmt.includes("'")) continue;
    const toks = tokens(stmt, keywords);
    let refs: Ref[] | null = null;
    let pos = 0;
    for (const [cls, t] of runs(stmt, keywords)) {
      const at = pos;
      pos += t.length;
      if (cls !== "q-s" || t[0] !== "'" || t.length < 2 || !t.endsWith("'") || t.includes("\n")) continue;
      let n = toks.findIndex((k) => k.pos >= at);
      if (n < 0) n = toks.length;
      const prev = toks[n - 1];
      const next = toks[n];
      const cmp = (prev && !stmt.slice(prev.end, at).trim() ? leftColumn(toks, n, named) : null) ?? (next && !stmt.slice(pos, next.pos).trim() ? rightColumn(toks, n, named) : null);
      if (!cmp) continue;
      refs ??= tableRefs(toks, src, named, -1);
      const found = findColumn(src, refs, cmp.qual, cmp.name);
      const labels = Array.isArray(found) ? null : enumOf(found.col);
      const value = t.slice(1, -1).replace(/''/g, "'");
      // MySQL and MariaDB compare an enum's labels ignoring case
      const loose = src.engine === "mysql" || src.engine === "mariadb";
      if (!labels || Array.isArray(found) || (loose ? labels.some((l) => l.toLowerCase() === value.toLowerCase()) : labels.includes(value))) continue;
      out.push({ from: start + at, to: start + pos, value, type: found.col.type, fix: closestLabel(value, labels) });
    }
  }
  return out;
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
