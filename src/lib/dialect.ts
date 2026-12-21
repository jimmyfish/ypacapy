/**
 * Each SQL dialect in one object: how it folds and quotes a name, its keywords and colouring, a table page's text, how
 * it picks out a keyless table's rows (rowid), and its typed literals for grid edits. An engine names its dialect in
 * its module (lib/engine/<id>.ts, caps' `sql`); every SQL engine has one, the others none. The words and the colouring
 * live here too, so this file imports nothing of the app's and the engine modules can build on it without a cycle.
 *
 * This only paints and writes text; what a statement does is decided in Rust (sqlparser) before anything runs.
 */

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** the words every dialect colours as keywords */
export const KEYWORDS: ReadonlySet<string> = new Set(
  (
    "select from where and or not in is null as on join left right inner outer full cross natural using group by order having limit offset fetch first next rows only " +
    "union all intersect except distinct case when then else end insert into values update set delete returning create table view index unique primary key foreign " +
    "references drop alter add column constraint default check truncate grant revoke to with recursive asc desc nulls last exists between like ilike similar " +
    "interval true false begin commit rollback transaction explain analyze replace if cascade restrict materialized schema database lateral over partition window " +
    "filter within conflict do nothing escape collate show use describe pragma vacuum for of share nowait skip locked temporary temp sequence trigger function procedure"
  ).split(" "),
);

const TYPES = new Set(
  (
    "int integer smallint bigint tinyint mediumint int2 int4 int8 serial bigserial numeric decimal real float float4 float8 double precision money text varchar char " +
    "character varying bpchar uuid json jsonb bool boolean date time timestamp timestamptz timetz bytea blob inet cidr macaddr xml datetime year enum bit " +
    "varchar2 nvarchar2 nchar clob nclob binary_float binary_double"
  ).split(" "),
);

// comment | string (an E'…' one reads \' as a quote, as Postgres does) | dollar-quoted | quoted identifier | number | word | variable (8: `:name` 9 / `${name}` 10) | anything else.
// lib/vars.ts reads the variables with this same pattern, so the colouring and the run form always agree (SQL Server
// colours with TOKEN_BRACKET below, whose only difference is [bracketed] names).
export const TOKEN = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(\b[Ee]'(?:[^'\\]|\\[\s\S]|'')*'?|'(?:[^']|'')*'?)|(\$([A-Za-z_]\w*)?\$[\s\S]*?(?:\$\4\$|$))|("(?:[^"]|"")*"?|`[^`]*`?)|(\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_](?:\w|\$(?!\{))*)|(:([A-Za-z_]\w*)(?![\w.])|\$\{([A-Za-z_]\w*)\})/g;
/** SQL Server's: TOKEN with [bracketed] names as quoted names too. Only SQL Server's dialect reads it: elsewhere [ … ]
 *  is an array subscript or a list (PostgreSQL's array[:ids], DuckDB's [1, 2]), and a variable inside it is still one */
const TOKEN_BRACKET = new RegExp(TOKEN.source.replace('|`[^`]*`?)|', '|`[^`]*`?|\\[(?:[^\\]]|\\]\\])*\\])|'), "g");
/** the keyword sets of dialects that quote names in [brackets] (sqlDialect makes one of its own for each) */
const BRACKETS = new WeakSet<ReadonlySet<string>>();
/** the dialect these keywords are from quotes names in [brackets]: SQL Server */
export const bracketed = (keywords?: ReadonlySet<string>) => !!keywords && BRACKETS.has(keywords);

/** a `:name` match that isn't a variable: the char before it is ':' or a word char (x::int, arr[1:n], a:b).
 *  The caller goes on from the next char, so the name is read again as a plain word. */
export const notVar = (src: string, m: RegExpExecArray) => !!m[9] && /[\w:]/.test(src[m.index - 1] ?? "");

export type Run = [cls: string, text: string];

// Table names (q-tb): the name after FROM, JOIN, UPDATE, INTO, TABLE, TRUNCATE, REFERENCES, each name in a
// FROM list (a, b), and every part of schema.table. FROM counts only where this paren level holds a
// SELECT/DELETE, so EXTRACT(x FROM ts) and IS DISTINCT FROM y stay plain. After FROM/JOIN a name followed
// by "(" is a function (generate_series); after INTO/TABLE it is the table with its column list.
const TABLE_AFTER = new Set(["from", "join", "update", "into", "table", "truncate", "references"]);
const KEEP_WANT = new Set(["only", "lateral", "if", "not", "exists"]);
const KEEP_LIST = new Set(["as", "only", "lateral", "join", "left", "right", "inner", "outer", "full", "cross", "natural"]);

/** the text in coloured runs: class q-c comment, q-s string, q-k keyword, q-t type, q-f function, q-n number, q-tb table, q-v variable, "" the rest.
 *  keywords: the dialect's (SqlDialect's keywords), everyone's when it's left out */
export function runs(src: string, keywords: ReadonlySet<string> = KEYWORDS): Run[] {
  const out: Run[] = [];
  let last = 0;
  let depth = 0, list = -1, want = "", tableEnd = -1, prevKw = "";
  let sel: boolean[] = [false];
  const gap = (text: string) => {
    for (const ch of text) {
      if (ch === "(") { depth++; sel[depth] = false; want = ""; }
      else if (ch === ")") { if (depth > 0) depth--; if (list > depth) list = -1; want = ""; }
      else if (ch === "," && list === depth) want = "from";
      else if (ch === ";") { depth = 0; sel = [false]; list = -1; want = ""; }
    }
  };
  const tok = bracketed(keywords) ? TOKEN_BRACKET : TOKEN;
  tok.lastIndex = 0;
  for (let m = tok.exec(src); m; m = tok.exec(src)) {
    if (notVar(src, m)) {
      tok.lastIndex = m.index + 1;
      continue;
    }
    if (m.index > last) {
      out.push(["", src.slice(last, m.index)]);
      gap(src.slice(last, m.index));
    }
    const qualified = tableEnd >= 0 && src.slice(tableEnd, m.index) === ".";
    tableEnd = -1;
    let cls = "";
    if (m[1]) cls = "q-c";
    else if (m[8]) {
      cls = "q-v";
      want = "";
      prevKw = "";
    } else if (m[2] || m[3] || m[6]) {
      cls = m[6] ? "q-n" : "q-s";
      want = "";
      prevKw = "";
    } else {
      const w = (m[7] || "").toLowerCase();
      const call = /^\s*\(/.test(src.slice(m.index + m[0].length));
      if (m[7] && keywords.has(w)) {
        cls = "q-k";
        if (w === "select" || w === "delete") sel[depth] = true;
        if (TABLE_AFTER.has(w) && !(w === "from" && (!sel[depth] || prevKw === "distinct"))) {
          want = w;
          if (w === "from") list = depth;
        } else if (!KEEP_WANT.has(w)) want = "";
        if (list === depth && !KEEP_LIST.has(w) && w !== "from") list = -1;
        prevKw = w;
      } else {
        const fn = call && (want === "from" || want === "join" || !want) && !qualified;
        cls = (want || qualified) && !fn ? "q-tb" : !m[7] ? "" : TYPES.has(w) ? "q-t" : call ? "q-f" : "";
        if (cls === "q-tb") tableEnd = m.index + m[0].length;
        want = "";
        prevKw = "";
      }
    }
    out.push([cls, m[0]]);
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push(["", src.slice(last)]);
  return out;
}

/** One `.l` block per line, leading spaces in `.ind`, tokens coloured; runs never cross a line. keywords: the
 *  dialect's, everyone's when it's left out */
export function highlightSql(src: string, cur?: number, keywords?: ReadonlySet<string>): string {
  const lines: string[] = [""];
  for (const [cls, text] of runs(src, keywords)) {
    text.split("\n").forEach((part, k) => {
      if (k > 0) lines.push("");
      if (part) lines[lines.length - 1] += cls ? `<span class="${cls}">${esc(part)}</span>` : esc(part);
    });
  }
  return lines
    .map((html, i) => {
      const m = /^ +/.exec(html);
      const lead = m ? `<span class="ind">${m[0]}</span>` : "";
      return `<span class="l${i === cur ? " cur" : ""}">${lead}${m ? html.slice(m[0].length) : html}</span>`;
    })
    .join("");
}

/** The words of one line of SQL, coloured, for small samples (no line numbers), in everyone's words */
export const highlightInline = (src: string) => runs(src).map(([c, t]) => (c ? `<span class="${c}">${esc(t)}</span>` : esc(t))).join("");

// ---------- the dialects ----------

/** Where a table page starts and how it's ordered, as SqlDialect's page reads it. Names come quoted */
export interface PageAt {
  limit: number;
  offset: number;
  /** the column head picked: `"total" desc` */
  order?: string;
  /** the table's primary key columns, once its info is read */
  key?: string[];
}

export interface SqlDialect {
  /** how an unquoted name folds: to lower case (PostgreSQL, CQL), to upper case (Oracle), or not at all (kept as
   *  written: MySQL, SQL Server, SQLite, DuckDB…). Folded names compare exactly; unfolded ones in any case */
  fold: "lower" | "upper" | null;
  /** how it quotes a name */
  quote: "double" | "backtick" | "bracket";
  /** the words it colours as keywords: everyone's, and its own (Oracle's PL/SQL words). Elsewhere those stay plain
   *  names, so a PostgreSQL or MySQL table called loop or merge is a name */
  keywords: ReadonlySet<string>;
  /** the editor's colouring in its words: one function per dialect, so an editor's colouring stays the same one */
  highlight: (src: string, cur?: number) => string;
  /** a table page's text from its select (`select * from t`, its where after it): the picked order and the page's
   *  limit and offset, in the dialect's words. `limit n offset o` unless it says otherwise */
  page: (select: string, at: PageAt) => string;
  /** a later page needs an order by (SQL Server's offset … fetch): with no column picked it goes by the primary key,
   *  so the pager waits for the table's info first */
  ordersPages?: true;
  /** a table with no primary key has its rows picked out by rowid: how a table page reads it (as a first column named
   *  ROWID, which Rust moves into the set's rowids when the request says `rowids`), and how an edit names its row by
   *  it (Oracle) */
  rowid?: { select: (from: string) => string; where: (rowid: string) => string };
  /** a string literal: MySQL doubles backslashes (unless NO_BACKSLASH_ESCAPES is set); SQL Server's N'…' keeps text
   *  outside the database's code page */
  str: (s: string) => string;
  /** select top (n) … still reads the rows of one table (SQL Server): a grid edit's select reads past it */
  top: boolean;
  /** a grid edit's value as a column of this type takes it: the dialect's typed literal where it has one (Oracle's
   *  dates, numbers and RAW), else a string (str) */
  literal: (type: string, v: string) => string;
}

/** a string literal, quotes doubled: everyone's but MySQL's and SQL Server's */
export const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** a number as a literal writes it: digits with an optional point, sign and exponent (DynamoDB's N, Oracle's NUMBER) */
export const NUMBER_LITERAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** limit n offset o, after the order by */
const limitOffset = (select: string, { limit, offset, order }: PageAt) => `${select}${order ? `\norder by ${order}` : ""}\nlimit ${limit}${offset ? ` offset ${offset}` : ""}`;

/** A dialect: everyone's keywords and colouring unless it has words of its own (`own`, space-separated), made once.
 *  str defaults to sqlStr, top to false; `literal` here is only the typed one (undefined: not a typed value), and the
 *  dialect's literal falls back to str */
export function sqlDialect(
  d: Pick<SqlDialect, "fold" | "quote"> & Partial<Pick<SqlDialect, "page" | "ordersPages" | "rowid" | "str" | "top">> & { own?: string; literal?: (type: string, v: string) => string | undefined },
): SqlDialect {
  const { own, literal: typed, str = sqlStr, top = false, ...rest } = d;
  // a set of its own when it has its own words, or quotes in [brackets] (which runs() tells by the set)
  const keywords = own || d.quote === "bracket" ? new Set([...KEYWORDS, ...(own ? own.split(" ") : [])]) : KEYWORDS;
  if (d.quote === "bracket") BRACKETS.add(keywords);
  const highlight = keywords !== KEYWORDS ? (src: string, cur?: number) => highlightSql(src, cur, keywords) : highlightSql;
  const literal = typed ? (type: string, v: string) => typed(type, v) ?? str(v) : (_type: string, v: string) => str(v);
  return { page: limitOffset, ...rest, str, top, literal, keywords, highlight };
}

/** SQLite, DuckDB, DynamoDB's PartiQL: names kept as written, double quotes */
export const PLAIN_SQL = sqlDialect({ fold: null, quote: "double" });
/** PostgreSQL, and CockroachDB and Supabase on its driver: names fold to lower case */
export const PG_SQL = sqlDialect({ fold: "lower", quote: "double" });
/** CQL folds an unquoted name to lower case, as PostgreSQL does */
export const CQL = sqlDialect({ fold: "lower", quote: "double" });
/** MySQL and MariaDB: backticks, names kept as written; a string's backslashes doubled */
export const MY_SQL = sqlDialect({ fold: null, quote: "backtick", str: (s) => sqlStr(s.replace(/\\/g, "\\\\")) });
/** ClickHouse: backticks, names kept as written (and case sensitive); a string's backslashes doubled (\ is an escape) */
export const CH_SQL = sqlDialect({ fold: null, quote: "backtick", str: (s) => sqlStr(s.replace(/\\/g, "\\\\")) });

/**
 * SQL Server has no limit: the first page is top (n); later pages are offset … fetch, which needs an order by, so
 * they go by the picked column, else the primary key, else (select null), SQL Server's "any order".
 */
export const TSQL = sqlDialect({
  fold: null,
  quote: "bracket",
  ordersPages: true,
  top: true,
  // N'…': text outside the database's code page kept
  str: (s) => `N'${s.replace(/'/g, "''")}'`,
  page: (select, { limit, offset, order, key }) =>
    !order && !offset
      ? select.replace(/^select /, `select top (${limit}) `)
      : `${select}\norder by ${order ?? (key?.length ? key.join(", ") : "(select null)")}\noffset ${offset} rows fetch next ${limit} rows only`,
});
