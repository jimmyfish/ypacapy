/**
 * Import CSV (T32): the file's columns matched to the table's, every row checked against its column's type before
 * Import turns on, and the INSERT statements that send them (batches of 500 rows, one transaction). Values are
 * written as a grid save writes them (the dialect's literal), so the server casts them the same way. Pure.
 */
import type { Engine, TableColumn } from "../types";
import type { Delim } from "./csv";
import { caps } from "./caps";
import { PLAIN_SQL, sqlStr } from "./dialect";
import { myWire, pgWire, qualified, quoteIdent } from "./sql";

export type EmptyAs = "null" | "text";

/** A read file. rows = all parsed rows, header row included when header is true */
export interface CsvFile {
  name: string;
  bytes: number;
  delim: Delim;
  header: boolean;
  rows: string[][];
  lines: number[];
}

/** file column index; -1 = left out */
export type Pick = number;

export type Tone = "ok" | "info" | "warn" | "err";

/** text is plain; spans to show as code are wrapped in backticks. */
export interface ColCheck {
  tone: Tone;
  text: string;
}

export interface ImportPlan {
  /** one per batch, in the order they run */
  statements: string[];
  /** rows each statement sends */
  counts: (number | null)[];
  /** what runs once the transaction is committed (Postgres family: sequences moved past imported ids); null: nothing */
  afterCommit: string | null;
  /** data rows in all */
  rows: number;
  /** the guard's card: the statement's shape and the row count */
  summary: string;
}

const fmt = (n: number) => n.toLocaleString("en-US");

/** Data rows (header dropped) and their file lines. */
export function dataRows(f: CsvFile): { rows: string[][]; lines: number[] } {
  return f.header ? { rows: f.rows.slice(1), lines: f.lines.slice(1) } : { rows: f.rows, lines: f.lines };
}

/** The file's column names: the header's cells, or "Column 1", "Column 2"… (width = widest row). */
export function fileColumns(f: CsvFile): string[] {
  let width = 0;
  for (const r of f.rows) if (r.length > width) width = r.length;
  const head = f.header ? (f.rows[0] ?? []) : [];
  return Array.from({ length: width }, (_, i) => head[i]?.trim() || `Column ${i + 1}`);
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_]/g, "");

/** By name ignoring case, spaces and underscores (header on); by position (header off). Unmatched → -1. */
export function autoMatch(cols: TableColumn[], f: CsvFile): Pick[] {
  if (!f.header) {
    const width = fileColumns(f).length;
    return cols.map((_, i) => (i < width ? i : -1));
  }
  const names = (f.rows[0] ?? []).map(norm);
  return cols.map((c) => names.indexOf(norm(c.name)));
}

// ---------- a column's kind of values ----------

type Family = "int" | "num" | "bool" | "date" | "ts" | "enum" | "text";

interface Kind {
  f: Family;
  /** char(n), varchar(n): the most characters */
  len?: number;
  /** enum labels */
  labels?: string[];
  /** enum labels match ignoring case (MySQL, MariaDB) */
  ci?: boolean;
}

/** what a column of this type takes, from its type as any engine names it */
function kindOf(engine: Engine, col: TableColumn, enumValues?: string[]): Kind {
  const t = col.type.trim().toLowerCase();
  const my = myWire(engine);
  if (enumValues?.length) return { f: "enum", labels: enumValues, ci: my };
  if (/^enum\s*\(/.test(t)) {
    // MySQL's column type: enum('a','b'), a quote inside a label doubled
    const labels = [...col.type.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
    return { f: "enum", labels, ci: true };
  }
  if (/\[\]$/.test(t)) return { f: "text" };
  if (/^(bool|boolean)$/.test(t) || /^tinyint\(1\)/.test(t) || (engine === "mssql" && t === "bit")) return { f: "bool" };
  if (/^u?(tiny|small|medium|big|huge)?int(eger)?\d*\b/.test(t) || /^(small|big)?serial\d*\b/.test(t) || /^(number|numeric|decimal)\(\s*\d+\s*(,\s*0\s*)?\)$/.test(t)) return { f: "int" };
  if (/^(numeric|decimal|dec|real|float\d*|double|money|smallmoney|number|binary_float|binary_double)\b/.test(t)) return { f: "num" };
  if (/^(timestamp|datetime|smalldatetime|timestamptz)/.test(t)) return { f: "ts" };
  // Oracle's DATE holds a time too
  if (t === "date") return { f: engine === "oracle" ? "ts" : "date" };
  const len = /^(?:national\s+)?(?:character varying|varying character|character|bpchar|n?varchar2?|n?char)\s*\(\s*(\d+)/.exec(t);
  if (len) return { f: "text", len: Number(len[1]) };
  return { f: "text" };
}

const WHOLE = /^[+-]?\d+$/;
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TS = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:[ T]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/;
const TRUE = new Set(["true", "t", "1", "yes"]);
const BOOL = new Set(["true", "false", "t", "f", "1", "0", "yes", "no"]);

/** characters, not UTF-16 units */
const chars = (s: string) => {
  let n = 0;
  for (const _ of s) n++;
  return n;
};

/** A cell as its column takes it: null, or the text to write. Number, date, true/false and enum cells are trimmed and
 *  null when empty; a text cell is null or '' when empty, as emptyAs says. */
function cellValue(k: Kind, raw: string | undefined, emptyAs: EmptyAs): string | null {
  const s = raw ?? "";
  if (k.f === "text") return s === "" && emptyAs === "null" ? null : s;
  const v = s.trim();
  return v === "" ? null : v;
}

/** whether a (non-null) value fits its column */
function fits(k: Kind, v: string, labels: Set<string> | null): boolean {
  switch (k.f) {
    case "int":
      return WHOLE.test(v);
    case "num":
      return NUM.test(v);
    case "bool":
      return BOOL.has(v.toLowerCase());
    case "date":
      return DATE.test(v);
    case "ts":
      return TS.test(v);
    case "enum":
      return labels!.has(k.ci ? v.toLowerCase() : v);
    case "text":
      return k.len === undefined || v.length <= k.len || chars(v) <= k.len;
  }
}

const PLURAL: Record<Exclude<Family, "enum" | "text">, [string, string]> = {
  int: ["a whole number", "whole numbers"],
  num: ["a number", "numbers"],
  bool: ["true or false", "true or false"],
  date: ["a date", "dates"],
  ts: ["a date and time", "dates and times"],
};

/** True where imported ids don't move the column's sequence/identity on their own (Oracle, DuckDB): the id row keeps a warning. */
export function sequenceStays(engine: Engine): boolean {
  return engine === "oracle" || engine === "duckdb";
}

/** an identity column (SQL Server's, PostgreSQL's family's), as the catalog reports it */
const identity = (col: TableColumn) => col.identity === true;

/** Whether the Postgres-family setval runs after the commit for this column (see importPlan). */
export function movesSequence(engine: Engine, col: TableColumn): boolean {
  return pgWire(engine) && (identity(col) || (kindOf(engine, col).f === "int" && /nextval\(/i.test(col.default ?? "")));
}

/** SQL Server takes ids into an identity column only between set identity_insert on and off */
const isIdentity = (engine: Engine, col: TableColumn) => engine === "mssql" && identity(col);

export function checkColumn(engine: Engine, col: TableColumn, pick: Pick, f: CsvFile, o: { emptyAs: EmptyAs; enumValues?: string[] }): ColCheck {
  if (pick < 0) {
    if (col.default !== null) return { tone: "info", text: `Left out: gets its default, \`${col.default}\`` };
    if (col.nullable) return { tone: "info", text: "Left out: null in every row" };
    return { tone: "err", text: "Needs a column: it's not null and has no default." };
  }
  const k = kindOf(engine, col, o.enumValues);
  const labels = k.labels ? new Set(k.ci ? k.labels.map((l) => l.toLowerCase()) : k.labels) : null;
  const { rows, lines } = dataRows(f);
  let bad = 0;
  let firstBad = -1;
  let nulls = 0;
  let empties = 0;
  for (let r = 0; r < rows.length; r++) {
    const raw = rows[r][pick];
    if (raw === undefined || raw === "") empties++;
    const v = cellValue(k, raw, o.emptyAs);
    if (v === null) {
      nulls++;
      continue;
    }
    if (!fits(k, v, labels)) {
      if (firstBad < 0) firstBad = r;
      bad++;
    }
  }
  if (bad) {
    const v = cellValue(k, rows[firstBad][pick], o.emptyAs) ?? "";
    const at = `line ${fmt(lines[firstBad])}`;
    // header off and line 1 is the first bad one: likely the names, read as data
    const hint = !f.header && lines[firstBad] === 1 ? " Is it a header?" : "";
    const e = (text: string): ColCheck => ({ tone: "err", text: text + hint });
    if (k.f === "enum") {
      const near = k.labels!.find((l) => l.toLowerCase() === v.toLowerCase());
      const name = /^enum\s*\(/i.test(col.type) ? `${col.name}'s labels` : col.type;
      return e(`\`${v}\` isn't in ${name}. ${fmt(bad)} ${bad === 1 ? "row" : "rows"}, first on ${at}.${near ? ` Did you mean \`${near}\`?` : ""}`);
    }
    if (k.f === "text")
      return e(`${fmt(bad)} ${bad === 1 ? "row is" : "rows are"} longer than ${k.len} characters. First on ${at}: \`${v}\`.`);
    const [one, many] = PLURAL[k.f];
    return e(bad === 1 ? `1 row isn't ${one}. First on ${at}: \`${v}\`.` : `${fmt(bad)} rows aren't ${many}. First on ${at}: \`${v}\`.`);
  }
  if (nulls && !col.nullable) return { tone: "err", text: `${fmt(nulls)} empty ${nulls === 1 ? "cell" : "cells"}, but ${col.name} is not null.` };
  if (movesSequence(engine, col)) return { tone: "ok", text: "Fits. After the commit, its sequence moves past the highest id." };
  if (sequenceStays(engine) && col.primary) return { tone: "warn", text: "Fits. Imported ids don't move the column's identity: leave it out to let the table number them." };
  if (nulls) return { tone: "ok", text: `Fits. ${fmt(nulls)} empty ${nulls === 1 ? "cell goes" : "cells go"} in as null.` };
  if (empties) return { tone: "ok", text: `Fits. ${fmt(empties)} empty ${empties === 1 ? "cell goes" : "cells go"} in as empty text.` };
  return { tone: "ok", text: rows.length === 1 ? "The row fits." : `All ${fmt(rows.length)} rows fit.` };
}

// ---------- the statements ----------

/** a true/false value as the engine takes it from a string: PostgreSQL's family reads every spelling the check lets
 *  through; DuckDB reads true and false; the rest store 1 and 0 */
function boolText(engine: Engine, v: string): string {
  if (pgWire(engine)) return v;
  const yes = TRUE.has(v.toLowerCase());
  if (engine === "duckdb") return yes ? "true" : "false";
  return yes ? "1" : "0";
}

export function importPlan(engine: Engine, target: { schema: string | null; table: string }, cols: TableColumn[], picks: Pick[], f: CsvFile, emptyAs: EmptyAs, batch = 500, enumValues: Record<string, string[] | undefined> = {}): ImportPlan {
  const from = target.schema === null ? quoteIdent(engine, target.table) : qualified(engine, target.schema, target.table);
  const sql = caps(engine).sql ?? PLAIN_SQL;
  const used = cols.map((c, i) => ({ c, at: picks[i] ?? -1, k: kindOf(engine, c, enumValues[c.name]) })).filter((u) => u.at >= 0);
  const names = used.map((u) => quoteIdent(engine, u.c.name)).join(", ");
  const { rows } = dataRows(f);
  const tuple = (row: string[]) =>
    `(${used
      .map((u) => {
        const v = cellValue(u.k, row[u.at], emptyAs);
        if (v === null) return "null";
        return sql.literal(u.c.type, u.k.f === "bool" ? boolText(engine, v) : v);
      })
      .join(", ")})`;
  const wrap = used.some((u) => isIdentity(engine, u.c));
  // Postgres and Supabase refuse ids for a GENERATED ALWAYS identity column without it (harmless for BY DEFAULT);
  // CockroachDB left out until it's checked there
  const over = pgWire(engine) && engine !== "cockroach" && used.some((u) => identity(u.c)) ? " overriding system value" : "";
  const statements: string[] = [];
  const counts: number[] = [];
  const size = Math.max(1, Math.floor(batch));
  for (let s = 0; s < rows.length; s += size) {
    const part = rows.slice(s, s + size);
    let st: string;
    if (engine === "oracle") st = `insert all ${part.map((r) => `into ${from} (${names}) values ${tuple(r)}`).join(" ")} select 1 from dual`;
    else st = `insert into ${from} (${names})${over} values ${part.map(tuple).join(", ")}`;
    if (wrap) st = `set identity_insert ${from} on; ${st}; set identity_insert ${from} off`;
    statements.push(st);
    counts.push(part.length);
  }
  // Postgres, Supabase, CockroachDB: a sequence fed ids from the file moves past the highest, only forward
  const seqs = used
    .filter((u) => movesSequence(engine, u.c))
    .map((u) => {
      const c = quoteIdent(engine, u.c.name);
      const where = engine === "cockroach" ? "s is not null and m is not null" : "s is not null and m is not null and m > coalesce(pg_sequence_last_value(s), 0)";
      return `select setval(s, m) from (select pg_get_serial_sequence(${sqlStr(from)}, ${sqlStr(u.c.name)})::regclass as s, (select max(${c}) from ${from}) as m) x where ${where}`;
    });
  const afterCommit = seqs.length ? seqs.join("; ") : null;
  let summary = `insert into ${from}\n  (${names})${over}\nvalues (…), (…), …\n\n-- ${fmt(rows.length)} rows from ${f.name}\n-- ${fmt(size)} rows a statement, one transaction`;
  if (afterCommit) summary += `\n-- then, after the commit:\n${afterCommit}`;
  return { statements, counts, afterCommit, rows: rows.length, summary };
}
