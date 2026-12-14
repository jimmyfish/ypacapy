// Tests for following a foreign key from the table grid (src/lib/fk.ts, T31): which columns of a page are a key's
// (fkLinks, `at` in key order), the row's values (fkValues), the where clause in each engine's quoting and literals
// (fkWhere, the same literal a grid edit's where uses), the one-row select (fkSelect, tableSelect's own text), and how
// the peek names the row (fkLabel, fkShownWhere).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { fkLabel, fkLinks, fkSelect, fkShownWhere, fkValues, fkWhere, type FkLink } from "../src/lib/fk";
import { tableSelect } from "../src/lib/sql";
import type { TableKey } from "../src/bindings/TableKey";

/** a key as Rust's TableKey sends it: `column` the display text, `from` the referencing columns in key order */
const key = (name: string, from: string[], schema: string, table: string, to: string[]): TableKey => ({
  name,
  column: from.join(", "),
  references: `${table}(${to.join(", ")})`,
  onDelete: "NO ACTION",
  from,
  target: { schema, table, columns: to },
});

const cols = (...names: string[]) => names.map((name) => ({ name }));

/** orders.customer_id -> public.customers(id) */
const custKey = key("orders_customer_id_fkey", ["customer_id"], "public", "customers", ["id"]);
/** shipments (order_id, line_no) -> public.order_items(order_id, line_no) */
const itemKey = key("shipments_item_fkey", ["order_id", "line_no"], "public", "order_items", ["order_id", "line_no"]);

/** a link with at set by hand, for the functions that take one */
const link = (k: TableKey, at: number[]): FkLink => ({ key: k, at });

describe("fkLinks", () => {
  test("a single-column key maps its column to the link", () => {
    const links = fkLinks({ foreignKeys: [custKey] }, cols("id", "customer_id", "total"));
    expect(Object.keys(links)).toEqual(["1"]);
    expect(links[1].key).toBe(custKey);
    expect(links[1].at).toEqual([1]);
  });

  test("a composite key maps each of its columns to the same link", () => {
    const links = fkLinks({ foreignKeys: [itemKey] }, cols("id", "order_id", "line_no", "shipped_at"));
    expect(Object.keys(links).sort()).toEqual(["1", "2"]);
    expect(links[1]).toBe(links[2]);
    expect(links[1].key).toBe(itemKey);
    expect(links[1].at).toEqual([1, 2]);
  });

  test("columns in another order than the key: at follows the key's order", () => {
    const links = fkLinks({ foreignKeys: [itemKey] }, cols("line_no", "id", "order_id"));
    // key.from is [order_id, line_no]: order_id is column 2, line_no column 0
    expect(links[0].at).toEqual([2, 0]);
    expect(links[2].at).toEqual([2, 0]);
    expect(links[1]).toBeUndefined();
  });

  test("a key with a column missing from the set is left out", () => {
    const links = fkLinks({ foreignKeys: [itemKey, custKey] }, cols("id", "order_id", "customer_id"));
    // line_no isn't there: order_id isn't a link, customer_id still is
    expect(links[1]).toBeUndefined();
    expect(links[2].key).toBe(custKey);
    expect(Object.keys(links)).toEqual(["2"]);
  });

  test("a column in two keys takes the first key listed", () => {
    const orderKey = key("shipments_order_fkey", ["order_id"], "public", "orders", ["id"]);
    const links = fkLinks({ foreignKeys: [orderKey, itemKey] }, cols("order_id", "line_no"));
    expect(links[0].key).toBe(orderKey);
    expect(links[0].at).toEqual([0]);
    // line_no is only in the second key
    expect(links[1].key).toBe(itemKey);
    expect(links[1].at).toEqual([0, 1]);
    // the other way round, the composite key wins order_id
    const flipped = fkLinks({ foreignKeys: [itemKey, orderKey] }, cols("order_id", "line_no"));
    expect(flipped[0].key).toBe(itemKey);
  });

  test("no info, or no keys: no links", () => {
    expect(fkLinks(null, cols("id"))).toEqual({});
    expect(fkLinks(undefined, cols("id"))).toEqual({});
    expect(fkLinks({ foreignKeys: [] }, cols("id"))).toEqual({});
  });

  test("names match exactly: another case isn't the column", () => {
    expect(fkLinks({ foreignKeys: [custKey] }, cols("Customer_Id"))).toEqual({});
  });
});

describe("fkValues", () => {
  const row = ["7", "3397", null, "x"];
  test("the values in key order", () => {
    expect(fkValues(link(custKey, [1]), (c) => row[c])).toEqual(["3397"]);
    expect(fkValues(link(itemKey, [3, 0]), (c) => row[c])).toEqual(["x", "7"]);
  });

  test("a null value: nothing to follow", () => {
    expect(fkValues(link(custKey, [2]), (c) => row[c])).toBeNull();
    expect(fkValues(link(itemKey, [0, 2]), (c) => row[c])).toBeNull();
  });

  test("an undefined value: nothing to follow", () => {
    expect(fkValues(link(custKey, [9]), (c) => row[c])).toBeNull();
    expect(fkValues(link(custKey, [0]), () => undefined)).toBeNull();
  });

  test("an empty string is a value, not a missing one", () => {
    expect(fkValues(link(custKey, [0]), () => "")).toEqual([""]);
  });

  test("get decides the value: an unsaved edit goes in over the row's", () => {
    const edits: Record<number, string | null> = { 1: "4410" };
    const get = (c: number) => (c in edits ? edits[c] : row[c]);
    expect(fkValues(link(custKey, [1]), get)).toEqual(["4410"]);
    // an edit to null leaves nothing to follow
    edits[1] = null;
    expect(fkValues(link(custKey, [1]), get)).toBeNull();
  });
});

describe("fkWhere", () => {
  const one = link(custKey, [1]);
  const two = link(itemKey, [1, 2]);

  test("postgres: double quotes, the value a string literal whatever the type", () => {
    expect(fkWhere("postgres", one, ["3397"], ["int8"])).toBe(`"id" = '3397'`);
    expect(fkWhere("postgres", one, ["O'Brien"], ["text"])).toBe(`"id" = 'O''Brien'`);
    expect(fkWhere("postgres", two, ["10482", "2"], ["int8", "int4"])).toBe(`"order_id" = '10482' and "line_no" = '2'`);
  });

  test("mysql: backticks, quotes doubled, backslashes doubled", () => {
    expect(fkWhere("mysql", one, ["3397"], ["bigint"])).toBe("`id` = '3397'");
    expect(fkWhere("mysql", one, ["O'Brien"], ["varchar(40)"])).toBe("`id` = 'O''Brien'");
    expect(fkWhere("mysql", one, ["a\\b"], ["varchar(40)"])).toBe("`id` = 'a\\\\b'");
    expect(fkWhere("mysql", two, ["10482", "2"], ["bigint", "int"])).toBe("`order_id` = '10482' and `line_no` = '2'");
  });

  test("mariadb writes MySQL's", () => {
    expect(fkWhere("mariadb", one, ["O'Brien"], ["varchar(40)"])).toBe(fkWhere("mysql", one, ["O'Brien"], ["varchar(40)"]));
  });

  test("mssql: brackets, N'…' strings", () => {
    expect(fkWhere("mssql", one, ["3397"], ["int"])).toBe("[id] = N'3397'");
    expect(fkWhere("mssql", one, ["O'Brien"], ["nvarchar"])).toBe("[id] = N'O''Brien'");
    expect(fkWhere("mssql", two, ["10482", "2"], ["int", "int"])).toBe("[order_id] = N'10482' and [line_no] = N'2'");
  });

  test("sqlite: double quotes, quotes doubled", () => {
    expect(fkWhere("sqlite", one, ["3397"], ["integer"])).toBe(`"id" = '3397'`);
    expect(fkWhere("sqlite", one, ["O'Brien"], ["text"])).toBe(`"id" = 'O''Brien'`);
    expect(fkWhere("sqlite", two, ["10482", "it's"], ["integer", "text"])).toBe(`"order_id" = '10482' and "line_no" = 'it''s'`);
  });

  test("the target's column names, not the referencing ones", () => {
    const k = key("fk", ["cust"], "public", "customers", ["id"]);
    expect(fkWhere("postgres", link(k, [0]), ["1"], ["int4"])).toBe(`"id" = '1'`);
  });

  test("a quote in a column name is doubled the engine's way", () => {
    const k = key("fk", ["x"], "public", "t", [`we"ird`]);
    expect(fkWhere("postgres", link(k, [0]), ["1"], ["int4"])).toBe(`"we""ird" = '1'`);
  });

  test("oracle: the type picks the literal, a NUMBER goes unquoted", () => {
    const k = key("fk", ["CUSTOMER_ID"], "SALES", "CUSTOMERS", ["ID"]);
    expect(fkWhere("oracle", link(k, [0]), ["3397"], ["NUMBER(10)"])).toBe(`"ID" = 3397`);
    expect(fkWhere("oracle", link(k, [0]), ["O'Brien"], ["VARCHAR2(40)"])).toBe(`"ID" = 'O''Brien'`);
  });
});

describe("fkSelect", () => {
  const one = link(custKey, [1]);

  test("postgres: tableSelect on the target with one row", () => {
    const where = fkWhere("postgres", one, ["3397"], ["int8"]);
    const sql = fkSelect("postgres", one, where);
    expect(sql).toBe(tableSelect("postgres", "public", "customers", { where, limit: 1, offset: 0 }));
    expect(sql).toContain(`"public"."customers"`);
    expect(sql).toContain(`where "id" = '3397'`);
    expect(sql).toContain("limit 1");
  });

  test("mysql, mssql, sqlite: tableSelect's text for the same inputs", () => {
    const my = link(key("fk", ["customer_id"], "shop", "customers", ["id"]), [0]);
    const ms = link(key("fk", ["customer_id"], "dbo", "customers", ["id"]), [0]);
    const lite = link(key("fk", ["customer_id"], "main", "customers", ["id"]), [0]);
    const w = (e: "mysql" | "mssql" | "sqlite", l: FkLink) => fkWhere(e, l, ["3397"], ["int"]);
    expect(fkSelect("mysql", my, w("mysql", my))).toBe(tableSelect("mysql", "shop", "customers", { where: w("mysql", my), limit: 1, offset: 0 }));
    expect(fkSelect("mssql", ms, w("mssql", ms))).toBe(tableSelect("mssql", "dbo", "customers", { where: w("mssql", ms), limit: 1, offset: 0 }));
    expect(fkSelect("sqlite", lite, w("sqlite", lite))).toBe(tableSelect("sqlite", "main", "customers", { where: w("sqlite", lite), limit: 1, offset: 0 }));
  });

  test("a composite key's where goes in whole", () => {
    const two = link(itemKey, [1, 2]);
    const where = fkWhere("postgres", two, ["10482", "2"], ["int8", "int4"]);
    const sql = fkSelect("postgres", two, where);
    expect(sql).toBe(tableSelect("postgres", "public", "order_items", { where, limit: 1, offset: 0 }));
    expect(sql).toContain(`"order_id" = '10482' and "line_no" = '2'`);
  });
});

describe("fkLabel and fkShownWhere", () => {
  test("a single-column key", () => {
    const one = link(custKey, [1]);
    expect(fkLabel(one, ["3397"])).toBe("customers 3397");
    expect(fkShownWhere(one, ["3397"])).toBe("id = 3397");
  });

  test("a composite key", () => {
    const two = link(itemKey, [1, 2]);
    expect(fkLabel(two, ["10482", "2"])).toBe("order_items 10482, 2");
    expect(fkShownWhere(two, ["10482", "2"])).toBe("order_id = 10482 and line_no = 2");
  });

  test("names the target's table and columns, not the referencing ones", () => {
    const k = link(key("fk", ["cust"], "public", "customers", ["id"]), [0]);
    expect(fkLabel(k, ["5"])).toBe("customers 5");
    expect(fkShownWhere(k, ["5"])).toBe("id = 5");
  });
});
