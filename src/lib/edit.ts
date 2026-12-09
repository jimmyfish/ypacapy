/**
 * Editing result rows: which table a result came from, and the UPDATE / DELETE statements for the changes.
 * A result is editable only when it reads one table plainly (no join, group, union or distinct) and has
 * every primary key column of that table among its columns, unrenamed.
 */
import type { Conn, Engine, ResultSet, TableColumn } from "../types";
import { boolOf, kindOf } from "./cells";
import { qualified, quoteIdent } from "./sql";
import { caps, editLock } from "./caps";
import { PLAIN_SQL } from "./dialect";

/** Pending changes of one result set, by its row index (the database's order) and column. */
export interface Edits {
  cells: Record<number, Record<number, string | null>>;
  deleted: Record<number, true>;
  /** DynamoDB: attributes marked to remove from an item, by row then column */
  removed?: Record<number, Record<number, true>>;
  /**
   * DynamoDB: new items, drawn after the page's rows (row index rows.length + k): their values by column. A column
   * left out is an attribute the new item won't have.
   */
  added?: Record<number, string | null>[];
}

export const NO_EDITS: Edits = { cells: {}, deleted: {} };

/** Changes by item: a deleted row, a row with changed or removed values, a new item; each counts once. */
export const editCount = (e: Edits) => {
  const rows = new Set<number>();
  for (const [r, c] of Object.entries(e.cells)) if (Object.keys(c).length) rows.add(Number(r));
  for (const [r, c] of Object.entries(e.removed ?? {})) if (Object.keys(c).length) rows.add(Number(r));
  let n = Object.keys(e.deleted).length + (e.added?.length ?? 0);
  for (const r of rows) if (!e.deleted[r]) n++;
  return n;
};

/** Where a result's edits go. */
export interface EditTarget {
  engine: Engine;
  /** schema-qualified, quoted */
  from: string;
  /** the table's own name, as shown */
  table: string;
  /** the table column behind each result column; null: not editable (an expression, a rename, bytes) */
  cols: (string | null)[];
  /** how a row is picked out: by the result columns of its primary key (DynamoDB's key attributes), or, for a table
   *  with no primary key whose page read each row's rowid (the set's rowids), by that: `where` is its dialect's
   *  rowid where, taken once here */
  by: { kind: "pk"; cols: number[] } | { kind: "rowid"; where: (id: string) => string };
}

/** the result columns of a target's key; none when its rows go by rowid */
export const keyCols = (t: EditTarget | null | undefined): number[] => (t?.by.kind === "pk" ? t.by.cols : []);

// ---------- reading the statement ----------

const TOKEN = /(\s+|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*'?)|(\$([A-Za-z_]\w*)?\$[\s\S]*?(?:\$\4\$|$))|("(?:[^"]|"")*"?|`(?:[^`]|``)*`?|\[[^\]]*\]?)|([A-Za-z_][\w$]*)|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(::|<>|<=|>=|!=|\|\||.)/g;

interface Tok {
  t: "str" | "qid" | "id" | "num" | "p";
  v: string;
}

function tokens(sql: string): Tok[] {
  const out: Tok[] = [];
  for (const m of sql.matchAll(TOKEN)) {
    if (m[1]) continue;
    if (m[2] || m[3]) out.push({ t: "str", v: m[0] });
    else if (m[5]) out.push({ t: "qid", v: m[5] });
    else if (m[6]) out.push({ t: "id", v: m[6] });
    else if (m[7]) out.push({ t: "num", v: m[7] });
    else out.push({ t: "p", v: m[0] });
  }
  return out;
}

/** The statements of a run, split at top-level semicolons, comments and blanks dropped. */
export function statements(sql: string): Tok[][] {
  const out: Tok[][] = [[]];
  for (const t of tokens(sql)) {
    if (t.t === "p" && t.v === ";") out.push([]);
    else out[out.length - 1].push(t);
  }
  return out.filter((s) => s.length);
}

const kw = (t: Tok | undefined, ...w: string[]) => t?.t === "id" && w.includes(t.v.toLowerCase());

/** a statement that returns rows (one result set each), in run order */
export const returnsRows = (s: Tok[]) => kw(s[0], "select", "with", "table", "values", "show", "explain", "describe", "desc", "pragma") || (s[0]?.t === "p" && s[0].v === "(");

/** an identifier as the database stores it: quoted as written; unquoted as the engine folds it (its dialect's fold) */
function ident(t: Tok, engine: Engine): string {
  if (t.t === "qid") {
    const q = t.v[0];
    const close = q === "[" ? "]" : q;
    return t.v.slice(1, t.v.endsWith(close) ? -1 : undefined).replaceAll(close + close, close);
  }
  const fold = caps(engine).sql?.fold;
  return fold === "lower" ? t.v.toLowerCase() : fold === "upper" ? t.v.toUpperCase() : t.v;
}

const isName = (t: Tok | undefined) => t?.t === "id" || t?.t === "qid";
const AFTER_FROM = ["where", "order", "limit", "offset", "fetch", "for", "option"];
const NOT_ALIAS = new Set([...AFTER_FROM, "join", "inner", "left", "right", "full", "cross", "natural", "group", "having", "union", "intersect", "except", "window", "using", "on", "lateral", "tablesample"]);

export interface Source {
  schema?: string;
  table: string;
  /** the select list: "*", or per item the column it reads (null: an expression) */
  items: "*" | (string | null)[];
}

/** SQL Server: past a `top (n) [percent] [with ties]` at `i`, if there is one. It limits the rows; they're
 *  still the same table's. */
function afterTop(s: Tok[], i: number): number {
  if (!kw(s[i], "top")) return i;
  i++;
  if (s[i]?.t === "p" && s[i].v === "(") {
    for (let d = 0; i < s.length; i++) {
      if (s[i].t === "p" && s[i].v === "(") d++;
      else if (s[i].t === "p" && s[i].v === ")" && --d === 0) break;
    }
  }
  i++;
  if (kw(s[i], "percent")) i++;
  if (kw(s[i], "with") && kw(s[i + 1], "ties")) i += 2;
  return i;
}

/** The one table a plain select reads, or why its rows cannot be edited. */
export function sourceOf(s: Tok[], engine: Engine): Source | string {
  if (!kw(s[0], "select")) return "Only the rows of a plain select can be edited.";
  let i = 1;
  if (kw(s[i], "all")) i++;
  if (kw(s[i], "distinct")) return "A select distinct has no row to change.";
  if (caps(engine).sql?.top) i = afterTop(s, i);
  // the select list, to the top-level from
  const items: Tok[][] = [[]];
  let depth = 0;
  for (; i < s.length; i++) {
    const t = s[i];
    if (t.t === "p" && t.v === "(") depth++;
    else if (t.t === "p" && t.v === ")") depth--;
    if (depth === 0 && kw(t, "from")) break;
    if (depth === 0 && t.t === "p" && t.v === ",") items.push([]);
    else items[items.length - 1].push(t);
  }
  if (i >= s.length) return "This select reads no table.";
  i++;
  // from [schema.]table [[as] alias]
  const names: Tok[] = [];
  if (!isName(s[i])) return "This select does not read a table by name.";
  names.push(s[i++]);
  while (s[i]?.t === "p" && s[i].v === "." && isName(s[i + 1])) {
    names.push(s[i + 1]);
    i += 2;
  }
  if (names.length > 2) return "Rows read across databases cannot be edited.";
  // DynamoDB: "orders"."by_status" reads the table through an index; the items are still the table's
  const dyIndex = engine === "dynamodb" && names.length === 2;
  const table = ident(names[dyIndex ? 0 : names.length - 1], engine);
  const schema = names.length === 2 && !dyIndex ? ident(names[0], engine) : undefined;
  let alias: string | undefined;
  if (kw(s[i], "as")) i++;
  if (isName(s[i]) && !(s[i].t === "id" && NOT_ALIAS.has(s[i].v.toLowerCase()))) alias = ident(s[i++], engine);
  if (kw(s[i], "group", "having", "union", "intersect", "except", "window")) return `A select with ${s[i].v.toLowerCase()} has no row to change.`;
  if (i < s.length && !kw(s[i], ...AFTER_FROM)) return "Rows read from more than one table cannot be edited.";
  depth = 0;
  for (; i < s.length; i++) {
    const t = s[i];
    if (t.t === "p" && t.v === "(") depth++;
    else if (t.t === "p" && t.v === ")") depth--;
    else if (depth === 0 && kw(t, "group", "having", "union", "intersect", "except", "join", "window")) return `A select with ${t.v.toLowerCase()} has no row to change.`;
  }
  // the select list: * or columns read as they are
  const own = (t: Tok) => [table, alias].includes(ident(t, engine));
  const star = (it: Tok[]) => (it.length === 1 && it[0].v === "*") || (it.length === 3 && own(it[0]) && it[1].v === "." && it[2].v === "*");
  if (items.length === 1 && star(items[0])) return { schema, table, items: "*" };
  if (items.some(star)) return "Write out the columns, or select * alone, to edit these rows.";
  const cols = items.map((it) => {
    let c = it;
    if (c.length === 3 && isName(c[0]) && own(c[0]) && c[1].v === ".") c = c.slice(2);
    if (c.length !== 1 || !isName(c[0])) return null;
    // a bare column, not a keyword value like true / null / current_date
    if (c[0].t === "id" && ["true", "false", "null", "current_date", "current_time", "current_timestamp", "localtime", "localtimestamp", "current_user", "session_user", "user"].includes(c[0].v.toLowerCase())) return null;
    return ident(c[0], engine);
  });
  // an alias renames the result column but the table column is still the source: [col] [as] alias
  const withAlias = items.map((it, k) => {
    if (cols[k] !== null) return cols[k];
    let c = it;
    if (c.length >= 3 && isName(c[0]) && own(c[0]) && c[1].v === ".") c = c.slice(2);
    if (c.length === 3 && isName(c[0]) && kw(c[1], "as") && isName(c[2])) return ident(c[0], engine);
    if (c.length === 2 && isName(c[0]) && isName(c[1])) return ident(c[0], engine);
    return null;
  });
  return { schema, table, items: withAlias };
}

/** A table column by name: exact, else the one match ignoring case (MySQL and SQLite names are not case sensitive). */
function column(cols: TableColumn[], name: string): TableColumn | undefined {
  const hit = cols.find((c) => c.name === name);
  if (hit) return hit;
  const ci = cols.filter((c) => c.name.toLowerCase() === name.toLowerCase());
  return ci.length === 1 ? ci[0] : undefined;
}

/** Ties a result's columns to the table's: every primary key column must be there. */
export function targetOf(conn: Conn, schema: string, table: string, items: Source["items"], set: ResultSet, columns: TableColumn[]): EditTarget | string {
  const ro = editLock(conn);
  if (ro) return ro;
  const engine = conn.engine;
  if (!columns.length) return `Could not read the columns of ${table}.`;
  const pkCols = columns.filter((c) => c.primary);
  if (engine === "dynamodb") return dyTarget(table, items, set, pkCols);
  // a table with no primary key: its page read each row's rowid, where the engine has them (Oracle)
  const byRowid = caps(engine).sql?.rowid;
  const rowid = !pkCols.length && !!byRowid && set.rowids?.length === set.rows.length;
  if (!pkCols.length && !rowid) return `${table} has no primary key, so a row cannot be picked out to change.`;
  if (items !== "*" && items.length !== set.columns.length) return "The result's columns do not line up with the select list.";
  const cols = set.columns.map((rc, i) => {
    const name = items === "*" ? rc.name : items[i];
    if (name === null) return null;
    const c = column(columns, name);
    // bytes aren't edited (hex is: Oracle's RAW, as text both ways)
    return c && kindOf(rc.type) !== "bytes" ? c.name : null;
  });
  if (rowid && byRowid) return { engine, from: qualified(engine, schema, table), table, cols, by: { kind: "rowid", where: byRowid.where } };
  const pk: number[] = [];
  for (const k of pkCols) {
    const at = cols.indexOf(k.name);
    if (at < 0) return `Add the primary key column ${k.name} to the select to edit these rows.`;
    pk.push(at);
  }
  return { engine, from: qualified(engine, schema, table), table, cols, by: { kind: "pk", cols: pk } };
}

// ---------- writing the changes ----------

/** One UPDATE or DELETE per changed row, keyed by the row's primary key values as read, each with the row it
 * changes (an index into set.rows), in the order they run. A failed save names its statement; this names the row. */
export function editPlan(t: EditTarget, set: ResultSet, e: Edits): { sql: string; row: number }[] | string {
  if (t.engine === "dynamodb") return dyPlan(t, set, e);
  const q = (i: number) => quoteIdent(t.engine, t.cols[i]!);
  const sql = caps(t.engine).sql ?? PLAIN_SQL;
  // a value as its column's type takes it (Oracle's dates, numbers and RAW), else as the dialect writes a string
  // (MySQL's backslashes, SQL Server's N'…')
  const lit = (i: number, v: string | null) => (v === null ? "null" : sql.literal(set.columns[i].type, v));
  const by = t.by;
  /** the row's where; null: its rowid didn't come with the page */
  const where = (r: number): string | null => {
    if (by.kind === "pk") return by.cols.map((i) => `${q(i)} = ${lit(i, set.rows[r][i])}`).join(" and ");
    const rowid = set.rowids?.[r];
    return rowid ? by.where(rowid) : null;
  };
  const out: { sql: string; row: number }[] = [];
  const rows = [...Object.keys(e.deleted).map(Number).sort((a, b) => a - b), ...Object.keys(e.cells).map(Number).filter((r) => !e.deleted[r] && Object.keys(e.cells[r]).length)];
  for (const r of rows) {
    const w = where(r);
    if (w === null) return `Row ${r + 1} came without its rowid, so it can't be picked out to change. Read the page again.`;
    if (e.deleted[r]) out.push({ sql: `delete from ${t.from} where ${w}`, row: r });
    else out.push({ sql: `update ${t.from} set ${Object.entries(e.cells[r]).map(([c, v]) => `${q(Number(c))} = ${lit(Number(c), v)}`).join(", ")} where ${w}`, row: r });
  }
  return out;
}

/**
 * A cell editor is done. keep: the text (or `pick`, the value an enum list set) is kept; move: a column step after
 * Tab; blurred: focus went elsewhere, leave it there.
 */
export interface CellDone {
  keep: boolean;
  move?: number;
  blurred?: boolean;
  pick?: string;
}

/** The result after the changes were saved: edited values in, deleted rows out; DynamoDB's removed attributes
 *  become absent, added ones present, and new items come last. */
export function applied(set: ResultSet, e: Edits): ResultSet {
  const width = set.columns.length;
  const rows: (string | null)[][] = [];
  const missing: boolean[][] = [];
  set.rows.forEach((row, r) => {
    if (e.deleted[r]) return;
    const c = e.cells[r] ?? {};
    const gone = e.removed?.[r] ?? {};
    rows.push(row.map((v, i) => (gone[i] ? null : i in c ? c[i] : v)));
    missing.push(row.map((_, i) => !!gone[i] || (!(i in c) && !!set.missing?.[r]?.[i])));
  });
  for (const rec of e.added ?? []) {
    rows.push(Array.from({ length: width }, (_, i) => rec[i] ?? null));
    missing.push(Array.from({ length: width }, (_, i) => !(i in rec)));
  }
  const keepMissing = !!set.missing || !!e.removed || !!e.added?.length;
  // rowids go with their rows; a set that has them (Oracle) adds none
  const rowids = set.rowids?.filter((_, r) => !e.deleted[r]);
  return { ...set, rows, missing: keepMissing ? missing : undefined, rowids };
}

// ---------- DynamoDB: grid edits as PartiQL ----------
// Each change is a PartiQL statement on one item, named by its whole key, and conditioned on what the page read for
// the attributes it touches: the save goes as one transaction (ExecuteTransaction), so an item someone changed since
// fails the whole save instead of being overwritten.

const dq = (n: string) => `"${n.replace(/"/g, '""')}"`;
const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** a column's DynamoDB type tags, NULL apart ("S, NULL" is an S column some items hold NULL in) */
const dyTags = (type: string) => type.split(", ").filter((t) => t && t !== "NULL");
/** the type a column's values are written in; null: the page holds more than one */
const dyWriteType = (type: string): string | null => {
  const t = [...new Set(dyTags(type))];
  return t.length > 1 ? null : (t[0] ?? "S");
};

/** a JSON value as PartiQL writes it: strings S, numbers N, objects maps, arrays lists */
function dyJson(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "string") return sq(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(dyJson).join(", ")}]`;
  return `{${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${sq(k)}: ${dyJson(x)}`).join(", ")}}`;
}

const NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** A value in PartiQL, written in the type `ty`; throws what's wrong with it. */
function dyLit(col: string, ty: string, v: string | null): string {
  if (v === null) return "null";
  const parse = (what: string): unknown => {
    try {
      return JSON.parse(v);
    } catch {
      throw new Error(`${col} takes ${what}, written as JSON.`);
    }
  };
  switch (ty) {
    case "N":
      if (!NUM.test(v.trim())) throw new Error(`${col} takes a number.`);
      return v.trim();
    case "BOOL": {
      const b = boolOf(v.trim());
      if (b === null) throw new Error(`${col} takes true or false.`);
      return String(b);
    }
    case "M": {
      const m = parse("a map");
      if (m === null || typeof m !== "object" || Array.isArray(m)) throw new Error(`${col} takes a map, written as a JSON object.`);
      return dyJson(m);
    }
    case "L": {
      const l = parse("a list");
      if (!Array.isArray(l)) throw new Error(`${col} takes a list, written as a JSON array.`);
      return dyJson(l);
    }
    case "SS":
    case "NS": {
      const a = parse("a set");
      const num = ty === "NS";
      if (!Array.isArray(a) || !a.every((x) => (num ? (typeof x === "number" || (typeof x === "string" && NUM.test(x))) : typeof x === "string")))
        throw new Error(`${col} takes a set of ${num ? "numbers" : "strings"}, written as a JSON array.`);
      if (!a.length) throw new Error(`${col} needs at least one value: DynamoDB has no empty set.`);
      return `<<${a.map((x) => (num ? String(x) : sq(x as string))).join(", ")}>>`;
    }
    case "B":
    case "BS":
      throw new Error(`${col} holds bytes, so change it in a query.`);
    default:
      return sq(v);
  }
}

/** Why a value can't go into a DynamoDB column, or null: it can. */
export function dyCheck(set: ResultSet, c: number, v: string | null): string | null {
  const col = set.columns[c];
  const ty = dyWriteType(col.type);
  if (ty === null) return `${col.name} has more than one type in this page. Write the update in a query.`;
  try {
    dyLit(col.name, ty, v);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/** a key attribute's place: the first key is the partition key, the second the sort key */
const keyWord = (t: EditTarget, set: ResultSet, c: number) => set.columns[c].key ?? (keyCols(t).indexOf(c) === 0 ? "partition" : "sort");

/** The inspector's note on a key cell of an item read from the table; null: not a key. */
export function dyKeyNote(t: EditTarget, set: ResultSet, r: number, c: number): string | null {
  if (t.engine !== "dynamodb" || r >= set.rows.length || !keyCols(t).includes(c)) return null;
  return `${set.columns[c].name} is the ${keyWord(t, set, c)} key. A key can't change in place: DynamoDB would need a new item. Duplicate the item with the new key, then delete this one.`;
}

/** Why a DynamoDB cell can't be edited (a key of a read item, a column of mixed types, bytes); null: it can. */
export function dyLock(t: EditTarget, set: ResultSet, r: number, c: number): string | null {
  const key = dyKeyNote(t, set, r, c);
  if (key) return key;
  const col = set.columns[c];
  const ty = dyWriteType(col.type);
  if (ty === null) return `${col.name} has more than one type in this page. Write the update in a query.`;
  if (ty === "B" || ty === "BS") return `${col.name} holds bytes, so change it in a query.`;
  return null;
}

/** DynamoDB: the result's columns are the items' attributes, all of them editable but bytes; the key must be there. */
function dyTarget(table: string, items: Source["items"], set: ResultSet, pkCols: TableColumn[]): EditTarget | string {
  if (!pkCols.length) return `Could not read the key of ${table}.`;
  if (items !== "*" && items.length !== set.columns.length) return "The result's columns do not line up with the select list.";
  const cols = set.columns.map((rc, i) => {
    const name = items === "*" ? rc.name : items[i];
    return name === null || kindOf(rc.type) === "bytes" ? null : name;
  });
  const pk: number[] = [];
  for (const k of pkCols) {
    const at = set.columns.findIndex((rc, i) => (items === "*" ? rc.name : items[i]) === k.name);
    if (at < 0) return `Add the key attribute ${k.name} to the select to edit these items.`;
    if (cols[at] === null) return `${k.name} is a binary key, so these items can't be edited here.`;
    pk.push(at);
  }
  return { engine: "dynamodb", from: dq(table), table, cols, by: { kind: "pk", cols: pk } };
}

/**
 * The PartiQL of a DynamoDB save, or why it can't be written: one update per changed item (its sets, then its
 * removes), then the deletes, then the inserts; each update and delete conditioned on the values the page read.
 */
function dyPlan(t: EditTarget, set: ResultSet, e: Edits): { sql: string; row: number }[] | string {
  const n = set.rows.length;
  const pk = keyCols(t);
  const name = (c: number) => t.cols[c] ?? set.columns[c].name;
  const ty = (c: number) => {
    const w = dyWriteType(set.columns[c].type);
    if (w === null) throw new Error(`${set.columns[c].name} has more than one type in this page. Write the update in a query.`);
    return w;
  };
  const lit = (c: number, v: string | null) => dyLit(set.columns[c].name, ty(c), v);
  const absent = (r: number, c: number) => !!set.missing?.[r]?.[c];
  /** the attribute as the page read it */
  const was = (r: number, c: number) => (absent(r, c) ? `${dq(name(c))} is missing` : set.rows[r][c] === null ? `${dq(name(c))} is null` : `${dq(name(c))} = ${lit(c, set.rows[r][c])}`);
  const key = (r: number) => pk.map((c) => `${dq(name(c))} = ${lit(c, set.rows[r][c])}`).join(" and ");
  const out: { sql: string; row: number }[] = [];
  try {
    const changed = [...new Set([...Object.keys(e.cells), ...Object.keys(e.removed ?? {})].map(Number))].filter((r) => r < n && !e.deleted[r]).sort((a, b) => a - b);
    for (const r of changed) {
      const cells = e.cells[r] ?? {};
      const sets = Object.keys(cells).map(Number);
      const removes = Object.keys(e.removed?.[r] ?? {})
        .map(Number)
        .filter((c) => !(c in cells));
      if (!sets.length && !removes.length) continue;
      // PartiQL repeats the clause word for each attribute: set "a" = 1 set "b" = 2 remove "c"
      const clauses = [...sets.map((c) => `set ${dq(name(c))} = ${lit(c, cells[c])}`), ...removes.map((c) => `remove ${dq(name(c))}`)];
      const conds = [...sets, ...removes].map((c) => was(r, c));
      out.push({ sql: `update ${t.from} ${clauses.join(" ")} where ${[key(r), ...conds].join(" and ")}`, row: r });
    }
    for (const r of Object.keys(e.deleted).map(Number).filter((r) => r < n).sort((a, b) => a - b)) {
      // every attribute the item carries, as read: a column of mixed types (its cell's own type isn't known) and
      // bytes (no PartiQL literal) are left out of the check
      const conds = set.columns
        .map((_, c) => c)
        .filter((c) => !pk.includes(c) && !absent(r, c) && t.cols[c] !== null && dyWriteType(set.columns[c].type) !== null)
        .map((c) => was(r, c));
      out.push({ sql: `delete from ${t.from} where ${[key(r), ...conds].join(" and ")}`, row: r });
    }
    (e.added ?? []).forEach((rec, k) => {
      const keys = pk.map((c) => name(c));
      if (pk.some((c) => rec[c] === undefined || rec[c] === null || rec[c] === "")) throw new Error(`Add item needs ${keys.join(" and ")}.`);
      const attrs = set.columns
        .map((_, c) => c)
        .filter((c) => c in rec)
        .map((c) => `${sq(name(c))}: ${lit(c, rec[c])}`);
      out.push({ sql: `insert into ${t.from} value {${attrs.join(", ")}}`, row: n + k });
    });
  } catch (err) {
    return (err as Error).message;
  }
  return out;
}

/** What a DynamoDB save will do, in words, for the grid's foot: "status changed on item 3, item 9 deleted, 1 item added". */
export function editSummary(set: ResultSet, e: Edits): string {
  const n = set.rows.length;
  const parts: string[] = [];
  const rows = [...new Set([...Object.keys(e.cells), ...Object.keys(e.removed ?? {})].map(Number))].filter((r) => r < n && !e.deleted[r]).sort((a, b) => a - b);
  for (const r of rows) {
    const cells = e.cells[r] ?? {};
    for (const c of Object.keys(cells).map(Number)) parts.push(`${set.columns[c].name} ${set.missing?.[r]?.[c] ? "added to" : "changed on"} item ${r + 1}`);
    for (const c of Object.keys(e.removed?.[r] ?? {}).map(Number)) if (!(c in cells)) parts.push(`${set.columns[c].name} removed from item ${r + 1}`);
  }
  for (const r of Object.keys(e.deleted).map(Number).filter((r) => r < n).sort((a, b) => a - b)) parts.push(`item ${r + 1} deleted`);
  const a = e.added?.length ?? 0;
  if (a) parts.push(`${a} item${a === 1 ? "" : "s"} added`);
  const MAX = 6;
  return parts.length > MAX ? `${parts.slice(0, MAX).join(", ")} and ${parts.length - MAX} more` : parts.join(", ");
}
