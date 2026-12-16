/**
 * SQL for the console: a light formatter, identifier quoting, a table page's select. This only lays out text; what a
 * statement does is decided in Rust (sqlparser) before anything runs. The colouring is lib/dialect.ts's.
 */
import { format } from "sql-formatter";
import { caps, dbIsSchema } from "./caps";
import { PLAIN_SQL } from "./dialect";
import type { Engine } from "../types";

/**
 * Formats SQL in the dialect of the connection, one clause per line with its keyword beside it:
 *   SELECT *
 *   FROM active_packages
 *   WHERE used_quota_data > 0
 *     AND order_id IS NOT NULL
 * Keywords and type names upper case; names, strings, functions and comments as typed.
 * Throws when the text cannot be parsed; the caller keeps the text and says why.
 */
export function formatSql(src: string, engine: Engine): string {
  const out = format(src, { language: caps(engine).dialect, keywordCase: "upper", dataTypeCase: "upper", functionCase: "preserve", identifierCase: "preserve", tabWidth: 2, linesBetweenQueries: 1, expressionWidth: 60 });
  // sql-formatter puts a clause keyword alone on its line with the body two spaces in: bring the first body line up beside it
  const lines = out.split("\n"), joined: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^( *)([A-Z]+(?: [A-Z]+)*)$/), next = lines[i + 1];
    if (m && next?.startsWith(`${m[1]}  `) && !next.startsWith(`${m[1]}   `)) {
      joined.push(`${m[1]}${m[2]} ${next.trim()}`);
      i++;
    } else joined.push(lines[i]);
  }
  return `${joined.join("\n")}\n`;
}

/** A name quoted the engine's way (its dialect's quote; an engine with no SQL of its own: double quotes) */
export function quoteIdent(engine: Engine, name: string): string {
  switch (caps(engine).sql?.quote ?? "double") {
    case "bracket":
      return `[${name.replace(/]/g, "]]")}]`;
    case "backtick":
      return `\`${name.replace(/`/g, "``")}\``;
    case "double":
      return `"${name.replace(/"/g, '""')}"`;
  }
}

/** The table as a statement names it, quoted: schema.table, unless the engine names it its own way (caps' qualify:
 *  SQLite leaves its main schema out, DynamoDB its region, since in PartiQL `"orders"."by_status"` names an index of
 *  orders, not a table in a schema). */
export function qualified(engine: Engine, schema: string, table: string): string {
  const q = (name: string) => quoteIdent(engine, name);
  return caps(engine).qualify?.(schema, table, q) ?? `${q(schema)}.${q(table)}`;
}

/** A table page, as tableSelect writes it */
export interface TablePage {
  /** the where clause the person typed */
  where: string;
  limit: number;
  offset: number;
  /** the column head picked */
  order?: { col: string; desc?: boolean };
  /** the table's primary key columns (tableKey); undefined until its info is read */
  key?: string[];
  /** read each row's rowid too, where the engine picks rows out by it (its dialect's rowid), whatever its key: an
   *  edit goes by the primary key when there is one, else by the rowid. Said only for a table (the tree's kind, else
   *  its info's): a view may have no rowid to read. Open as a query leaves it out: the select as anyone would write it */
  rowid?: boolean;
}

/**
 * select * from the table, with the where clause the person typed; no order by they did not choose. The order and
 * the page's limit and offset are the dialect's own words (its page: SQL Server's top and offset … fetch, Oracle's
 * fetch first).
 */
export function tableSelect(engine: Engine, schema: string, table: string, { where, limit, offset, order, key, rowid = false }: TablePage): string {
  const from = qualified(engine, schema, table);
  const w = where.trim();
  const c = caps(engine);
  const sql = c.sql ?? PLAIN_SQL;
  // paged by state (Cassandra, DynamoDB): no limit, no offset and no order by; the page size and the paging state
  // the server gave back page it (Rust). DynamoDB's page size is its Limit, the items read per page
  if (c.paging === "state") return `select * from ${from}${w ? `\nwhere ${w}` : ""}`;
  // a table read by rowid reads it too, which Rust hands over beside the columns (ResultSet's rowids) and a keyless
  // table's edits pick a row by (lib/edit.ts)
  const head = rowid && sql.rowid ? sql.rowid.select(from) : `select * from ${from}`;
  const q = (n: string) => quoteIdent(engine, n);
  return sql.page(`${head}${w ? `\nwhere ${w}` : ""}`, { limit, offset, order: order && `${q(order.col)}${order.desc ? " desc" : ""}`, key: key?.map(q) });
}

/** A table's primary key columns, from its info; undefined until the info is read */
export const tableKey = (info?: { columns: { name: string; primary: boolean }[] }) => info?.columns.filter((c) => c.primary).map((c) => c.name);

/** The schema an unqualified table name means: MySQL's and ClickHouse's is the database, SQLite's main (caps'
 *  relational schemaFixed); PostgreSQL, SQL Server and DuckDB take the session's (search_path, the login's default
 *  schema, the picked schema), else their own default. */
export function homeSchema(engine: Engine, s: { database: string; schema: string; info?: { defaultSchema: string } | null }): string {
  if (dbIsSchema(engine)) return s.database;
  const r = caps(engine).relational;
  if (r?.schemaFixed) return r.defaultSchema;
  return s.schema || s.info?.defaultSchema || r?.defaultSchema || "";
}

/** MySQL's wire protocol and SQL: MySQL itself, and MariaDB on the same driver */
export const myWire = (e: Engine | null | undefined): boolean => !!e && caps(e).wire === "my";
/** PostgreSQL's wire and SQL: PostgreSQL, Supabase, CockroachDB */
export const pgWire = (e: Engine | null | undefined): boolean => !!e && caps(e).wire === "pg";
