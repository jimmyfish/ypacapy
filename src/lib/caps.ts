// Each engine's facts, read from its module (lib/engine/<id>.ts, listed in lib/engine/registry.ts): what it is
// called, where it listens, how its SQL reads, and what it can do where engines of a family differ. A new engine is
// one module there; this file only reads the registry. lib/engines.ts holds what a family shares (its editor, its
// guard's kinds, its words), lib/dialect.ts each SQL dialect; the registry imports only those that import nothing
// back, so lib/sql.ts and lib/engines.ts can read this file without a cycle.

import type { Conn, Engine, TreeTable } from "../types";
import { ENGINE_DEFS } from "./engine/registry";
import type { EngineCaps, EngineDef } from "./engine/types";

export type { EngineCaps, Scope } from "./engine/types";

/** Every engine, in list order: the order engines are listed anywhere (the registry's) */
export const ENGINES = Object.keys(ENGINE_DEFS) as readonly Engine[];

/** The engines by group, in list order: the engine field's groups, each where its first engine comes */
export const ENGINE_GROUPS: readonly (readonly [EngineDef["group"], readonly Engine[]])[] = [...new Set(ENGINES.map((e) => ENGINE_DEFS[e].group))].map(
  (g) => [g, ENGINES.filter((e) => ENGINE_DEFS[e].group === g)] as const,
);

/** each engine's row, with whether it has a column editor read from its alter dialect */
const CAPS = Object.fromEntries(ENGINES.map((e) => [e, { ...ENGINE_DEFS[e].caps, alter: ENGINE_DEFS[e].alter !== null }])) as Record<Engine, EngineCaps>;

/** An engine's row; no engine yet (no connection) reads as PostgreSQL's SQL */
export const caps = (e: Engine | undefined): EngineCaps => CAPS[e ?? "postgres"];

/** one field of every engine's row, by engine */
const byEngine = <T,>(pick: (c: EngineCaps) => T) => Object.fromEntries(ENGINES.map((e) => [e, pick(CAPS[e])])) as Record<Engine, T>;
export const ENGINE_NAME = byEngine((c) => c.name);
export const ENGINE_FULL_NAME = byEngine((c) => c.fullName ?? c.name);
export const ENGINE_LABEL = byEngine((c) => c.label);
/** Why a connection's rows and columns don't change here; null: they do. The engine's reason, or a file it opens read only. */
export const editLock = (c: Conn | undefined): string | null =>
  caps(c?.engine).readOnly ?? (c?.readOnly ? "This connection opens the file read only. Turn off Read only in its settings to change rows or columns here." : null);
/** How Stop goes on this connection: its own way where it has one (stopOn), else its engine's */
export const stopOf = (c: Conn): EngineCaps["stop"] => caps(c.engine).stopOn?.(c) ?? caps(c.engine).stop;
/** A database is the schema, with no schemas inside it (MySQL, ClickHouse, Cassandra): the query line's database picks
 *  the tree's schema, and an unqualified name means the database's */
export const dbIsSchema = (e: Engine | undefined): boolean => ["dbSchema", "dbTree"].includes(caps(e).scope);
/** The tree's top level is the databases (keyspaces) themselves, not a database's schemas (ClickHouse, Cassandra,
 *  MongoDB): the sidebar's heading, its Refresh and its filter's words say them, in caps' `db` words */
export const treeOfDbs = (e: Engine | undefined): boolean => ["dbTree", "docTree"].includes(caps(e).scope);
/** A tree kind listed with the views: a view, and a materialized view where the engine has no other kind of view
 *  (Cassandra); elsewhere a materialized view sits with the tables */
export const isViewKind = (e: Engine | undefined, k: TreeTable["kind"]): boolean => k === "view" || (k === "matview" && caps(e).relational?.matviewsIn === "views");
/** The whole tree's Refresh, in the tree's words (the sidebar's button, ⇧⌘P) */
export const refreshTreeLabel = (e: Engine | undefined): string => (treeOfDbs(e) ? `Refresh ${caps(e).db.toLowerCase()}s` : caps(e).scope === "region" ? "Refresh tables" : "Refresh schema");
/** Its row limit counts the items read, not the rows returned (DynamoDB's Limit: caps' itemReads) */
export const limitCountsReads = (e: Engine | undefined): boolean => !!caps(e).itemReads;
/** each engine's default port */
export const PORTS = byEngine((c) => c.port);
/** every URL scheme an engine reads, and the ones other clients write for it, as the engine */
export const SCHEME_ENGINE: ReadonlyMap<string, Engine> = new Map(ENGINES.flatMap((e) => [...CAPS[e].schemes, ...CAPS[e].schemeAliases].map((s) => [s, e] as const)));

