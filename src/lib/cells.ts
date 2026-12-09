/** How a value reads, from its column type (the result set's own metadata). */
import type { ColMeta } from "../types";

/** oid, doc and arr: MongoDB objectId, object and array (lib/bson.ts draws them). bytes aren't edited in the grid;
 *  hex is bytes that come and go as hex text (Oracle's RAW), so they are */
export type Kind = "num" | "bool" | "ts" | "json" | "bytes" | "hex" | "text" | "oid" | "doc" | "arr";

/** DynamoDB's type tags; a column whose items differ joins them: "S, NULL" */
const DY_TAG = /^(?:S|N|B|BOOL|NULL|M|L|SS|NS|BS)(?:, (?:S|N|B|BOOL|NULL|M|L|SS|NS|BS))*$/;
const DY_KIND: Record<string, Kind> = { S: "text", N: "num", B: "bytes", BOOL: "bool", NULL: "text", M: "json", L: "json", SS: "json", NS: "json", BS: "json" };

/** a DynamoDB column type: its tags, as the driver writes them (case as sent) */
export const isDyType = (type: string) => DY_TAG.test(type);

export function kindOf(type: string): Kind {
  // DynamoDB, by its tags before any other name: a column of more than one type reads as its first that isn't NULL
  // (a NULL cell is null whatever its column)
  if (DY_TAG.test(type)) return DY_KIND[type.split(", ").find((t) => t !== "NULL") ?? "NULL"];
  const t = type.toLowerCase();
  // MongoDB's BSON names, before the SQL ones: objectId is not an object, int32 is a number
  if (/^objectid/.test(t)) return "oid";
  if (/^object/.test(t)) return "doc";
  if (/^array/.test(t)) return "arr";
  if (/^(int32|int64|decimal128)/.test(t)) return "num";
  if (/^bool/.test(t)) return "bool";
  // an interval (PostgreSQL's, Oracle's INTERVAL DAY TO SECOND) is text, not the int its name starts with; ClickHouse's
  // IntervalSecond (one word) is a count, so a number
  if (/^interval\b/.test(t)) return "text";
  if (/^(int|integer|smallint|bigint|tinyint|mediumint|serial|bigserial|smallserial|numeric|decimal|real|float|double|money|oid|year)/.test(t)) return "num";
  // Oracle, upper case as it spells them: NUMBER(14,2), BINARY_FLOAT, BINARY_DOUBLE (FLOAT is above); and
  // Elasticsearch's _cat column of numbers, number
  if (/^(number|binary_float|binary_double)\b/.test(t)) return "num";
  // Oracle: RAW(16) and LONG RAW are bytes as hex text both ways (hextoraw), so the grid edits them; BLOB is below
  if (/^(raw|long raw)\b/.test(t)) return "hex";
  // DuckDB: 128-bit and unsigned integers (its lists, structs and maps come as DuckDB writes them, not JSON: text)
  if (/^(u?hugeint|utinyint|usmallint|uinteger|ubigint|bignum)$/.test(t)) return "num";
  // Cassandra: varint and counter are numbers; its collections and tuples come as JSON
  if (/^(varint|counter)$/.test(t)) return "num";
  if (/^(map|set|list|frozen|tuple|vector)</.test(t)) return "json";
  if (/^(timestamp|datetime|date|time)/.test(t)) return "ts";
  if (/^json/.test(t)) return "json";
  if (/^(bytea|blob|binary|varbinary|longblob|mediumblob|tinyblob)/.test(t)) return "bytes";
  return "text";
}

/** PostgreSQL t/f, MySQL 1/0, SQLite 1/0 */
export function boolOf(v: string): boolean | null {
  const s = v.toLowerCase();
  if (s === "t" || s === "true" || s === "1" || s === "yes" || s === "on") return true;
  if (s === "f" || s === "false" || s === "0" || s === "no" || s === "off") return false;
  return null;
}

/** date, time and zone of a timestamp as the database printed it */
export function tsParts(v: string): { d: string; t: string; tz: string } | null {
  const m = /^(\d{4,}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(.*))?$/.exec(v);
  if (m) return { d: m[1], t: m[2] ?? "", tz: m[3] ?? "" };
  const t = /^(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(.*)$/.exec(v);
  return t ? { d: "", t: t[1], tz: t[2] } : null;
}

/** "12k", "3.2k", "640": a count short enough for a badge */
export function shortCount(n: number): string {
  const f = (x: number, u: string) => `${x >= 10 ? Math.round(x) : Math.round(x * 10) / 10}${u}`;
  if (n < 1000) return String(n);
  if (n < 1e6) return f(n / 1e3, "k");
  if (n < 1e9) return f(n / 1e6, "M");
  return f(n / 1e9, "B");
}

/** "~12k", "~3.2k", "~640" */
export function estimate(n: number | null | undefined): string {
  return n === null || n === undefined || n < 0 ? "" : `~${shortCount(n)}`;
}

/** 712 B, 12.4 MB: 1024-based, one decimal from MB up while below 100 */
export function bytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return "unknown";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

// ---------- copy and export ----------

export const FORMATS = ["Plain text", "JSON", "Markdown table", "CSV"] as const;
export type Format = (typeof FORMATS)[number];
export const FORMAT_EXT: Record<Format, string> = { "Plain text": "txt", JSON: "json", "Markdown table": "md", CSV: "csv" };

type Rows = (string | null)[][];

function jsonValue(v: string | null, kind: Kind): unknown {
  if (v === null) return null;
  if (kind === "bool") return boolOf(v) ?? v;
  if (kind === "num") {
    const n = Number(v);
    // only when the number survives the trip exactly
    return Number.isFinite(n) && String(n) === v ? n : v;
  }
  if (kind === "json") {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

const csvCell = (v: string | null) => (v === null ? "" : /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const mdCell = (v: string | null) => (v === null ? "null" : v.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>"));
const tabCell = (v: string | null) => (v === null ? "NULL" : v.replace(/\t/g, " ").replace(/\r?\n/g, "\\n"));

export function render(format: Format, cols: ColMeta[], rows: Rows): string {
  switch (format) {
    case "Plain text":
      return `${[cols.map((c) => c.name).join("\t"), ...rows.map((r) => r.map(tabCell).join("\t"))].join("\n")}\n`;
    case "CSV":
      return `${[cols.map((c) => csvCell(c.name)).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n")}\r\n`;
    case "Markdown table":
      return (
        [`| ${cols.map((c) => mdCell(c.name)).join(" | ")} |`, `| ${cols.map((c) => (kindOf(c.type) === "num" ? "---:" : "---")).join(" | ")} |`, ...rows.map((r) => `| ${r.map(mdCell).join(" | ")} |`)].join("\n") +
        "\n"
      );
    case "JSON": {
      const kinds = cols.map((c) => kindOf(c.type));
      return `${JSON.stringify(rows.map((r) => Object.fromEntries(cols.map((c, i) => [c.name, jsonValue(r[i], kinds[i])]))), null, 2)}\n`;
    }
  }
}
