import type { SchemaObjects } from "../bindings/SchemaObjects";

/**
 * A schema read again, against the one cached: nothing changed gives the cached object back, so the store doesn't
 * change and nothing draws again; anything changed (a table added or gone, an estimate, a kind, the order) gives the
 * fresh read. Either way the tree stays on screen: no schema goes back to loading.
 */

/** equal lists, an absent group equal only to an absent one */
const sameList = (a: string[] | undefined, b: string[] | undefined): boolean => a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

const GROUPS = ["functions", "procedures", "packages", "sequences"] as const;

export function sameOrFresh(old: SchemaObjects, fresh: SchemaObjects): SchemaObjects {
  const sameTables =
    old.tables.length === fresh.tables.length &&
    old.tables.every((t, i) => {
      const f = fresh.tables[i];
      return t.name === f.name && t.kind === f.kind && t.estimate === f.estimate;
    });
  return sameTables && GROUPS.every((g) => sameList(old[g], fresh[g])) ? old : fresh;
}

/** the tables the cached read had that the new one doesn't */
export function droppedTables(old: SchemaObjects, fresh: SchemaObjects): string[] {
  const now = new Set(fresh.tables.map((t) => t.name));
  return old.tables.filter((t) => !now.has(t.name)).map((t) => t.name);
}
