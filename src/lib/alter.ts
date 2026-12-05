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
 */
import type { Engine, TableColumn, TableInfo } from "../types";
import { pgWire, quoteIdent } from "./sql";
import { caps } from "./caps";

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

/** Why a field of a column can't be changed here; null: it can. */
export function locked(engine: Engine, d: ColDraft, f: ColField): string | null {
  if (!d.from) return null;
  const ro = caps(engine).readOnly;
  if (ro) return ro;
  if (engine === "sqlite" && f !== "name") return "SQLite can't change this without rebuilding the table. Do that one in a console.";
  if (engine === "mysql" && generated(d.from)) return "It's a generated column. Change it in a console.";
  return null;
}

/** Why a column can't be dropped here; null: it can. */
export function noDrop(engine: Engine, d: ColDraft, info: TableInfo): string | null {
  const c = d.from;
  if (!c) return null;
  const ro = caps(engine).readOnly;
  if (ro) return ro;
  const indexed = info.indexes.some((i) => i.columns.split(", ").includes(c.name));
  if (engine === "sqlite" && (c.primary || c.references || indexed)) return "SQLite won't drop a column that's a key or indexed. Rebuild the table in a console.";
  if (engine === "mysql" && c.references) {
    const fk = info.foreignKeys.find((k) => k.column.split(", ").includes(c.name));
    return `MySQL won't drop it while ${fk?.name ?? "a foreign key"} uses it. Drop the key first.`;
  }
  if (engine === "mssql" && (c.references || indexed)) {
    const by = info.foreignKeys.find((k) => k.column.split(", ").includes(c.name))?.name ?? info.indexes.find((i) => i.columns.split(", ").includes(c.name))?.name;
    return `SQL Server won't drop it while ${by ?? "an index or key"} uses it. Drop that first, in a console.`;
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

/** the table as a statement names it: SQLite's main schema is left out, as tableSelect does */
const tableRef = (engine: Engine, schema: string, table: string) =>
  engine === "sqlite" && schema === "main" ? quoteIdent(engine, table) : `${quoteIdent(engine, schema)}.${quoteIdent(engine, table)}`;

const mysqlStr = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
const TEXTY = /^\s*(var)?char\b|^\s*(tiny|medium|long)?text\b|^\s*enum\b|^\s*set\b/i;

/** a column as ADD COLUMN, MODIFY and CHANGE say it */
function colDef(engine: Engine, d: ColDraft): string {
  const q = (n: string) => quoteIdent(engine, n);
  const type = d.type.trim(), def = d.def.trim();
  if (engine !== "mysql") return `${q(d.name.trim())} ${type}${d.nullable ? "" : " NOT NULL"}${def ? ` DEFAULT ${def}` : ""}`;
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
  const t = tableRef(e, schema, table);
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
  const t = tableRef(engine, schema, table);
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
  if (engine === "mysql") {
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
  return engine === "mysql" || engine === "cockroach" ? body : `BEGIN;\n${body}\nCOMMIT;`;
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
    if (c && changed(d, "type"))
      w.push(
        engine === "postgres"
          ? `${n} changes type. Postgres rewrites ${table} for that and locks it till it's done. Values that don't cast make it fail.`
          : engine === "cockroach"
            ? `${n} changes type. CockroachDB rewrites the column as a schema change job. Values that don't cast make it fail.`
          : engine === "mssql"
            ? `${n} changes type. SQL Server checks every row of ${table} for that and blocks writes till it's done. Values that don't convert make it fail.`
            : `${n} changes type. MySQL copies ${table} for that and blocks writes till it's done.`,
      );
    if (c && changed(d, "nullable") && !d.nullable) w.push(`${n} becomes NOT NULL. If any row holds null there, it fails.`);
    if (!c && !d.nullable && !d.def.trim() && (pgWire(engine) || engine === "mssql")) w.push(`${n} is NOT NULL with no default, so it fails if ${table} has any rows.`);
  }
  return w;
}
