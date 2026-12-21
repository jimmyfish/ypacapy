/**
 * The JSON view's document logic (components/DocCards.tsx): which fields fold, a scalar in mongosh's or JSON's words,
 * and Example from fields. Nothing here reads or writes the database.
 */
import { fieldsOf, shellInline, typeOf } from "./bson";
import { EDIT_TYPES, newField, type Field } from "./docEdit";

export const isContainer = (f: Field) => f.type === "object" || f.type === "array";
/** the fields not removed in the editor */
export const live = (fs: Field[] | undefined) => (fs ?? []).filter((k) => !k.removed);

const hex24 = () => Array.from({ length: 24 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
/** an empty value of each type, as the editor holds it (Example from fields) */
const EMPTY: Partial<Record<Field["type"], () => string>> = {
  string: () => "",
  int32: () => "0",
  int64: () => "0",
  double: () => "0",
  decimal128: () => "0",
  bool: () => "false",
  date: () => new Date().toISOString(),
  objectId: hex24,
};

const escStr = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}'`;

/** a scalar in mongosh's words, from the draft (what is shown when not editing); json: as JSON writes it (Elasticsearch) */
export function scalarText(f: Field, json?: boolean): string {
  if (f.locked !== undefined) return f.locked;
  if (json) return f.type === "string" ? JSON.stringify(f.text) : f.type === "null" ? "null" : f.text;
  if (f.orig && f.orig.type === f.type && f.orig.text === f.text && typeOf(f.orig.value) === f.type) return shellInline(f.orig.value);
  switch (f.type) {
    case "string":
      return escStr(f.text);
    case "int64":
      return `Long('${f.text}')`;
    case "decimal128":
      return `Decimal128('${f.text}')`;
    case "objectId":
      return `ObjectId('${f.text}')`;
    case "date":
      return `ISODate('${f.text}')`;
    case "null":
      return "null";
    default:
      return f.text;
  }
}

/**
 * Example from fields: the paths and types the Fields tab lists (from the documents on this page; nothing is
 * read), as a document with an empty value of each field's type. An array of objects gets one object; _id is
 * left to the server. A field's first type seen wins, null only when it is all there was. fields: how many paths.
 */
export function exampleDraft(docs: unknown[]): { draft: Field[]; fields: number } {
  const fields = fieldsOf(docs);
  type Node = { type?: string; kids: Map<string, Node> };
  const root: Node = { kids: new Map() };
  for (const { path, types } of fields) {
    if (path === "_id") continue;
    const t = types.split(", ").find((x) => x !== "null") ?? "null";
    let at = root;
    path.split(".").forEach((p, i, parts) => {
      if (!at.kids.has(p)) at.kids.set(p, { kids: new Map() });
      at = at.kids.get(p)!;
      if (i === parts.length - 1) at.type = t;
      else if (at.type === "array of object") {
        if (!at.kids.has("0")) at.kids.set("0", { type: "object", kids: new Map() });
        at = at.kids.get("0")!;
      }
    });
  }
  const make = (key: string, n: Node): Field => {
    const raw = n.type === "array of object" ? "array" : (n.type ?? "object");
    // a type the editor cannot write (binary, regex…) starts as null
    const type = ((EDIT_TYPES as readonly string[]).includes(raw) ? raw : "null") as Field["type"];
    const f = { ...newField(key), type, text: EMPTY[type]?.() ?? "" };
    if (type === "object" || type === "array") f.kids = [...n.kids].map(([k, c]) => make(k, c));
    return f;
  };
  return { draft: [...root.kids].map(([k, n]) => make(k, n)), fields: fields.length };
}
