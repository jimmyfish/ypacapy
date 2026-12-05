/**
 * Each engine family, in one place: what its console takes and says, how the guard asks about it, what its tabs
 * and its results are called. A screen asks `family(engine)` for the value instead of asking which engine it is;
 * a new engine is a new row of FAMILY (and a spec, when it is a new kind of engine). Every table keyed by Family is
 * whole (a Record, not a Partial), so a new family doesn't compile until each place says what it does: its views
 * (Sidebar's SIDES, App's TABLE_PANES, TabsBar's TAB_ICONS). A REST family's words and reads are its spec's rest, one
 * file each (lib/esTab.ts, lib/qdTab.ts).
 */

import { formatSql, highlightSql, statementAt } from "./sql";
import { highlightMongo, mongoStatementAt } from "./mongosh";
import { highlightRedis, redisCommandAt } from "./rediscli";
import { ES_DOCS, esRequestAt, formatEs, highlightEs } from "./esreq";
import type { RestSpec } from "./tabPages";
import { ES_REST } from "./esTab";
import { QD_REST } from "./qdTab";
import { MONGO_DOCS } from "./bson";
import { QD_DOCS } from "./qdreq";
import { ES_KINDS, MONGO_KINDS, QD_KINDS, REDIS_KINDS, STATEMENTS, type DocFormats, type Engine } from "../types";

export type Family = "sql" | "mongo" | "redis" | "es" | "qd";

const FAMILY: Record<Engine, Family> = {
  postgres: "sql",
  mysql: "sql",
  sqlite: "sql",
  mssql: "sql",
  mongo: "mongo",
  redis: "redis",
  elasticsearch: "es",
  opensearch: "es",
  qdrant: "qd",
  cockroach: "sql",
};

/** The guard's kinds as Settings lists them: [kind, what it covers, its tag]; null for SQL's statements. `all` is
 *  every kind's name. */
export type GuardKinds = { rows: [string, string[], string?][] | null; all: string[] };
const kindsWith = (rows: [string, string[], string?][]): GuardKinds => ({ rows, all: rows.map(([k]) => k) });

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
  /** how the console colours its text and the mark ⌘/ comments a line with */
  syntax: { highlight: (src: string, cur?: number) => string; comment: string };
  /** the text at the cursor ⌘↵ runs */
  at: (src: string, cursor: number) => string;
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
  /** the context bar's database, when it isn't one to pick: its title and its text */
  ctx?: { title: string; text: (database: string) => string };
  /** a REST engine (its console is a method line and a JSON body; its tree and table tabs read over REST): its
   *  words, its form, its tree, its tab's pages and its Info (lib/esTab.ts, lib/qdTab.ts) */
  rest?: RestSpec;
  /** results that are documents (the set's docs, as the server sent them): how they copy and export, in the cards
   *  and the grid alike */
  docs?: DocFormats;
}

const SQL: FamilySpec = {
  family: "sql",
  unit: "statement",
  timeout: "statement",
  editor: "SQL",
  hint: (name) => ({ title: `Write SQL for ${name}`, line: "A select without a limit of its own gets the row limit from Settings." }),
  syntax: { highlight: highlightSql, comment: "--" },
  at: statementAt,
  format: formatSql,
  complete: true,
  history: "sql",
  noTab: "Open a table from the schema, or start a query.",
  rowUnit: "rows",
  queries: ["Row limit", "Added to a select that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes", "Keeps idle connections open with select 1"],
  write: /^(insert|update|delete|merge|replace|upsert|alter|drop|create|truncate|rename|grant|revoke|call|exec|execute|copy|vacuum|reindex|cluster|load)\b/i,
  guard: { rows: null, all: STATEMENTS.map(([k]) => k) },
};

const MONGO: FamilySpec = {
  family: "mongo",
  unit: "write",
  timeout: "statement",
  editor: "Query",
  hint: () => ({ title: "Write a query for MongoDB", line: "As in mongosh: db.orders.find({ status: 'paid' }). A find or aggregate without a limit of its own gets the row limit from Settings." }),
  syntax: { highlight: highlightMongo, comment: "//" },
  at: mongoStatementAt,
  complete: false,
  history: null,
  noTab: "Open a collection from the databases, or start a query.",
  rowUnit: "rows",
  queries: ["Row limit", "Added to a find or aggregate that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes", "Keeps idle connections open with a ping command"],
  write: /\.(insert\w*|update\w*|replace\w*|delete\w*|findOneAnd\w+|bulkWrite|drop\w*|create\w*|renameCollection)\s*\(|\$(out|merge)\b/,
  guard: kindsWith(MONGO_KINDS),
  docs: MONGO_DOCS,
};

const REDIS: FamilySpec = {
  family: "redis",
  unit: "command",
  timeout: "statement",
  editor: "Command",
  hint: () => ({ title: "Write a command for Redis", line: "As in redis-cli: HGETALL user:3107. One command per line; # starts a comment." }),
  syntax: { highlight: highlightRedis, comment: "#" },
  at: redisCommandAt,
  complete: false,
  history: null,
  noTab: "Open a table from the schema, or start a query.",
  rowUnit: "rows",
  queries: ["Page size", "How many fields, items or members a key tab reads at a time", "Command timeout", "Capy gives up waiting; Redis can't stop a command once it starts", "Keeps idle connections open with PING"],
  write: /^(set\w*|mset\w*|del|unlink|expire\w*|persist|incr\w*|decr\w*|append|hset\w*|hdel|hincr\w*|[lr]push\w*|[lr]pop|lrem|ltrim|lset|sadd|srem|smove|zadd|zrem\w*|zincrby|xadd|xdel|xtrim|rename\w*|flushdb|flushall|copy|move|restore)\b/i,
  guard: kindsWith(REDIS_KINDS),
  ctx: { title: "The connection's database. Change it in Edit connection.", text: (db) => `db${db || "0"}` },
};

/** Elasticsearch, OpenSearch and Qdrant share the console's text (a method line, then a JSON body) */
const restText = { editor: "Request", unit: "request", timeout: "request", syntax: { highlight: highlightEs, comment: "#" }, at: esRequestAt, format: (src: string) => formatEs(src), complete: false, history: "rest" } as const;

const ES: FamilySpec = {
  ...restText,
  family: "es",
  hint: (name) => ({ title: `Write a request for ${name}`, line: "As in Kibana Dev Tools: GET orders/_search, then its JSON body. # starts a comment; ⌘↵ sends the request at the cursor." }),
  noTab: "Open an index from the tree, or start a request.",
  rowUnit: "hits",
  queries: ["Hits per page", "The size an index tab asks for. A request you type goes as you wrote it", "Request timeout", "Closing the request stops a search. _update_by_query and _delete_by_query go on as tasks", "Keeps idle connections open with HEAD /"],
  // any PUT or DELETE, or a POST to an endpoint that writes (a POST to _search only reads)
  write: /^(PUT|DELETE)\s|^POST\s+\S*(_doc|_create|_update|_bulk|_delete_by_query|_update_by_query|_reindex|_rollover|_shrink|_split|_clone|_forcemerge|_close|_open)\b/i,
  guard: kindsWith(ES_KINDS),
  ctx: { title: "The cluster's name, from GET /", text: (db) => db },
  rest: ES_REST,
  docs: ES_DOCS,
};

const QD: FamilySpec = {
  ...restText,
  family: "qd",
  hint: (name) => ({ title: `Write a request for ${name}`, line: "Its REST API, as in Kibana Dev Tools: POST collections/products/points/query, then its JSON body. # starts a comment; ⌘↵ sends the request at the cursor." }),
  noTab: "Open a collection from the tree, or start a request.",
  rowUnit: "points",
  queries: ["Points per page", "The limit a collection tab asks for. A request you type goes as you wrote it", "Request timeout", "Closing the request stops a search. A write Qdrant already took goes on", "Keeps idle connections open with GET /healthz"],
  // a PUT, PATCH or DELETE, or a POST to an endpoint that isn't a read (points/query, scroll, count… only read)
  write: /^(PUT|PATCH|DELETE)\s|^POST\s+\S*(points\/(delete|payload|vectors|batch)|snapshots|cluster|shards|aliases)\b/i,
  guard: kindsWith(QD_KINDS),
  ctx: { title: "The version, from GET /", text: (db) => db },
  rest: QD_REST,
  docs: QD_DOCS,
};

const SPECS: Record<Family, FamilySpec> = { sql: SQL, mongo: MONGO, redis: REDIS, es: ES, qd: QD };

/** An engine's family spec; no engine yet (no connection) reads as SQL's */
export const family = (e: Engine | undefined): FamilySpec => SPECS[e ? FAMILY[e] : "sql"];

/** Where one engine words its Queries settings apart from its family: SQL Server adds its limit as top */
const QUERIES: Partial<Record<Engine, FamilySpec["queries"]>> = {
  mssql: ["Row limit", "Added as top to a select that has no top or offset of its own", "Statement timeout", "0 lets a statement run as long as it takes. A timeout stops it the way Cancel does", "Keeps idle connections open with select 1"],
};

/** every kind the guard can ask about on an engine: What to protect's whole list */
export const kindsOf = (e: Engine): string[] => family(e).guard.all;

/** the Queries settings in an engine's words: [row limit, its line, timeout, its line, the heartbeat's line] */
export const queryWords = (e: Engine): FamilySpec["queries"] => QUERIES[e] ?? family(e).queries;
