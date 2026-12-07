/**
 * Editing a table's columns (Columns tab): drafts of each column, what's wrong with them, and the ALTER statements
 * that make the table match. Nothing here talks to the database; the Review dialog sends the statements through
 * apply_edits (ddl), behind the write guard.
 *
 * PostgreSQL: renames first, then one ALTER TABLE with every other change, all in one transaction.
 * MySQL/MariaDB: one ALTER TABLE (it commits DDL on its own, so one statement is what keeps it all-or-nothing).
 *   MODIFY / CHANGE restate the whole column, so its charset, auto_increment, on update and comment are said again.
 * SQLite: one ALTER TABLE per change, in one transaction. It can only add, rename and drop columns.
 * SQL Server: one ALTER TABLE per change, in one transaction; sp_rename renames, last. A default is a constraint
 *   with its own name, which the catalog doesn't give: changing or dropping one finds it by its column first.
 * DuckDB: renames first, then one ALTER TABLE per change, all in one transaction. A table with an index made by
 *   CREATE INDEX only takes new columns; a key's column keeps its type and stays, and so does any column before it;
 *   a foreign key's column keeps its name. A table another table's key points at refuses renames and drops, which
 *   the catalog read here can't see, so DuckDB's own error says so and nothing is kept.
 */
import type { Conn, Engine, TableColumn, TableInfo } from "../types";
import { myWire, pgWire, qualified, quoteIdent } from "./sql";
import { caps, editLock } from "./caps";

export interface ColDraft {
  /** the column as the catalog has it; null: a new column */
  from: TableColumn | null;
  name: string;
  type: string;
  nullable: boolean;
  /** SQL, as the catalog says it ('pending'::text, now()); empty: no default */
  def: string;
  drop: boolean;
}

export type ColField = "name" | "type" | "nullable" | "def";

export const draftsOf = (cols: TableColumn[]): ColDraft[] => cols.map((c) => ({ from: c, name: c.name, type: c.type, nullable: c.nullable, def: c.default ?? "", drop: false }));
export const newDraft = (): ColDraft => ({ from: null, name: "", type: "", nullable: true, def: "", drop: false });

const orig = (c: TableColumn, f: ColField) => (f === "def" ? (c.default ?? "") : c[f]);
/** a field of an existing, kept column that differs from the catalog (text compared trimmed) */
export function changed(d: ColDraft, f: ColField): boolean {
  if (!d.from || d.drop) return false;
  const a = d[f], b = orig(d.from, f);
  return typeof a === "string" ? a.trim() !== String(b).trim() : a !== b;
}
export const touched = (d: ColDraft) => !d.from || d.drop || (["name", "type", "nullable", "def"] as const).some((f) => changed(d, f));
export const changeCount = (ds: ColDraft[]) => ds.filter(touched).length;

const generated = (c: TableColumn | null) => !!c?.mysql && /\bgenerated\b/.test(c.mysql.extra.replace("default_generated", ""));

/** DuckDB: the indexes CREATE INDEX made; a key's own index goes by "constraint" (table_info) */
const ownIndexes = (info: TableInfo) => info.indexes.filter((i) => i.method !== "constraint").map((i) => i.name);
const onlyAdds = (own: string[]) => `DuckDB only adds columns to a table with an index on it (${own.join(", ")}). Drop the index in a console first.`;
/** Whether a "a, b" column list (an index's, a key's) holds the column */
const holds = (cols: string, name: string) => cols.split(", ").includes(name);
/** The foreign key a column is in */
const fkOf = (info: TableInfo, name: string) => info.foreignKeys.find((k) => holds(k.column, name))?.name;
/** DuckDB: the key a column is in, primary, unique or foreign */
function keyOf(info: TableInfo, name: string): string | null {
  return info.indexes.find((i) => i.method === "constraint" && holds(i.columns, name))?.name ?? fkOf(info, name) ?? null;
}

/** Why a field of a column can't be changed on this connection; null: it can. */
export function locked(conn: Conn, d: ColDraft, f: ColField, info: TableInfo): string | null {
  if (!d.from) return null;
  const ro = editLock(conn);
  if (ro) return ro;
  const engine = conn.engine;
  if (engine === "sqlite" && f !== "name") return "SQLite can't change this without rebuilding the table. Do that one in a console.";
  if (myWire(engine) && generated(d.from)) return "It's a generated column. Change it in a console.";
  if (engine === "duckdb") {
    const own = ownIndexes(info);
    if (own.length) return onlyAdds(own);
    const key = keyOf(info, d.from.name);
    if (f === "type" && key) return `DuckDB won't change the type of a column in ${key}. Rebuild the table in a console.`;
    const fk = fkOf(info, d.from.name);
    if (f === "name" && fk) return `DuckDB won't rename a column in ${fk}. Rebuild the table in a console.`;
  }
  return null;
}

/** Why a column can't be dropped on this connection; null: it can. */
export function noDrop(conn: Conn, d: ColDraft, info: TableInfo): string | null {
  const c = d.from;
  if (!c) return null;
  const ro = editLock(conn);
  if (ro) return ro;
  const engine = conn.engine;
  const indexed = info.indexes.some((i) => holds(i.columns, c.name));
  if (engine === "sqlite" && (c.primary || c.references || indexed)) return "SQLite won't drop a column that's a key or indexed. Rebuild the table in a console.";
  if (myWire(engine) && c.references) {
    return `${caps(engine).name} won't drop it while ${fkOf(info, c.name) ?? "a foreign key"} uses it. Drop the key first.`;
  }
  if (engine === "mssql" && (c.references || indexed)) {
    const by = fkOf(info, c.name) ?? info.indexes.find((i) => holds(i.columns, c.name))?.name;
    return `SQL Server won't drop it while ${by ?? "an index or key"} uses it. Drop that first, in a console.`;
  }
  if (engine === "duckdb") {
    const own = ownIndexes(info);
    if (own.length) return onlyAdds(own);
    const key = keyOf(info, c.name);
    if (key) return `DuckDB can't drop a column in ${key}, nor the key itself. Rebuild the table in a console.`;
    // a key's index holds the positions of the columns after the one dropped
    const later = info.columns.slice(info.columns.findIndex((x) => x.name === c.name) + 1).find((x) => keyOf(info, x.name));
    if (later) return `DuckDB won't drop a column that comes before ${later.name}, which is in ${keyOf(info, later.name)}. Rebuild the table in a console.`;
  }
  return null;
}

export interface Problem {
  index: number;
  field: ColField;
  message: string;
}

/** What stops Review: a name missing or taken twice, a type missing, SQLite's NOT NULL without a default. */
export function problems(engine: Engine, ds: ColDraft[]): Problem[] {
  const out: Problem[] = [];
  const key = (n: string) => (pgWire(engine) ? n.trim() : n.trim().toLowerCase());
  const live = ds.map((d, index) => ({ d, index })).filter(({ d }) => !d.drop);
  for (const { d, index } of live) {
    const label = d.name.trim() || "the new column";
    if (!d.name.trim()) out.push({ index, field: "name", message: "Every column needs a name" });
    else if (live.filter((o) => key(o.d.name) === key(d.name)).length > 1) out.push({ index, field: "name", message: `There are two columns named ${d.name.trim()}` });
    if (!d.type.trim()) out.push({ index, field: "type", message: `${label} needs a type` });
    if (engine === "sqlite" && !d.from && !d.nullable && !d.def.trim()) out.push({ index, field: "def", message: `SQLite needs a default for ${label}, since it's NOT NULL` });
  }
  return out;
}

// ---------- the SQL ----------

const mysqlStr = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
const TEXTY = /^\s*(var)?char\b|^\s*(tiny|medium|long)?text\b|^\s*enum\b|^\s*set\b/i;

/** a column as ADD COLUMN, MODIFY and CHANGE say it */
function colDef(engine: Engine, d: ColDraft): string {
  const q = (n: string) => quoteIdent(engine, n);
  const type = d.type.trim(), def = d.def.trim();
  if (!myWire(engine)) return `${q(d.name.trim())} ${type}${d.nullable ? "" : " NOT NULL"}${def ? ` DEFAULT ${def}` : ""}`;
  const my = d.from?.mysql;
  const extra = my?.extra ?? "";
  // COLUMN_TYPE carries no charset: say the column's own again while it stays a text type
  const cs = my?.charset && TEXTY.test(type) && !/\bcharacter set\b|\bcollate\b/i.test(type) ? ` CHARACTER SET ${my.charset}${my.collation ? ` COLLATE ${my.collation}` : ""}` : "";
  const onUpdate = extra.match(/on update (current_timestamp(\(\d*\))?)/)?.[1];
  return (
    `${q(d.name.trim())} ${type}${cs}${d.nullable ? " NULL" : " NOT NULL"}${def ? ` DEFAULT ${def}` : ""}` +
    (onUpdate ? ` ON UPDATE ${onUpdate.toUpperCase()}` : "") +
    (/\binvisible\b/.test(extra) ? " INVISIBLE" : "") +
    (/\bauto_increment\b/.test(extra) ? " AUTO_INCREMENT" : "") +
    (my?.comment ? ` COMMENT ${mysqlStr(my.comment)}` : "")
  );
}

/** T-SQL text in an N'' string */
const nstr = (s: string) => `N'${s.replace(/'/g, "''")}'`;

/** SQL Server: drop a column's default constraint, found by its column (its name is the server's own) */
function dropDefault(t: string, col: string, n: number): string {
  const v = `@df${n}`;
  return (
    `DECLARE ${v} sysname = (SELECT name FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID(${nstr(t)}) ` +
    `AND parent_column_id = COLUMNPROPERTY(OBJECT_ID(${nstr(t)}), ${nstr(col)}, 'ColumnId'));\n` +
    `IF ${v} IS NOT NULL EXEC (N'ALTER TABLE ${t.replace(/'/g, "''")} DROP CONSTRAINT ' + QUOTENAME(${v}))`
  );
}

function mssqlStatements(schema: string, table: string, live: ColDraft[]): string[] {
  const e: Engine = "mssql";
  const t = qualified(e, schema, table);
  const q = (n: string) => quoteIdent(e, n);
  const out: string[] = [];
  let n = 0;
  for (const d of live.filter((d) => d.drop)) {
    if (d.from!.default) out.push(dropDefault(t, d.from!.name, ++n));
    out.push(`ALTER TABLE ${t} DROP COLUMN ${q(d.from!.name)}`);
  }
  for (const d of live.filter((d) => d.from && !d.drop)) {
    const c = d.from!;
    const retype = changed(d, "type") || changed(d, "nullable");
    // a default blocks ALTER COLUMN: it goes first, and comes back after
    const redef = changed(d, "def") || (retype && !!c.default);
    if (redef && c.default) out.push(dropDefault(t, c.name, ++n));
    if (retype) out.push(`ALTER TABLE ${t} ALTER COLUMN ${q(c.name)} ${d.type.trim()} ${d.nullable ? "NULL" : "NOT NULL"}`);
    if (redef && d.def.trim()) out.push(`ALTER TABLE ${t} ADD DEFAULT ${d.def.trim()} FOR ${q(c.name)}`);
  }
  for (const d of live.filter((d) => !d.from)) out.push(`ALTER TABLE ${t} ADD ${colDef(e, d)}`);
  for (const d of live.filter((d) => d.from && !d.drop && changed(d, "name"))) out.push(`EXEC sp_rename ${nstr(`${t}.${q(d.from!.name)}`)}, ${nstr(d.name.trim())}, 'COLUMN'`);
  return out;
}

/** The statements that make the table match the drafts, in the order they run. */
export function alterStatements(engine: Engine, schema: string, table: string, ds: ColDraft[]): string[] {
  const live = ds.filter(touched);
  if (engine === "mssql") return mssqlStatements(schema, table, live);
  const t = qualified(engine, schema, table);
  const q = (n: string) => quoteIdent(engine, n);
  if (pgWire(engine)) {
    const out = live.filter((d) => changed(d, "name")).map((d) => `ALTER TABLE ${t} RENAME COLUMN ${q(d.from!.name)} TO ${q(d.name.trim())}`);
    const cl: string[] = [];
    for (const d of live) {
      if (d.drop) cl.push(`DROP COLUMN ${q(d.from!.name)}`);
      else if (!d.from) cl.push(`ADD COLUMN ${colDef(engine, d)}`);
      else {
        const n = q(d.name.trim());
        if (changed(d, "type")) cl.push(`ALTER COLUMN ${n} TYPE ${d.type.trim()}`);
        if (changed(d, "nullable")) cl.push(`ALTER COLUMN ${n} ${d.nullable ? "DROP" : "SET"} NOT NULL`);
        if (changed(d, "def")) cl.push(d.def.trim() ? `ALTER COLUMN ${n} SET DEFAULT ${d.def.trim()}` : `ALTER COLUMN ${n} DROP DEFAULT`);
      }
    }
    if (cl.length) out.push(`ALTER TABLE ${t}\n  ${cl.join(",\n  ")}`);
    return out;
  }
  if (engine === "duckdb") {
    // one change per ALTER TABLE: DuckDB takes no list of them
    const out = live.filter((d) => changed(d, "name")).map((d) => `ALTER TABLE ${t} RENAME COLUMN ${q(d.from!.name)} TO ${q(d.name.trim())}`);
    for (const d of live) {
      if (d.drop) out.push(`ALTER TABLE ${t} DROP COLUMN ${q(d.from!.name)}`);
      else if (!d.from) out.push(`ALTER TABLE ${t} ADD COLUMN ${colDef(engine, d)}`);
      else {
        const n = `ALTER TABLE ${t} ALTER COLUMN ${q(d.name.trim())}`;
        if (changed(d, "type")) out.push(`${n} TYPE ${d.type.trim()}`);
        if (changed(d, "nullable")) out.push(`${n} ${d.nullable ? "DROP" : "SET"} NOT NULL`);
        if (changed(d, "def")) out.push(d.def.trim() ? `${n} SET DEFAULT ${d.def.trim()}` : `${n} DROP DEFAULT`);
      }
    }
    return out;
  }
  if (myWire(engine)) {
    // CHANGE renames (any MySQL or MariaDB has it; RENAME COLUMN needs 8.0 or 10.5)
    const cl = live.map((d) =>
      d.drop ? `DROP COLUMN ${q(d.from!.name)}` : !d.from ? `ADD COLUMN ${colDef(engine, d)}` : changed(d, "name") ? `CHANGE COLUMN ${q(d.from.name)} ${colDef(engine, d)}` : `MODIFY COLUMN ${colDef(engine, d)}`,
    );
    return cl.length ? [`ALTER TABLE ${t}\n  ${cl.join(",\n  ")}`] : [];
  }
  return live.map((d) => `ALTER TABLE ${t} ${d.drop ? `DROP COLUMN ${q(d.from!.name)}` : !d.from ? `ADD COLUMN ${colDef(engine, d)}` : `RENAME COLUMN ${q(d.from.name)} TO ${q(d.name.trim())}`}`);
}

/** The SQL as Review shows it and Open in a console writes it: the transaction spelled out where there is one. */
export function alterText(engine: Engine, statements: string[]): string {
  const body = statements.map((s) => `${s};`).join("\n");
  if (engine === "mssql") return `SET XACT_ABORT ON;\nBEGIN TRAN;\n${body}\nCOMMIT;`;
  // CockroachDB runs schema changes as jobs and won't take some of them (ALTER COLUMN TYPE) inside a transaction
  return myWire(engine) || engine === "cockroach" ? body : `BEGIN;\n${body}\nCOMMIT;`;
}

/** what a column's type change does to the table, after "x changes type." */
function typeChange(engine: Engine, table: string): string {
  switch (engine) {
    case "postgres":
      return `Postgres rewrites ${table} for that and locks it till it's done. Values that don't cast make it fail.`;
    case "cockroach":
      return "CockroachDB rewrites the column as a schema change job. Values that don't cast make it fail.";
    case "mssql":
      return `SQL Server checks every row of ${table} for that and blocks writes till it's done. Values that don't convert make it fail.`;
    case "duckdb":
      return "DuckDB rewrites the column for that. Values that don't cast make it fail.";
    default:
      return `${caps(engine).name} copies ${table} for that and blocks writes till it's done.`;
  }
}

/** What may go wrong or take a while: amber rows in Review. Drops get the shredder line there instead. */
export function alterWarnings(engine: Engine, table: string, ds: ColDraft[], info: TableInfo): string[] {
  const w: string[] = [];
  for (const d of ds.filter(touched)) {
    const c = d.from;
    if (d.drop && c) {
      if (c.primary) w.push(`${c.name} is in the primary key. Dropping it drops the key, and whatever references it stops working.`);
      const fks = info.foreignKeys.filter((k) => k.column.split(", ").includes(c.name)).map((k) => k.name);
      if (fks.length && engine === "postgres") w.push(`${c.name} is a foreign key. ${fks.join(" and ")} goes with it.`);
      const idx = info.indexes.filter((i) => !i.primary && i.columns.split(", ").includes(c.name)).map((i) => i.name);
      if (idx.length && engine !== "sqlite") w.push(`Indexes on ${c.name} change or go with it: ${idx.join(", ")}.`);
      continue;
    }
    const n = d.name.trim();
    if (c && changed(d, "type")) w.push(`${n} changes type. ${typeChange(engine, table)}`);
    if (c && changed(d, "nullable") && !d.nullable) w.push(`${n} becomes NOT NULL. If any row holds null there, it fails.`);
    if (!c && !d.nullable && !d.def.trim() && (pgWire(engine) || engine === "mssql" || engine === "duckdb")) w.push(`${n} is NOT NULL with no default, so it fails if ${table} has any rows.`);
  }
  return w;
}
