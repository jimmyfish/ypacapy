/**
 * Query variables (T33): `:name` is a value, `${name}` a piece of SQL. Finds them in an editor's text with the same
 * tokenizer that colours it (dialect.ts TOKEN), so nothing inside strings, quoted names, comments or dollar-quoted
 * bodies counts, says how each value goes in, and writes the text with the values filled in.
 */
import { PLAIN_SQL, TOKEN, notVar } from "./dialect";
import type { Engine } from "../types";
import { caps } from "./caps";

export interface SqlVar {
  /** the name without : or ${} */
  name: string;
  /** ${name}: a piece of SQL, always as typed */
  raw: boolean;
  /** as written, the key for values: ":status" or "${order_by}" */
  key: string;
  /** each use in the text: [start, end) of `:name` / `${name}` */
  uses: [number, number][];
  /** the cast written right after the first use (":since::date" → "date") */
  cast?: string;
}
/** one variable's value as the form holds it (same shape as Rust's SavedVar) */
export interface VarValue { value: string; asTyped?: boolean }
/** how a value goes in: "missing" (an empty :name, it blocks the run) or the SQL text it becomes */
export type Goes =
  | { kind: "missing" }
  | { kind: "sql"; text: string; how: "number" | "null" | "text" | "typed" | "empty" };

// a cast right after a use: ::int, ::int[], ::timestamp(3), ::numeric(10, 2), ::pg_catalog.int4
const CAST = /^::([A-Za-z_][\w.]*(?:\([\d\s,]*\))?(?:\[\d*\])*)/;

/** the variables of a text, in order of first use */
export function findVars(sql: string): SqlVar[] {
  const byKey = new Map<string, SqlVar>();
  const tok = new RegExp(TOKEN.source, "g");
  for (let m = tok.exec(sql); m; m = tok.exec(sql)) {
    if (!m[8]) continue;
    if (notVar(sql, m)) {
      tok.lastIndex = m.index + 1;
      continue;
    }
    const end = m.index + m[0].length;
    const v = byKey.get(m[0]);
    if (v) {
      v.uses.push([m.index, end]);
      continue;
    }
    const nv: SqlVar = { name: m[9] ?? m[10], raw: !m[9], key: m[0], uses: [[m.index, end]] };
    const cast = CAST.exec(sql.slice(end));
    if (cast) nv.cast = cast[1];
    byKey.set(m[0], nv);
  }
  return [...byKey.values()];
}

/** how one value goes in */
export function goesIn(v: SqlVar, val: VarValue | undefined, engine: Engine): Goes {
  const s = val?.value ?? "";
  if (v.raw) return { kind: "sql", text: s, how: s ? "typed" : "empty" };
  if (!s) return { kind: "missing" };
  if (val?.asTyped) return { kind: "sql", text: s, how: "typed" };
  if (/^null$/i.test(s)) return { kind: "sql", text: "NULL", how: "null" };
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s)) return { kind: "sql", text: s, how: "number" };
  // the engine's own string literal: MySQL, MariaDB and ClickHouse read \ in a string as an escape by default; SQL
  // Server's N'…' keeps text outside the database's code page
  return { kind: "sql", text: (caps(engine).sql ?? PLAIN_SQL).str(s), how: "text" };
}

/** the text with every use replaced by its value; uses of a missing value are left as written */
export function fillVars(sql: string, vars: SqlVar[], values: Record<string, VarValue>, engine: Engine): string {
  const edits: [number, number, string][] = [];
  for (const v of vars) {
    const g = goesIn(v, values[v.key], engine);
    if (g.kind === "missing") continue;
    for (const [a, b] of v.uses) edits.push([a, b, g.text]);
  }
  // from the end backwards, so the offsets before each edit stay valid
  edits.sort((x, y) => y[0] - x[0]);
  let out = sql;
  for (const [a, b, text] of edits) out = out.slice(0, a) + text + out.slice(b);
  return out;
}
