// SQLite: a file on this Mac, opened in-process
import { facts, FILE, relational, SQL } from "./kit";
import type { EngineDef } from "./types";

export const sqlite: EngineDef = {
  group: "SQL",
  caps: { ...SQL, ...facts("sqlite"), ddl: "schema", sizes: "file", explain: "plan", relational: relational({ defaultSchema: "main", schemaFixed: true, functions: null }), qualify: (s, t, q) => (s === "main" ? q(t) : `${q(s)}.${q(t)}`), stop: { line: "Stopping at the next row", any: "SQLite stops at the next row it reads." }, label: "SQLITE", words: "sqlite file", aliases: ["sqlite"], drivers: /sqlite/, schemes: ["sqlite"], dialect: "sqlite", columnTypes: ["INTEGER", "REAL", "NUMERIC", "TEXT", "BLOB"] },
  conn: {
    ...FILE,
    url: { word: "URL", build: (p) => `sqlite:${p.file}`, fields: (p) => ({ file: p.file ?? "" }) },
    read: { parse: (t) => (/^sqlite:/i.test(t) ? { engine: "sqlite", file: t.replace(/^sqlite:(\/\/)?/i, "") } : null) },
    file: { placeholder: "~/data/analytics.sqlite", title: "Choose an SQLite database" },
  },
  alter: "sqlite",
  color: "var(--m-get)",
  // SQLite empties a table with DELETE; it has no TRUNCATE. A file has no users to grant to
  /** a feather */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M6 8C6.3 4.7 8.6 2 12.4 0.9C12.6 4.5 10.2 7 6.8 8Z\" style=\"fill:light-dark(#0f80cc, #3d8fd1)\"/><path d=\"M6.3 7.9C7.6 5.6 9.4 3.4 11.6 1.9\" style=\"stroke:light-dark(#bfe0f7, #1e3a52)\" stroke-width=\"0.6\" stroke-linecap=\"round\"/></g>",
};
