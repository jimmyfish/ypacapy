// Tests for query variables (src/lib/vars.ts): `:name` and `${name}` found in a statement outside strings, comments,
// quoted names, dollar quotes, casts, := and array slices; a typed value turned into SQL (number, NULL, quoted text,
// as typed, empty raw); and a statement filled with its values.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { fillVars, findVars, goesIn, type SqlVar } from "../src/lib/vars";

/** the vars' names, in order */
const names = (sql: string) => findVars(sql).map((v) => v.name);
/** the one var in sql */
const only = (sql: string): SqlVar => {
  const vs = findVars(sql);
  expect(vs).toHaveLength(1);
  return vs[0];
};
/** a plain `:name` var, for goesIn */
const plain = (name: string): SqlVar => ({ name, raw: false, key: `:${name}`, uses: [] });
/** a raw `${name}` var, for goesIn */
const rawVar = (name: string): SqlVar => ({ name, raw: true, key: `\${${name}}`, uses: [] });

describe("findVars: casts", () => {
  test(":status::int is one var status, cast int", () => {
    const v = only("select * from t where status = :status::int");
    expect(v.name).toBe("status");
    expect(v.key).toBe(":status");
    expect(v.raw).toBe(false);
    expect(v.cast).toBe("int");
  });

  test(":status::int never gives a var named int", () => {
    expect(names("select :status::int")).not.toContain("int");
  });

  test("created_at::date: no vars", () => {
    expect(findVars("select created_at::date from t")).toEqual([]);
  });

  test(":x::int[] has cast int[]", () => {
    expect(only("select :x::int[]").cast).toBe("int[]");
  });

  test(":d::timestamp(3) has cast timestamp(3)", () => {
    expect(only("select :d::timestamp(3)").cast).toBe("timestamp(3)");
  });

  test("a var with no cast has no cast", () => {
    expect(only("where id = :id").cast).toBeUndefined();
  });
});

describe("findVars: strings, comments and quoted names", () => {
  test("'a:b' in a string: no vars", () => {
    expect(findVars("select 'a:b'")).toEqual([]);
  });

  test("'it''s :x' with a doubled quote: no vars", () => {
    expect(findVars("select 'it''s :x'")).toEqual([]);
  });

  test("E'…:x…' escape string: no vars", () => {
    expect(findVars("select E'a :x b'")).toEqual([]);
  });

  test("E'…' with a backslash-escaped quote before :x: no vars", () => {
    expect(findVars("select E'a\\' :x b'")).toEqual([]);
  });

  test("-- :c line comment: no vars", () => {
    expect(findVars("select 1 -- :c\n")).toEqual([]);
  });

  test("/* :c */ block comment: no vars", () => {
    expect(findVars("select /* :c */ 1")).toEqual([]);
  });

  test('"col:x" quoted name: no vars', () => {
    expect(findVars('select "col:x" from t')).toEqual([]);
  });

  test("a var after a string and a comment is still found", () => {
    expect(names("select 'a:b' /* :c */ , :real -- :d\n")).toEqual(["real"]);
  });
});

describe("findVars: := , dollar quotes, slices, :new/:old", () => {
  test("MySQL @a := 1: no vars", () => {
    expect(findVars("set @a := 1")).toEqual([]);
  });

  test("PL/SQL x := 1: no vars", () => {
    expect(findVars("begin x := 1; end;")).toEqual([]);
    expect(findVars("begin x:=1; end;")).toEqual([]);
  });

  test("$$ select :x $$: no vars", () => {
    expect(findVars("do $$ select :x $$")).toEqual([]);
  });

  test("$fn$ … :x … $fn$: no vars", () => {
    expect(findVars("create function f() returns int as $fn$ begin return :x; end $fn$ language plpgsql")).toEqual([]);
  });

  test("arr[1:n] slice: no var", () => {
    expect(findVars("select arr[1:n] from t")).toEqual([]);
  });

  test("arr[lo:hi] slice: no var", () => {
    expect(findVars("select arr[lo:hi] from t")).toEqual([]);
  });

  test(":new.col / :old.col trigger rows: no var", () => {
    expect(findVars("begin :new.col := :old.col; end;")).toEqual([]);
  });
});

describe("findVars: raw ${name} vars", () => {
  test("${order_by} is a raw var with key ${order_by}", () => {
    const v = only("select * from t order by ${order_by}");
    expect(v.name).toBe("order_by");
    expect(v.raw).toBe(true);
    expect(v.key).toBe("${order_by}");
  });

  test("$tag$x$tag$ is not a var", () => {
    expect(findVars("select $tag$x$tag$")).toEqual([]);
  });
});

describe("findVars: uses and order", () => {
  test("the same name twice is one var with two uses", () => {
    const v = only("select :a, :a");
    expect(v.name).toBe("a");
    expect(v.uses).toHaveLength(2);
    expect(v.uses).toEqual([
      [7, 9],
      [11, 13],
    ]);
  });

  test(":a and ${a} are two vars", () => {
    const vs = findVars("select :a, ${a}");
    expect(vs.map((v) => v.key)).toEqual([":a", "${a}"]);
    expect(vs.map((v) => v.raw)).toEqual([false, true]);
  });

  test("uses offsets: where id = :id gives [[11, 14]]", () => {
    expect(only("where id = :id").uses).toEqual([[11, 14]]);
  });

  test("vars come in order of first use, unique by key", () => {
    expect(findVars("where b = :b and a = :a and b2 = :b").map((v) => v.key)).toEqual([":b", ":a"]);
  });
});

describe("goesIn", () => {
  test('"42" goes in as a number', () => {
    expect(goesIn(plain("n"), { value: "42" }, "postgres")).toEqual({ kind: "sql", text: "42", how: "number" });
  });

  test('"-3.5" goes in as a number', () => {
    expect(goesIn(plain("n"), { value: "-3.5" }, "postgres")).toEqual({ kind: "sql", text: "-3.5", how: "number" });
  });

  test('"007" keeps its zeros: quoted text', () => {
    expect(goesIn(plain("n"), { value: "007" }, "postgres")).toEqual({ kind: "sql", text: "'007'", how: "text" });
  });

  test('"null" and "NULL" go in as NULL', () => {
    expect(goesIn(plain("n"), { value: "null" }, "postgres")).toEqual({ kind: "sql", text: "NULL", how: "null" });
    expect(goesIn(plain("n"), { value: "NULL" }, "postgres")).toEqual({ kind: "sql", text: "NULL", how: "null" });
  });

  test("it's goes in quoted, the quote doubled", () => {
    expect(goesIn(plain("s"), { value: "it's" }, "postgres")).toEqual({ kind: "sql", text: "'it''s'", how: "text" });
  });

  test('"" is missing', () => {
    expect(goesIn(plain("s"), { value: "" }, "postgres")).toEqual({ kind: "missing" });
  });

  test("no value at all is missing", () => {
    expect(goesIn(plain("s"), undefined, "postgres")).toEqual({ kind: "missing" });
  });

  test("asTyped goes in as typed", () => {
    expect(goesIn(plain("since"), { value: "now() - interval '7 days'", asTyped: true }, "postgres")).toEqual({
      kind: "sql",
      text: "now() - interval '7 days'",
      how: "typed",
    });
  });

  test('a raw var with "" goes in empty', () => {
    expect(goesIn(rawVar("order_by"), { value: "" }, "postgres")).toEqual({ kind: "sql", text: "", how: "empty" });
  });

  test("MySQL doubles a backslash in text", () => {
    expect(goesIn(plain("s"), { value: "a\\b" }, "mysql")).toEqual({ kind: "sql", text: "'a\\\\b'", how: "text" });
  });

  test("Postgres keeps a backslash as it is", () => {
    expect(goesIn(plain("s"), { value: "a\\b" }, "postgres")).toEqual({ kind: "sql", text: "'a\\b'", how: "text" });
  });
});

describe("fillVars", () => {
  test("fills :name with a cast, quoted text and a raw ${name}", () => {
    const sql = "where o.customer_id = :customer_id::int8 and o.status = :status order by ${order_by}";
    const values = {
      ":customer_id": { value: "4821" },
      ":status": { value: "refunded" },
      "${order_by}": { value: "o.created_at desc" },
    };
    expect(fillVars(sql, findVars(sql), values, "postgres")).toBe("where o.customer_id = 4821::int8 and o.status = 'refunded' order by o.created_at desc");
  });

  test("a value used twice is filled twice", () => {
    const sql = "select :a, :a";
    expect(fillVars(sql, findVars(sql), { ":a": { value: "1" } }, "postgres")).toBe("select 1, 1");
  });
});

// SQL Server's [bracketed] names are SQL Server's only: a PostgreSQL array keeps the variables inside it
describe("variables inside [ … ]", () => {
  test("array[:ids] and ARRAY[${v}] are variables", () => {
    expect(names("select * from t where id = any(array[:ids])")).toEqual(["ids"]);
    expect(names("select ARRAY[${v}]")).toEqual(["v"]);
  });
});
