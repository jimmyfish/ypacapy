/**
 * The guard's vocabulary and the security levels as the app words them: the kinds (generated from Rust) and, for the
 * document, key and REST engines, the methods, commands or endpoints each kind covers and its tag, for What to protect
 * and the asks. Each word list is keyed by kind (GuardKind: every kind of the engine's, and no other) and takes its
 * order from GUARD_KINDS.
 */

import { GUARD_KINDS, type GuardKind } from "../bindings/guardKinds";
import type { Engine } from "../bindings/Engine";
import type { SecurityLevel } from "./wire";

/** Level for a new connection when Settings › Security has no default stored. Existing connections keep their own. */
export const DEFAULT_LEVEL: SecurityLevel = "none";
/** Each level, its name and what it does: the tabs bar menu, Options and Settings */
export const LEVELS: [SecurityLevel, string, string][] = [
  ["none", "None", "Every statement runs"],
  ["low", "Low", "Confirm the picked statements"],
  ["strict", "Strict", "Passphrase for the picked statements"],
];

/**
 * The guard's kinds, generated from Rust (src/bindings/guardKinds.ts, written by `cargo test`): STATEMENTS, every SQL
 * statement kind, and GUARD_KINDS, the kinds each engine's What to protect lists, in its order. A MERGE also asks as
 * the INSERT, UPDATE and DELETE its WHEN clauses do.
 */
export { GUARD_KINDS, STATEMENTS } from "../bindings/guardKinds";

/** A kind's words in What to protect: the methods, commands or endpoints it covers, and its tag */
type Words = [string[], string?];

/** Engine e's kinds in What to protect's order (GUARD_KINDS), each with its words: [kind, words, tag] */
const withWords = <E extends Engine>(e: E, words: Record<GuardKind<E>, Words>): [string, string[], string?][] =>
  GUARD_KINDS[e].map((k): [string, string[], string?] => [k, ...words[k as GuardKind<E>]]);

/**
 * MongoDB's guard kinds (GUARD_KINDS.mongo; db::mongo::shell in Rust), each with the methods it covers and a tag. An aggregate
 * that ends in $out or $merge writes, so it is one; a plain aggregate is a read.
 */
export const MONGO_KINDS = withWords("mongo", {
  insert: [["insertOne", "insertMany"]],
  update: [["updateOne", "updateMany", "replaceOne"]],
  delete: [["deleteOne", "deleteMany"]],
  findAndModify: [["findOneAndUpdate", "findOneAndReplace", "findOneAndDelete"]],
  bulkWrite: [["bulkWrite"]],
  "$out/$merge": [["$out", "$merge"], "In aggregate"],
  drop: [["drop", "dropDatabase", "dropIndex"]],
  create: [["createCollection", "createIndex"]],
  rename: [["renameCollection", "collMod"]],
  users: [["createUser", "grantRolesToUser", "revokeRolesFromUser"]],
});

/**
 * Redis's guard kinds (GUARD_KINDS.redis; db::redis::cli in Rust), each with the commands it shows and a tag. KEYS is a read, on the
 * list because it walks every key and holds the server while it does.
 */
export const REDIS_KINDS = withWords("redis", {
  strings: [["SET", "MSET", "APPEND", "INCR", "DECR"], "Strings"],
  hashes: [["HSET", "HDEL", "HINCRBY"], "Hashes"],
  lists: [["LPUSH", "RPUSH", "LPOP", "RPOP", "LREM", "LTRIM"], "Lists"],
  sets: [["SADD", "SREM", "SMOVE"], "Sets"],
  zsets: [["ZADD", "ZREM", "ZINCRBY", "ZREMRANGEBYSCORE"], "Sorted sets"],
  streams: [["XADD", "XDEL", "XTRIM"], "Streams"],
  keys: [["DEL", "UNLINK", "RENAME"]],
  expire: [["EXPIRE", "PERSIST"]],
  flush: [["FLUSHDB", "FLUSHALL"]],
  scripts: [["EVAL", "EVALSHA", "FCALL"], "Scripts can write"],
  server: [["CONFIG SET", "SCRIPT FLUSH", "SHUTDOWN"]],
  KEYS: [["KEYS"], "A read that blocks the server"],
});
/**
 * Elasticsearch and OpenSearch's guard kinds (GUARD_KINDS.elasticsearch; db::elastic::guard in Rust), each with the endpoints it shows and a tag.
 * GET and HEAD never ask, nor does a POST to a search endpoint (_search, _count, _msearch…).
 */
export const ES_KINDS = withWords("elasticsearch", {
  index: [["_doc", "_create"], "Index a document"],
  update: [["_update", "_update_by_query"], "Update"],
  delete: [["DELETE _doc", "_delete_by_query"], "Delete documents"],
  _bulk: [["_bulk"]],
  _reindex: [["_reindex"]],
  drop: [["DELETE <index>", "DELETE _data_stream"], "Drop"],
  create: [["PUT <index>", "_index_template", "_ingest/pipeline"], "Create"],
  settings: [["_mapping", "_settings", "_aliases", "_close", "_open"], "Index settings"],
  security: [["_security", "_plugins/_security"], "Users, roles, API keys"],
  _snapshot: [["_snapshot"]],
  other: [["Any other POST, PUT or DELETE"], "Not on this list"],
});

/**
 * Qdrant's guard kinds (GUARD_KINDS.qdrant; db::qdrant::guard in Rust), each with the endpoints it shows and a tag. Every GET, and a POST to a
 * read endpoint (points/query, search, scroll, count, recommend, discover, facet), runs without asking.
 */
export const QD_KINDS = withWords("qdrant", {
  upsert: [["PUT points", "points/batch"], "Upsert points"],
  payload: [["points/payload", "points/vectors"], "Change payload or vectors"],
  delete: [["points/delete", "points/payload/delete", "points/payload/clear", "points/vectors/delete"], "Delete points or parts of them"],
  drop: [["DELETE collections/<name>"], "Drop"],
  create: [["PUT collections/<name>", "PUT …/index"], "Create"],
  settings: [["PATCH collections/<name>", "DELETE …/index", "collections/aliases"], "Collection settings"],
  snapshots: [["snapshots"], "Create, recover or delete"],
  cluster: [["cluster", "shards"], "Peers and shards"],
  other: [["Any other POST, PUT, PATCH or DELETE"], "Not on this list"],
});
