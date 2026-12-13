// PostgreSQL: its own wire, which CockroachDB and Supabase speak too
import { isSupabaseHost } from "./supabase";
import { PG_SQL } from "../dialect";
import { facts, PG_TYPES, relational, ROLLS_BACK, SQL, sqlNet } from "./kit";
import type { EngineDef } from "./types";

export const postgres: EngineDef = {
  group: "SQL",
  caps: { ...SQL, ...facts("postgres"), ddl: "schemas", sizes: "tables", explain: "analyze", stop: { via: "pg_cancel_backend", write: ROLLS_BACK }, sql: PG_SQL, scope: "schemaPick", label: "PG", words: "postgresql postgres pg", aliases: ["pg", "postgres", "postgresql"], drivers: /postgres|pgsql|psycopg|asyncpg|^pg$/, schemes: ["postgresql", "postgres"], schemeAliases: ["postgis", "pgsql"], dialect: "postgresql", says: "Postgres", columnTypes: PG_TYPES, relational: relational({ matview: "materialized view" }) },
  // PostgreSQL on a Supabase host works as is (same driver), but Supabase's name, pooler line and schema group are a
  // pick away
  conn: {
    ...sqlNet("pg"),
    appName: true,
    test: {
      ok: (c, r) =>
        isSupabaseHost(c.host) ? { kind: "ok", text: `Connected in ${r.ms} ms. It's a Supabase project, and that's fine: same driver.`, swap: "supabase", swapped: `Connected to ${r.server} in ${r.ms} ms` } : null,
    },
  },
  alter: "pg",
  color: "var(--m-put)",
  /** an elephant */
  glyph: "<path d=\"M1.6 9C1.6 6.4 3.4 5 6 5H9.4V12.6H8.2V14.4H6.6V12.6H4.6V14.4H3V12.4C2.1 11.7 1.6 10.5 1.6 9Z\" style=\"fill:light-dark(#336791, #4c82b5)\"/><circle cx=\"10.6\" cy=\"6.6\" r=\"3.2\" style=\"fill:light-dark(#336791, #4c82b5)\"/><path d=\"M13.2 7.8C13.9 9 13.9 10.8 13.4 11.8C13.2 12.3 12.7 12.4 12.4 12\" style=\"stroke:light-dark(#336791, #4c82b5)\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><ellipse cx=\"9.2\" cy=\"6.9\" rx=\"1.6\" ry=\"2.2\" style=\"fill:light-dark(#24507a, #3a6e9e)\"/><circle cx=\"11.7\" cy=\"5.7\" r=\"0.55\" style=\"fill:light-dark(#ffffff, #e6eef5)\"/>",
};
