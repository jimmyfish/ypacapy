/**
 * Following a foreign key from a table tab's grid (T31): which columns of a page are a key's, the row it points at
 * as one select, and how the peek names it. Only lays out text; nothing here runs, the store's peekRow does, on a
 * click and never on its own.
 */
import { caps } from "./caps";
import { PLAIN_SQL } from "./dialect";
import { quoteIdent, tableSelect } from "./sql";
import type { TableKey } from "../bindings/TableKey";
import type { TableInfo } from "../bindings/TableInfo";
import type { Engine, ResultSet } from "../types";

/** a foreign key the grid can follow, and where its referencing columns sit in the result set: at[i] is the index in set.columns of key.from[i] */
export interface FkLink {
  key: TableKey;
  at: number[];
}

/** a request to follow a key from a cell (the grid fills it; TablePane opens the peek or the tab) */
export interface FollowReq {
  link: FkLink;
  /** the referencing values in key order, as the grid shows them (an unsaved edit included) */
  values: string[];
  /** set.columns[link.at[i]].type, for the literals */
  types: string[];
  /** the cell's box, to place the peek under */
  anchor: DOMRect;
  /** one of the values is an unsaved edit */
  edited: boolean;
  /** skip the peek: straight to the referenced table's tab (⌘-click) */
  toTab: boolean;
  /** where it started, for the peek's trail: "orders 10482" (the row's primary key values), else "orders row 3" */
  from: string;
}

/** what a peek read: the one row (with the target's info, null when that read failed), no row, or why not */
export type PeekResult =
  /** set has exactly the one row */
  | { kind: "row"; sql: string; set: ResultSet; info: TableInfo | null }
  /** no row matched: the key isn't checked for it */
  | { kind: "none"; sql: string }
  /** says: the server's own text, when there is one */
  | { kind: "error"; sql: string; message: string; says: string | null };

/** column index -> link, for every column of a key whose `from` columns are ALL in `columns` (by name); a column in
 *  two keys takes the first key listed */
export function fkLinks(info: Pick<TableInfo, "foreignKeys"> | null | undefined, columns: { name: string }[]): Record<number, FkLink> {
  const out: Record<number, FkLink> = {};
  for (const key of info?.foreignKeys ?? []) {
    // a key read before the catalog said its columns one by one has nothing to follow by
    if (!key.from?.length || key.from.length !== key.target?.columns.length) continue;
    const at = key.from.map((name) => columns.findIndex((c) => c.name === name));
    if (at.some((i) => i < 0)) continue;
    const link = { key, at };
    for (const i of at) if (!(i in out)) out[i] = link;
  }
  return out;
}

/** the link's values from a row; null when any is null or undefined (nothing to follow) */
export function fkValues(link: FkLink, get: (c: number) => string | null | undefined): string[] | null {
  const vals: string[] = [];
  for (const i of link.at) {
    const v = get(i);
    if (v === null || v === undefined) return null;
    vals.push(v);
  }
  return vals;
}

/** the where clause, `"id" = '3397'`, pairs joined with " and ": the target's column quoted the engine's way, the value
 *  as the dialect writes one of that type, the same literal a grid edit's where uses (lib/edit.ts) */
export function fkWhere(engine: Engine, link: FkLink, values: string[], types: string[]): string {
  const sql = caps(engine).sql ?? PLAIN_SQL;
  return link.key.target.columns.map((c, i) => `${quoteIdent(engine, c)} = ${sql.literal(types[i] ?? "", values[i])}`).join(" and ");
}

/** the peek's statement: the referenced table's select with that where, one row */
export function fkSelect(engine: Engine, link: FkLink, where: string): string {
  return tableSelect(engine, link.key.target.schema, link.key.target.table, { where, limit: 1, offset: 0 });
}

/** "customers 3397"; a two-column key: "order_items 10482, 2" */
export function fkLabel(link: FkLink, values: string[]): string {
  return `${link.key.target.table} ${values.join(", ")}`;
}

/** the where as the peek's head shows it, unquoted: "id = 3397", pairs joined with " and " */
export function fkShownWhere(link: FkLink, values: string[]): string {
  return link.key.target.columns.map((c, i) => `${c} = ${values[i]}`).join(" and ");
}
