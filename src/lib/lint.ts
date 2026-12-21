/**
 * SQL mistakes marked in the editor before Run (T36): a misspelt keyword, a table or a column the loaded schema
 * doesn't have, and an enum value the type doesn't have (T35). Each comes with the closest name as a fix, when one
 * is clearly closest. After a failed run, serverSpot finds the spot the server's error names.
 *
 * Nothing here queries the database: it judges only what the tree and autocomplete already read. A schema or a
 * table not read yet is never judged. Valid SQL must never get a mark, so whatever it can't be sure of it leaves.
 */
import type { Engine } from "../types";
import type { RunError } from "../bindings/RunError";
import { KEYWORDS, runs } from "./dialect";
import { caps } from "./caps";
import { myWire, pgWire, quoteIdent } from "./sql";
import { enumOf, findColumn, findSchema, findTable, isName, leftColumn, rightColumn, same, sqlName, statements, tableRefs, tokens, unquote, type Ref, type Source, type Tok } from "./complete";

export type Mistake =
  | { kind: "keyword"; from: number; to: number; word: string; fix: string | null }
  | { kind: "table"; from: number; to: number; word: string; schema: string; fix: string | null }
  | { kind: "column"; from: number; to: number; word: string; table: string; fix: string | null }
  | { kind: "enum"; from: number; to: number; value: string; type: string; fix: string | null };

const CLAUSE_KW = "select from where join inner left right full outer cross group order by having limit offset insert into values update set delete union distinct with returning".split(" ");
const STARTERS = "select insert update delete with create alter drop explain truncate merge show".split(" ");
const TABLE_HEAD = ["from", "join", "into", "update"];
// statements of their own a starter is close to: CockroachDB's upsert, MySQL's purge, ClickHouse's watch and undrop, SQL Server's throw
const NOT_TYPOS = new Set(["upsert", "purge", "watch", "undrop", "throw"]);
// words that stand where a column can but aren't one: niladic functions, pseudo and system columns, select's
// modifiers, date parts, frames and types
const SOFT = new Set(
  (
    "current_date current_time current_timestamp current_user current_role current_schema current_catalog session_user system_user user " +
    "localtime localtimestamp sysdate systimestamp utc_date utc_time utc_timestamp rownum rowid level uid ora_rowscn oid ctid xmin xmax cmin cmax tableoid " +
    "top percent ties json distinctrow straight_join high_priority sql_calc_found_rows sql_no_cache sql_cache sql_small_result sql_big_result sql_buffer_result " +
    "unknown array row unbounded preceding following current range groups exclude others zone time timestamp date interval year month day hour minute second " +
    "excluded new old dual prior"
  ).split(" "),
);
// unqualified tables the open schema doesn't list but the server finds: catalogs and system tables
const SYSTEM = /^(pg_|sqlite_|information_schema$|dual$|sys|mysql$|all_|user_|dba_|v\$|gv\$)/i;
// a clause whose unqualified names are columns
const CHECKED = new Set(["select", "where", "on", "group", "order", "having", "set", "returning", "qualify"]);
// what may stand before a column
const BEFORE = new Set(["select", "distinct", "all", ",", "where", "and", "or", "not", "on", "having", "when", "then", "else", "case", "by", "set", "between", "like", "ilike", "returning", "qualify", "("]);
// what a "(" after it opens is a group of the expression, not a call's arguments
const OPENS_GROUP = new Set(["select", "distinct", ",", "where", "and", "or", "not", "on", "having", "when", "then", "else", "case", "by", "set", "between", "returning", "("]);
const OP = /^[=<>!+\-*/%|&^~]$/;
// a clause whose names aren't judged: from here on, the clause is something else
const STOPS = new Set(["from", "limit", "offset", "window", "fetch", "for", "into", "using", "values", "union", "intersect", "except", "minus", "connect", "start", "lock", "with", "settings", "format"]);
const JOIN_WORDS = new Set(["join", "inner", "left", "right", "full", "outer", "cross", "natural"]);
const FROM_END = new Set(["where", "group", "order", "having", "limit", "offset", "window", "qualify", "fetch", "for", "union", "intersect", "except", "minus", "returning", "set", "into"]);

/** an edit distance (Damerau-Levenshtein, adjacent swaps count one), case ignored */
function distance(a: string, b: string): number {
  a = a.toLowerCase();
  b = b.toLowerCase();
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** the label closest to value, 2 edits at most and closer than every other; null when none is */
export function closestLabel(value: string, labels: string[]): string | null {
  let best: string | null = null;
  let min = 3;
  let tie = false;
  for (const l of labels) {
    const n = distance(value, l);
    if (n < min) [best, min, tie] = [l, n, false];
    else if (n === min) tie = true;
  }
  return tie ? null : best;
}

/** quoted values compared with an enum column (=, <>, !=, in (…)) that aren't one of its labels. from/to cover the
 *  quotes; fix: the closest label. Only columns already read count: this reads nothing */
export function enumMistakes(text: string, src: Source): { from: number; to: number; value: string; type: string; fix: string | null }[] {
  const out: { from: number; to: number; value: string; type: string; fix: string | null }[] = [];
  if (!text.includes("'")) return out;
  const keywords = caps(src.engine).sql?.keywords ?? KEYWORDS;
  const named = (k: Tok | undefined): k is Tok => isName(k, keywords);
  for (const [start, end] of statements(text, keywords)) {
    const stmt = text.slice(start, end);
    if (!stmt.includes("'")) continue;
    const toks = tokens(stmt, keywords);
    let refs: Ref[] | null = null;
    let pos = 0;
    for (const [cls, t] of runs(stmt, keywords)) {
      const at = pos;
      pos += t.length;
      if (cls !== "q-s" || t[0] !== "'" || t.length < 2 || !t.endsWith("'") || t.includes("\n")) continue;
      let n = toks.findIndex((k) => k.pos >= at);
      if (n < 0) n = toks.length;
      const prev = toks[n - 1];
      const next = toks[n];
      const cmp = (prev && !stmt.slice(prev.end, at).trim() ? leftColumn(toks, n, named) : null) ?? (next && !stmt.slice(pos, next.pos).trim() ? rightColumn(toks, n, named) : null);
      if (!cmp) continue;
      refs ??= tableRefs(toks, src, named, -1);
      const found = findColumn(src, refs, cmp.qual, cmp.name);
      const labels = Array.isArray(found) ? null : enumOf(found.col);
      const value = t.slice(1, -1).replace(/''/g, "'");
      // MySQL and MariaDB compare an enum's labels ignoring case
      const loose = myWire(src.engine);
      if (!labels || Array.isArray(found) || (loose ? labels.some((l) => l.toLowerCase() === value.toLowerCase()) : labels.includes(value))) continue;
      out.push({ from: start + at, to: start + pos, value, type: found.col.type, fix: closestLabel(value, labels) });
    }
  }
  return out;
}

/** the word as a keyword, in the case it was typed: FRM → FROM, frm → from, Frm → From */
function keepCase(word: string, kw: string): string {
  if (word === word.toUpperCase()) return kw.toUpperCase();
  if (word[0] === word[0].toUpperCase()) return kw[0].toUpperCase() + kw.slice(1);
  return kw;
}

/** the keyword the word misspells (2 edits at most, 1 for 4 letters or fewer), with the fix when one is closest */
function typo(word: string, list: string[]): { fix: string | null } | null {
  const lo = word.toLowerCase();
  if (NOT_TYPOS.has(lo) || list.includes(lo)) return null;
  let best = "";
  let min = Infinity;
  let tie = false;
  for (const k of list) {
    const n = distance(lo, k);
    if (n < min) [best, min, tie] = [k, n, false];
    else if (n === min) tie = true;
  }
  return min <= (word.length <= 4 ? 1 : 2) ? { fix: tie ? null : keepCase(word, best) } : null;
}

export function sqlMistakes(text: string, src: Source): Mistake[] {
  const sql = caps(src.engine).sql;
  if (!sql) return [];
  const keywords = sql.keywords ?? KEYWORDS;
  const named = (k: Tok | undefined): k is Tok => isName(k, keywords);
  // a folding dialect tells a quoted name's case; elsewhere names compare in any case
  const eq = (written: string, name: string) => (written[0] === '"' && sql.fold ? unquote(written) === name : same(unquote(written), name));
  const asWritten = (written: string, name: string) => (/^["`[]/.test(written) ? quoteIdent(src.engine, name) : sqlName(src.engine, name));
  const loaded = src.schemas.map((s) => src.tables(s)).filter((t) => !!t);
  const out: Mistake[] = [];

  for (const [start, end] of statements(text, keywords)) {
    const stmt = text.slice(start, end);
    const toks = tokens(stmt, keywords, true);
    if (!toks.length) continue;
    const n = toks.length;
    const first = toks[0].lo;
    // a name written right after one of these is a variable, a temp table or a bracketed name: not judged
    const marked = (k: Tok) => /[:@#$[]/.test(stmt[k.pos - 1] ?? "");
    const at = (k: Tok) => ({ from: start + k.pos, to: start + k.end, word: k.t });

    // the parentheses: where each closes, and whether it holds a subquery (select, with or values at its own level)
    const close = new Array<number>(n).fill(-1);
    const sub = new Array<boolean>(n).fill(false);
    const depth = new Array<number>(n).fill(0);
    const stack: number[] = [];
    toks.forEach((k, i) => {
      depth[i] = stack.length;
      if (k.t === "(") stack.push(i);
      else if (k.t === ")" && stack.length) close[stack.pop()!] = i;
      else if (stack.length && (k.lo === "select" || k.lo === "with" || k.lo === "values") && depth[i] === depth[stack[stack.length - 1]] + 1) sub[stack[stack.length - 1]] = true;
    });

    // names the statement makes up: CTEs, aliases after as or after a name or ")", derived tables' aliases
    const ctes = new Set<string>();
    const aliases = new Set<string>();
    toks.forEach((k, i) => {
      if (!named(k)) return;
      const p = toks[i - 1];
      if (p && (p.lo === "as" || p.t === ")" || p.t === "'" || /^\d/.test(p.t) || named(p))) aliases.add(unquote(k.t).toLowerCase());
      let j = i + 1;
      if (toks[j]?.t === "(" && close[j] > 0) j = close[j] + 1;
      const c = toks[j + 1];
      if (toks[j]?.lo === "as" && c && (c.t === "(" || c.lo === "materialized" || c.lo === "not")) ctes.add(unquote(k.t).toLowerCase());
    });
    const madeUp = (t: string) => ctes.has(unquote(t).toLowerCase());

    const refs = tableRefs(toks, src, named, -1);
    const cols = (r: Ref) => {
      const c = r.known && !ctes.has(r.table.toLowerCase()) ? src.columns(r.schema, r.table) : undefined;
      return c?.state === "loaded" ? c.cols : null;
    };
    const knows = (w: string) =>
      src.schemas.some((s) => same(s, w)) || loaded.some((ts) => ts.some((t) => same(t.name, w))) || ctes.has(w.toLowerCase()) || refs.some((r) => cols(r)?.some((c) => same(c.name, w)));
    const done = new Set<number>();

    // 1. keyword typos, where a name can't stand
    toks.forEach((k, i) => {
      if (!named(k) || !/^[A-Za-z_]\w*$/.test(k.t) || marked(k) || toks[i - 1]?.t === "." || toks[i + 1]?.t === ".") return;
      const p = toks[i - 1];
      const x = toks[i + 1];
      let hit: { fix: string | null } | null = null;
      if (i === 0) hit = typo(k.t, STARTERS);
      else if (p.t === "*" && /^(select|distinct|,)$/.test(toks[i - 2]?.lo ?? "") && named(x) && x.t !== "(") hit = typo(k.t, CLAUSE_KW);
      else if (named(x) && toks[i + 2]?.t !== "(" && !toks.some((t, j) => j > i && t.lo === "from")) {
        // select id FRM orders; not select form orders from t, where form is a column and orders its alias
        const s = toks[i + 2]?.t === "." && named(toks[i + 3]) ? findSchema(src, unquote(x.t)) : null;
        const table = s ? findTable(src, s, unquote(toks[i + 3].t)) : findTable(src, src.schema, unquote(x.t));
        if (table) hit = typo(k.t, TABLE_HEAD);
      }
      if (!hit || knows(k.t)) return;
      done.add(i);
      out.push({ kind: "keyword", ...at(k), fix: hit.fix });
    });

    // 2. tables: the name after from / join / a from list's comma / a leading update / insert's into
    const inserts = /^(insert|replace|merge|upsert)$/.test(first);
    toks.forEach((k, i) => {
      if (k.cls !== "q-tb" || !named(k) || toks[i + 1]?.t === "." || done.has(i)) return;
      const qual = toks[i - 1]?.t === "." ? toks[i - 2] : undefined;
      if (qual && (!named(qual) || toks[i - 3]?.t === ".")) return;
      const lead = qual ? i - 2 : i;
      const h = toks[lead - 1];
      if (!h || marked(toks[lead]) || madeUp(k.t)) return;
      const call = toks[i + 1]?.t === "(";
      const ok =
        ((h.lo === "from" || h.t === ",") && !call) ||
        (h.lo === "join" && toks[lead - 2]?.lo !== "array" && !call) ||
        (h.lo === "update" && (lead === 1 || toks[lead - 2]?.t === ")")) ||
        (h.lo === "into" && inserts);
      if (!ok) return;
      let schema: string;
      if (qual) {
        const s = findSchema(src, unquote(qual.t));
        if (!s) return;
        schema = s;
      } else {
        if (src.engine === "oracle" || SYSTEM.test(unquote(k.t))) return; // Oracle's synonyms name tables of others
        if (loaded.some((ts) => ts.some((t) => eq(k.t, t.name)))) return; // a schema on the search path
        schema = src.schema;
      }
      const ts = src.tables(schema);
      if (!ts || ts.some((t) => eq(k.t, t.name))) return;
      const fix = closestLabel(unquote(k.t), ts.map((t) => t.name));
      done.add(i);
      out.push({ kind: "table", ...at(k), schema, fix: fix === null ? null : asWritten(k.t, fix) });
    });

    // 3. columns. Items have no columns of their own (DynamoDB)
    if (caps(src.engine).itemReads || !/^(select|with|insert|update|delete|explain|replace|upsert|merge|\()$/.test(first)) continue;
    const derived = (q: string) => aliases.has(q.toLowerCase()) && !refs.some((r) => r.alias !== null && same(r.alias, q));
    const column = (k: Tok, i: number, rs: Ref[]) => {
      const all = rs.map(cols);
      if (all.some((c) => !c)) return;
      if (all.some((c) => c!.some((x) => eq(k.t, x.name)))) return;
      const names = [...new Set(all.flatMap((c) => c!.map((x) => x.name)))];
      const fix = closestLabel(unquote(k.t), names);
      done.add(i);
      out.push({ kind: "column", ...at(k), table: [...new Set(rs.map((r) => r.table))].join(", "), fix: fix === null ? null : asWritten(k.t, fix) });
    };

    // qualified: o.totl, against o's table
    toks.forEach((k, i) => {
      const q = toks[i - 2];
      if (toks[i - 1]?.t !== "." || !named(k) || !named(q) || toks[i - 3]?.t === "." || done.has(i)) return;
      if (k.cls === "q-tb" || q.cls === "q-tb" || marked(q) || /^[.(]$/.test(toks[i + 1]?.t ?? "") || madeUp(q.t)) return;
      const qn = unquote(q.t);
      if (derived(qn) || SOFT.has(qn.toLowerCase())) return;
      let rs = refs.filter((r) => r.alias !== null && same(r.alias, qn));
      if (!rs.length) rs = refs.filter((r) => same(r.table, qn));
      if (!rs.length || rs.some((r) => r.schema !== rs[0].schema || r.table !== rs[0].table)) return;
      column(k, i, [rs[0]]);
    });

    // unqualified: only in a plain select, update or delete whose tables are all plain, known and read
    if (!/^(select|update|delete)$/.test(first) || !refs.length || refs.some((r) => !cols(r))) continue;
    if (toks.some((k, i) => depth[i] === 0 && /^(union|intersect|except|minus)$/.test(k.lo))) continue;
    /** the from items from toks[i] on are plain tables (name, schema.name, an alias, joins on a condition) */
    const plain = (i: number): boolean => {
      let item = true;
      let on = false;
      for (; i < n; i++) {
        const k = toks[i];
        if (depth[i] > 0) {
          if (on) continue;
          return false;
        }
        if (item) {
          if (!named(k) || marked(k) || madeUp(k.t)) return false;
          if (toks[i + 1]?.t === ".") {
            if (!named(toks[i + 2])) return false;
            i += 2;
          }
          if (/^[.(]$/.test(toks[i + 1]?.t ?? "")) return false;
          if (toks[i + 1]?.lo === "as") i++;
          if (named(toks[i + 1]) && !/^[.(]$/.test(toks[i + 2]?.t ?? "")) i++;
          item = false;
          on = false;
        } else if (k.t === ",") item = true;
        else if (JOIN_WORDS.has(k.lo)) {
          if (k.lo === "join") item = true;
          on = false;
        } else if (k.lo === "on") on = true;
        else if (FROM_END.has(k.lo)) return true;
        else if (!on) return false;
      }
      return !item;
    };
    const at0 = (lo: string, from = 0) => toks.findIndex((k, i) => i >= from && depth[i] === 0 && k.lo === lo);
    let ok: boolean;
    if (first === "select") {
      const f = at0("from");
      ok = f > 0 && plain(f + 1);
    } else if (first === "update") {
      const s = at0("set");
      const f = at0("from", s);
      ok = s > 0 && plain(1) && (f < 0 || plain(f + 1));
    } else ok = toks[1]?.lo === "from" && plain(2) && at0("using") < 0;
    if (!ok) continue;

    // the clause each token is in, at the statement's own level
    let c = "";
    const clause = toks.map((k, i) => {
      if (depth[i] > 0) return c;
      if (k.lo === "group" || k.lo === "order") c = toks[i + 1]?.lo === "by" ? k.lo : "";
      else if (k.lo === "join" || (k.t === "," && c === "on")) c = "from";
      else if (CHECKED.has(k.lo) || STOPS.has(k.lo)) c = k.lo;
      return c;
    });
    // the select list's own names: `alias = expr` (SQL Server)
    toks.forEach((k, i) => {
      if (clause[i] === "select" && depth[i] === 0 && named(k) && /^(select|distinct|,)$/.test(toks[i - 1]?.lo ?? "") && toks[i + 1]?.t === "=" && toks[i + 2]?.t !== "=")
        aliases.add(unquote(k.t).toLowerCase());
    });

    // the parentheses each token is in: skip a subquery's and a call's insides
    const inside = new Array<boolean>(n).fill(false);
    const open: number[] = [];
    toks.forEach((k, i) => {
      if (open.some((o) => sub[o] || !OPENS_GROUP.has(toks[o - 1]?.lo ?? "(") && !OP.test(toks[o - 1]?.t ?? ""))) inside[i] = true;
      if (k.t === "(") open.push(i);
      else if (k.t === ")") open.pop();
    });

    const refNames = new Set(refs.flatMap((r) => [r.table.toLowerCase(), ...(r.alias ? [r.alias.toLowerCase()] : [])]));
    toks.forEach((k, i) => {
      const cl = clause[i];
      if (!CHECKED.has(cl) || inside[i] || done.has(i) || !named(k) || marked(k) || k.cls === "q-tb") return;
      const p = toks[i - 1];
      const x = toks[i + 1];
      const w = unquote(k.t).toLowerCase();
      if (!p || !(BEFORE.has(p.lo) || OP.test(p.t)) || (p.lo === "by" && cl !== "group" && cl !== "order")) return;
      if (x && (/^[.(['?[]$/.test(x.t) || (named(x) && cl !== "select"))) return;
      if (p.t === "*" && /^(select|distinct|,)$/.test(toks[i - 2]?.lo ?? "")) return; // select * exclude a (DuckDB)
      if (SOFT.has(w) || w.startsWith("_") || aliases.has(w) || ctes.has(w) || refNames.has(w)) return;
      column(k, i, refs);
    });
  }

  for (const e of enumMistakes(text, src)) out.push({ kind: "enum", ...e });
  return out.sort((a, b) => a.from - b.from);
}

/** the token at s[i] (spaces skipped): a word, a quoted thing, or a run of operator characters; at least 1 char */
function tokenAt(s: string, i: number): [number, number] | null {
  while (i < s.length && /\s/.test(s[i])) i++;
  if (i >= s.length) return null;
  const c = s[i];
  const word = /[\w$]/;
  if (word.test(c)) {
    let a = i;
    let b = i;
    while (a > 0 && word.test(s[a - 1])) a--;
    while (b < s.length && word.test(s[b])) b++;
    return [a, b];
  }
  if (c === '"' || c === "'" || c === "`") {
    for (let j = i + 1; ; ) {
      const k = s.indexOf(c, j);
      if (k < 0) return [i, s.length];
      if (s[k + 1] === c) j = k + 2;
      else return [i, k + 1];
    }
  }
  const op = /[+\-*/<>=~!@#%^&|?:]/;
  if (op.test(c)) {
    let b = i;
    while (b < s.length && op.test(s[b])) b++;
    return [i, b];
  }
  return [i, i + 1];
}

/** after a failed run: the spot in the editor text the server's error names, while the text still has the SQL that ran */
export function serverSpot(text: string, ran: string, err: RunError, engine: Engine): { from: number; to: number; message: string } | null {
  const base = ran ? text.indexOf(ran) : -1;
  if (base < 0) return null;
  let tok: [number, number] | null = null;
  if (pgWire(engine)) {
    // a character offset: count code points, not UTF-16 units
    const cps = Array.from(ran);
    if (err.at === undefined || err.at < 0 || err.at >= cps.length) return null;
    tok = tokenAt(ran, cps.slice(0, err.at).join("").length);
  } else if (myWire(engine)) {
    const m = /near '([\s\S]*)' at line (\d+)/.exec(err.message);
    if (!m?.[1]) return null;
    const lines = ran.split("\n");
    const line = Number(m[2]) - 1;
    let idx = -1;
    if (line >= 0 && line < lines.length) {
      const lo = lines.slice(0, line).reduce((a, l) => a + l.length + 1, 0);
      const i = ran.indexOf(m[1], lo);
      if (i >= 0 && i <= lo + lines[line].length) idx = i;
    }
    if (idx < 0) idx = ran.indexOf(m[1]);
    if (idx < 0) return null;
    tok = tokenAt(ran, idx);
  }
  if (!tok) return null;
  return { from: base + tok[0], to: base + tok[1], message: err.message };
}
