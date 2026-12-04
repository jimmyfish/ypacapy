/**
 * Qdrant: points and vectors as cards show them, what the write guard's ask says, a write's result in words, and
 * Copy and Export. The points' table and a collection's info are Rust's (db/qdrant.rs). The console's text is
 * Elasticsearch's (lib/esreq.ts colours it, finds the request at the cursor and formats it); parsing, the guard and
 * sending are Rust's (es_req.rs, qd_req.rs, db/qdrant.rs).
 */

import type { DocFormats, QdCollection, QdPoint, QdTab, QdTree, QdVector, ResultSet, TableTab } from "../types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** A vector's kind from its config: "768 × f32", "n × 128 × f32"; sparse, with its values' count once read */
export function vectorKind(v: QdVector, read?: unknown): string {
  if (v.sparse) return isObj(read) && Array.isArray(read.values) ? `sparse, ${read.values.length} values` : "sparse";
  return `${v.multi ? "n × " : ""}${v.size ?? "?"} × f32`;
}

/** A vector's first values, for a card's row: [0.0213, -0.0871, …] or { 102: 0.41, 2210: 0.07, … } */
export function vectorPeek(v: unknown, n = 6): string {
  const num = (x: unknown) => (typeof x === "number" ? String(Number(x.toFixed(4))) : String(x));
  if (Array.isArray(v)) {
    if (Array.isArray(v[0])) return `[${vectorPeek(v[0], n)}, …]`;
    return `[${v.slice(0, n).map(num).join(", ")}${v.length > n ? ", …" : ""}]`;
  }
  if (isObj(v) && Array.isArray(v.indices) && Array.isArray(v.values)) {
    const pairs = v.indices.slice(0, 4).map((k, i) => `${k}: ${num((v.values as unknown[])[i])}`);
    return `{ ${pairs.join(", ")}${v.indices.length > 4 ? ", …" : ""} }`;
  }
  return "";
}

/** A page's points: its set's docs, which qd_points fills with Qdrant's points as sent */
export const pointsOf = (set: ResultSet | undefined): QdPoint[] => (set?.docs ?? []) as QdPoint[];

/** A point's vectors by name: "" for a collection's one unnamed vector */
export function vectorsOf(p: QdPoint | undefined): Record<string, unknown> | null {
  const v = p?.vector;
  if (v === undefined || v === null) return null;
  if (Array.isArray(v) || (isObj(v) && Array.isArray(v.indices))) return { "": v };
  return isObj(v) ? v : null;
}

/** A point as its card shows it: id, score on a search, then the payload's fields */
export const pointDoc = (p: unknown): unknown => (isObj(p) ? { id: p.id, ...(p.score !== undefined ? { score: p.score } : {}), ...(isObj(p.payload) ? p.payload : {}) } : p);

/** A collection in the tree, by its name or an alias's */
export function treeCollection(tree: QdTree | undefined, name: string): QdCollection | undefined {
  const coll = tree?.aliases.find((a) => a.name === name)?.collection ?? name;
  return tree?.collections.find((c) => c.name === coll);
}

/** A collection tab's vectors: its own Info's, read when it opened; until then its tree row's (once the row read
 *  its info; an alias's are its collection's) */
export const tabVectors = (tab: TableTab, tree: QdTree | undefined): QdVector[] => qdOf(tab).info?.vectors ?? treeCollection(tree, tab.table)?.vectors ?? [];

/** The vector a search goes by: the one picked, else the first. A collection's one unnamed vector has name "". */
export const searchVector = (vectors: QdVector[], using: string | undefined): QdVector | undefined => vectors.find((v) => v.name === using) ?? vectors[0];

/** A collection tab's own state; a tab not read yet browses */
export const qdOf = (tab: TableTab): QdTab => tab.qd ?? { find: { mode: "browse" } };

// ---------- writes a tab makes ----------

/** Delete one point, as the console writes it */
export const deletePointReq = (coll: string, id: QdPoint["id"]) => `POST collections/${coll}/points/delete?wait=true\n${JSON.stringify({ points: [id] }, null, 2)}\n`;

/** A range index on a payload field, for order_by: its type from the values on the page. Whole numbers: integer;
 *  any other numbers: float; text (a date): datetime; nothing to go by: float */
export function rangeIndexReq(coll: string, field: string, points: QdPoint[]): string {
  const vals = points.map((p) => p.payload?.[field]).filter((v) => v !== undefined && v !== null);
  const nums = vals.every((v) => typeof v === "number");
  const schema = !vals.length ? "float" : nums && vals.every((v) => Number.isInteger(v)) ? "integer" : nums ? "float" : "datetime";
  return `PUT collections/${coll}/index?wait=true\n${JSON.stringify({ field_name: field, field_schema: schema }, null, 2)}\n`;
}

/** The write guard's ask for one Qdrant request (its op, as qd_req.rs names it): what it does, the button's word */
export function qdAskWords(op: string): { sub: string; label?: string } | null {
  const drop = /^DELETE collections\/([^\s/?]+)\/?$/.exec(op);
  if (drop) return { sub: `It deletes the collection ${drop[1]}, every point in it and its payload indexes. Snapshots stay.`, label: "Delete collection" };
  if (/^PUT collections\/[^\s/?]+\/index/.test(op)) return { sub: "It adds a payload index. Qdrant builds it in the background.", label: "Create index" };
  const by: Record<string, { sub: string; label?: string }> = {
    "points/delete": { sub: "It deletes points. Qdrant doesn't say how many.", label: "Delete" },
    "points/payload/delete": { sub: "It deletes payload fields from points." },
    "points/payload/clear": { sub: "It deletes every point's whole payload it matches.", label: "Clear" },
    "points/vectors/delete": { sub: "It deletes vectors from points." },
    "PUT points": { sub: "It writes points. A point with the same id is replaced." },
    "points/batch": { sub: "It writes a batch of changes to points. A point with the same id is replaced." },
  };
  return by[op.split("?")[0]] ?? null;
}

/** What a write did, in words, from its response. Qdrant says completed or acknowledged, not how many points. */
export function qdWriteTitle(raw: string | undefined): string {
  let v: unknown;
  try {
    v = raw ? JSON.parse(raw) : undefined;
  } catch {
    return "Done";
  }
  const res = isObj(v) ? v.result : undefined;
  if (res === true) return "Done";
  if (isObj(res) && typeof res.status === "string") return res.status === "completed" ? "Qdrant took the write and finished it" : `Qdrant took the write: ${res.status}`;
  return "Done";
}

// ---------- copy and export ----------

/** Points as Qdrant sent them, as a JSON array or one per line, then the table's CSV and Markdown */
export const QD_DOCS: DocFormats = {
  noun: "point",
  list: [
    { name: "JSON", ext: "json", docs: (p) => JSON.stringify(p, null, 2) + "\n" },
    { name: "JSONL", ext: "jsonl", docs: (p) => p.map((x) => JSON.stringify(x) + "\n").join("") },
    { name: "CSV", ext: "csv" },
    { name: "Markdown table", ext: "md" },
  ],
};
