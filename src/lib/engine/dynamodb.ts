// DynamoDB's own words and ways: the Connect dialog's test line (what Test says while it runs, when it went through and
// when it failed: connSpec's test), its grid edits as PartiQL (its caps' gridEdit), and how a run or a table tab
// speaks of its scans, its writes, its keys and its capacity units; then the engine itself. Pure: no React, no store.
//
// The registry (lib/engine/registry.ts) reads this file, caps.ts reads the registry, and lib/edit.ts reads caps.ts: so
// only edit.ts's types are imported here, never a value (keyCols comes from lib/editKey.ts, which imports nothing).

import type { Conn, ResultSet, RunOutcome, TableColumn, TableInfo, TestResult } from "../../types";
import type { TestLine } from "../testLine";
import type { EditPlan, EditTarget, EditWay, Edits, Source } from "../edit";
import { keyCols } from "../editKey";
import { boolOf, estimate, kindOf } from "../cells";
import { NUMBER_LITERAL, sqlStr } from "../dialect";
import { listAnd } from "../words";
import { facts, optStr, relational, SQL, sqlTree } from "./kit";
import type { EngineDef, ScanIndexOffer } from "./types";

/** DynamoDB's region as a line says it: the field's, else the profile's own (an access key has none of its own) */
export const awsRegion = (c: Pick<Conn, "region" | "awsAuth">) => c.region?.trim() || (c.awsAuth === "keys" ? "no region" : "the profile's region");

/** DynamoDB: what Test says while it runs. Signing in with the profile (or the key), in the region; DynamoDB Local's
 *  endpoint is only connected to */
export const awsTesting = (c: Conn) =>
  c.endpoint?.trim() ? `Connecting to ${c.endpoint.trim()}` : `Signing in with ${c.awsAuth === "keys" ? "the access key" : c.awsProfile?.trim() || "default"}, in ${awsRegion(c)}`;

/** An AWS ARN as a line names it: role DataOps in account 123456789012, user ops in account …, the account's root */
function arnWho(arn: string): { who: string; name: string } | null {
  const m = /^arn:aws[\w-]*:(?:sts|iam)::(\d+):(assumed-role|role|user|federated-user|root)(?:\/([^/\s]+))?/.exec(arn);
  if (!m) return null;
  const [, account, kind, name = ""] = m;
  if (kind === "root") return { who: `the root user of account ${account}`, name: "the root user" };
  const what = `${kind.endsWith("role") ? "role" : "user"} ${name}`;
  return { who: `${what} in account ${account}`, name: what };
}

/** The role or user can't list tables (dynamodb:ListTables denied): signed in, but the tree stays empty */
const LIST_DENIED = /can't list tables|not authorized to perform:?\s*dynamodb:ListTables|AccessDenied[\s\S]*ListTables/i;

/** DynamoDB's line for a test that went through. Rust says "DynamoDB, <region>" and "Signed in as <arn>, <n> tables";
 *  DynamoDB Local: "DynamoDB Local, <endpoint>" and "<n> tables" */
export function awsOk(c: Conn, r: TestResult): TestLine {
  const note = r.note ?? "";
  if (LIST_DENIED.test(note)) return awsDenied(note);
  const [kind, where = ""] = r.server.split(/,\s*(.*)/s);
  if (c.endpoint?.trim()) return { kind: "ok", text: `Connected to ${kind} at ${where || c.endpoint.trim()} in ${r.ms} ms${note ? `. ${note}` : ""}` };
  const m = /^Signed in as (\S+?),?\s+(.*)$/s.exec(note);
  if (!m) return { kind: "ok", text: `Connected to ${r.server} in ${r.ms} ms${note ? `. ${note}` : ""}` };
  const who = arnWho(m[1])?.who ?? m[1];
  const through = c.awsAuth === "keys" ? "" : `, through ${c.awsProfile?.trim() || "default"}`;
  return { kind: "ok", text: `Signed in as ${who}${through}. ${m[2].replace(/\.$/, "")} in ${where || awsRegion(c)}, in ${r.ms} ms`, title: note };
}

/** Signed in, but dynamodb:ListTables isn't allowed: a warning, not a failure (a named table still works) */
function awsDenied(raw: string): TestLine {
  const arn = /arn:aws[^\s,]*/.exec(raw)?.[0];
  const who = arn ? arnWho(arn)?.name : undefined;
  return {
    kind: "mismatch",
    text: `Signed in${who ? ` as ${who}` : ""}, but it can't list tables (dynamodb:ListTables isn't allowed). The tree stays empty. A table you name in a query still works if the role can read it.`,
    title: raw,
  };
}

/** DynamoDB's line for a test that failed, in the preview's words where AWS's error is one it knows: an expired SSO
 *  sign-in (with the command that signs in again), an access key AWS doesn't know, a role that can't list tables.
 *  Rust's text is matched, as it says AWS's codes; anything else shows as it came */
export function awsFail(c: Conn, raw: string): TestLine {
  if (LIST_DENIED.test(raw)) return awsDenied(raw);
  const profile = c.awsProfile?.trim() || "default";
  const cmd = /aws sso login(?: --profile [^\s,;]+)?/.exec(raw)?.[0].replace(/\.$/, "") ?? (c.awsAuth !== "keys" && /\bsso\b/i.test(raw) && /expired|refresh|token/i.test(raw) ? `aws sso login --profile ${profile}` : null);
  if (cmd) return { kind: "fail", text: `The SSO sign-in for ${profile} has expired. Run ${cmd} in a terminal, then test again.`, copy: cmd, title: raw };
  if (/UnrecognizedClientException|InvalidClientTokenId|SignatureDoesNotMatch|security token included in the request is invalid/i.test(raw)) {
    if (/^AWS doesn't know/.test(raw)) return { kind: "fail", text: raw };
    // "UnrecognizedClientException: The security …" reads as "UnrecognizedClientException, the security …"
    const said = raw.trim().replace(/\.$/, "").replace(/^(\w+):\s*(\w)/, (_, code: string, first: string) => `${code}, ${first.toLowerCase()}`);
    return { kind: "fail", text: `AWS doesn't know this access key: ${said}. Check the key ID and secret, and the session token if the key starts with ASIA.`, title: raw };
  }
  return { kind: "fail", text: raw };
}

// ---------- DynamoDB: grid edits as PartiQL ----------
// Each change is a PartiQL statement on one item, named by its whole key, and conditioned on what the page read for
// the attributes it touches: the save goes as one transaction (ExecuteTransaction), so an item someone changed since
// fails the whole save instead of being overwritten.

const dq = (n: string) => `"${n.replace(/"/g, '""')}"`;

/** a column's DynamoDB type tags, NULL apart ("S, NULL" is an S column some items hold NULL in) */
const dyTags = (type: string) => type.split(", ").filter((t) => t && t !== "NULL");
/** the type a column's values are written in; null: the page holds more than one */
const dyWriteType = (type: string): string | null => {
  const t = [...new Set(dyTags(type))];
  return t.length > 1 ? null : (t[0] ?? "S");
};

/** A JSON number as written: DynamoDB keeps 38 digits, and JSON.parse would round one past 2^53 */
class DyNum {
  constructor(readonly text: string) {}
}

/** `text`, valid JSON (JSON.parse said so), read as JSON.parse does except its numbers stay DyNum, exact */
function exactJson(text: string): unknown {
  let i = 0;
  const skip = () => {
    while (i < text.length && " \t\n\r".includes(text[i])) i++;
  };
  const token = (re: RegExp) => {
    const t = (re.exec(text.slice(i)) as RegExpExecArray)[0];
    i += t.length;
    return t;
  };
  // items up to `close`, each read by `item`, after the opening bracket
  const items = (close: string, item: () => void) => {
    i++;
    skip();
    if (text[i] === close) return void i++;
    do {
      item();
      skip();
    } while (text[i++] === ",");
  };
  const value = (): unknown => {
    skip();
    const c = text[i];
    if (c === "{") {
      // no prototype: a "__proto__" key is an own key, as JSON.parse makes it
      const o: Record<string, unknown> = Object.create(null);
      items("}", () => {
        const k = value() as string;
        skip();
        i++; // the colon
        o[k] = value();
      });
      return o;
    }
    if (c === "[") {
      const a: unknown[] = [];
      items("]", () => a.push(value()));
      return a;
    }
    if (c === '"') return JSON.parse(token(/^"(?:[^"\\]|\\.)*"/));
    const t = token(/^(?:true|false|null|-?[\d.eE+-]+)/);
    return t === "true" ? true : t === "false" ? false : t === "null" ? null : new DyNum(t);
  };
  return value();
}

/** a JSON value as PartiQL writes it (a string as SQL's, quotes doubled): strings S, numbers N as written, objects
 *  maps, arrays lists */
function dyJson(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "string") return sqlStr(v);
  if (v instanceof DyNum) return v.text;
  if (typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(dyJson).join(", ")}]`;
  return `{${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${sqlStr(k)}: ${dyJson(x)}`).join(", ")}}`;
}

/** why a column can't be written from the grid: its values have more than one type in the page (no one type to write
 *  in), or it holds bytes (no PartiQL literal) */
const mixedTypes = (col: string) => `${col} has more than one type in this page. Write the update in a query.`;
const holdsBytes = (col: string) => `${col} holds bytes, so change it in a query.`;

/** A value in PartiQL, written in the type `ty`; throws what's wrong with it. */
function dyLit(col: string, ty: string, v: string | null): string {
  if (v === null) return "null";
  const parse = (what: string): unknown => {
    try {
      JSON.parse(v);
    } catch {
      throw new Error(`${col} takes ${what}, written as JSON.`);
    }
    return exactJson(v);
  };
  switch (ty) {
    case "N":
      if (!NUMBER_LITERAL.test(v.trim())) throw new Error(`${col} takes a number.`);
      return v.trim();
    case "BOOL": {
      const b = boolOf(v.trim());
      if (b === null) throw new Error(`${col} takes true or false.`);
      return String(b);
    }
    case "M": {
      const m = parse("a map");
      if (m === null || typeof m !== "object" || Array.isArray(m)) throw new Error(`${col} takes a map, written as a JSON object.`);
      return dyJson(m);
    }
    case "L": {
      const l = parse("a list");
      if (!Array.isArray(l)) throw new Error(`${col} takes a list, written as a JSON array.`);
      return dyJson(l);
    }
    case "SS":
    case "NS": {
      const a = parse("a set");
      const num = ty === "NS";
      if (!Array.isArray(a) || !a.every((x) => (num ? x instanceof DyNum || (typeof x === "string" && NUMBER_LITERAL.test(x)) : typeof x === "string")))
        throw new Error(`${col} takes a set of ${num ? "numbers" : "strings"}, written as a JSON array.`);
      if (!a.length) throw new Error(`${col} needs at least one value: DynamoDB has no empty set.`);
      return `<<${a.map((x) => (x instanceof DyNum ? x.text : num ? (x as string) : sqlStr(x as string))).join(", ")}>>`;
    }
    case "B":
    case "BS":
      throw new Error(holdsBytes(col));
    default:
      return sqlStr(v);
  }
}

/** Why a value can't go into a DynamoDB column, or null: it can. */
function dyCheck(set: ResultSet, c: number, v: string | null): string | null {
  const col = set.columns[c];
  const ty = dyWriteType(col.type);
  if (ty === null) return mixedTypes(col.name);
  try {
    dyLit(col.name, ty, v);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/** a key attribute's role: the first of the target's key is the partition key, the second the sort key; undefined:
 *  not a key (the grid's key marks, its EditWay's keyRole) */
const keyRole = (t: EditTarget, c: number): "partition" | "sort" | undefined => {
  const at = keyCols(t).indexOf(c);
  return at === 0 ? "partition" : at === 1 ? "sort" : undefined;
};

/** a key attribute's place, as the result says it, else as the target's key has it */
const keyWord = (t: EditTarget, set: ResultSet, c: number) => set.columns[c].key ?? keyRole(t, c) ?? "sort";

/** The inspector's note on a key cell of an item read from the table; null: not a key. */
function dyKeyNote(t: EditTarget, set: ResultSet, r: number, c: number): string | null {
  if (r >= set.rows.length || !keyCols(t).includes(c)) return null;
  return `${set.columns[c].name} is the ${keyWord(t, set, c)} key. A key can't change in place: DynamoDB would need a new item. Duplicate the item with the new key, then delete this one.`;
}

/** Why a DynamoDB cell can't be edited (a key of a read item, a column of mixed types, bytes); null: it can. */
function dyLock(t: EditTarget, set: ResultSet, r: number, c: number): string | null {
  const key = dyKeyNote(t, set, r, c);
  if (key) return key;
  const col = set.columns[c];
  const ty = dyWriteType(col.type);
  if (ty === null) return mixedTypes(col.name);
  if (ty === "B" || ty === "BS") return holdsBytes(col.name);
  return null;
}

/** DynamoDB: the result's columns are the items' attributes, all of them editable but bytes; the key must be there. */
function dyTarget(table: string, items: Source["items"], set: ResultSet, pkCols: TableColumn[]): EditTarget | string {
  if (!pkCols.length) return `Could not read the key of ${table}.`;
  if (items !== "*" && items.length !== set.columns.length) return "The result's columns do not line up with the select list.";
  const cols = set.columns.map((rc, i) => {
    const name = items === "*" ? rc.name : items[i];
    return name === null || kindOf(rc.type) === "bytes" ? null : name;
  });
  const pk: number[] = [];
  for (const k of pkCols) {
    const at = set.columns.findIndex((rc, i) => (items === "*" ? rc.name : items[i]) === k.name);
    if (at < 0) return `Add the key attribute ${k.name} to the select to edit these items.`;
    if (cols[at] === null) return `${k.name} is a binary key, so these items can't be edited here.`;
    pk.push(at);
  }
  return { engine: "dynamodb", from: dq(table), table, cols, by: { kind: "pk", cols: pk } };
}

/** the items a save changes attributes of (set or removed), in order: of the page's n, and not deleted */
const changedItems = (n: number, e: Edits) =>
  [...new Set([...Object.keys(e.cells), ...Object.keys(e.removed ?? {})].map(Number))].filter((r) => r < n && !e.deleted[r]).sort((a, b) => a - b);

/**
 * The PartiQL of a DynamoDB save, or why it can't be written: one update per changed item (its sets, then its
 * removes), then the deletes, then the inserts; each update and delete conditioned on the values the page read.
 */
function dyPlan(t: EditTarget, set: ResultSet, e: Edits): EditPlan | string {
  const n = set.rows.length;
  const pk = keyCols(t);
  const name = (c: number) => t.cols[c] ?? set.columns[c].name;
  const ty = (c: number) => {
    const w = dyWriteType(set.columns[c].type);
    if (w === null) throw new Error(mixedTypes(set.columns[c].name));
    return w;
  };
  const lit = (c: number, v: string | null) => dyLit(set.columns[c].name, ty(c), v);
  const absent = (r: number, c: number) => !!set.missing?.[r]?.[c];
  /** the attribute as the page read it */
  const was = (r: number, c: number) => (absent(r, c) ? `${dq(name(c))} is missing` : set.rows[r][c] === null ? `${dq(name(c))} is null` : `${dq(name(c))} = ${lit(c, set.rows[r][c])}`);
  const key = (r: number) => pk.map((c) => `${dq(name(c))} = ${lit(c, set.rows[r][c])}`).join(" and ");
  const out: EditPlan = [];
  try {
    for (const r of changedItems(n, e)) {
      const cells = e.cells[r] ?? {};
      const sets = Object.keys(cells).map(Number);
      const removes = Object.keys(e.removed?.[r] ?? {})
        .map(Number)
        .filter((c) => !(c in cells));
      if (!sets.length && !removes.length) continue;
      // PartiQL repeats the clause word for each attribute: set "a" = 1 set "b" = 2 remove "c"
      const clauses = [...sets.map((c) => `set ${dq(name(c))} = ${lit(c, cells[c])}`), ...removes.map((c) => `remove ${dq(name(c))}`)];
      const conds = [...sets, ...removes].map((c) => was(r, c));
      out.push({ sql: `update ${t.from} ${clauses.join(" ")} where ${[key(r), ...conds].join(" and ")}`, row: r });
    }
    for (const r of Object.keys(e.deleted).map(Number).filter((r) => r < n).sort((a, b) => a - b)) {
      // every attribute the item carries, as read: a column of mixed types (its cell's own type isn't known) and
      // bytes (no PartiQL literal) are left out of the check
      const conds = set.columns
        .map((_, c) => c)
        .filter((c) => !pk.includes(c) && !absent(r, c) && t.cols[c] !== null && dyWriteType(set.columns[c].type) !== null)
        .map((c) => was(r, c));
      out.push({ sql: `delete from ${t.from} where ${[key(r), ...conds].join(" and ")}`, row: r });
    }
    (e.added ?? []).forEach((rec, k) => {
      const keys = pk.map((c) => name(c));
      if (pk.some((c) => rec[c] === undefined || rec[c] === null || rec[c] === "")) throw new Error(`Add item needs ${keys.join(" and ")}.`);
      const attrs = set.columns
        .map((_, c) => c)
        .filter((c) => c in rec)
        .map((c) => `${sqlStr(name(c))}: ${lit(c, rec[c])}`);
      out.push({ sql: `insert into ${t.from} value {${attrs.join(", ")}}`, row: n + k });
    });
  } catch (err) {
    return (err as Error).message;
  }
  return out;
}

/** What a DynamoDB save will do, in words, for the grid's foot: "status changed on item 3, item 9 deleted, 1 item added". */
function editSummary(set: ResultSet, e: Edits): string {
  const n = set.rows.length;
  const parts: string[] = [];
  for (const r of changedItems(n, e)) {
    const cells = e.cells[r] ?? {};
    for (const c of Object.keys(cells).map(Number)) parts.push(`${set.columns[c].name} ${set.missing?.[r]?.[c] ? "added to" : "changed on"} item ${r + 1}`);
    for (const c of Object.keys(e.removed?.[r] ?? {}).map(Number)) if (!(c in cells)) parts.push(`${set.columns[c].name} removed from item ${r + 1}`);
  }
  for (const r of Object.keys(e.deleted).map(Number).filter((r) => r < n).sort((a, b) => a - b)) parts.push(`item ${r + 1} deleted`);
  const a = e.added?.length ?? 0;
  if (a) parts.push(`${a} item${a === 1 ? "" : "s"} added`);
  const MAX = 6;
  return parts.length > MAX ? `${parts.slice(0, MAX).join(", ")} and ${parts.length - MAX} more` : parts.join(", ");
}

/** DynamoDB's grid edits: PartiQL on items, in one transaction (its caps' gridEdit) */
export const DYNAMO_EDIT: EditWay = {
  row: "item",
  nulls: true,
  attribute: "attribute",
  keyRole,
  // a save goes as one transaction: a failed item means nothing in it was written
  failed: {
    byNumber: true,
    whole: " Nothing in this save was written: it all goes as one transaction.",
    changed: { match: /changed since/i, line: "DynamoDB refused the change and nothing in this save was written: it all goes as one transaction. Read the page again to see it as it is." },
    goTo: "Go to the item that changed",
    discard: "Revert",
  },
  saveTitle: "Write every change in one transaction",
  indexNames: true,
  target: dyTarget,
  plan: dyPlan,
  lock: dyLock,
  check: dyCheck,
  keyNote: dyKeyNote,
  summary: editSummary,
  saved: (n, table, out) => `Saved ${n} change${n === 1 ? "" : "s"} to ${table} in one transaction${out.capacity?.write ? `, for ${out.capacity.write} write unit${out.capacity.write === 1 ? "" : "s"}` : ""}`,
};

// ---------- capacity units ----------

/** units as DynamoDB counts them: 12.5, 0.5, 1 (never 12.500000001) */
const units = (n: number) => String(Number(n.toFixed(2)));

/** DynamoDB: the capacity a run consumed, as the results' meta shows it ("12.5 RCU", "1 WCU"); none when it used none */
export const capacityText = (c: { read: number; write: number } | undefined): string[] =>
  !c ? [] : [...(c.read > 0 ? [`${units(c.read)} RCU`] : []), ...(c.write > 0 ? [`${units(c.write)} WCU`] : [])];

/** DynamoDB's capacity in words, for a sentence: "12.5 read units", "1 write unit" */
export const unitWords = (n: number, kind: "read" | "write") => `${units(n)} ${kind} unit${n === 1 ? "" : "s"}`;

// ---------- how a run reads and writes ----------

type Done = Extract<RunOutcome, { kind: "done" }>;

/** the attributes a where filters on that aren't keys of the table, in words */
const notKeys = (attrs: string[], table: string) => `${listAnd(attrs)} ${attrs.length === 1 ? "isn't a key" : "aren't keys"} of ${table}`;

/** Why a select is a scan, before it runs (complete.ts's scanHint): the attributes its where filters on that aren't
 *  keys, else that it doesn't give the partition key with = */
export const scanWhy = (s: { table: string; attrs: string[]; key: string }): string =>
  s.attrs.length ? notKeys(s.attrs, s.table) : `the where doesn't give ${s.key}, the partition key of ${s.table}, with =`;

/**
 * The line above a select's rows when it read the table with a scan: why (what the where filters on isn't a key), how
 * much it read to find these (the row limit is items read per page, not found), the read units, and the index a Query
 * could use (`index`: the offer, then the button's index and the statement it runs). A later page says where it read
 * on from. null: no scan.
 */
export function scanNote(o: Done, n: number, offset: number, limit: number): { text: string; index?: ScanIndexOffer } | null {
  const s = o.scan;
  if (!s) return null;
  const page = limit > 0 ? Math.floor(offset / limit) + 1 : 1;
  const next = o.more ? " Next page reads on." : "";
  if (offset > 0)
    return {
      text: `Page ${page}: DynamoDB read ${s.readFull && s.limit ? `the next ${s.limit} items` : "on"} from where page ${page - 1} stopped and found ${n === 0 ? "none" : n}.${o.more ? next : ` That was the last of ${s.table}, so there's no Next page.`}`,
    };
  const why = s.filtered.length ? notKeys(s.filtered, s.table) : `the where doesn't give the partition key of ${s.table}`;
  // a page stops at the row limit, at the end of the table, or at DynamoDB's 1 MB a page, whichever comes first
  const read = s.readFull && s.limit ? `${s.limit} items` : o.more ? `a page (1 MB) of ${s.table}` : `all of ${s.table}`;
  const found = n === 0 ? " and found none" : ` to find ${n === 1 ? "this one" : `these ${n}`}`;
  const used = o.capacity?.read ? `, for ${unitWords(o.capacity.read, "read")}` : "";
  const cmd = s.command;
  const ix = s.index && cmd ? (s.filtered.length === 1 ? `${s.index} has ${s.filtered[0]} as its key` : `${s.index} is keyed on what the where gives`) : null;
  return {
    text: `A scan: ${why}, so DynamoDB read ${read}${found}${used}.${next}`,
    index: ix && cmd && s.index ? { offer: ` ${ix}, so a Query on it reads only the items that match. `, name: s.index, command: cmd } : undefined,
  };
}

/** The statement as typed, from the command that runs it on the scan's index: the index taken back out of it (Rust
 *  only adds ."index" after the table); "": the run's scan offered no index */
export const indexTyped = (o: Done, command: string): string => (o.scan?.index ? command.replace(`"${o.scan.table}"."${o.scan.index}"`, `"${o.scan.table}"`) : "");

const VERB = { insert: ["Inserted", "into"], update: ["Updated", "in"], delete: ["Deleted", "from"] } as const;

/** A PartiQL write's Done, in its words (its caps' itemReads.writeDone): what it did to which table ("Updated 1 item in", then
 *  the table), and the write units it took. The run's last write statement says which; null: none was found */
export function writeDone(sql: string, o: Done): { title: string; table: string; line: string } | null {
  const all = [...sql.matchAll(/(?:^|;)\s*(insert\s+into|update|delete\s+from)\s+("(?:[^"]|"")+"|[\w.-]+)/gi)];
  const m = all[all.length - 1];
  if (!m) return null;
  const verb = m[1].split(/\s+/)[0].toLowerCase() as keyof typeof VERB;
  const table = m[2].startsWith('"') ? m[2].slice(1, -1).replace(/""/g, '"') : m[2];
  const n = o.affected ?? 0;
  const w = o.capacity?.write ?? 0;
  const line =
    verb === "insert"
      ? `A PartiQL insert never overwrites: had an item with this key been there, DynamoDB would have refused it.${w ? ` ${unitWords(w, "write")}.` : ""}`
      : `A PartiQL ${verb} ${verb === "update" ? "changes" : "takes"} the one item its key names${w ? `, for ${unitWords(w, "write")}` : ""}.`;
  return { title: `${VERB[verb][0]} ${n} item${n === 1 ? "" : "s"} ${VERB[verb][1]}`, table, line };
}

// ---------- a table tab ----------

/**
 * How a table tab reads the table, under its name. A where that gives the partition key with = (or in) is a Query;
 * anything else a scan, where the page size counts the items read. The last run's own word wins (its scan note).
 */
export function tableReadWay(o: RunOutcome | undefined, where: string, pk: string | undefined, limit: number): string {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const byKey = !!where && (o?.kind === "done" ? !o.scan : !!pk && new RegExp(`(^|[^\\w"])"?${esc(pk)}"?\\s*(=|in\\b)`, "i").test(where));
  if (byKey) return `A Query on ${pk ?? "the partition key"}`;
  return where ? `A scan, filtered: ${limit} items read a page` : `A scan, ${limit} items a page`;
}

/** the Keys and indexes table's heads */
export const KEY_COLS = ["name", "kind", "partition key", "sort key", "attributes", "items", "status"];
const STATUS = /^(active|creating|updating|deleting|backfilling|archiving|archived|inaccessible)$/i;
const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Keys and indexes, from table_info: the table's own key first (method "Table, on demand" or "Table, 25 read and 10
 * write units", ", TTL on expires_at" when set), then each index ("Global, all attributes, ~48k items, Active": its
 * kind, then what Rust knows of it). columns is "status (S), order_id (S)": the partition key, then the sort key.
 * Each row goes as KEY_COLS; the note says where they came from and how the table is billed.
 */
export function keyRows(info: TableInfo, table: string, est: number | null | undefined): { rows: string[][]; note: string } {
  let note = "From DescribeTable: the table's own key first, then its indexes.";
  const rows = info.indexes.map((i) => {
    const [kind = "", ...rest] = i.method.split(", ");
    const [pk = "", sk = ""] = i.columns.split(", ");
    const own = kind === "Table";
    if (own)
      for (const r of rest) {
        if (r === "on demand") note += ` ${table} is on demand: no read or write units set, it pays per request.`;
        else if (/write units?$/.test(r)) note += ` ${table} is provisioned at ${r}.`;
        else if (r.startsWith("TTL on ")) note += ` TTL deletes an item when its ${r.slice(7)} passes.`;
      }
    const attrs = rest.find((r) => /attributes?$|^keys only$|^include/i.test(r));
    const items = rest.find((r) => /items?$/.test(r))?.replace(/ items?$/, "");
    const status = rest.find((r) => STATUS.test(r)) ?? "";
    return [i.name, kind, pk, sk, attrs ? upFirst(attrs) : own ? "All attributes" : "", items ?? (own ? estimate(est) : ""), status];
  });
  return { rows, note };
}

/** AWS's regions, as the Region field lists them: [code, where]. The first ones are the preview's; a saved region
 *  that isn't here still shows: the field adds it */
export const AWS_REGIONS: readonly (readonly [string, string])[] = [
  ["ap-southeast-1", "Singapore"],
  ["ap-southeast-3", "Jakarta"],
  ["ap-southeast-2", "Sydney"],
  ["ap-northeast-1", "Tokyo"],
  ["us-east-1", "N. Virginia"],
  ["us-west-2", "Oregon"],
  ["eu-west-1", "Ireland"],
  ["eu-central-1", "Frankfurt"],
  ["ap-southeast-5", "Malaysia"],
  ["ap-southeast-7", "Thailand"],
  ["ap-southeast-4", "Melbourne"],
  ["ap-east-1", "Hong Kong"],
  ["ap-northeast-2", "Seoul"],
  ["ap-northeast-3", "Osaka"],
  ["ap-south-1", "Mumbai"],
  ["ap-south-2", "Hyderabad"],
  ["us-east-2", "Ohio"],
  ["us-west-1", "N. California"],
  ["ca-central-1", "Canada"],
  ["ca-west-1", "Calgary"],
  ["mx-central-1", "Mexico"],
  ["sa-east-1", "São Paulo"],
  ["eu-west-2", "London"],
  ["eu-west-3", "Paris"],
  ["eu-central-2", "Zurich"],
  ["eu-north-1", "Stockholm"],
  ["eu-south-1", "Milan"],
  ["eu-south-2", "Spain"],
  ["il-central-1", "Tel Aviv"],
  ["me-central-1", "UAE"],
  ["me-south-1", "Bahrain"],
  ["af-south-1", "Cape Town"],
];

// Amazon DynamoDB over its HTTPS API: PartiQL in PostgreSQL's query tab. One region per connection, which the tree
// shows as its one schema with the tables under it; items have no columns to alter, only the key and what they carry
export const dynamodb: EngineDef = {
  group: "Key-value",
  caps: {
    ...SQL, ...facts("dynamodb"), sizes: "tables", stop: { write: "DynamoDB can't take back a write it already got, so this one may land after you stop it." },
    fullName: "Amazon DynamoDB",
    label: "DDB",
    words: "dynamodb dynamo ddb aws amazon partiql key value",
    aliases: ["dynamodb", "dynamo", "ddb"],
    drivers: /dynamo/,
    lang: "PartiQL",
    queries: ["Row limit", "Sent as DynamoDB's Limit: how many items it reads per page, not how many it returns. Next page sends NextToken back", "Statement timeout", "0 lets a statement run as long as it takes. ypacapy stops waiting then. A write DynamoDB already took still lands", "Keeps idle connections open with ListTables"],
    diagram: false,
    // one region per connection, as the tree's one schema, with only tables in it
    scope: "region",
    schemaTree: sqlTree({ words: { objects: "tables", names: "table names" } }),
    // the region comes from open_info, as the tree's one schema
    relational: relational({ functions: null, defaultSchema: "" }),
    paging: "state",
    tlsTab: "TLS",
    // no help of its own (BASE's): its sign-in's help lines are the AWS fields' own (ConnBlocks' AwsFields): it has no
    // Host, Password or database
    cancelled: "DynamoDB answers each page in one request, so ypacapy stopped before asking for the next one. A write that was already sent has landed.",
    timedOut: "DynamoDB answers each page in one request, so ypacapy stopped waiting at the statement timeout. A write that was already sent has landed.",
    // items have no columns to alter: why there's no column editor
    noAlter: "DynamoDB has no columns to change: each item carries its own attributes. Only the key and the indexes are fixed.",
    // PartiQL has no truncate or drop
    noDdl: true,
    // what's DynamoDB's own beyond its words: above
    estimateTitle: "DynamoDB's own count, updated about every six hours",
    itemReads: {
      consistent: true,
      // its first note says the time, the connection and the region already
      notesTimed: true,
      scans: { why: scanWhy, note: scanNote, typed: indexTyped, tableWay: tableReadWay },
      writeDone,
      keyTable: { cols: KEY_COLS, rows: keyRows },
    },
    // the region is never written: "orders"."by_status" is an index of orders
    qualify: (_, t, q) => q(t),
    gridEdit: DYNAMO_EDIT,
  },
  // DynamoDB: AWS signs it in, with a profile from ~/.aws or an access key; one region per connection, an endpoint only
  // for DynamoDB Local or LocalStack. Always HTTPS on AWS, so nothing to pick on the TLS tab; no URL of its own
  conn: {
    addr: "aws",
    tlsDefault: () => "on",
    appName: false,
    url: null,
    // the endpoint it talks to, or the region on AWS
    noPort: (c) => c.endpoint?.trim() || `DynamoDB in ${awsRegion(c)}`,
    tail: () => "",
    // a profile unless it was saved with an access key; the session token is never read back (the keychain keeps it),
    // so an edit starts it empty: Unchanged
    draft: (seed) => ({ awsAuth: seed.awsAuth ?? "profile", awsProfile: seed.awsProfile ?? "", region: seed.region ?? "", endpoint: seed.endpoint ?? "", sessionToken: seed.sessionToken ?? "" }),
    own: (d) => {
      const keys = d.awsAuth === "keys";
      return {
        awsAuth: keys ? "keys" : undefined,
        awsProfile: keys ? undefined : optStr(d.awsProfile),
        // the access key ID is the user; its secret is the password, in the keychain
        user: keys ? optStr(d.user) : undefined,
        // only travels to Rust (Test, Save), which keeps it in the keychain
        sessionToken: keys ? optStr(d.sessionToken) : undefined,
        region: optStr(d.region),
        endpoint: optStr(d.endpoint),
      };
    },
    placeholder: { name: "shop_dynamo" },
    noUpdateAll: true,
    test: { testing: awsTesting, ok: awsOk, fail: awsFail },
    // the endpoint (DynamoDB Local), or the region and who signs in: a profile's name, or an access key
    address: (c) => (c.endpoint?.trim() ? [c.endpoint.trim(), ""] : [c.region?.trim() || "Profile's region", c.awsAuth === "keys" ? " / access key" : ` / ${c.awsProfile?.trim() || "default"}`]),
    tlsPanel: { kind: "none", text: "DynamoDB on AWS is always HTTPS, checked against the system's certificates. An http:// Endpoint, like DynamoDB Local's, has no TLS." },
  },
  // items have no columns to alter
  alter: null,
  color: "var(--tag-amethyst)",
  // PartiQL only reads and writes items (IAM grants, not SQL)
  /** a lightning bolt, for the dynamo, with a lighter facet */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M10.4 0.6L4.4 5.3H7.5L5.9 8.6L12.2 3.6H9Z\" style=\"fill:light-dark(#4053d6, #8c9cff)\"/><path d=\"M10.4 0.6L7.5 5.3H4.4Z\" style=\"fill:light-dark(#7b8cff, #c3cbff)\"/></g>",
};
