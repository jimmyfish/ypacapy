/**
 * Editing result rows: which table a result came from, and the UPDATE / DELETE statements for the changes.
 * A result is editable only when it reads one table plainly (no join, group, union or distinct) and has
 * every primary key column of that table among its columns, unrenamed.
 */
import type { Conn, Engine, ResultSet, RunOutcome, TableColumn } from "../types";
import { kindOf } from "./cells";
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

export { keyCols } from "./editKey";

/** A save's statements, each with the row it changes: an index into set.rows (a new item: rows.length + k). */
export type EditPlan = { sql: string; row: number }[];

/**
 * How a grid's changes are written, and what the grid says of them. SQL's way (SQL_EDIT): one UPDATE or DELETE per
 * row in one transaction. An engine's own is its caps' gridEdit (DynamoDB's PartiQL items, lib/engine/dynamodb.ts); a grid
 * that isn't a table's brings its own (a Redis hash's HSET and HDEL, lib/redisHash.ts).
 */
export interface EditWay {
  /** what a row is called: the cell menu's Delete row (item, field), a table tab's Rows, its pager and its empty
   *  states */
  row: string;
  /** a value can be set to NULL (the cell menu's Set to NULL) */
  nulls: boolean;
  /** what a row's value is called where it can be taken off the row, not only changed, and a row added (DynamoDB's
   *  attributes): Remove attribute (Keep attribute once marked) in the cell menu and the inspector, Add item and the
   *  summary in the grid's foot, and the absent ones hatched; none: a row's values are only changed */
  attribute?: string;
  /** a key column's role, where the key's columns aren't alike (DynamoDB's partition and sort keys): the column head's
   *  mark; undefined: not one of those */
  keyRole?: (t: EditTarget, c: number) => "partition" | "sort" | undefined;
  /** how a failed save speaks of its row, where it isn't a row's (by its key's values, the database's words) */
  failed?: FailWords;
  /** Save's tooltip, before its shortcut */
  saveTitle: string;
  /** a select's `a.b` is table a read through its index b (PartiQL), not table b in schema a: the rows are a's */
  indexNames?: boolean;
  /** the target, where it isn't the table's primary key columns among the result's (targetOf's own) */
  target?: (table: string, items: Source["items"], set: ResultSet, pkCols: TableColumn[]) => EditTarget | string;
  /** a save's statements, or why they can't be written; none: SQL's (editPlan) */
  plan?: (t: EditTarget, set: ResultSet, e: Edits) => EditPlan | string;
  /**
   * writes the changes itself instead of statements in a transaction (a Redis hash's HSET and HDEL). Resolves to the
   * error to show, null when they were written, undefined when the write guard's ask was cancelled.
   */
  save?: (base: ResultSet, edits: Edits) => Promise<string | null | undefined>;
  /** why a cell cannot be edited, beyond the target's columns; null: it can */
  lock?: (t: EditTarget, set: ResultSet, r: number, c: number) => string | null;
  /** why a value can't go into a column (a number column, a map); null: it can */
  check?: (set: ResultSet, c: number, v: string | null) => string | null;
  /** the inspector's note on a cell that can't change in place (a key of an item read from the table); null: none */
  keyNote?: (t: EditTarget, set: ResultSet, r: number, c: number) => string | null;
  /** what a save will do, in words, for the grid's foot */
  summary?: (set: ResultSet, e: Edits) => string;
  /** the toast once n changes were saved to the table; none: "Saved n changes" */
  saved?: (n: number, table: string, out: Extract<RunOutcome, { kind: "done" }>) => string;
}

/** How a failed save speaks of its row, where the save goes as one transaction that a failed row takes back whole
 *  (DynamoDB's items) */
export interface FailWords {
  /** the row is named by its number, as the foot's summary says it, not by its key's values */
  byNumber: boolean;
  /** what the inspector says after the error, when it names the row */
  whole: string;
  /** a row changed since the page was read (`match` reads the error's title): what the inspector says in its place */
  changed: { match: RegExp; line: string };
  /** Save failed's tooltip, where it goes to the row */
  goTo: string;
  /** what Discard is called once a save failed */
  discard: string;
}

/** SQL's way: UPDATE and DELETE by the primary key (or the rowid), in one transaction */
export const SQL_EDIT: EditWay = { row: "row", nulls: true, saveTitle: "Write the changes in one transaction" };

/** How an engine's grid edits are written: its own (caps' gridEdit), else SQL's */
export const editWay = (engine: Engine | undefined): EditWay => caps(engine).gridEdit ?? SQL_EDIT;

/** Where the grid's edits go, and what to do once they are saved. */
export interface GridEdit {
  /** the table behind the rows; a string says why they cannot be edited; null while the table is being read */
  target: EditTarget | string | null;
  connId: string;
  connName: string;
  database: string;
  /** where the store keeps the unsaved edits: the tab and its result set (editsAt) */
  tabId: string;
  setIdx: number;
  /** the rows as they are after a save */
  onSaved: (set: ResultSet) => void;
  /** how the changes are written, where it isn't the target engine's way (editWay): a Redis hash's */
  way?: EditWay;
}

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

const kw = (t: Tok | undefined, ...w: string[]) => t?.t === "id" && w.includes(t.v.toLowerCase());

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

/** The one table a plain select reads, or why its rows cannot be edited. `sql`: the one statement that gave the rows
 *  (ResultSet.statement, cut by Rust's guard); a trailing semicolon is dropped. */
export function sourceOf(sql: string, engine: Engine): Source | string {
  const s = tokens(sql);
  while (s.length && s[s.length - 1].t === "p" && s[s.length - 1].v === ";") s.pop();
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
  // PartiQL: "orders"."by_status" reads the table through an index; the items are still the table's
  const byIndex = !!editWay(engine).indexNames && names.length === 2;
  const table = ident(names[byIndex ? 0 : names.length - 1], engine);
  const schema = names.length === 2 && !byIndex ? ident(names[0], engine) : undefined;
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
  const own = editWay(engine).target;
  if (own) return own(table, items, set, pkCols);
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
 * changes (an index into set.rows), in the order they run. A failed save names its statement; this names the row.
 * An engine with a plan of its own (editWay's) writes that instead. */
export function editPlan(t: EditTarget, set: ResultSet, e: Edits): EditPlan | string {
  const own = editWay(t.engine).plan;
  if (own) return own(t, set, e);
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
  const out: EditPlan = [];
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


// ---------- changing the pending edits ----------
// Each takes the edits as they are and gives them back changed; the grid puts the result in the store. A row index
// past the page's rows (rows.length + k) is the k-th new item.

/** without one key; an emptied inner record goes too */
function dropIn<T>(m: Record<number, Record<number, T>> | undefined, r: number, c: number): Record<number, Record<number, T>> | undefined {
  if (!m?.[r] || !(c in m[r])) return m;
  const row = { ...m[r] };
  delete row[c];
  const out = { ...m };
  if (Object.keys(row).length) out[r] = row;
  else delete out[r];
  return out;
}

/** no value: the document has no such field, the item no such attribute (unless one was just set) */
export const isMissing = (e: Edits, set: ResultSet, r: number, c: number): boolean =>
  r >= set.rows.length ? !(c in (e.added?.[r - set.rows.length] ?? {})) : !!set.missing?.[r]?.[c] && !(e.cells[r] && c in e.cells[r]);

/** an attribute marked to remove */
export const isRemoved = (e: Edits, r: number, c: number): boolean => !!e.removed?.[r]?.[c];

/** a value set: back as read, the edit goes; a value set on an attribute marked to remove keeps it */
export function editCell(e: Edits, set: ResultSet, r: number, c: number, v: string | null): Edits {
  const n = set.rows.length;
  if (r >= n) {
    const added = [...(e.added ?? [])];
    added[r - n] = { ...added[r - n], [c]: v };
    return { ...e, added };
  }
  const row = { ...(e.cells[r] ?? {}) };
  // an attribute the item didn't have: any value adds it, even null
  if (v === set.rows[r][c] && !set.missing?.[r]?.[c]) delete row[c];
  else row[c] = v;
  const cells = { ...e.cells };
  if (Object.keys(row).length) cells[r] = row;
  else delete cells[r];
  return { ...e, cells, removed: dropIn(e.removed, r, c) };
}

/** a cell back as the page read it: its edit and its removal dropped; on a new item, the attribute left out */
export function revertCell(e: Edits, set: ResultSet, r: number, c: number): Edits {
  const n = set.rows.length;
  if (r >= n) {
    const added = [...(e.added ?? [])];
    const rec = { ...added[r - n] };
    delete rec[c];
    added[r - n] = rec;
    return { ...e, added };
  }
  return { ...e, cells: dropIn(e.cells, r, c) ?? {}, removed: dropIn(e.removed, r, c) };
}

/** Remove attribute marks it (hatched, green until saved); again, it stays. A value only just set is dropped. */
export function toggleRemove(e: Edits, set: ResultSet, r: number, c: number): Edits {
  if (r >= set.rows.length || e.removed?.[r]?.[c] || set.missing?.[r]?.[c]) return revertCell(e, set, r, c);
  const removed = { ...e.removed, [r]: { ...e.removed?.[r], [c]: true as const } };
  return { ...e, cells: dropIn(e.cells, r, c) ?? {}, removed };
}

/** whether Remove attribute has something to act on: an attribute the item has (or was given), or one marked */
export const removable = (e: Edits, set: ResultSet, r: number, c: number): boolean => isRemoved(e, r, c) || !isMissing(e, set, r, c);

/** a new item, last, with no attributes yet */
export const addItem = (e: Edits): Edits => ({ ...e, added: [...(e.added ?? []), {}] });

/** a row marked for deletion, or kept again; a new item isn't in the table yet, so deleting it drops it */
export function toggleDelete(e: Edits, set: ResultSet, r: number): Edits {
  if (r >= set.rows.length) return { ...e, added: (e.added ?? []).filter((_, k) => k !== r - set.rows.length) };
  const deleted = { ...e.deleted };
  if (deleted[r]) delete deleted[r];
  else deleted[r] = true;
  return { ...e, deleted };
}
