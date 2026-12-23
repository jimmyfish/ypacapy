/**
 * Schema compare (T34): two catalog snapshots of one schema (From and To, same engine), what differs between them,
 * and the statements that make To match From. Nothing here talks to the database or runs anything: the Compare tab
 * shows the result, the person ticks changes, and the script goes to Copy, Save as .sql… or a console.
 *
 * Structure is compared, not text: tables by column (type, null, default), index, foreign key and comment; enum types
 * by value; views and routines by their DDL with whitespace evened out. Objects and their parts match by exact name,
 * so a renamed column reads as one dropped and one added.
 *
 * Column statements come from the column editor's dialects (lib/alter.ts), so Compare writes exactly what Review
 * would. Where a dialect can't make a change (SQLite retyping a column, a DuckDB table with an index) the change is
 * listed with its reason and no statement: it can't be ticked.
 */
import type { Engine, SchemaSnapshot, TableColumn, TableInfo } from "../types";
import { alterDialect, draftsOf, newDraft, problems, type ColDraft, type ColField } from "./alter";
import { caps } from "./caps";
import { sqlName } from "./complete";
import { myWire, pgWire, qualified, quoteIdent } from "./sql";

export type CmpSide = "from" | "changed" | "to";
export type CmpKind = "table" | "view" | "routine" | "enum";
export type CmpSection = "type" | "table" | "col" | "idx" | "fk" | "view" | "routine" | "cmt" | "drop";
export type CmpDropKind = "fk" | "idx" | "col" | "view" | "routine" | "table" | "type";
export interface CmpChange {
  /** stable: "orders:col:coupon_code", "orders:idx:orders_coupon_code_idx", "gift_cards:table" */
  id: string;
  obj: string;
  label: string;
  section: CmpSection;
  /** whole statements, each ending in ';' (SQL Server's views and routines in GO). []: none on this engine, reason says why */
  sql: string[];
  reason?: string;
  /** removes something only To has: starts unticked, goes in the Drops section */
  drop: boolean;
  /** what a drop removes, for ordering drops without parsing id */
  dropKind?: CmpDropKind;
  /** can fail on the rows To already has (a column becoming not null) */
  warn?: string;
  /** the id of a change this one needs (an index on a new column needs that column's add) */
  needs?: string;
}
/** a column, index, key or comment on both sides; "" = not there on that side */
export interface CmpRow { name: string; from: string; to: string; change?: string }
export interface CmpObject {
  name: string;
  kind: CmpKind;
  side: CmpSide;
  /** the list's line: "2 columns, 1 index, 1 drop", "Definition", "1 value", "DDL differs" */
  summary: string;
  /** CmpChange ids, in detail order */
  changes: string[];
  columns?: CmpRow[];
  indexes?: CmpRow[];
  keys?: CmpRow[];
  comments?: CmpRow[];
  values?: { value: string; added?: boolean; removed?: boolean }[];
  fromDdl?: string;
  toDdl?: string;
  /** the DDL differs but in nothing Compare writes statements for: both DDLs shown, no tick */
  ddlOnly?: boolean;
}
export interface CompareResult {
  objects: CmpObject[];
  same: { name: string; kind: CmpKind }[];
  changes: CmpChange[];
  /** when it was compared, HH:MM, for the script's header (a script put together later still says when it was read) */
  at?: string;
}

type TableIndex = TableInfo["indexes"][number];
type TableKey = TableInfo["foreignKeys"][number];
type SnapTable = SchemaSnapshot["tables"][number];
type SnapObject = SchemaSnapshot["views"][number];
type SnapEnum = SchemaSnapshot["enums"][number];

/** Postgres and Supabase share a catalog and DDL, so they compare with each other */
const PG_LIKE: readonly Engine[] = ["postgres", "supabase"];
/** PostgreSQL or Supabase: the same SQL in a compare script (CockroachDB left out on purpose) */
export const pgLike = (e: Engine): boolean => PG_LIKE.includes(e);
export const sameCompareEngine = (a: Engine, b: Engine): boolean => a === b || (pgLike(a) && pgLike(b));

// ---------- small text helpers ----------

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const end = (s: string) => (/;\s*$/.test(s) ? s.trimEnd() : `${s.trimEnd()};`);
/** DDL as compared: lines trimmed, blank runs collapsed, so layout alone isn't a difference */
const norm = (ddl: string) =>
  ddl
    .split("\n")
    .map((l) => l.trim())
    .filter((l, i, a) => l || (i > 0 && a[i - 1]))
    .join("\n")
    .trim();

/**
 * A table's DDL as statements: a line ending in ';' ends one. Fine for a table's text (create, indexes, comments),
 * which has no bodies with ';' inside; views and routines are kept whole instead.
 */
function statements(ddl: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  for (const line of ddl.split("\n")) {
    if (!cur.length && (!line.trim() || line.trim().startsWith("--"))) continue;
    cur.push(line);
    if (line.trimEnd().endsWith(";")) {
      out.push(cur.join("\n").trim());
      cur = [];
    }
  }
  if (cur.join("").trim()) out.push(end(cur.join("\n").trim()));
  return out;
}

const byName = <T extends { name: string }>(xs: T[]) => new Map(xs.map((x) => [x.name, x]));
/** From's names in From's order, then To's own */
const union = <T extends { name: string }>(from: T[], to: T[]) => [...new Set([...from.map((x) => x.name), ...to.map((x) => x.name)])];
const sorted = (xs: Iterable<string>) => [...xs].sort((a, b) => a.localeCompare(b));

/** an index's column list ("a, b desc") as bare column names */
const idxCols = (cols: string) => cols.split(",").map((c) => c.trim().split(/\s+/)[0].replace(/^["`[]|["`\]]$/g, ""));

// ---------- tables ----------

/** a column as the detail shows it */
function colText(c: TableColumn | undefined, my: boolean): string {
  if (!c) return "";
  return `${c.type}${c.primary ? " primary key" : c.nullable ? "" : " not null"}${c.default ? ` default ${c.default}` : ""}${my && c.mysql?.comment ? ` comment ${lit(c.mysql.comment)}` : ""}`;
}
const idxText = (i: TableIndex | undefined) => (i ? `${i.columns}${i.primary ? ", primary key" : i.unique ? ", unique" : ""}` : "");
const noAction = (d: string) => !d.trim() || /^no action$/i.test(d.trim());
const keyText = (k: TableKey | undefined) => (k ? `${k.column} references ${k.target.table} (${k.target.columns.join(", ")})${noAction(k.onDelete) ? "" : ` on delete ${k.onDelete.toLowerCase()}`}` : "");
const sameKey = (a: TableKey, b: TableKey) => a.from.join() === b.from.join() && a.target.table === b.target.table && a.target.columns.join() === b.target.columns.join() && noAction(a.onDelete) === noAction(b.onDelete) && (noAction(a.onDelete) || a.onDelete.toLowerCase() === b.onDelete.toLowerCase());
const sameIdx = (a: TableIndex, b: TableIndex) => a.columns === b.columns && a.unique === b.unique && a.method === b.method;
/** indexes compare leaves alone: the primary key's (it comes with the table) and DuckDB's key indexes */
const ownIdx = (i: TableIndex) => !i.primary && i.method !== "constraint";

const fieldsDiffer = (a: TableColumn, b: TableColumn): ColField[] =>
  [a.type.trim() !== b.type.trim() && "type", a.nullable !== b.nullable && "nullable", (a.default ?? "").trim() !== (b.default ?? "").trim() && "def"].filter(Boolean) as ColField[];

/** "comment on column public.orders.total is 'x';" -> what it's on, its target and its text */
const COMMENT = /^comment\s+on\s+(table|column|view|materialized\s+view|foreign\s+table)\s+([\s\S]+?)\s+is\s+([\s\S]*?);?\s*$/i;
function commentsOf(ddl: string): Map<string, { what: string; target: string; text: string; stmt: string }> {
  const out = new Map<string, { what: string; target: string; text: string; stmt: string }>();
  for (const s of statements(ddl)) {
    const m = s.match(COMMENT);
    if (m) out.set(`${m[1].toLowerCase()} ${m[2]}`, { what: m[1], target: m[2], text: m[3].replace(/^'([\s\S]*)'$/, "$1").replace(/''/g, "'"), stmt: s });
  }
  return out;
}
/** a comment's row name: the column's own name, or the table's */
const commentName = (c: { what: string; target: string }, table: string) =>
  /^column$/i.test(c.what) ? (c.target.match(/(?:"((?:[^"]|"")*)"|([^."]+))$/)?.slice(1).find(Boolean) ?? c.target) : table;
/** MySQL/MariaDB: the table's COMMENT='…' in SHOW CREATE TABLE's last line, as written (already escaped) */
const myTableComment = (ddl: string) => ddl.match(/^\)[^\n]*?\bCOMMENT='((?:[^'\\]|''|\\.)*)'/im)?.[1] ?? "";

interface Ctx {
  engine: Engine;
  schema: string;
  names: { from: string; to: string };
  changes: CmpChange[];
  /** From's schema as its catalog names it (a key's target says it) */
  fromSchema: string;
  /** tables only From has: a key or index pointing at one needs its create */
  newTables: Set<string>;
  fromTables: Set<string>;
}

/** Why Compare writes no ALTERs on an engine without a column editor (ClickHouse, Cassandra) */
const noAlterReason = (e: Engine) => `Compare doesn't write ALTERs for ${caps(e).name}. Make this one in a console.`;

function addChange(cx: Ctx, c: Omit<CmpChange, "drop"> & { drop?: boolean }): string {
  cx.changes.push({ drop: false, ...c });
  return c.id;
}

/** one column's statements through the column editor's dialect, each ending in ';' */
function colSql(cx: Ctx, table: string, d: ColDraft): string[] {
  const dialect = alterDialect(cx.engine)!;
  return dialect.statements(qualified(cx.engine, cx.schema, table), (n) => quoteIdent(cx.engine, n), [d]).map(end);
}

function compareTable(cx: Ctx, f: SnapTable, t: SnapTable): CmpObject | null {
  const { engine, schema } = cx;
  const dialect = alterDialect(engine);
  const my = myWire(engine);
  const name = f.name;
  const qt = qualified(engine, schema, name);
  const ids: string[] = [];
  const counts = { col: 0, idx: 0, fk: 0, cmt: 0, drop: 0 };
  const fi: TableInfo = f.info, ti: TableInfo = t.info;

  // columns: From-only added, To-only dropped, both differing changed to From's
  const fc = byName(fi.columns), tc = byName(ti.columns);
  const added = new Map<string, string>();
  const columns: CmpRow[] = union(fi.columns, ti.columns).map((n) => {
    const a = fc.get(n), b = tc.get(n);
    const row: CmpRow = { name: n, from: colText(a, my), to: colText(b, my) };
    let ch: Omit<CmpChange, "drop"> & { drop?: boolean } | null = null;
    if (a && !b) {
      const d: ColDraft = { ...newDraft(), name: n, type: a.type, nullable: a.nullable, def: a.default ?? "" };
      const why = !dialect ? noAlterReason(engine) : problems(engine, [d])[0]?.message;
      ch = { id: `${name}:col:${n}`, obj: name, label: `Add column ${n}`, section: "col", sql: why ? [] : colSql(cx, name, d), reason: why || undefined };
      added.set(n, ch.id);
      counts.col++;
    } else if (!a && b) {
      const d = { ...draftsOf([b])[0], drop: true };
      const why = !dialect ? noAlterReason(engine) : dialect.noDrop(b, ti, caps(engine).name);
      ch = { id: `${name}:col:${n}`, obj: name, label: `Drop column ${n}`, section: "drop", drop: true, dropKind: "col", sql: why ? [] : colSql(cx, name, d), reason: why ?? undefined };
      counts.drop++;
    } else if (a && b) {
      const fields = fieldsDiffer(a, b);
      // MODIFY restates the comment, so on MySQL a comment of its own is a column change too
      const myCmt = my && (a.mysql?.comment ?? "") !== (b.mysql?.comment ?? "");
      if (fields.length || myCmt) {
        // To's column, set to From's values; MySQL's MODIFY says From's comment and extras again
        const d: ColDraft = { from: my ? { ...b, mysql: a.mysql ?? b.mysql } : b, name: n, type: a.type, nullable: a.nullable, def: a.default ?? "", drop: false };
        const why = !dialect ? noAlterReason(engine) : (fields.map((fl) => dialect.lock(fl, b, ti)).find(Boolean) ?? null);
        ch = {
          id: `${name}:col:${n}`, obj: name, label: `Change ${n}`, section: "col",
          sql: why ? [] : colSql(cx, name, d), reason: why ?? undefined,
          warn: b.nullable && !a.nullable ? `Fails if a row of ${name} on ${cx.names.to} has a null ${n}.` : undefined,
        };
        counts.col++;
      }
    }
    if (ch) {
      row.change = addChange(cx, ch);
      ids.push(ch.id);
    }
    return row;
  });

  // a part on a column this compare adds, or pointing at a table it creates, needs that first
  const needsOf = (cols: string[], target?: string) => cols.map((c) => added.get(c)).find(Boolean) ?? (target && cx.newTables.has(target) ? `${target}:table` : undefined);

  // indexes: drop per dialect, create the same everywhere
  const dropIdx = (n: string) =>
    my ? `ALTER TABLE ${qt} DROP INDEX ${quoteIdent(engine, n)};` : engine === "mssql" ? `DROP INDEX ${quoteIdent(engine, n)} ON ${qt};` : `DROP INDEX ${qualified(engine, schema, n)};`;
  const makeIdx = (i: TableIndex) => {
    // Postgres says a method other than btree (gin, gist…) in the create
    const using = pgLike(engine) && i.method && i.method !== "btree" ? ` USING ${i.method}` : "";
    return `CREATE ${i.unique ? "UNIQUE " : ""}INDEX ${quoteIdent(engine, i.name)} ON ${qt}${using} (${i.columns});`;
  };
  const fx = byName(fi.indexes), tx = byName(ti.indexes);
  const indexes: CmpRow[] = union(fi.indexes, ti.indexes).map((n) => {
    const a = fx.get(n), b = tx.get(n);
    const row: CmpRow = { name: n, from: idxText(a), to: idxText(b) };
    if ((a && !ownIdx(a)) || (b && !ownIdx(b)) || (a && b && sameIdx(a, b))) return row;
    const why = dialect ? undefined : noAlterReason(engine);
    const sql = why ? [] : a && b ? [dropIdx(n), makeIdx(a)] : a ? [makeIdx(a)] : [dropIdx(n)];
    const id = addChange(cx, {
      id: `${name}:idx:${n}`, obj: name, label: `${a && b ? "Change" : a ? "Create" : "Drop"} index ${n}`,
      section: b && !a ? "drop" : "idx", drop: !a, dropKind: a ? undefined : "idx", sql, reason: why, needs: a ? needsOf(idxCols(a.columns)) : undefined,
    });
    if (a) counts.idx++;
    else counts.drop++;
    ids.push(id);
    row.change = id;
    return row;
  });

  // foreign keys: SQLite and DuckDB only take them in CREATE TABLE
  const fkWhy = !dialect ? noAlterReason(engine) : engine === "sqlite" || engine === "duckdb" ? `${caps(engine).name} can't add or drop a foreign key with ALTER. Rebuild the table in a console.` : undefined;
  const q = (n: string) => quoteIdent(engine, n);
  const dropFk = (n: string) => `ALTER TABLE ${qt} DROP ${my ? "FOREIGN KEY" : "CONSTRAINT"} ${q(n)};`;
  const makeFk = (k: TableKey) => {
    // a key to a table in the compared schema points at To's copy of it (the schemas may be named differently); one to
    // another schema (auth.users) stays there, whatever tables share the name
    const ts = cx.fromTables.has(k.target.table) && (!k.target.schema || k.target.schema === cx.fromSchema) ? schema : k.target.schema;
    return `ALTER TABLE ${qt} ADD CONSTRAINT ${q(k.name)}\n  FOREIGN KEY (${k.from.map(q).join(", ")}) REFERENCES ${qualified(engine, ts, k.target.table)} (${k.target.columns.map(q).join(", ")})${noAction(k.onDelete) ? "" : ` ON DELETE ${k.onDelete.toUpperCase()}`};`;
  };
  const fk = byName(fi.foreignKeys), tk = byName(ti.foreignKeys);
  const keys: CmpRow[] = union(fi.foreignKeys, ti.foreignKeys).map((n) => {
    const a = fk.get(n), b = tk.get(n);
    const row: CmpRow = { name: n, from: keyText(a), to: keyText(b) };
    if (a && b && sameKey(a, b)) return row;
    const sql = fkWhy ? [] : a && b ? [dropFk(n), makeFk(a)] : a ? [makeFk(a)] : [dropFk(n)];
    const id = addChange(cx, {
      id: `${name}:fk:${n}`, obj: name, label: `${a && b ? "Change" : a ? "Add" : "Drop"} foreign key ${n}`,
      section: b && !a ? "drop" : "fk", drop: !a, dropKind: a ? undefined : "fk", sql, reason: fkWhy, needs: a ? needsOf(a.from, a.target.table) : undefined,
    });
    if (a) counts.fk++;
    else counts.drop++;
    ids.push(id);
    row.change = id;
    return row;
  });

  // comments: COMMENT ON statements where the engine writes them in its DDL, MySQL's table COMMENT
  let comments: CmpRow[] | undefined;
  const cmtId = `${name}:cmt`;
  if (pgWire(engine) || engine === "oracle" || engine === "duckdb") {
    const a = commentsOf(f.ddl), b = commentsOf(t.ddl);
    const sql: string[] = [];
    comments = [];
    const labels: string[] = [];
    for (const k of new Set([...a.keys(), ...b.keys()])) {
      const x = a.get(k), y = b.get(k);
      const row: CmpRow = { name: commentName((x ?? y)!, name), from: x?.text ?? "", to: y?.text ?? "" };
      if (x?.text !== y?.text) {
        // a comment only To has is cleared: Oracle clears with '', the others with null
        sql.push(x ? end(x.stmt) : `COMMENT ON ${y!.what.toUpperCase()} ${y!.target} IS ${engine === "oracle" ? "''" : "NULL"};`);
        labels.push(row.name);
        row.change = cmtId;
      }
      comments.push(row);
    }
    if (sql.length) {
      addChange(cx, { id: cmtId, obj: name, label: labels.length === 1 ? (labels[0] === name ? "Change the table's comment" : `Change ${labels[0]}'s comment`) : `Change ${labels.length} comments`, section: "cmt", sql });
      ids.push(cmtId);
      counts.cmt += labels.length;
    }
  } else if (my) {
    const a = myTableComment(f.ddl), b = myTableComment(t.ddl);
    const unq = (s: string) => s.replace(/''/g, "'").replace(/\\(.)/g, "$1");
    comments = a || b ? [{ name, from: unq(a), to: unq(b) }] : undefined;
    if (a !== b) {
      addChange(cx, { id: cmtId, obj: name, label: "Change the table's comment", section: "cmt", sql: [`ALTER TABLE ${qt} COMMENT = '${a}';`] });
      comments![0].change = cmtId;
      ids.push(cmtId);
      counts.cmt++;
    }
  }

  const ddlDiffers = norm(f.ddl) !== norm(t.ddl);
  if (!ids.length && !ddlDiffers) return null;
  if (!ids.length) return { name, kind: "table", side: "changed", summary: "DDL differs", changes: [], ddlOnly: true, fromDdl: f.ddl, toDdl: t.ddl, columns, indexes, keys, comments };
  const summary = [
    counts.col && plural(counts.col, "column"),
    counts.idx && plural(counts.idx, "index", "indexes"),
    counts.fk && plural(counts.fk, "foreign key"),
    counts.cmt && plural(counts.cmt, "comment"),
    counts.drop && plural(counts.drop, "drop"),
  ].filter(Boolean).join(", ");
  return { name, kind: "table", side: "changed", summary, changes: ids, columns, indexes, keys, comments };
}

/** new tables in the order they can be created: a table another new one's key points at comes first */
function createOrder(tables: SnapTable[]): SnapTable[] {
  const by = byName(tables), out: SnapTable[] = [], seen = new Set<string>();
  const visit = (t: SnapTable) => {
    if (seen.has(t.name)) return;
    seen.add(t.name);
    for (const k of t.info.foreignKeys) {
      const dep = by.get(k.target.table);
      if (dep) visit(dep);
    }
    out.push(t);
  };
  [...tables].sort((a, b) => a.name.localeCompare(b.name)).forEach(visit);
  return out;
}

// ---------- views and routines ----------

/** what a view's or routine's DDL creates, from its head: "view", "materialized view", "function", "procedure"… */
const ddlKind = (ddl: string, fallback: string) => ddl.slice(0, 300).match(/\b(materialized\s+view|view|function|procedure|package|macro)\b/i)?.[1].toLowerCase().replace(/\s+/, " ") ?? fallback;

/** CREATE OR REPLACE where the engine has it for this kind; elsewhere (and for a materialized view) drop and create */
function replaceable(e: Engine, kind: string): boolean {
  if (kind === "materialized view") return false;
  if (pgWire(e) || e === "oracle" || e === "mariadb") return true;
  // MySQL has OR REPLACE for views only, not for functions and procedures
  return e === "mysql" && kind === "view";
}

/** a leading CREATE made CREATE OR REPLACE, in the DDL's own case (pg_get_functiondef already says it) */
const orReplace = (ddl: string) => ddl.replace(/^(\s*)(create)\s+(?!or\s+replace\b)/i, (_m, sp: string, c: string) => `${sp}${c} ${c === "CREATE" ? "OR REPLACE" : "or replace"} `);

function dropObject(cx: Ctx, kind: string, name: string): string {
  const s = `DROP ${kind.toUpperCase()} ${qualified(cx.engine, cx.schema, name)};`;
  // SQL Server: CREATE VIEW / PROCEDURE has to start its own batch
  return cx.engine === "mssql" ? `${s}\nGO` : s;
}

function compareDefs(cx: Ctx, kind: "view" | "routine", from: SnapObject[], to: SnapObject[], objects: CmpObject[], same: CompareResult["same"]) {
  const fm = byName(from), tm = byName(to);
  for (const name of sorted(new Set([...fm.keys(), ...tm.keys()]))) {
    const a = fm.get(name), b = tm.get(name);
    const k = ddlKind((a ?? b)!.ddl, kind === "view" ? "view" : "function");
    const id = `${name}:${kind}`;
    if (a && b && norm(a.ddl) === norm(b.ddl)) {
      same.push({ name, kind });
      continue;
    }
    if (a && !b) addChange(cx, { id, obj: name, label: `Create ${k} ${name}`, section: kind, sql: [a.ddl.trim()] });
    else if (!a && b) addChange(cx, { id, obj: name, label: `Drop ${k} ${name}`, section: "drop", drop: true, dropKind: kind, sql: [dropObject(cx, k, name)] });
    else addChange(cx, { id, obj: name, label: `Replace ${name}`, section: kind, sql: replaceable(cx.engine, k) ? [orReplace(a!.ddl.trim())] : [dropObject(cx, k, name), a!.ddl.trim()] });
    objects.push({ name, kind, side: a && b ? "changed" : a ? "from" : "to", summary: "Definition", changes: [id], fromDdl: a?.ddl, toDdl: b?.ddl });
  }
}

// ---------- enums (Postgres family) ----------

/** an enum's name without its schema: Rust sends quote_ident(schema) || '.' || quote_ident(type), each side with its
 *  own schema, so From's and To's copies only match by the type's own name (unquoted) */
function bareEnum(full: string): string {
  const unq = (s: string) => (s.startsWith('"') && s.endsWith('"') && s.length > 1 ? s.slice(1, -1).replace(/""/g, '"') : s);
  let i = 0;
  if (full.startsWith('"')) {
    // a quoted schema: up to its closing quote ("" inside is one quote)
    for (i = 1; i < full.length; i++) {
      if (full[i] !== '"') continue;
      if (full[i + 1] === '"') i++;
      else break;
    }
    i++;
  } else i = full.indexOf(".");
  return full[i] === "." ? unq(full.slice(i + 1)) : unq(full);
}

function compareEnums(cx: Ctx, from: SnapEnum[], to: SnapEnum[], objects: CmpObject[], same: CompareResult["same"]) {
  const bare = (xs: SnapEnum[]) => xs.map((e) => ({ ...e, name: bareEnum(e.name) }));
  const fm = byName(bare(from)), tm = byName(bare(to));
  const list = (vs: string[]) => vs.map(lit).join(", ");
  for (const name of sorted(new Set([...fm.keys(), ...tm.keys()]))) {
    const a = fm.get(name), b = tm.get(name);
    const id = `${name}:type`;
    // written in To's schema, as tables are (the schemas may be named differently)
    const qn = qualified(cx.engine, cx.schema, name);
    if (a && !b) {
      addChange(cx, { id, obj: name, label: `Create type ${name}`, section: "type", sql: [`CREATE TYPE ${qn} AS ENUM (${list(a.values)});`] });
      objects.push({ name, kind: "enum", side: "from", summary: plural(a.values.length, "value"), changes: [id], values: a.values.map((value) => ({ value, added: true })) });
      continue;
    }
    if (!a && b) {
      addChange(cx, { id, obj: name, label: `Drop type ${name}`, section: "drop", drop: true, dropKind: "type", sql: [`DROP TYPE ${qn};`] });
      objects.push({ name, kind: "enum", side: "to", summary: plural(b.values.length, "value"), changes: [id], values: b.values.map((value) => ({ value, removed: true })) });
      continue;
    }
    const fv = a!.values, tv = b!.values;
    if (fv.join("\u0000") === tv.join("\u0000")) {
      same.push({ name, kind: "enum" });
      continue;
    }
    const ids: string[] = [];
    // added values, each placed after the value before it in From (already there, or added just above)
    const adds = fv.filter((v) => !tv.includes(v));
    if (adds.length) {
      const sql = adds.map((v) => {
        const i = fv.indexOf(v);
        return `ALTER TYPE ${qn} ADD VALUE ${lit(v)} ${i > 0 ? `AFTER ${lit(fv[i - 1])}` : `BEFORE ${lit(tv[0])}`};`;
      });
      ids.push(addChange(cx, { id, obj: name, label: `Add value${adds.length > 1 ? "s" : ""} ${adds.map(lit).join(", ")}`, section: "type", sql }));
    }
    // values To has that From doesn't, or the shared ones in another order: no ALTER TYPE does that
    const removed = tv.filter((v) => !fv.includes(v));
    const shared = fv.filter((v) => tv.includes(v));
    const reordered = shared.join("\u0000") !== tv.filter((v) => fv.includes(v)).join("\u0000");
    if (removed.length || reordered) {
      const reason = cx.engine === "cockroach" ? "CockroachDB can't reorder an enum value, and Compare doesn't script dropping one. Do it in a console." : "Postgres can't drop or reorder an enum value.";
      ids.push(addChange(cx, { id: `${name}:type-fix`, obj: name, label: removed.length ? `Drop value${removed.length > 1 ? "s" : ""} ${removed.map(lit).join(", ")}` : "Reorder values", section: "type", sql: [], reason }));
    }
    const values = [...fv.map((value) => ({ value, added: !tv.includes(value) || undefined })), ...removed.map((value) => ({ value, removed: true }))];
    objects.push({ name, kind: "enum", side: "changed", summary: plural(adds.length + removed.length || shared.length, "value"), changes: ids, values });
  }
}

// ---------- the compare ----------

/**
 * From's snapshot with its schema's name written as To's. The script changes To, so From's text has to name To's
 * schema, and the same object in two schemas has to read the same. A scan over tokens, not a parser: comments and
 * strings stay as they are (but for a sequence's name in nextval('…') or '…'::regclass), and only the first part of
 * a dotted name is a schema.
 */
function respell(engine: Engine, from: SchemaSnapshot, fromSchema: string, to: SchemaSnapshot, schema: string): SchemaSnapshot {
  const quote = caps(engine).sql?.quote;
  // [ … ] is a name on SQL Server only: elsewhere it's an array, with names of its own inside
  const id = String.raw`(?:"(?:[^"]|"")*"|${"`(?:[^`]|``)*`"}${quote === "bracket" ? String.raw`|\[(?:[^\]]|\]\])*\]` : ""}|[\p{L}\p{N}_@#](?:[\p{L}\p{N}_@#]|\$(?!\$))*)`;
  // a backslash escapes a quote in MySQL's and ClickHouse's strings, and in PostgreSQL's E'…'
  const str = String.raw`${quote === "backtick" ? "" : "E"}'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'`;
  // comment | string, in nextval( or cast to regclass | $tag$ | 1..n | a later part of a dotted name | a name, and the one after its dot
  const token = new RegExp(String.raw`--[^\n]*|/\*[\s\S]*?\*/|(nextval\s*\(\s*)?(${str})(\s*::\s*regclass\b)?|\$\w*\$|\.\.|\.\s*${id}|(${id})(?:(?=\s*\.\s*(${id}))|)`, "giu");
  const isQuoted = (s: string) => /^["`[]/.test(s);
  const unquoted = (s: string) => (isQuoted(s) ? s.slice(1, -1).replace(/(["`\]])\1/g, "$1") : s);

  // with a table named like the schema, orders.id may be its column: only a name From has makes orders a schema then
  const relations = [...from.tables, ...from.views].map((o) => o.name.toLowerCase());
  const known = relations.includes(fromSchema.toLowerCase()) ? new Set([...relations, ...from.routines.map((o) => o.name.toLowerCase()), ...from.enums.map((e) => bareEnum(e.name).toLowerCase())]) : null;

  // MySQL, SQL Server and Oracle quote every name in their DDL; the others only one that needs it (DuckDB: one with capitals too)
  const alwaysQuotes = myWire(engine) || engine === "mssql" || engine === "oracle";
  const plain = engine === "duckdb" && /[A-Z]/.test(schema) ? quoteIdent(engine, schema) : sqlName(engine, schema);
  const written = (was: string) => {
    if (!alwaysQuotes || !isQuoted(was)) return plain;
    const close = was[was.length - 1];
    return `${was[0]}${schema.split(close).join(close + close)}${close}`;
  };
  const text = (sql: string, isName = false): string =>
    sql.replace(token, (all: string, nextval = "", s = "", cast = "", name = "", after = "") => {
      if (s) return (nextval || cast) && s[0] === "'" ? `${nextval}${lit(text(s.slice(1, -1).replace(/''/g, "'"), true))}${cast}` : all;
      if (!after || (isQuoted(name) ? unquoted(name) !== fromSchema : name.toLowerCase() !== fromSchema.toLowerCase())) return all;
      return known && !isName && !known.has(unquoted(after).toLowerCase()) ? all : written(name);
    });

  // PostgreSQL leaves public, on everyone's search_path, out of a column's type and default (order_status, not
  // public.order_status): a pair that differs in that alone is the same, so From's takes To's spelling
  const publicLeftOut = pgWire(engine) && (schema === "public" || fromSchema === "public");
  const short = (s: string) => s.split(`${plain}.`).join("");
  const like = (sql: string, tos: string | null | undefined) => {
    const out = text(sql);
    return publicLeftOut && tos && short(out) === short(tos) ? tos : out;
  };
  const tt = byName(to.tables);
  const ddls = (xs: SnapObject[]) => xs.map((o) => ({ ...o, ddl: text(o.ddl) }));
  return {
    ...from,
    tables: from.tables.map((t) => {
      const tos = tt.get(t.name)?.info;
      const tc = byName(tos?.columns ?? []), tx = byName(tos?.indexes ?? []);
      const columns = t.info.columns.map((c) => ({ ...c, type: like(c.type, tc.get(c.name)?.type), default: c.default && like(c.default, tc.get(c.name)?.default) }));
      const indexes = t.info.indexes.map((i) => ({ ...i, columns: like(i.columns, tx.get(i.name)?.columns) }));
      return { ...t, ddl: text(t.ddl), info: { ...t.info, columns, indexes } };
    }),
    views: ddls(from.views),
    routines: ddls(from.routines),
  };
}

const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** `schema` is To's, the one the script changes; fromSchema is From's, when it has another name */
export function compareSnapshots(engine: Engine, schema: string, source: SchemaSnapshot, to: SchemaSnapshot, names: { from: string; to: string }, fromSchema = schema): CompareResult {
  const from = fromSchema === schema ? source : respell(engine, source, fromSchema, to, schema);
  const ft = byName(from.tables), tt = byName(to.tables);
  const cx: Ctx = { engine, schema, fromSchema, names, changes: [], newTables: new Set(from.tables.filter((t) => !tt.has(t.name)).map((t) => t.name)), fromTables: new Set(ft.keys()) };
  const objects: CmpObject[] = [];
  const same: CompareResult["same"] = [];

  // new tables first, in create order, so the script's New tables section creates a key's target before the key
  for (const t of createOrder(from.tables.filter((t) => cx.newTables.has(t.name)))) {
    const id = addChange(cx, { id: `${t.name}:table`, obj: t.name, label: `Create table ${t.name}`, section: "table", sql: statements(t.ddl) });
    const fks = t.info.foreignKeys.length;
    objects.push({ name: t.name, kind: "table", side: "from", summary: [plural(t.info.columns.length, "column"), fks && plural(fks, "foreign key")].filter(Boolean).join(", "), changes: [id], fromDdl: t.ddl, columns: t.info.columns.map((c) => ({ name: c.name, from: colText(c, myWire(engine)), to: "" })) });
  }
  for (const name of sorted(new Set([...ft.keys(), ...tt.keys()]))) {
    const f = ft.get(name), t = tt.get(name);
    if (!t) continue;
    if (!f) {
      const id = addChange(cx, { id: `${name}:table`, obj: name, label: `Drop table ${name}`, section: "drop", drop: true, dropKind: "table", sql: [`DROP TABLE ${qualified(engine, schema, name)};`] });
      objects.push({ name, kind: "table", side: "to", summary: plural(t.info.columns.length, "column"), changes: [id], toDdl: t.ddl, columns: t.info.columns.map((c) => ({ name: c.name, from: "", to: colText(c, myWire(engine)) })) });
      continue;
    }
    const o = compareTable(cx, f, t);
    if (o) objects.push(o);
    else same.push({ name, kind: "table" });
  }
  compareDefs(cx, "view", from.views, to.views, objects, same);
  compareDefs(cx, "routine", from.routines, to.routines, objects, same);
  compareEnums(cx, from.enums, to.enums, objects, same);

  const SIDE: Record<CmpSide, number> = { from: 0, changed: 1, to: 2 };
  objects.sort((a, b) => SIDE[a.side] - SIDE[b.side] || a.name.localeCompare(b.name));
  same.sort((a, b) => a.name.localeCompare(b.name));
  return { objects, same, changes: cx.changes, at: hhmm() };
}

// ---------- ticks ----------

/** Every change that has a statement, except drops: those take data with them and wait to be ticked */
export const defaultTicks = (r: CompareResult): Set<string> => new Set(r.changes.filter((c) => c.sql.length && !c.drop).map((c) => c.id));

/** Tick or untick a change. Ticking also ticks what it needs; unticking also unticks what needs it. A change with no
 *  statement can't be ticked. */
export function setTick(r: CompareResult, ticked: ReadonlySet<string>, id: string, on: boolean): Set<string> {
  const out = new Set(ticked);
  const by = new Map(r.changes.map((c) => [c.id, c]));
  if (on) {
    for (let c = by.get(id); c?.sql.length && !out.has(c.id); c = c.needs ? by.get(c.needs) : undefined) out.add(c.id);
  } else {
    const drop = (x: string) => {
      if (!out.delete(x)) return;
      for (const c of r.changes) if (c.needs === x) drop(c.id);
    };
    drop(id);
  }
  return out;
}

/** an object's changes that can be ticked, by its ids (CmpObject.changes): a view and a function can share a name */
const ofObj = (r: CompareResult, ids: string[]) => r.changes.filter((c) => ids.includes(c.id) && c.sql.length);

export function setObjTick(r: CompareResult, ticked: ReadonlySet<string>, ids: string[], on: boolean): Set<string> {
  return ofObj(r, ids).reduce((t, c) => setTick(r, t, c.id, on), new Set(ticked));
}

export function objTick(r: CompareResult, ticked: ReadonlySet<string>, ids: string[]): "all" | "some" | "none" {
  const mine = ofObj(r, ids), on = mine.filter((c) => ticked.has(c.id)).length;
  return !on ? "none" : on === mine.length ? "all" : "some";
}

export const statementCount = (r: CompareResult, ticked: ReadonlySet<string>): number => r.changes.reduce((n, c) => n + (ticked.has(c.id) ? c.sql.length : 0), 0);

// ---------- the script ----------

const SECTIONS: [CmpSection, string][] = [
  ["type", "-- Enum types"],
  ["table", "-- New tables"],
  ["col", "-- Columns"],
  ["idx", "-- Indexes"],
  ["fk", "-- Foreign keys"],
  ["view", "-- Views"],
  ["routine", "-- Functions"],
  ["cmt", "-- Comments"],
  ["drop", "-- Drops: these take their data with them"],
];
/** drops in an order that can run: keys and indexes before columns, views before the tables under them, types last */
const DROP_RANK: Record<CmpDropKind, number> = { fk: 0, idx: 1, col: 2, view: 3, routine: 3, table: 4, type: 5 };
const dropRank = (c: CmpChange) => {
  const k = c.dropKind ?? (c.id.startsWith(`${c.obj}:`) ? c.id.slice(c.obj.length + 1).split(":")[0] : c.id.split(":")[1]);
  return DROP_RANK[k as CmpDropKind] ?? 3;
};

/** begin/commit where the engine takes DDL in a transaction; null: each statement lands on its own */
function txOf(e: Engine): [string, string] | null {
  if (pgLike(e) || e === "sqlite" || e === "duckdb") return ["begin;", "commit;"];
  if (e === "mssql") return ["set xact_abort on;\nbegin transaction;", "commit;"];
  return null;
}

export function compareScript(engine: Engine, r: CompareResult, ticked: ReadonlySet<string>, head: { from: string; to: string }): string {
  const out = [`-- Makes ${head.to} match ${head.from}`, `-- Compared at ${r.at ?? hhmm()}. Nothing here has run.`];
  const on = r.changes.filter((c) => ticked.has(c.id) && c.sql.length);
  if (!on.length) return [...out, "", "-- Nothing ticked yet.", ""].join("\n");
  const lines = (cs: CmpChange[]) => cs.flatMap((c) => [...(c.warn ? [`-- Can fail on existing rows: see ${c.obj} in the list`] : []), ...c.sql]);
  const of = (s: CmpSection) => {
    const cs = on.filter((c) => c.section === s);
    return s === "drop" ? cs.sort((a, b) => dropRank(a) - dropRank(b)) : cs;
  };
  const tx = txOf(engine);
  let sections = SECTIONS;
  if (pgLike(engine)) {
    // a new enum value can't be used in the transaction that adds it, so types go first, outside it
    const types = of("type");
    if (types.length) out.push("", "-- Runs on its own first: Postgres can't use a new enum value in the transaction that adds it", ...lines(types));
    sections = SECTIONS.filter(([s]) => s !== "type");
  }
  if (tx) out.push("", tx[0]);
  else out.push(`-- ${caps(engine).name} commits each statement as it runs: if one fails, the ones above it stay done.`);
  for (const [s, title] of sections) {
    const cs = of(s);
    if (cs.length) out.push("", title, ...lines(cs));
  }
  if (tx) out.push("", tx[1]);
  return `${out.join("\n")}\n`;
}
