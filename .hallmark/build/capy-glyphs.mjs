// Engine icons in capy style (approved 2026-12-07, ported to src/components/EngineIcon.tsx): each engine as one small flat drawing, an animal or object in the
// engine's brand colours (an elephant, a dolphin, a duckling, a leaf). They first rode on a capybara's head; the owner
// had the capybara taken off, so each drawing now fills the tile on its own. All ypacapy's own drawings, not the
// vendors' logo files. 16x16, every colour a light-dark() pair.
const ld = (l, d) => `light-dark(${l}, ${d})`;

// each drawing is made in a 3 to 13.6 by 0.8 to 8.4 box and scaled 1.45 to fill the 16x16 tile
const on = (friend) => `<g transform="translate(8 8) scale(1.45) translate(-8.3 -4.6)">${friend}</g>`;

export const CAPY_GLYPH = {
  // PostgreSQL: a whole elephant facing right, body on four legs, big ear, curled trunk, Postgres blue. Drawn on the
  // full 16x16, not through on()
  postgres: `<path d="M1.6 9C1.6 6.4 3.4 5 6 5H9.4V12.6H8.2V14.4H6.6V12.6H4.6V14.4H3V12.4C2.1 11.7 1.6 10.5 1.6 9Z" style="fill:${ld("#336791", "#4c82b5")}"/><circle cx="10.6" cy="6.6" r="3.2" style="fill:${ld("#336791", "#4c82b5")}"/><path d="M13.2 7.8C13.9 9 13.9 10.8 13.4 11.8C13.2 12.3 12.7 12.4 12.4 12" style="stroke:${ld("#336791", "#4c82b5")}" stroke-width="1.5" stroke-linecap="round"/><ellipse cx="9.2" cy="6.9" rx="1.6" ry="2.2" style="fill:${ld("#24507a", "#3a6e9e")}"/><circle cx="11.7" cy="5.7" r="0.55" style="fill:${ld("#ffffff", "#e6eef5")}"/>`,
  // MySQL: a whole dolphin leaping, snout, dorsal fin, tail flukes and eye, with an orange splash under it. Full 16x16
  mysql: `<path d="M3.4 11.8C4.6 7.6 7.6 4.8 11.2 4.4C12.3 4.3 13.2 4.6 13.9 5.2L15.2 5.6L14 6.3C13.6 7.5 12.6 8.1 11.4 7.9C8.6 7.6 6.4 9.2 4.8 12.4Z" style="fill:${ld("#00758f", "#2a9bb5")}"/><path d="M7.8 5.8L8.4 3.2L10 5.1Z" style="fill:${ld("#00758f", "#2a9bb5")}"/><path d="M4.1 12.1L1.6 11.9L2.6 13.4Z" style="fill:${ld("#00758f", "#2a9bb5")}"/><path d="M4.1 12.1L3.9 14.6L5.2 13.3Z" style="fill:${ld("#00758f", "#2a9bb5")}"/><circle cx="12.5" cy="5.7" r="0.45" style="fill:${ld("#ffffff", "#0d2a33")}"/><path d="M9.4 10.4C10.4 11 10.8 12.2 10.4 13.4M12 9.8C13 10.6 13.3 11.8 12.9 12.9" style="stroke:${ld("#f29111", "#f5a742")}" stroke-width="1.1" stroke-linecap="round"/>`,
  // MariaDB: a sea lion lying on its belly with its head raised on a long neck, a front flipper and tail flippers,
  // MariaDB copper. Full 16x16
  mariadb: `<path d="M1.2 13C2.6 13.8 5.6 14 8.4 13.6C10.6 13.3 12 12.2 12.4 10.4L12.8 7.4C13 6.5 13.7 6 14.6 6C15.3 6 15.6 5.4 15.2 4.9C14.6 4.2 13.5 3.7 12.3 3.8C10.9 3.9 10 5.1 9.9 6.6L9.6 9.2C9.3 10.6 8 11.4 6.2 11.6C4.4 11.8 2.6 12 1.2 13Z" style="fill:${ld("#c0765a", "#e0a084")}"/><path d="M9.6 11.6C10.6 12.4 11.4 13.4 11.7 14.5C10.3 14.6 9 14 8.3 13.1Z" style="fill:${ld("#9a5a42", "#c4866a")}"/><path d="M2.2 12.5L0.5 11.4L0.8 13.2ZM2.2 12.9L0.8 14.4L2.8 14.2Z" style="fill:${ld("#9a5a42", "#c4866a")}"/><circle cx="12.9" cy="4.9" r="0.5" style="fill:${ld("#ffffff", "#2b1a13")}"/>`,
  // SQLite: a feather, SQLite blue
  sqlite: on(`<path d="M6 8C6.3 4.7 8.6 2 12.4 0.9C12.6 4.5 10.2 7 6.8 8Z" style="fill:${ld("#0f80cc", "#3d8fd1")}"/><path d="M6.3 7.9C7.6 5.6 9.4 3.4 11.6 1.9" style="stroke:${ld("#bfe0f7", "#1e3a52")}" stroke-width="0.6" stroke-linecap="round"/>`),
  // MongoDB: a leaf, Mongo green
  mongo: on(`<path d="M8 0.8C8 0.8 5 3.2 5 5.9C5 7.4 6.3 8.2 8 8.2C9.7 8.2 11 7.4 11 5.9C11 3.2 8 0.8 8 0.8Z" style="fill:${ld("#00684a", "#00a35c")}"/><path d="M8 2.6V8.2" style="stroke:${ld("#c1f2d6", "#0b3b2a")}" stroke-width="0.6" stroke-linecap="round"/>`),
  // Redis: three stacked layers, Redis red
  redis: on(`<path d="M8 1.2L12.2 2.9L8 4.6L3.8 2.9Z" style="fill:${ld("#d82c20", "#ff5a4e")}"/><path d="M3.8 4.1L8 5.8L12.2 4.1V5.2L8 6.9L3.8 5.2Z" style="fill:${ld("#a41e11", "#e8443a")}"/><path d="M3.8 6.1L8 7.8L12.2 6.1V7.2L8 8.9L3.8 7.2Z" style="fill:${ld("#a41e11", "#e8443a")}"/>`),
  // Elasticsearch: three index bars stacked like books, in Elastic's yellow, teal and pink
  elasticsearch: on(`<rect x="4" y="1.2" width="7.8" height="2" rx="1" style="fill:${ld("#f0b400", "#fec514")}"/><rect x="4" y="3.6" width="5.6" height="2" rx="1" style="fill:${ld("#00a69b", "#24d0c4")}"/><rect x="4" y="6" width="6.8" height="2" rx="1" style="fill:${ld("#d6337f", "#f76aab")}"/>`),
  // OpenSearch: a ball under OpenSearch's arc
  opensearch: on(`<path d="M3.4 6.6A6.2 6.2 0 0 1 9.6 0.9" style="stroke:${ld("#005eb8", "#5aa2ec")}" stroke-width="1.6" stroke-linecap="round"/><circle cx="9.6" cy="5.4" r="2.2" style="fill:${ld("#0089c7", "#3ec0f2")}"/>`),
  // SQL Server: a database cylinder with a slash, SQL Server red
  mssql: on(`<path d="M5 2.8V7C5 7.7 6.3 8.3 8 8.3C9.7 8.3 11 7.7 11 7V2.8" style="fill:${ld("#b52e31", "#e5484d")}"/><ellipse cx="8" cy="2.8" rx="3" ry="1.2" style="fill:${ld("#d9474b", "#ff6b6f")}"/><path d="M6.5 6.8L9.5 4.3" style="stroke:${ld("#ffffff", "#2a1011")}" stroke-width="1" stroke-linecap="round"/>`),
  // CockroachDB: the insect, wings and body, Cockroach violet
  cockroach: on(`<path d="M8 2.8C7.2 1.8 5.9 1.4 4.6 1.6C4.5 3.9 5.8 5.9 8 7C10.2 5.9 11.5 3.9 11.4 1.6C10.1 1.4 8.8 1.8 8 2.8Z" style="stroke:${ld("#6933ff", "#a68bff")}" stroke-width="1.1" stroke-linejoin="round"/><path d="M8 2.8V8.2" style="stroke:${ld("#6933ff", "#a68bff")}" stroke-width="1.1" stroke-linecap="round"/>`),
  // ClickHouse: its dark tile of yellow bars, on its own
  clickhouse: on(`<rect x="4.4" y="0.8" width="7.2" height="7.2" rx="1.3" style="fill:${ld("#161616", "#2b2b2b")}"/><g style="fill:#fcff74"><rect x="5.6" y="2" width="0.9" height="4.8" rx="0.1"/><rect x="7.1" y="2" width="0.9" height="4.8" rx="0.1"/><rect x="8.6" y="2" width="0.9" height="4.8" rx="0.1"/><rect x="10.1" y="3.6" width="0.9" height="1.6" rx="0.1"/></g>`),
  // DuckDB: a duckling, DuckDB yellow outlined in DuckDB black
  duckdb: on(`<ellipse cx="7.4" cy="6.4" rx="3" ry="1.8" style="fill:#fff100;stroke:#1c1c1c" stroke-width="0.6"/><circle cx="9.6" cy="3.7" r="1.8" style="fill:#fff100;stroke:#1c1c1c" stroke-width="0.6"/><path d="M11.3 3.3L13 3.8L11.3 4.4Z" style="fill:${ld("#f29111", "#f5a742")};stroke:#1c1c1c" stroke-width="0.4" stroke-linejoin="round"/><circle cx="9.9" cy="3.4" r="0.4" style="fill:#1c1c1c"/>`),
  // Cassandra: Cassandra's eye with its three rays, Cassandra blue
  cassandra: on(`<path d="M3.6 6.4C4.8 4.6 6.3 3.8 8 3.8C9.7 3.8 11.2 4.6 12.4 6.4C11.2 8.2 9.7 9 8 9C6.3 9 4.8 8.2 3.6 6.4Z" style="fill:${ld("#ffffff", "#10222b")};stroke:${ld("#1287b1", "#5bb8dc")}" stroke-width="1" stroke-linejoin="round"/><circle cx="8" cy="6.4" r="1.5" style="fill:${ld("#1287b1", "#5bb8dc")}"/><path d="M8 0.8V2.4M5 1.4L5.7 2.8M11 1.4L10.3 2.8" style="stroke:${ld("#1287b1", "#5bb8dc")}" stroke-width="1.1" stroke-linecap="round"/>`),
  // DynamoDB (proposed): a lightning bolt, for the dynamo, in DynamoDB's blue-violet with a lighter facet; ypacapy's own
  // drawing, not the AWS icon
  dynamodb: on(`<path d="M10.4 0.6L4.4 5.3H7.5L5.9 8.6L12.2 3.6H9Z" style="fill:${ld("#4053d6", "#8c9cff")}"/><path d="M10.4 0.6L7.5 5.3H4.4Z" style="fill:${ld("#7b8cff", "#c3cbff")}"/>`),
  // Supabase (proposed): an electric eel, a wavy body, a round head and a spark over it, Supabase green (darker in
  // light, so it holds on a pale tile). Full 16x16
  // Oracle (proposed): a crystal ball on its stand, an oracle's own tool, in Oracle red with a glint. Full 16x16;
  // ypacapy's own drawing, not Oracle's ring logo
  oracle: `<path d="M4.4 12.6H11.6L12.8 15H3.2Z" style="fill:${ld("#8f2f22", "#c4503f")}"/><circle cx="8" cy="7.2" r="5.6" style="fill:${ld("#c74634", "#f06a55")}"/><path d="M4.9 6.6A3.4 3.4 0 0 1 7.4 3.9" style="stroke:${ld("#ffffff", "#2b0f0a")}" stroke-width="1.2" stroke-linecap="round"/><circle cx="10.6" cy="9.4" r="0.7" style="fill:${ld("#f6c9c1", "#2b0f0a")}"/>`,
  supabase: `<path d="M1.6 12.6C3.4 14.4 5.2 9.6 7.6 10C9.8 10.4 10.4 7.8 11.6 6.8" style="stroke:${ld("#1f9d62", "#3ecf8e")}" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="12.9" cy="5.7" rx="2.6" ry="2.1" transform="rotate(-28 12.9 5.7)" style="fill:${ld("#1f9d62", "#3ecf8e")}"/><circle cx="13.7" cy="5" r="0.6" style="fill:${ld("#ffffff", "#0f2a1e")}"/><path d="M8.8 1.4L7.4 3.6H9.2L7.8 5.8" style="stroke:${ld("#1f9d62", "#3ecf8e")}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>`,
  // Qdrant: a vector between two points, crimson and navy
  qdrant: on(`<path d="M5.8 7.6L11.2 2.2" style="stroke:${ld("#dc244c", "#ff5c7c")}" stroke-width="1.5" stroke-linecap="round"/><path d="M8 1.9H11.5V5.4" style="stroke:${ld("#dc244c", "#ff5c7c")}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4.5" cy="3.4" r="1.3" style="fill:${ld("#24386c", "#8fa6e0")}"/><circle cx="12.6" cy="7" r="1.3" style="fill:${ld("#24386c", "#8fa6e0")}"/>`),
};
