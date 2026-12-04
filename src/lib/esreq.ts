/**
 * The Elasticsearch, OpenSearch and Qdrant console's text, as Kibana Dev Tools writes it: colouring for the editor, which
 * request ⌘↵ sends, and Format. Parsing, the write guard and sending are Rust's (es_req.rs); nothing here decides
 * what a request does. A request is a method line (GET orders/_search), then its JSON body; # and // start comments.
 */

import type { DocFormats, ResultSet } from "../types";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const METHOD = /^(\s*)(GET|POST|PUT|DELETE|HEAD|PATCH)(\s+)(\S*)(.*)$/i;
const isMethod = (l: string) => /^\s*(GET|POST|PUT|DELETE|HEAD|PATCH)(\s|$)/i.test(l);
const isComment = (l: string) => /^\s*(#|\/\/)/.test(l);

/** A body line: keys, strings, numbers, true, false and null */
function bodyLine(src: string): string {
  let out = "";
  let at = 0;
  for (const m of src.matchAll(/("(?:[^"\\]|\\.)*"?)(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?(?:[eE][-+]?\d+)?\b)/g)) {
    out += esc(src.slice(at, m.index));
    at = m.index + m[0].length;
    out += m[1] ? (m[2] ? `<span class="j-key">${esc(m[1])}</span>${m[2]}` : `<span class="q-s">${esc(m[1])}</span>`) : m[3] ? `<span class="q-k">${m[3]}</span>` : `<span class="q-n">${m[4]}</span>`;
  }
  return out + esc(src.slice(at));
}

function line(src: string): string {
  if (isComment(src)) return `<span class="q-c">${esc(src)}</span>`;
  const m = METHOD.exec(src);
  if (m) {
    const [path, qs = ""] = m[4].split(/(?=\?)/);
    const method = m[2].toUpperCase();
    return `${m[1]}<span class="el-m el-m-${method.toLowerCase()}">${esc(m[2])}</span>${m[3]}<span class="q-tb">${esc(path)}</span>${qs ? `<span class="q-f">${esc(qs)}</span>` : ""}${esc(m[5])}`;
  }
  const ind = /^ +/.exec(src)?.[0] ?? "";
  return (ind ? `<span class="ind">${ind}</span>` : "") + bodyLine(src.slice(ind.length));
}

/** One `.l` block per line, as highlightSql gives them: the method in its HTTP colour, the path, the JSON body */
export function highlightEs(src: string, cur?: number): string {
  return src
    .split("\n")
    .map((l, i) => `<span class="l${i === cur ? " cur" : ""}">${line(l)}</span>`)
    .join("");
}

/** The request around the cursor as [first line, last line]: its method line up to the line before the next one */
function requestRange(lines: string[], row: number): [number, number] | null {
  let start = row;
  while (start >= 0 && !isMethod(lines[start])) start--;
  if (start < 0) {
    // above the first request: the first one below the cursor, if only blank lines and comments come between
    start = row;
    while (start < lines.length && !isMethod(lines[start])) {
      if (lines[start].trim() && !isComment(lines[start])) return null;
      start++;
    }
    if (start >= lines.length) return null;
  }
  let end = start + 1;
  while (end < lines.length && !isMethod(lines[end])) end++;
  // trailing blank lines and comments belong to no one
  while (end - 1 > start && (!lines[end - 1].trim() || isComment(lines[end - 1]))) end--;
  return [start, end - 1];
}

/** The request ⌘↵ sends: the one the cursor is in, from its method line to the next one. Empty when there is none */
export function esRequestAt(src: string, cursor: number): string {
  const lines = src.split("\n");
  let at = 0;
  let row = 0;
  for (; row < lines.length - 1 && at + lines[row].length < cursor; row++) at += lines[row].length + 1;
  const r = requestRange(lines, row);
  return r ? lines.slice(r[0], r[1] + 1).join("\n") : "";
}

/** Format: each request's body as JSON with two spaces (one object per line for _bulk and _msearch). Throws on a body
 *  that isn't JSON, so nothing is half-formatted. */
export function formatEs(src: string): string {
  const lines = src.split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!isMethod(lines[i])) {
      out.push(lines[i]);
      i++;
      continue;
    }
    const head = lines[i].trim().replace(/^(\S+)/, (m) => m.toUpperCase());
    out.push(head);
    i++;
    const body: string[] = [];
    while (i < lines.length && !isMethod(lines[i])) body.push(lines[i++]);
    // blank lines and comments after the body stay where they are
    let tail = body.length;
    while (tail > 0 && (!body[tail - 1].trim() || isComment(body[tail - 1]))) tail--;
    const text = body.slice(0, tail).join("\n").trim();
    // a body with comments in it, or Dev Tools' triple quotes, stays as typed
    if (text && !text.includes('"""') && !body.slice(0, tail).some(isComment)) {
      const ndjson = /(^|\/)(_bulk|_msearch)(\/|\?|$)/.test(head.split(/\s+/)[1] ?? "");
      if (ndjson) {
        for (const l of text.split("\n").filter((x) => x.trim())) out.push(JSON.stringify(JSON.parse(l)));
      } else out.push(JSON.stringify(JSON.parse(text), null, 2));
      out.push(...body.slice(tail));
    } else out.push(...body);
  }
  return out.join("\n");
}

// ---------- hits as a table and as documents ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** An object's leaves as dotted paths (customer.email); arrays stay whole */
function flatten(prefix: string, v: unknown, out: [string, unknown][]) {
  if (isObj(v) && Object.keys(v).length) {
    for (const [k, x] of Object.entries(v)) flatten(prefix ? `${prefix}.${k}` : k, x, out);
  } else out.push([prefix, v]);
}

/** JSON's own words, as Rust's col_type: the grid reads integer, float and number as numbers */
const colType = (v: unknown) => (typeof v === "number" ? (Number.isInteger(v) ? "integer" : "float") : typeof v === "boolean" ? "boolean" : v && typeof v === "object" ? "json" : "string");

/** A hit as a document card shows it: its _id, then its _source */
export const hitDoc = (h: unknown): unknown => (isObj(h) && isObj(h._source) ? { _id: h._id, ...h._source } : h);

/** Hits as a table: _id, then every _source field seen, dotted, in first-seen order (the same as Rust's for the console) */
export function hitsToSet(hits: unknown[], raw?: string): ResultSet {
  const flat = hits.map((h) => {
    const out: [string, unknown][] = [["_id", isObj(h) ? h._id : null]];
    if (isObj(h) && h._source !== undefined) flatten("", h._source, out);
    return out;
  });
  const cols: [string, string][] = [];
  for (const row of flat)
    for (const [k, v] of row) {
      const c = cols.find(([n]) => n === k);
      if (!c) cols.push([k, v === null || v === undefined ? "null" : colType(v)]);
      else if (c[1] === "null" && v !== null && v !== undefined) c[1] = colType(v);
    }
  const cell = (v: unknown) => (v === null || v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v));
  return {
    columns: cols.map(([name, type]) => ({ name, type: type === "null" ? "string" : type })),
    rows: flat.map((r) => cols.map(([n]) => cell(r.find(([k]) => k === n)?.[1]))),
    truncated: false,
    docs: hits,
    ...(raw !== undefined ? { raw } : {}),
  };
}

/** The write guard's ask for one Elasticsearch request (its op, as es_req.rs names it): what it does, the button's word */
export function esAskWords(op: string): { sub: string; label?: string } | null {
  const drop = /^DELETE (_data_stream\/)?([^\s/?]+)\/?$/.exec(op);
  if (drop && !drop[2].startsWith("_")) {
    return drop[1]
      ? { sub: `It deletes the data stream ${drop[2]}, its backing indices and every document in them.`, label: "Delete data stream" }
      : { sub: `It deletes the index ${drop[2]} and every document in it.`, label: "Delete index" };
  }
  const by: Record<string, { sub: string; label?: string }> = {
    _delete_by_query: { sub: "It deletes every document the query matches.", label: "Delete" },
    _update_by_query: { sub: "It changes every document the query matches." },
    _bulk: { sub: "It writes a batch of documents, and any delete in it can't be taken back." },
    _reindex: { sub: "It copies documents into another index, over what's there." },
  };
  return by[op] ?? null;
}

/** What a write did, in words, from its response: Deleted 3,120 documents from orders */
export function esWriteTitle(raw: string | undefined): string {
  let v: unknown;
  try {
    v = raw ? JSON.parse(raw) : undefined;
  } catch {
    return "Done";
  }
  if (!isObj(v)) return "Done";
  const n = (x: unknown) => (typeof x === "number" ? x : 0);
  const docs = (k: number) => `${k.toLocaleString()} document${k === 1 ? "" : "s"}`;
  const of = typeof v._index === "string" ? ` in ${v._index}` : "";
  // _bulk: items, and whether any failed
  if (Array.isArray(v.items)) {
    const failed = v.items.filter((i) => isObj(i) && Object.values(i).some((x) => isObj(x) && x.error)).length;
    return `_bulk ran ${v.items.length.toLocaleString()} action${v.items.length === 1 ? "" : "s"}${failed ? `, ${failed.toLocaleString()} failed` : ""}`;
  }
  // _delete_by_query, _update_by_query, _reindex
  const parts = [n(v.deleted) && `deleted ${docs(n(v.deleted))}`, n(v.updated) && `updated ${docs(n(v.updated))}`, typeof v.created === "number" && v.created && `created ${docs(v.created)}`].filter(Boolean) as string[];
  if (parts.length) return parts.join(", ").replace(/^./, (c) => c.toUpperCase());
  if (typeof v.total === "number" && v.total === 0) return "Nothing matched, so nothing changed";
  // one document: index, update, delete
  if (typeof v.result === "string") return `${v.result === "noop" ? "Unchanged" : v.result[0].toUpperCase() + v.result.slice(1)}: document ${String(v._id ?? "")}${of}`;
  if (typeof v.task === "string") return `Started as task ${v.task}`;
  if (v.acknowledged === true) return typeof v.index === "string" ? `Done: ${v.index}` : "Done, acknowledged";
  if (v.acknowledged === false) return "Sent, not acknowledged yet";
  return "Done";
}

// ---------- copy and export ----------

/** Elasticsearch's hits as documents (_id and _source): JSON and _bulk's NDJSON, then the table's CSV and Markdown */
export const ES_DOCS: DocFormats = {
  noun: "document",
  list: [
    { name: "JSON", ext: "json", docs: (d) => renderEsDocs("JSON", d.map(hitDoc)) },
    { name: "NDJSON for _bulk", ext: "ndjson", docs: (d) => renderEsDocs("NDJSON for _bulk", d.map(hitDoc)) },
    { name: "CSV", ext: "csv" },
    { name: "Markdown table", ext: "md" },
  ],
};

/** Documents (a hit's _id, then its _source) as a JSON array, or as _bulk's index lines: an action, then the source */
function renderEsDocs(format: "JSON" | "NDJSON for _bulk", docs: unknown[]): string {
  if (format === "JSON") return JSON.stringify(docs, null, 2) + "\n";
  return docs
    .map((d) => {
      if (!isObj(d)) return JSON.stringify({ index: {} }) + "\n" + JSON.stringify(d) + "\n";
      const { _id, ...src } = d;
      return JSON.stringify({ index: _id === undefined ? {} : { _id } }) + "\n" + JSON.stringify(src) + "\n";
    })
    .join("");
}

/** An index's mapping as fields: dotted path, type, and what else it says (a multi-field, index: false) */
export function mappingFields(mapping: unknown): { path: string; type: string; note: string }[] {
  const out: { path: string; type: string; note: string }[] = [];
  const walk = (props: unknown, prefix: string) => {
    if (!isObj(props)) return;
    for (const [k, def] of Object.entries(props)) {
      if (!isObj(def)) continue;
      const path = prefix ? `${prefix}.${k}` : k;
      const notes: string[] = [];
      if (isObj(def.fields)) notes.push(...Object.entries(def.fields).map(([f, d]) => `${path}.${f}: ${isObj(d) ? String(d.type ?? "") : ""}`));
      if (def.index === false) notes.push("not indexed");
      if (typeof def.format === "string") notes.push(`format ${def.format}`);
      if (typeof def.analyzer === "string") notes.push(`analyzer ${def.analyzer}`);
      if (typeof def.scaling_factor === "number") notes.push(`scaling_factor ${def.scaling_factor}`);
      if (def.type === "nested") notes.push("each item is a hidden document, counted in docs.count");
      if (isObj(def.properties)) {
        out.push({ path, type: typeof def.type === "string" ? def.type : "object", note: notes.join(", ") });
        walk(def.properties, path);
      } else out.push({ path, type: typeof def.type === "string" ? def.type : "object", note: notes.join(", ") });
    }
  };
  // one entry per index (a pattern or an alias names several): the first index's mapping
  const first = isObj(mapping) ? Object.values(mapping)[0] : undefined;
  walk(isObj(first) && isObj(first.mappings) ? first.mappings.properties : undefined, "");
  return out;
}

/** An index's settings, flattened: index.number_of_shards = 1 */
export function settingsRows(settings: unknown): [string, string][] {
  const first = isObj(settings) ? Object.values(settings)[0] : undefined;
  const out: [string, unknown][] = [];
  flatten("", isObj(first) ? first.settings : undefined, out);
  return out.filter(([k]) => k).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]);
}
