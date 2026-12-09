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
 * Oracle: renames first, then one ALTER TABLE per column (MODIFY says all of a column's changes at once), then drops,
 *   then adds. Oracle commits each ALTER on its own, so there's no transaction: a failed one leaves those before it done.
 * CockroachDB: PostgreSQL's statements, but each runs as a schema change job, so they land one by one too.
 */
import type { Conn, Engine, TableColumn, TableInfo } from "../types";
import { qualified, quoteIdent } from "./sql";
import { caps, editLock } from "./caps";
import { MY_SQL } from "./dialect";
import { ENGINE_DEFS } from "./engine/registry";
import type { AlterKey } from "./engine/types";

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

/**
 * Why a connection's columns don't change here; null: they do. The engine has no column editor (DynamoDB: an item
 * carries whatever attributes it has), or editLock's reason.
 */
export const alterLock = (conn: Conn): string | null =>
  editLock(conn) ?? (caps(conn.engine).alter ? null : `${caps(conn.engine).name} has no columns to change: each item carries its own attributes. Only the key and the indexes are fixed.`);

/** Why a field of a column can't be changed on this connection; null: it can. */
export function locked(conn: Conn, d: ColDraft, f: ColField, info: TableInfo): string | null {
  if (!d.from) return null;
  return alterLock(conn) ?? alterDialect(conn.engine)?.lock(f, d.from, info) ?? null;
}

/** Why a column can't be dropped on this connection; null: it can. */
export function noDrop(conn: Conn, d: ColDraft, info: TableInfo): string | null {
  if (!d.from) return null;
  return alterLock(conn) ?? alterDialect(conn.engine)?.noDrop(d.from, info, caps(conn.engine).name) ?? null;
}

export interface Problem {
  index: number;
  field: ColField;
  message: string;
}

/** What stops Review: a name missing or taken twice, a type missing, SQLite's NOT NULL without a default. */
export function problems(engine: Engine, ds: ColDraft[]): Problem[] {
  const out: Problem[] = [];
  const dialect = alterDialect(engine);
  // the editor quotes every name: where unquoted names fold, a quoted one is exact (a and A are two columns);
  // elsewhere names compare in any case
  const key = (n: string) => (caps(engine).sql?.fold ? n.trim() : n.trim().toLowerCase());
  const live = ds.map((d, index) => ({ d, index })).filter(({ d }) => !d.drop);
  for (const { d, index } of live) {
    const label = d.name.trim() || "the new column";
    if (!d.name.trim()) out.push({ index, field: "name", message: "Every column needs a name" });
    else if (live.filter((o) => key(o.d.name) === key(d.name)).length > 1) out.push({ index, field: "name", message: `There are two columns named ${d.name.trim()}` });
    if (!d.type.trim()) out.push({ index, field: "type", message: `${label} needs a type` });
    if (dialect?.needsDefault === "refuse" && !d.from && !d.nullable && !d.def.trim()) out.push({ index, field: "def", message: `${caps(engine).name} needs a default for ${label}, since it's NOT NULL` });
  }
  return out;
}

// ---------- the SQL ----------

const TEXTY = /^\s*(var)?char\b|^\s*(tiny|medium|long)?text\b|^\s*enum\b|^\s*set\b/i;

type Quote = (n: string) => string;

/** a column as ADD COLUMN says it */
const colDef = (q: Quote, d: ColDraft) => {
  const type = d.type.trim(), def = d.def.trim();
  return `${q(d.name.trim())} ${type}${d.nullable ? "" : " NOT NULL"}${def ? ` DEFAULT ${def}` : ""}`;
};

/** MySQL and MariaDB: a column as ADD COLUMN, MODIFY and CHANGE say it, restating what the catalog has beyond the fields */
function myColDef(q: Quote, d: ColDraft): string {
  const type = d.type.trim(), def = d.def.trim();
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
    (my?.comment ? ` COMMENT ${MY_SQL.str(my.comment)}` : "")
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

function mssqlStatements(t: string, q: Quote, live: ColDraft[]): string[] {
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
  for (const d of live.filter((d) => !d.from)) out.push(`ALTER TABLE ${t} ADD ${colDef(q, d)}`);
  for (const d of live.filter((d) => d.from && !d.drop && changed(d, "name"))) out.push(`EXEC sp_rename ${nstr(`${t}.${q(d.from!.name)}`)}, ${nstr(d.name.trim())}, 'COLUMN'`);
  return out;
}

const renames = (t: string, q: Quote, live: ColDraft[]) => live.filter((d) => changed(d, "name")).map((d) => `ALTER TABLE ${t} RENAME COLUMN ${q(d.from!.name)} TO ${q(d.name.trim())}`);

function pgStatements(t: string, q: Quote, live: ColDraft[]): string[] {
  const out = renames(t, q, live);
  const cl: string[] = [];
  for (const d of live) {
    if (d.drop) cl.push(`DROP COLUMN ${q(d.from!.name)}`);
    else if (!d.from) cl.push(`ADD COLUMN ${colDef(q, d)}`);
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

function duckdbStatements(t: string, q: Quote, live: ColDraft[]): string[] {
  // one change per ALTER TABLE: DuckDB takes no list of them
  const out = renames(t, q, live);
  for (const d of live) {
    if (d.drop) out.push(`ALTER TABLE ${t} DROP COLUMN ${q(d.from!.name)}`);
    else if (!d.from) out.push(`ALTER TABLE ${t} ADD COLUMN ${colDef(q, d)}`);
    else {
      const n = `ALTER TABLE ${t} ALTER COLUMN ${q(d.name.trim())}`;
      if (changed(d, "type")) out.push(`${n} TYPE ${d.type.trim()}`);
      if (changed(d, "nullable")) out.push(`${n} ${d.nullable ? "DROP" : "SET"} NOT NULL`);
      if (changed(d, "def")) out.push(d.def.trim() ? `${n} SET DEFAULT ${d.def.trim()}` : `${n} DROP DEFAULT`);
    }
  }
  return out;
}

function myStatements(t: string, q: Quote, live: ColDraft[]): string[] {
  // CHANGE renames (any MySQL or MariaDB has it; RENAME COLUMN needs 8.0 or 10.5)
  const cl = live.map((d) =>
    d.drop ? `DROP COLUMN ${q(d.from!.name)}` : !d.from ? `ADD COLUMN ${myColDef(q, d)}` : changed(d, "name") ? `CHANGE COLUMN ${q(d.from.name)} ${myColDef(q, d)}` : `MODIFY COLUMN ${myColDef(q, d)}`,
  );
  return cl.length ? [`ALTER TABLE ${t}\n  ${cl.join(",\n  ")}`] : [];
}

const sqliteStatements = (t: string, q: Quote, live: ColDraft[]) =>
  live.map((d) => `ALTER TABLE ${t} ${d.drop ? `DROP COLUMN ${q(d.from!.name)}` : !d.from ? `ADD COLUMN ${colDef(q, d)}` : `RENAME COLUMN ${q(d.from.name)} TO ${q(d.name.trim())}`}`);

/** Oracle: a column as ADD says it. DEFAULT comes before NOT NULL there */
const oraColDef = (q: Quote, d: ColDraft) => {
  const type = d.type.trim(), def = d.def.trim();
  return `${q(d.name.trim())} ${type}${def ? ` DEFAULT ${def}` : ""}${d.nullable ? "" : " NOT NULL"}`;
};

function oracleStatements(t: string, q: Quote, live: ColDraft[]): string[] {
  const out = renames(t, q, live);
  for (const d of live.filter((d) => d.from && !d.drop)) {
    // one MODIFY with whatever changed: saying NULL or NOT NULL again when it didn't change is an error (ORA-01451/01442)
    const parts = [
      changed(d, "type") ? d.type.trim() : "",
      // a default can't be dropped, only set back to null
      changed(d, "def") ? `DEFAULT ${d.def.trim() || "NULL"}` : "",
      changed(d, "nullable") ? (d.nullable ? "NULL" : "NOT NULL") : "",
    ].filter(Boolean);
    if (parts.length) out.push(`ALTER TABLE ${t} MODIFY (${q(d.name.trim())} ${parts.join(" ")})`);
  }
  for (const d of live.filter((d) => d.drop)) out.push(`ALTER TABLE ${t} DROP COLUMN ${q(d.from!.name)}`);
  const adds = live.filter((d) => !d.from && !d.drop);
  if (adds.length) out.push(`ALTER TABLE ${t} ADD (${adds.map((d) => oraColDef(q, d)).join(", ")})`);
  return out;
}

// ---------- each dialect ----------

/**
 * What each SQL dialect does its own way when ypacapy changes a table's columns: locks, drops, the ALTER statements,
 * Review's warnings. DDL only: one record each, so a function asks its dialect instead of asking which engine it is.
 * A grid edit's strings, typed literals and SQL Server's top are the SQL dialect's (lib/dialect.ts).
 */
export interface AlterDialect {
  /** why a field of an existing column can't change; null: it can */
  lock: (f: ColField, c: TableColumn, info: TableInfo) => string | null;
  /** why an existing column can't be dropped; null: it can. name: the engine's, as the line says it */
  noDrop: (c: TableColumn, info: TableInfo, name: string) => string | null;
  /** the statements that make the table match, in the order they run. t: the table, qualified; q quotes a name */
  statements: (t: string, q: Quote, live: ColDraft[]) => string[];
  /** how the statements land: as one statement (MySQL's one ALTER, which it commits on its own), each on its own
   *  (Oracle commits each ALTER; CockroachDB runs each as a schema change job that a transaction doesn't take back),
   *  so one that fails leaves those before it done, or in one transaction (all or nothing), in the transaction's own
   *  words around the statements, as Review shows them */
  atomic: "statement" | "each" | { tx: (body: string) => string };
  /** atomic "each": what it does with each ALTER, after its name, where it isn't "commits each ALTER on its own" */
  lands?: string;
  /** what a column's type change does to the table, after "x changes type." name: the engine's */
  typeChange: (table: string, name: string) => string;
  /** a new NOT NULL column without a default: refused before Review (SQLite won't add one), warned of (it fails on
   *  a table with rows), or neither (MySQL fills in the type's zero) */
  needsDefault: "refuse" | "warn" | null;
  /** dropping a column drops the foreign keys on it: Review says so */
  dropsKeys: boolean;
  /** dropping a column changes or drops the indexes on it: Review says so */
  dropsIndexes: boolean;
  /** what the Columns tab says above the columns of every table, where the editor can do less than the fields offer
   *  (SQLite rebuilds a table to change a type) */
  note?: string;
}

const inTx = { tx: (body: string) => `BEGIN;\n${body}\nCOMMIT;` };
const copies = (table: string, name: string) => `${name} copies ${table} for that and blocks writes till it's done.`;
const free = () => null;
const SQL_DIALECT = { lock: free, noDrop: free, atomic: inTx, typeChange: copies, needsDefault: "warn", dropsKeys: false, dropsIndexes: true } as const;

/** SQLite's: one ALTER TABLE per change, in one transaction; it can only add, rename and drop columns */
const SQLITE: AlterDialect = {
  ...SQL_DIALECT,
  lock: (f) => (f !== "name" ? "SQLite can't change this without rebuilding the table. Do that one in a console." : null),
  noDrop: (c, info) => (c.primary || c.references || info.indexes.some((i) => holds(i.columns, c.name)) ? "SQLite won't drop a column that's a key or indexed. Rebuild the table in a console." : null),
  statements: sqliteStatements,
  needsDefault: "refuse",
  dropsIndexes: false,
};

export const ALTER: Record<AlterKey, AlterDialect> = {
  // renames first, then one ALTER TABLE with every other change, all in one transaction
  pg: {
    ...SQL_DIALECT,
    statements: pgStatements,
    typeChange: (table) => `Postgres rewrites ${table} for that and locks it till it's done. Values that don't cast make it fail.`,
    dropsKeys: true,
  },
  // PostgreSQL's, but CockroachDB runs schema changes as jobs and won't take some of them (ALTER COLUMN TYPE) inside a
  // transaction, so its ALTERs land each on its own
  crdb: {
    ...SQL_DIALECT,
    statements: pgStatements,
    atomic: "each",
    lands: "runs each ALTER as its own schema change",
    typeChange: () => "CockroachDB rewrites the column as a schema change job. Values that don't cast make it fail.",
  },
  // one ALTER TABLE: MySQL commits DDL on its own, so one statement is what keeps it all-or-nothing
  my: {
    ...SQL_DIALECT,
    lock: (_f, c) => (generated(c) ? "It's a generated column. Change it in a console." : null),
    noDrop: (c, info, name) => (c.references ? `${name} won't drop it while ${fkOf(info, c.name) ?? "a foreign key"} uses it. Drop the key first.` : null),
    statements: myStatements,
    atomic: "statement",
    needsDefault: null,
  },
  // one ALTER TABLE per change in one transaction; sp_rename renames, last
  mssql: {
    ...SQL_DIALECT,
    noDrop: (c, info) => {
      if (!c.references && !info.indexes.some((i) => holds(i.columns, c.name))) return null;
      const by = fkOf(info, c.name) ?? info.indexes.find((i) => holds(i.columns, c.name))?.name;
      return `SQL Server won't drop it while ${by ?? "an index or key"} uses it. Drop that first, in a console.`;
    },
    statements: mssqlStatements,
    atomic: { tx: (body) => `SET XACT_ABORT ON;\nBEGIN TRAN;\n${body}\nCOMMIT;` },
    typeChange: (table) => `SQL Server checks every row of ${table} for that and blocks writes till it's done. Values that don't convert make it fail.`,
  },
  // one ALTER TABLE per change, in one transaction: it can only add, rename and drop columns
  sqlite: { ...SQLITE, note: "SQLite can rename, add and drop columns. Changing a type, nullable or default means rebuilding the table, so do that one in a console." },
  // the plainest, for an engine whose columns show read only (ClickHouse, Cassandra: caps' readOnly locks them all)
  plain: SQLITE,
  // renames first, then one ALTER TABLE per change, all in one transaction
  duckdb: {
    ...SQL_DIALECT,
    lock: (f, c, info) => {
      const own = ownIndexes(info);
      if (own.length) return onlyAdds(own);
      const key = keyOf(info, c.name);
      if (f === "type" && key) return `DuckDB won't change the type of a column in ${key}. Rebuild the table in a console.`;
      const fk = fkOf(info, c.name);
      if (f === "name" && fk) return `DuckDB won't rename a column in ${fk}. Rebuild the table in a console.`;
      return null;
    },
    noDrop: (c, info) => {
      const own = ownIndexes(info);
      if (own.length) return onlyAdds(own);
      const key = keyOf(info, c.name);
      if (key) return `DuckDB can't drop a column in ${key}, nor the key itself. Rebuild the table in a console.`;
      // a key's index holds the positions of the columns after the one dropped
      const later = info.columns.slice(info.columns.findIndex((x) => x.name === c.name) + 1).find((x) => keyOf(info, x.name));
      return later ? `DuckDB won't drop a column that comes before ${later.name}, which is in ${keyOf(info, later.name)}. Rebuild the table in a console.` : null;
    },
    statements: duckdbStatements,
    typeChange: () => "DuckDB rewrites the column for that. Values that don't cast make it fail.",
  },
  // renames, then a MODIFY per column, drops and one ADD; each ALTER commits on its own, so no transaction to show
  oracle: {
    ...SQL_DIALECT,
    statements: oracleStatements,
    atomic: "each",
    typeChange: (table) => `Oracle checks every row of ${table} for that. A change to another kind of type (NUMBER to VARCHAR2) only goes through while the column is empty.`,
    dropsKeys: true,
  },
};

/** An engine's dialect, as its module names it (EngineDef's alter); null: it has no column editor (caps' alter is
 *  false, and alterLock says why) */
export const alterDialect = (engine: Engine): AlterDialect | null => {
  const key = ENGINE_DEFS[engine].alter;
  return key ? ALTER[key] : null;
};

/** The statements that make the table match the drafts, in the order they run; none without a column editor. */
export function alterStatements(engine: Engine, schema: string, table: string, ds: ColDraft[]): string[] {
  return alterDialect(engine)?.statements(qualified(engine, schema, table), (n) => quoteIdent(engine, n), ds.filter(touched)) ?? [];
}

/** The SQL as Review shows it and Open in a console writes it: the transaction spelled out where there is one. */
export function alterText(engine: Engine, statements: string[]): string {
  const d = alterDialect(engine);
  const body = statements.map((s) => `${s};`).join("\n");
  return d && typeof d.atomic === "object" ? d.atomic.tx(body) : body;
}

/** Several ALTERs that land each on its own: one that fails or is stopped may leave some done, so the drafts no
 *  longer match the table (a rename that ran would run again): the Columns tab reads the columns again and clears them */
export const landsPartly = (d: AlterDialect, n: number) => d.atomic === "each" && n > 1;

/**
 * How Apply's statements land, in words: Review's line before Apply (`help`), and what the toasts add after a timeout
 * (`cancelled`) or a failed statement (`failed`). n: how many statements; name: the engine's.
 */
export function atomicLine(d: AlterDialect, n: number, name: string, when: "help" | "cancelled" | "failed"): string {
  const tx = typeof d.atomic === "object";
  const several = landsPartly(d, n);
  switch (when) {
    case "help":
      return n === 1 || d.atomic === "statement" ? "One ALTER, so it all goes in or none of it does." : several ? `${name} ${d.lands ?? "commits each ALTER on its own"}, so if one fails, the ones before it stay done.` : "They run in one transaction: all or nothing.";
    case "cancelled":
      return tx
        ? "It was rolled back, so nothing changed."
        : several
          ? `The ALTERs before it stay done and ${name} may still finish the one it was on, so your edits are cleared and the columns read again. Refresh them in a bit to see where it ended up.`
          : `${name} may still finish the ALTER, so refresh the columns to see where it ended up.`;
    case "failed":
      return several ? "The ALTERs before it stay done, so your edits are cleared and the columns read again. Redo what's left from there." : "Nothing changed.";
  }
}

/** What may go wrong or take a while: amber rows in Review. Drops get the shredder line there instead. */
export function alterWarnings(engine: Engine, table: string, ds: ColDraft[], info: TableInfo): string[] {
  const dialect = alterDialect(engine);
  const w: string[] = [];
  for (const d of ds.filter(touched)) {
    const c = d.from;
    if (d.drop && c) {
      if (c.primary) w.push(`${c.name} is in the primary key. Dropping it drops the key, and whatever references it stops working.`);
      const fks = info.foreignKeys.filter((k) => k.column.split(", ").includes(c.name)).map((k) => k.name);
      if (fks.length && dialect?.dropsKeys) w.push(`${c.name} is a foreign key. ${fks.join(" and ")} goes with it.`);
      const idx = info.indexes.filter((i) => !i.primary && i.columns.split(", ").includes(c.name)).map((i) => i.name);
      if (idx.length && dialect?.dropsIndexes) w.push(`Indexes on ${c.name} change or go with it: ${idx.join(", ")}.`);
      continue;
    }
    const n = d.name.trim();
    if (c && dialect && changed(d, "type")) w.push(`${n} changes type. ${dialect.typeChange(table, caps(engine).name)}`);
    if (c && changed(d, "nullable") && !d.nullable) w.push(`${n} becomes NOT NULL. If any row holds null there, it fails.`);
    if (!c && !d.nullable && !d.def.trim() && dialect?.needsDefault === "warn") w.push(`${n} is NOT NULL with no default, so it fails if ${table} has any rows.`);
  }
  return w;
}
