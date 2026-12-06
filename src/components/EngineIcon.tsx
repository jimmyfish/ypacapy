import "./EngineIcon.css";
import type { CSSProperties } from "react";
import type { Engine } from "../types";

/**
 * Connection type icons, adopted from opengrip (src/ui/openidea/database/{postgres,mysql,sqlite}{,_dark}.svg):
 * a PostgreSQL elephant, a MySQL / MariaDB dolphin, an SQLite feather. 16x16, in their own brand colours.
 * The light and _dark files differ only in colour, so each fill is one light-dark() pair and follows the
 * color-scheme every theme and scheme sets (tokens.css, schemeTokens() in themes.ts).
 */
const ld = (light: string, dark: string) => `light-dark(${light}, ${dark})`;
const fill = (light: string, dark: string): CSSProperties => ({ fill: ld(light, dark) });
const stroke = (light: string, dark: string): CSSProperties => ({ stroke: ld(light, dark) });

function Postgres() {
  const line = stroke("#ffffff", "#e6eef5");
  return (
    <>
      <path
        d="M4.2 3C5.4 1.9 7.6 1.5 9.6 1.9C12.4 2.5 14 4.5 13.7 7.4C13.5 9.2 12.6 10.4 11.3 10.7L11.5 13.2C11.5 14 10.7 14.5 10 14L9.1 13.3V11C7.8 11.1 6.6 10.8 5.7 10.1C5.4 11.2 4.8 12.2 3.8 12.5C3 12.7 2.4 11.9 2.8 11.2C3.4 10.1 3.3 8.8 2.9 7.6C2.4 5.9 2.8 4.2 4.2 3Z"
        style={{ ...fill("#336791", "#4c82b5"), ...line }}
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <path d="M9.6 4.5C10.8 5.3 11.3 6.8 10.8 8.4" style={line} strokeWidth="0.8" strokeLinecap="round" />
      <circle cx="7.6" cy="5.4" r="0.8" style={fill("#ffffff", "#e6eef5")} />
    </>
  );
}

function Mysql() {
  return (
    <>
      <path d="M1.5 12C3.1 8.3 6.3 5.7 10.2 5.2C11 4.1 12.1 3.3 13.6 3.1C13.2 4 13.1 4.9 13.4 5.7C14.2 6.6 14.6 7.9 14.4 9.3C13.8 8.5 12.8 8 11.7 8C8.7 8 5.4 9.6 1.5 12Z" style={fill("#00758f", "#2a9bb5")} />
      <path d="M11.8 9.7C12.4 10.9 12.3 12.4 11.5 13.7C11.3 12.5 10.6 11.6 9.7 11.1" style={stroke("#f29111", "#f5a742")} strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}

/** MariaDB's seal, from openidea (src/ui/openidea/database/mariadb.svg, Apache-2.0). It has no _dark file: a lighter
 *  copper in dark, and the eye goes dark against it */
function Mariadb() {
  return (
    <>
      <path d="M14.5 2.5C13 2.6 12.4 3.6 11.4 4.4C9.6 5.8 7.4 5.4 5.6 6.6C3.6 7.9 3 10.4 1.5 12.6C3.4 11.6 4.4 12.4 6.4 11.3C8.1 10.3 8.8 8.4 10.4 7.4C11.9 6.4 13.9 5.9 14.5 2.5Z" style={fill("#c0765a", "#e0a084")} />
      <circle cx="12.4" cy="4.5" r="0.6" style={fill("#ffffff", "#2b1a13")} />
    </>
  );
}

function Sqlite() {
  return (
    <>
      <path d="M2 3.5C2 2.67 2.67 2 3.5 2H10.2L7.6 14H3.5C2.67 14 2 13.33 2 12.5V3.5Z" style={fill("#0f80cc", "#3d8fd1")} />
      <path d="M14.2 1.4C11.3 2.4 9.3 5.4 8.6 9.3L8 14H8.9L9.5 9.7C12.6 8.6 14.5 5.4 14.2 1.4Z" style={fill("#0b4f82", "#9ccbf0")} />
      <path d="M13.4 2.9C11.7 4.6 10.4 6.9 9.5 9.6" style={stroke("#bfe0f7", "#1e3a52")} strokeWidth="0.7" strokeLinecap="round" />
    </>
  );
}

/** Drawn for ypacapy, not MongoDB's logo file: a leaf with its midrib and a short stem, in MongoDB green */
function Mongo() {
  return (
    <>
      <path d="M8 1.2C8 1.2 3.9 4.7 3.9 9C3.9 11.5 5.6 13.3 7.5 13.8L7.7 15.2H8.3L8.5 13.8C10.4 13.3 12.1 11.5 12.1 9C12.1 4.7 8 1.2 8 1.2Z" style={fill("#00684a", "#00a35c")} />
      <path d="M8 3.4V13.6" style={stroke("#c1f2d6", "#0b3b2a")} strokeWidth="0.8" strokeLinecap="round" />
    </>
  );
}

/** Drawn for ypacapy, not Redis's logo: three stacked layers in Redis red */
function Redis() {
  return (
    <>
      <path d="M8 1.8L14.2 4.4L8 7L1.8 4.4Z" style={fill("#d82c20", "#ff5a4e")} />
      <path d="M1.8 7.4L8 10L14.2 7.4V8.8L8 11.4L1.8 8.8Z" style={fill("#a41e11", "#e8443a")} />
      <path d="M1.8 10.6L8 13.2L14.2 10.6V12L8 14.6L1.8 12Z" style={fill("#a41e11", "#e8443a")} />
    </>
  );
}

/** Drawn for ypacapy, not Elastic's logo: three rounded bars in Elastic's yellow, teal and pink */
function Elasticsearch() {
  return (
    <>
      <rect x="1.8" y="2.2" width="12.4" height="3.2" rx="1.6" style={fill("#f0b400", "#fec514")} />
      <rect x="1.8" y="6.4" width="8.6" height="3.2" rx="1.6" style={fill("#00a69b", "#24d0c4")} />
      <rect x="1.8" y="10.6" width="10.8" height="3.2" rx="1.6" style={fill("#d6337f", "#f76aab")} />
    </>
  );
}

/** Drawn for ypacapy, not OpenSearch's logo: an arc and a dot in OpenSearch blue */
function Opensearch() {
  return (
    <>
      <path d="M2.6 13.4A10.8 10.8 0 0 1 13.4 2.6" style={stroke("#005eb8", "#5aa2ec")} strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="11.6" cy="11.6" r="2.4" style={fill("#0089c7", "#3ec0f2")} />
    </>
  );
}

/** Drawn for ypacapy, not Microsoft's logo: a database cylinder with a slash, in SQL Server red */
function Mssql() {
  return (
    <>
      <path d="M2.6 3.8V12.2C2.6 13.4 5 14.4 8 14.4C11 14.4 13.4 13.4 13.4 12.2V3.8" style={fill("#b52e31", "#e5484d")} />
      <ellipse cx="8" cy="3.8" rx="5.4" ry="2.2" style={fill("#d9474b", "#ff6b6f")} />
      <path d="M5 12L11.2 6.4" style={stroke("#ffffff", "#2a1011")} strokeWidth="1.3" strokeLinecap="round" />
    </>
  );
}

/** Drawn for ypacapy, not Qdrant's logo: an arrow between two points, crimson and navy */
function Qdrant() {
  return (
    <>
      <path d="M3.2 12.8L11.6 4.4" style={stroke("#dc244c", "#ff5c7c")} strokeWidth="1.9" strokeLinecap="round" />
      <path d="M7.4 3.9H12.1V8.6" style={stroke("#dc244c", "#ff5c7c")} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="4" cy="5" r="1.7" style={fill("#24386c", "#8fa6e0")} />
      <circle cx="12.2" cy="12.4" r="1.7" style={fill("#24386c", "#8fa6e0")} />
    </>
  );
}

/** CockroachDB's insect mark, from openidea (src/ui/openidea/database/cockroach.svg, Apache-2.0); a lighter violet in dark */
function Cockroach() {
  return (
    <>
      <path d="M8 4.2C6.6 2.6 4.6 1.9 2.6 2.2C2.4 5.6 4.4 8.7 8 10.4C11.6 8.7 13.6 5.6 13.4 2.2C11.4 1.9 9.4 2.6 8 4.2Z" style={stroke("#6933ff", "#a68bff")} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8 4.2V14" style={stroke("#6933ff", "#a68bff")} strokeWidth="1.3" strokeLinecap="round" />
    </>
  );
}

/** ClickHouse's bars on their dark tile, from openidea (src/ui/openidea/database/clickhouse.svg, Apache-2.0) */
function Clickhouse() {
  return (
    <>
      <rect x="0.5" y="0.5" width="15" height="15" rx="2" style={fill("#161616", "#2b2b2b")} />
      {[2.6, 5, 7.4, 9.8].map((x) => (
        <rect key={x} x={x} y="2.6" width="1.2" height="10.8" rx="0.1" fill="#fcff74" />
      ))}
      <rect x="12.2" y="6.8" width="1.2" height="2.4" rx="0.1" fill="#fcff74" />
    </>
  );
}

/** Drawn for ypacapy (openidea has no Cassandra mark): an eye with rays, in Cassandra's blue; lighter in dark */
function Cassandra() {
  const blue = stroke("#1287b1", "#5bb8dc");
  return (
    <>
      <path d="M1.6 9.2C3.3 6.3 5.5 4.9 8 4.9C10.5 4.9 12.7 6.3 14.4 9.2C12.7 12.1 10.5 13.5 8 13.5C5.5 13.5 3.3 12.1 1.6 9.2Z" style={blue} strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="8" cy="9.2" r="2.4" style={fill("#1287b1", "#5bb8dc")} />
      <circle cx="8.8" cy="8.4" r="0.7" style={fill("#ffffff", "#10222b")} />
      <path d="M8 1.2V3M4.2 2L5 3.6M11.8 2L11 3.6" style={blue} strokeWidth="1.3" strokeLinecap="round" />
    </>
  );
}

/** Drawn for ypacapy (openidea has no DuckDB mark): a duck's head and bill on a round tile, in DuckDB's yellow; the
 *  tile and the duck swap in dark */
function Duckdb() {
  const duck = fill("#fff100", "#1c1c1c");
  return (
    <>
      <circle cx="8" cy="8" r="7.4" style={fill("#1c1c1c", "#fff100")} />
      <circle cx="6.3" cy="8" r="3.3" style={duck} />
      <rect x="9.3" y="6.8" width="4.5" height="2.4" rx="1.2" style={duck} />
    </>
  );
}

const GLYPHS: Record<Engine, () => JSX.Element> = { postgres: Postgres, mysql: Mysql, mariadb: Mariadb, sqlite: Sqlite, mongo: Mongo, redis: Redis, elasticsearch: Elasticsearch, opensearch: Opensearch, mssql: Mssql, qdrant: Qdrant, cockroach: Cockroach, clickhouse: Clickhouse, cassandra: Cassandra, duckdb: Duckdb };

export function EngineIcon({ engine, size = 16, className }: { engine: Engine; size?: number; className?: string }) {
  const Glyph = GLYPHS[engine];
  return (
    <svg className={`engine-ico${className ? " " + className : ""}`} width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <Glyph />
    </svg>
  );
}
