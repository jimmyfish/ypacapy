/**
 * The Redis console's text: colouring for the editor and which command ⌘↵ runs. Splitting and running are Rust's
 * (redis_cli.rs); nothing here decides what a command does. One command per line; # starts a comment line.
 * Also each key type's words and reads (REDIS_TYPES), for the tree's badge and the key tab.
 */

import type { Edits } from "./edit";
import { keyLabel } from "./platform";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** options that shape a reply, coloured apart from keys and values */
const OPTS = /^(WITHSCORES|WITHVALUES|REV|MATCH|COUNT|TYPE|LIMIT|BYSCORE|BYLEX|EX|PX|EXAT|PXAT|NX|XX|GT|LT|KEEPTTL|GET|STORE|NOVALUES|MAXLEN|MINID|STREAMS|BLOCK|SAMPLES)$/i;

function line(src: string): string {
  if (/^\s*#/.test(src)) return `<span class="q-c">${esc(src)}</span>`;
  let n = 0;
  return (src.match(/"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|\S+|\s+/g) ?? [])
    .map((t) => {
      if (/^\s+$/.test(t)) return t;
      const i = n++;
      const cls = i === 0 ? "q-k" : /^["']/.test(t) ? "q-s" : OPTS.test(t) ? "q-f" : /^[-+]?(\d+(\.\d+)?|inf)$/i.test(t) ? "q-n" : i === 1 ? "q-tb" : "";
      return cls ? `<span class="${cls}">${esc(t)}</span>` : esc(t);
    })
    .join("");
}

/** One `.l` block per line, as highlightSql gives them: the command, its key, options, numbers, quoted strings */
export function highlightRedis(src: string, cur?: number): string {
  return src
    .split("\n")
    .map((l, i) => `<span class="l${i === cur ? " cur" : ""}">${line(l)}</span>`)
    .join("");
}

/** The command ⌘↵ runs: the line the cursor is on, or the nearest command line above it */
export function redisCommandAt(src: string, cursor: number): string {
  const lines = src.split("\n");
  let at = 0;
  let row = 0;
  for (; row < lines.length - 1 && at + lines[row].length < cursor; row++) at += lines[row].length + 1;
  const isCmd = (i: number) => !!lines[i]?.trim() && !/^\s*#/.test(lines[i]);
  while (row > 0 && !isCmd(row)) row--;
  return isCmd(row) ? lines[row].trim() : "";
}

/** Every command's line, in order, for the editor's play buttons: each line that isn't blank or a # comment is one */
export function redisSpans(src: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  src.split("\n").forEach((l, i) => {
    if (l.trim() && !/^\s*#/.test(l)) out.push({ from: i, to: i });
  });
  return out;
}

/** Redis: an argument as redis-cli reads it, in double quotes when it has spaces or quotes */
export const redisArg = (k: string) => (/^[^\s"'\\]+$/.test(k) && k ? k : `"${k.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`);

/** a value redis-cli showed with \xHH escapes: its bytes are not UTF-8 text, so editing the text would change them */
export const looksBinary = (v: string | null) => v !== null && /\\x[0-9a-f]{2}/i.test(v);

/**
 * A hash's grid edits as redis-cli lines: one HSET for the changed values, one HDEL for the deleted fields (rows are
 * [field, value]), and what they do in words ("changes 2 fields and deletes 1 field"). A string when it can't be
 * written here: a deleted field may hold raw bytes, which the text would change.
 */
export function hashWrites(key: string, rows: (string | null)[][], e: Edits): { lines: string[]; what: string } | string {
  const k = redisArg(key);
  const sets = Object.entries(e.cells).filter(([r, c]) => !e.deleted[Number(r)] && 1 in c);
  const dels = Object.keys(e.deleted).map(Number);
  if (dels.some((r) => looksBinary(rows[r][0]))) return "A deleted field may hold raw bytes (shown as \\xHH). Delete it in a query tab.";
  const lines = [
    ...(sets.length ? [`HSET ${k} ${sets.map(([r, c]) => `${redisArg(rows[Number(r)][0] ?? "")} ${redisArg(c[1] ?? "")}`).join(" ")}`] : []),
    ...(dels.length ? [`HDEL ${k} ${dels.map((r) => redisArg(rows[r][0] ?? "")).join(" ")}`] : []),
  ];
  const what = [sets.length ? `changes ${sets.length} field${sets.length === 1 ? "" : "s"}` : "", dels.length ? `deletes ${dels.length} field${dels.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
  return { lines, what };
}

/**
 * What ypacapy knows of each Redis type, in one place: its badge, what its value is made of, how it reads whole and a
 * page at a time, and how the key tab speaks of its pages. A module's type (or none) isn't here: redisType says so.
 */
export interface RedisTypeSpec {
  /** the badge's word, and its colour from the connection palette, --proj-n (River, Amethyst, Emerald, Carrot, Sunflower, Turquoise) */
  badge: string;
  color: number;
  /** what the value is made of (the key tab's subtab), and what its length counts */
  part: string;
  unit: string;
  /** the command that reads the key whole (New command on this key) */
  read: (k: string) => string;
  /** hash and set: the SCAN command a pattern goes to, and what one match is called; null: no pattern */
  scan: { cmd: "HSCAN" | "SSCAN"; item: string } | null;
  /** the line over the page; null: none, or the type draws its own (a sorted set's order) */
  lead: string | null;
  /** where a page starts, as redis_key takes it: an index, the last id read, or a SCAN cursor */
  start: "offset" | "after" | "cursor";
  /** where a page sits: an index counted from 0 (lists) or a rank from 1 (sorted sets); null: no position, Page n */
  from: 0 | 1 | null;
  /** the pager's buttons */
  prev: string;
  next: string;
}

const PAGES = { start: "cursor", from: null, prev: "Previous page", next: "Next page" } as const;

export const REDIS_TYPES: Record<"string" | "hash" | "list" | "set" | "zset" | "stream", RedisTypeSpec> = {
  string: { ...PAGES, badge: "STR", color: 1, part: "Value", unit: "bytes", read: (k) => `GET ${k}`, scan: null, lead: null },
  hash: {
    ...PAGES,
    badge: "HASH",
    color: 4,
    part: "Fields",
    unit: "fields",
    read: (k) => `HGETALL ${k}`,
    scan: { cmd: "HSCAN", item: "field" },
    lead: `Fields in HSCAN order. Double-click a value to change it, ${keyLabel("⌘⌫")} deletes a field.`,
  },
  list: { ...PAGES, badge: "LIST", color: 2, part: "Items", unit: "items", read: (k) => `LRANGE ${k} 0 -1`, scan: null, lead: "Items from the head", start: "offset", from: 0 },
  set: { ...PAGES, badge: "SET", color: 3, part: "Members", unit: "members", read: (k) => `SMEMBERS ${k}`, scan: { cmd: "SSCAN", item: "member" }, lead: "Members in SSCAN order. A set has no order of its own." },
  zset: { ...PAGES, badge: "ZSET", color: 7, part: "Members", unit: "members", read: (k) => `ZRANGE ${k} 0 -1 REV WITHSCORES`, scan: null, lead: null, start: "offset", from: 1 },
  stream: { badge: "STREAM", color: 5, part: "Entries", unit: "entries", read: (k) => `XREVRANGE ${k} + - COUNT 100`, scan: null, lead: "Newest first, read with XREVRANGE", start: "after", from: null, prev: "Newer", next: "Older" },
};

/** A key's type as REDIS_TYPES has it; undefined: a module's type, or none (the key is gone) */
const BY_NAME = new Map<string, RedisTypeSpec>(Object.entries(REDIS_TYPES));
export const redisType = (type: string | undefined): RedisTypeSpec | undefined => (type ? BY_NAME.get(type) : undefined);

/** The command that reads a key whole (k as redisArg gives it); a type ypacapy doesn't know asks for its TYPE */
export const readWhole = (type: string | undefined, k: string): string => redisType(type)?.read(k) ?? `TYPE ${k}`;

/** Redis: each KEYS line as the first SCAN step over the same pattern; null when there is no KEYS to change */
export function keysToScan(text: string): string | null {
  let hit = false;
  const out = text
    .split("\n")
    .map((l) => {
      const m = /^(\s*)KEYS\s+(\S+)\s*$/i.exec(l);
      if (!m) return l;
      hit = true;
      return `${m[1]}SCAN 0 MATCH ${m[2]} COUNT 1000`;
    })
    .join("\n");
  return hit ? out : null;
}
