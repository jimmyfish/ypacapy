// DuckDB: a .duckdb file on this Mac, opened in-process: PostgreSQL's query tab, DuckDB's own SQL and types
import { facts, FILE, relational, ROLLS_BACK, SQL } from "./kit";
import type { EngineDef } from "./types";

export const duckdb: EngineDef = {
  group: "Columnar",
  caps: {
    ...SQL, ...facts("duckdb"), ddl: "schemas", sizes: "file", explain: "analyze", stop: { via: "an interrupt", write: ROLLS_BACK },
    label: "DUCK",
    words: "duckdb duck parquet olap columnar analytics file",
    aliases: ["duckdb"],
    drivers: /duckdb/,
    schemes: ["duckdb"],
    dialect: "duckdb",
    scope: "schemaPick",
    relational: relational({ defaultSchema: "main", functions: "Macros" }),
    columnTypes: ["integer", "bigint", "hugeint", "decimal(18,2)", "double", "varchar", "boolean", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "json", "blob", "varchar[]"],
    queries: ["Row limit", "Added to a select that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes. A timeout interrupts it the way Cancel does", "A file has nothing to keep open, so there's no heartbeat"],
    write: /^(copy|export|import|install|force\s+install|load|attach|detach|checkpoint)\b/i,
    cancelled: "Capy interrupted the query and DuckDB stopped it right away. Anything it had changed is rolled back.",
    timedOut: "Capy interrupted the query at the statement timeout. Anything it had changed is rolled back.",
  },
  // duckdb:path, ?access_mode=read_only when it opens read only, as DuckDB's own clients write it
  conn: {
    ...FILE,
    url: { word: "URL", build: (p) => `duckdb:${p.file}${p.readOnly ? "?access_mode=read_only" : ""}`, fields: (p) => ({ file: p.file ?? "", readOnly: !!p.readOnly }) },
    read: {
      parse: (t) => {
        if (!/^duckdb:/i.test(t)) return null;
        const [file, qs] = t.replace(/^duckdb:(\/\/)?/i, "").split("?");
        return { engine: "duckdb", file, readOnly: (new URLSearchParams(qs ?? "").get("access_mode") ?? "").toLowerCase() === "read_only" };
      },
    },
    // the file read only, and extensions downloaded on their own
    draft: (seed) => ({ readOnly: !!seed.readOnly, extensions: !!seed.extensions }),
    own: (d) => ({ readOnly: d.readOnly || undefined, extensions: d.extensions || undefined }),
    file: { placeholder: "~/data/funnels.duckdb", title: "Choose a DuckDB database" },
    test: { ...FILE.test, ok: (c, r) => ({ kind: "ok", text: `Opened${c.readOnly ? " read only" : ""} in ${r.ms} ms: ${r.server}${r.note ? `, ${r.note}` : ""}` }) },
    blocks: { file: "duckReadOnly", advanced: "duckExtensions" },
  },
  alter: "duckdb",
  color: "light-dark(var(--tag-asphalt), var(--tag-sunflower))",
  // COPY … TO writes a file; INSTALL and LOAD bring in an extension. A file has no users to grant to
  /** a duckling */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><ellipse cx=\"7.4\" cy=\"6.4\" rx=\"3\" ry=\"1.8\" style=\"fill:#fff100;stroke:#1c1c1c\" stroke-width=\"0.6\"/><circle cx=\"9.6\" cy=\"3.7\" r=\"1.8\" style=\"fill:#fff100;stroke:#1c1c1c\" stroke-width=\"0.6\"/><path d=\"M11.3 3.3L13 3.8L11.3 4.4Z\" style=\"fill:light-dark(#f29111, #f5a742);stroke:#1c1c1c\" stroke-width=\"0.4\" stroke-linejoin=\"round\"/><circle cx=\"9.9\" cy=\"3.4\" r=\"0.4\" style=\"fill:#1c1c1c\"/></g>",
};
