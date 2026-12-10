import type { SchemaObjects } from "../bindings/SchemaObjects";

/**
 * A schema read again, merged into the one cached: what the new read says goes (its order, its tables and groups), but
 * anything that didn't change keeps the cached object, so a row that's the same doesn't draw again. A new table is
 * added, a gone one drops, an estimate that moved is the new row. Nothing changed at all: the cached one itself.
 */

/** the old list when it says the same as the new one; an absent group stays absent */
const sameList = (old: string[] | undefined, fresh: string[] | undefined): string[] | undefined =>
  old && fresh && old.length === fresh.length && old.every((x, i) => x === fresh[i]) ? old : fresh;

const GROUPS = ["procedures", "packages", "sequences"] as const;

export function mergeSchemaObjects(old: SchemaObjects, fresh: SchemaObjects): SchemaObjects {
  const was = new Map(old.tables.map((t) => [t.name, t]));
  const kept = fresh.tables.map((t) => {
    const o = was.get(t.name);
    return o && o.kind === t.kind && o.estimate === t.estimate ? o : t;
  });
  const tables = kept.length === old.tables.length && kept.every((t, i) => t === old.tables[i]) ? old.tables : kept;
  const out: SchemaObjects = { tables, functions: sameList(old.functions, fresh.functions) ?? fresh.functions };
  for (const g of GROUPS) {
    const v = sameList(old[g], fresh[g]);
    if (v) out[g] = v;
  }
  const same = out.tables === old.tables && out.functions === old.functions && GROUPS.every((g) => out[g] === old[g]);
  return same ? old : out;
}

/** the tables the cached read had that the new one doesn't */
export function droppedTables(old: SchemaObjects, fresh: SchemaObjects): string[] {
  const now = new Set(fresh.tables.map((t) => t.name));
  return old.tables.filter((t) => !now.has(t.name)).map((t) => t.name);
}
