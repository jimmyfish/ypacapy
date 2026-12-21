/**
 * Each engine family, in one place: what its console takes and says, how the guard asks about it, what its tabs
 * and its results are called. A screen asks `family(engine)` for the value instead of asking which engine it is;
 * a new engine is a new module in lib/engine/ (and a spec here, when it is a new kind of engine). Every table keyed by Family is
 * whole (a Record, not a Partial), so a new family doesn't compile until each place says what it does: its views
 * (Sidebar's SIDES, App's TABLE_PANES, TabKindIcon's TAB_ICONS). A REST family's words and reads are its spec's rest, one
 * file each (lib/esTab.ts, lib/qdTab.ts).
 */

import { formatSql } from "./sql";
import { KEYWORDS, highlightSql } from "./dialect";
import { highlightMongo, mongoSpans, mongoStatementAt } from "./mongosh";
import { highlightRedis, redisCommandAt, redisSpans } from "./rediscli";
import { ES_DOCS, esRequestAt, esSpans, formatEs, highlightEs } from "./esreq";
import type { RestSpec } from "./tabPages";
import { ES_REST } from "./esTab";
import { QD_REST } from "./qdTab";
import { MONGO_DOCS, docsToSet } from "./bson";
import { QD_DOCS } from "./qdreq";
import { ENGINES, caps } from "./caps";
import { keyLabel } from "./platform";
import { ES_KINDS, MONGO_KINDS, QD_KINDS, REDIS_KINDS, STATEMENTS, type Conn, type DocFormats, type Engine, type ResultSet } from "../types";

export type Family = "sql" | "mongo" | "redis" | "es" | "qd";

/** A statement's lines in the editor, 0-based: its first code line (where its play button sits) to its last */
export type Span = { from: number; to: number };

/** The query line's chip for the database when there's none to pick, a family's (FamilySpec.ctx) or an engine's own
 *  (caps' ctx): its title on hover, its text, and how it's drawn: after a / like a path, or as a pill right after the
 *  connection's name */
export interface Ctx {
  title: (c: Conn) => string;
  text: (database: string) => string;
  look: "slash" | "pill";
}


/** The guard's kinds as Settings lists them: [kind, what it covers, its tag]; null for SQL's statements. `all` is
 *  every kind's name. */
export type GuardKinds = { rows: [string, string[], string?][] | null; all: string[] };
const kindsWith = (rows: [string, string[], string?][]): GuardKinds => ({ rows, all: rows.map(([k]) => k) });

/** How a query tab's results can show: the table, a family's documents (JSON, Points), or the reply as sent */
export type ResultView = "table" | "json" | "raw";

/**
 * A query tab's results in a family's words (QueryResults.tsx): its views, what a set and a row are, the run's
 * shortcuts, whether its pages can shift, and whether its grid edits. A family's own body for a done run (a REST
 * response, a Redis reply, MongoDB's documents) is QueryResults' OWN_BODY, by family.
 */
export interface ResultsSpec {
  /** the view picker: its label, the seg on the left (seg--lead), its views in order with their icon, and the view
   *  a run opens on. None: the table only (SQL) */
  views?: { label: string; lead: boolean; items: { as: ResultView; label: string; icon?: "braces" | "table" | "file" }[]; first: ResultView };
  /** one result set, in the set picker: Result 1, Reply 1, Request 1 */
  set: string;
  /** what the rows are: No more rows, The query returned no documents */
  rows: "rows" | "documents";
  /** the empty results' line and the run's shortcuts (⇧⌘↵ only where it runs everything) */
  idle: string;
  keys: [string, string][];
  /** the cancelled screen's button */
  again: string;
  /** the text has an order of its own, so its rows don't shift between pages; else the pager's hint */
  ordered: RegExp;
  shift: string;
  /** a set's rows as the grid reads them (MongoDB's documents as columns and rows) */
  grid?: (set: ResultSet) => ResultSet;
  /** its rows can be edited in the grid (one table's select, with its key) */
  editable: boolean;
}

const SQL_ORDER = { ordered: /\border\s+by\b/i, shift: "No order by, so rows can shift between pages" };
const RUN_QUERY = "Run a query to see its rows here";

export interface FamilySpec {
  family: Family;
  /** one thing the console runs, in the guard's and the security levels' words */
  unit: "statement" | "write" | "command" | "request";
  /** what the timeout stops */
  timeout: "statement" | "request";
  /** the editor's name, for its label */
  editor: "SQL" | "Query" | "Command" | "Request";
  /** the empty editor's two lines; name is the engine's (PostgreSQL, OpenSearch) */
  hint: (name: string) => { title: string; line: string };
  /** how the console colours its text and the mark ⌘/ comments a line with (SQL: in its dialect's words; family()
   *  hands each engine its own) */
  syntax: { highlight: (src: string, cur?: number) => string; comment: string };
  /** the text at the cursor ⌘↵ runs, found in JS. Missing: SQL's, which QueryPane asks Rust for (guard::statement_at),
   *  whose split is the one the run uses (Oracle's / lines and PL/SQL blocks, SQL Server's GO) */
  at?: (src: string, cursor: number) => string;
  /** every statement's lines, in order, for the editor's play buttons; each is what `at` runs with the caret on its
   *  first line. Missing: SQL's, which the editor asks Rust for, as it does for `at` */
  spans?: (src: string) => Span[];
  /** Format, where the text has a formatter */
  format?: (src: string, engine: Engine) => string;
  /** the editor completes table and column names */
  complete: boolean;
  /** the console history's colouring: SQL, a REST request, or plain text */
  history: "sql" | "rest" | null;
  /** the No tab open line */
  noTab: string;
  /** what a page of results counts, for the row limit's unit */
  rowUnit: "rows" | "hits" | "points";
  /** the Queries settings in its words: [row limit, its line, timeout, its line, the heartbeat's line] */
  queries: [string, string, string, string, string];
  /** a write, roughly, from the first word: only for the run list's tag, never for the guard (that's Rust's) */
  write: RegExp;
  guard: GuardKinds;
  /** the query line's database, when it isn't one to pick (an engine's own, caps' ctx, over its family's: family()
   *  hands each engine its own) */
  ctx?: Ctx;
  /** a REST engine (its console is a method line and a JSON body; its tree and table tabs read over REST): its
   *  words, its form, its tree, its tab's pages and its Info (lib/esTab.ts, lib/qdTab.ts) */
  rest?: RestSpec;
  /** results that are documents (the set's docs, as the server sent them): how they copy and export, in the cards
   *  and the grid alike */
  docs?: DocFormats;
  /** a query tab's results */
  results: ResultsSpec;
}

const SQL: FamilySpec = {
  family: "sql",
  unit: "statement",
  timeout: "statement",
  editor: "SQL",
  hint: (name) => ({ title: `Write SQL for ${name}`, line: "A select without a limit of its own gets the row limit from Settings." }),
  syntax: { highlight: highlightSql, comment: "--" },
  format: formatSql,
  complete: true,
  history: "sql",
  noTab: "Open a table from the schema, or start a query.",
  rowUnit: "rows",
  queries: ["Row limit", "Added to a select that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes", "Keeps idle connections open with select 1"],
  write: /^(insert|update|delete|merge|replace|upsert|alter|drop|create|truncate|rename|grant|revoke|call|exec|execute|copy|vacuum|reindex|cluster|load)\b/i,
  guard: { rows: null, all: [...STATEMENTS] },
  results: {
    ...SQL_ORDER,
    set: "Result",
    rows: "rows",
    idle: RUN_QUERY,
    keys: [
      ["⌘↵", "the selection, or the statement at the cursor"],
      ["⇧⌘↵", "the whole editor"],
    ],
    again: "Run again",
    editable: true,
  },
};

const MONGO: FamilySpec = {
  family: "mongo",
  unit: "write",
  timeout: "statement",
  editor: "Query",
  hint: () => ({ title: "Write a query for MongoDB", line: "As in mongosh: db.orders.find({ status: 'paid' }). A find or aggregate without a limit of its own gets the row limit from Settings." }),
  syntax: { highlight: highlightMongo, comment: "//" },
  at: mongoStatementAt,
  spans: mongoSpans,
  complete: false,
  history: null,
  noTab: "Open a collection from the databases, or start a query.",
  rowUnit: "rows",
  queries: ["Row limit", "Added to a find or aggregate that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes", "Keeps idle connections open with a ping command"],
  write: /\.(insert\w*|update\w*|replace\w*|delete\w*|findOneAnd\w+|bulkWrite|drop\w*|create\w*|renameCollection)\s*\(|\$(out|merge)\b/,
  guard: kindsWith(MONGO_KINDS),
  docs: MONGO_DOCS,
  results: {
    // JSON first and on the left: the results are documents (lib/bson.ts makes them columns and rows for the table)
    views: { label: "Show documents as", lead: true, items: [{ as: "json", label: "JSON", icon: "braces" }, { as: "table", label: "Table", icon: "table" }], first: "json" },
    set: "Result",
    rows: "documents",
    idle: RUN_QUERY,
    keys: [["⌘↵", "the selection, or the statement at the cursor"]],
    again: "Run again",
    ordered: /\.sort\s*\(|\$sort\b/,
    shift: "No sort, so documents can shift between pages",
    grid: (x) => (x.docs ? docsToSet(x.docs, x.truncated) : x),
    editable: false,
  },
};

const REDIS: FamilySpec = {
  family: "redis",
  unit: "command",
  timeout: "statement",
  editor: "Command",
  hint: () => ({ title: "Write a command for Redis", line: "As in redis-cli: HGETALL user:3107. One command per line; # starts a comment." }),
  syntax: { highlight: highlightRedis, comment: "#" },
  at: redisCommandAt,
  spans: redisSpans,
  complete: false,
  history: null,
  noTab: "Open a table from the schema, or start a query.",
  rowUnit: "rows",
  queries: ["Page size", "How many fields, items or members a key tab reads at a time", "Command timeout", "Capy gives up waiting; Redis can't stop a command once it starts", "Keeps idle connections open with PING"],
  write: /^(set\w*|mset\w*|del|unlink|expire\w*|persist|incr\w*|decr\w*|append|hset\w*|hdel|hincr\w*|[lr]push\w*|[lr]pop|lrem|ltrim|lset|sadd|srem|smove|zadd|zrem\w*|zincrby|xadd|xdel|xtrim|rename\w*|flushdb|flushall|copy|move|restore)\b/i,
  guard: kindsWith(REDIS_KINDS),
  ctx: { title: () => "The connection's database. Change it in Edit connection.", text: (db) => `db${db || "0"}`, look: "slash" },
  results: {
    ...SQL_ORDER,
    // a reply as a table, or as redis-cli prints it; the picker after the set's own words
    views: { label: "Show the reply as", lead: false, items: [{ as: "table", label: "Table" }, { as: "raw", label: "Raw" }], first: "table" },
    set: "Reply",
    rows: "rows",
    idle: RUN_QUERY,
    keys: [
      ["⌘↵", "the command on the cursor's line"],
      ["⇧⌘↵", "every line, in order"],
    ],
    again: "Run again",
    editable: false,
  },
};

/** Elasticsearch, OpenSearch and Qdrant: a request's response as its documents (cards: rest.seg), the table, or the
 *  response as the server sent it; the documents first */
const restResults = (cards: string): ResultsSpec => ({
  ...SQL_ORDER,
  views: { label: "Show the response as", lead: true, items: [{ as: "json", label: cards, icon: "braces" }, { as: "table", label: "Table", icon: "table" }, { as: "raw", label: "Response", icon: "file" }], first: "json" },
  set: "Request",
  rows: "rows",
  idle: "Send a request to see its response here",
  keys: [
    ["⌘↵", "the request at the cursor"],
    ["⇧⌘↵", "every request, in order"],
  ],
  again: "Send again",
  editable: false,
});

/** Elasticsearch, OpenSearch and Qdrant share the console's text (a method line, then a JSON body) */
const restText = { editor: "Request", unit: "request", timeout: "request", syntax: { highlight: highlightEs, comment: "#" }, at: esRequestAt, spans: esSpans, format: (src: string) => formatEs(src), complete: false, history: "rest" } as const;

const ES: FamilySpec = {
  ...restText,
  family: "es",
  hint: (name) => ({ title: `Write a request for ${name}`, line: `As in Kibana Dev Tools: GET orders/_search, then its JSON body. # starts a comment; ${keyLabel("⌘↵")} sends the request at the cursor.` }),
  noTab: "Open an index from the tree, or start a request.",
  rowUnit: "hits",
  queries: ["Hits per page", "The size an index tab asks for. A request you type goes as you wrote it", "Request timeout", "Closing the request stops a search. _update_by_query and _delete_by_query go on as tasks", "Keeps idle connections open with HEAD /"],
  // any PUT or DELETE, or a POST to an endpoint that writes (a POST to _search only reads)
  write: /^(PUT|DELETE)\s|^POST\s+\S*(_doc|_create|_update|_bulk|_delete_by_query|_update_by_query|_reindex|_rollover|_shrink|_split|_clone|_forcemerge|_close|_open)\b/i,
  guard: kindsWith(ES_KINDS),
  ctx: { title: () => "The cluster's name, from GET /", text: (db) => db, look: "slash" },
  rest: ES_REST,
  docs: ES_DOCS,
  results: restResults(ES_REST.seg),
};

const QD: FamilySpec = {
  ...restText,
  family: "qd",
  hint: (name) => ({ title: `Write a request for ${name}`, line: `Its REST API, as in Kibana Dev Tools: POST collections/products/points/query, then its JSON body. # starts a comment; ${keyLabel("⌘↵")} sends the request at the cursor.` }),
  noTab: "Open a collection from the tree, or start a request.",
  rowUnit: "points",
  queries: ["Points per page", "The limit a collection tab asks for. A request you type goes as you wrote it", "Request timeout", "Closing the request stops a search. A write Qdrant already took goes on", "Keeps idle connections open with GET /healthz"],
  // a PUT, PATCH or DELETE, or a POST to an endpoint that isn't a read (points/query, scroll, count… only read)
  write: /^(PUT|PATCH|DELETE)\s|^POST\s+\S*(points\/(delete|payload|vectors|batch)|snapshots|cluster|shards|aliases)\b/i,
  guard: kindsWith(QD_KINDS),
  ctx: { title: () => "The version, from GET /", text: (db) => db, look: "slash" },
  rest: QD_REST,
  docs: QD_DOCS,
  results: restResults(QD_REST.seg),
};

const SPECS: Record<Family, FamilySpec> = { sql: SQL, mongo: MONGO, redis: REDIS, es: ES, qd: QD };

/** Each engine's spec, made once: its family's, with what the engine has of its own over it: the colouring of its SQL
 *  dialect's words where it has words of its own (Oracle's PL/SQL words), and its query line chip (caps' ctx: Oracle's
 *  service or SID). Made once, so a spec and its colouring stay the same objects from one render to the next */
const SPEC_OF = Object.fromEntries(
  ENGINES.map((e) => {
    const c = caps(e);
    const spec = SPECS[c.family];
    const ownWords = !!c.sql && c.sql.keywords !== KEYWORDS;
    if (!ownWords && !c.ctx) return [e, spec];
    return [e, { ...spec, ...(ownWords ? { syntax: { ...spec.syntax, highlight: c.sql!.highlight } } : {}), ...(c.ctx ? { ctx: c.ctx } : {}) }];
  }),
) as Record<Engine, FamilySpec>;

/** An engine's family spec; no engine yet (no connection) reads as SQL's */
export const family = (e: Engine | undefined): FamilySpec => (e ? SPEC_OF[e] : SQL);

/** A write, roughly, from its first word: its family's words and its engine's own. For tags and notes only, never
 *  for the guard (that's Rust's). */
export const writes = (e: Engine, text: string): boolean => family(e).write.test(text) || !!caps(e).write?.test(text);


/** every kind the guard can ask about on an engine: What to protect's whole list */
export const kindsOf = (e: Engine): string[] => family(e).guard.all;

/** the Queries settings in an engine's words: [row limit, its line, timeout, its line, the heartbeat's line] */
export const queryWords = (e: Engine): FamilySpec["queries"] => caps(e).queries ?? family(e).queries;
