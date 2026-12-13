// CockroachDB: PostgreSQL's wire and SQL, its own types; schema changes run as jobs
import { PG_SQL } from "../dialect";
import { ENGINE_FACTS, facts, optStr, relational, ROLLS_BACK, SQL, sqlNet } from "./kit";
import type { EngineDef } from "./types";

const PORT = ENGINE_FACTS.cockroach.port;

export const cockroach: EngineDef = {
  group: "SQL",
  caps: {
    ...SQL, ...facts("cockroach"), ddl: "schemas", explain: "analyze", stop: { via: "CANCEL QUERIES", write: ROLLS_BACK },
    sql: PG_SQL,
    scope: "schemaPick",
    label: "CR",
    words: "cockroachdb cockroach crdb",
    aliases: ["crdb", "cockroach", "cockroachdb"],
    drivers: /cockroach/,
    schemes: ["cockroachdb"],
    schemeAliases: ["crdb"],
    dialect: "postgresql",
    columnTypes: ["int2", "int4", "int8", "numeric(12,2)", "float4", "float8", "text", "varchar(255)", "char(3)", "bool", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "jsonb", "bytea", "inet"],
    relational: relational({ matview: "materialized view" }),
  },
  conn: {
    ...sqlNet("pg"),
    // its URLs are postgresql:// ones too: cockroachdb://, its port or a CockroachDB Cloud host tells it apart
    read: { sniff: (host, port) => port === String(PORT) || /\.cockroachlabs\.cloud$/i.test(host) },
    appName: true,
    // the client certificate's key (the certificate is tlsCert)
    draft: (seed) => ({ tlsKey: seed.tlsKey ?? "" }),
    own: (d) => ({ tlsCert: optStr(d.tlsCert), tlsKey: optStr(d.tlsKey) }),
    tlsPanel: { kind: "sslMode", clientKey: true },
  },
  // PostgreSQL's statements, but each runs as a schema change job, so they land one by one
  alter: "crdb",
  color: "var(--tag-amethyst)",
  /** the insect */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M8 2.8C7.2 1.8 5.9 1.4 4.6 1.6C4.5 3.9 5.8 5.9 8 7C10.2 5.9 11.5 3.9 11.4 1.6C10.1 1.4 8.8 1.8 8 2.8Z\" style=\"stroke:light-dark(#6933ff, #a68bff)\" stroke-width=\"1.1\" stroke-linejoin=\"round\"/><path d=\"M8 2.8V8.2\" style=\"stroke:light-dark(#6933ff, #a68bff)\" stroke-width=\"1.1\" stroke-linecap=\"round\"/></g>",
};
