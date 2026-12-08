import "./DocCards.css";
import { useMemo, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { useStore } from "../store";
import { fieldsOf, shellInline, shellKey, shellPretty, typeOf } from "../lib/bson";
import {
  EDIT_TYPES,
  TYPE_LABEL,
  asNew,
  changeCount,
  deleteCommand,
  firstInvalid,
  insertCommand,
  invalid,
  newField,
  retype,
  toDraft,
  touched,
  uncopyable,
  updateCommand,
  updateOf,
  type Field,
} from "../lib/docEdit";
import { copyText } from "../lib/copyText";
import { ShellText } from "./ResultCells";
import { Check, ChevronRight, ChevronsDownUp, ChevronsUpDown, CirclePlus, Copy, CopyPlus, Lock, Pencil, Shredder, Undo2, WandSparkles, ico } from "./Icon";
import { isMod, keyLabel } from "../lib/platform";

/**
 * MongoDB's JSON view, as Compass shows it: a card per document, a line per field. Objects and arrays fold
 * (closed at first; a click anywhere on the line opens one); a closed one says what it is and how big, with a
 * faint peek inside. With `edit` (a collection tab) a card is edited in place, duplicated, or deleted: the change
 * is one updateOne / insertOne / deleteOne on the document's _id, run through the write guard (lib/docEdit.ts).
 */
export interface DocEdit {
  tabId: string;
  collection: string;
  /** the projection hides fields: a duplicate copies only what is on screen */
  projected: boolean;
}

/** at: the document's index; -1 is a new document added at the top. note: what a new card says it is */
type Mode = { kind: "edit" | "del" | "new"; at: number; draft: Field[]; err?: string; busy?: boolean; focus?: string; note?: string; blank?: boolean };

const isContainer = (f: Field) => f.type === "object" || f.type === "array";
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
const live = (fs: Field[] | undefined) => (fs ?? []).filter((k) => !k.removed);

/** a closed object: Object and its field names; a closed array: Array (n) and its first values */
function Peek({ f, json }: { f: Field; json?: boolean }) {
  const kids = live(f.kids);
  const peek =
    f.type === "array"
      ? kids.map((k) => (isContainer(k) ? (k.type === "array" ? `[…]` : `{ ${live(k.kids).map((x) => x.key).join(", ")} }`) : scalarText(k, json))).join(", ")
      : kids.map((k) => k.key).join(", ");
  return (
    <>
      <span className="jv-kind">{f.type === "array" ? `Array (${kids.length})` : "Object"}</span>
      {peek && <span className="jv-peek">{peek}</span>}
    </>
  );
}

/** a scalar in mongosh's words, from the draft (what is shown when not editing); json: as JSON writes it (Elasticsearch) */
function scalarText(f: Field, json?: boolean): string {
  if (f.locked !== undefined) return f.locked;
  if (json) return f.type === "string" ? JSON.stringify(f.text) : f.type === "null" ? "null" : f.text;
  if (f.orig && f.orig.type === f.type && f.orig.text === f.text && typeOf(f.orig.value) === f.type) return shellInline(f.orig.value);
  switch (f.type) {
    case "string":
      return `'${f.text}'`;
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

/** an editable value: the type's wrapper around a box as wide as its text */
const WRAP: Partial<Record<Field["type"], [string, string]>> = { string: ["'", "'"], int64: ["Long('", "')"], decimal128: ["Decimal128('", "')"], objectId: ["ObjectId('", "')"], date: ["ISODate('", "')"] };

/**
 * adding: an empty new document is open at the top (the toolbar's Add document); onAdding(false) says it closed
 * (Cancel, Escape). The page keeps this list up for it even when the page has no documents. A new page remounts the
 * cards (the caller's key), which closes it with everything else open.
 */
/** json: plain JSON documents (Elasticsearch), shown and copied as JSON writes them, not as mongosh does */
/** extra: more on each card (Qdrant: Find similar and Delete point in the toolbar, a row per vector under the
 *  fields); noun: what a card is called (point) */
export interface CardExtra {
  acts?: (at: number) => ReactNode;
  /** after Copy: a delete */
  last?: (at: number) => ReactNode;
  rows?: (at: number) => ReactNode;
  noun?: string;
}
export function DocCards({ docs, label, edit, adding = false, onAdding, json, extra }: { docs: unknown[]; label: string; edit?: DocEdit; adding?: boolean; onAdding?: (on: boolean) => void; json?: boolean; extra?: CardExtra }) {
  const st = useStore.getState();
  const drafts = useMemo(() => docs.map(toDraft), [docs]);
  // open objects and arrays, by document and field path; the caller remounts this for a new page, which closes them
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Add document: an empty new document at the top, from the first draw when the cards mount for it
  const blank = (): Mode => {
    const f = newField("field");
    return { kind: "new", at: -1, draft: [f], focus: f.id, blank: true, note: "New document, not inserted yet" };
  };
  const [mode, setMode] = useState<Mode | null>(() => (adding && edit ? blank() : null));
  // adding turned on while these cards are up: the new document opens in place of whatever was open
  const [wasAdding, setWasAdding] = useState(adding);
  if (adding !== wasAdding) {
    setWasAdding(adding);
    if (adding && edit) setMode(blank());
  }
  /** Cancel or Escape: the card goes back to how it reads; the new document at the top closing tells the page */
  const close = () => {
    if (mode?.kind === "new" && mode.at === -1) onAdding?.(false);
    setMode(null);
  };
  const [copied, setCopied] = useState<number | null>(null);

  // Opening slides (styles: .jv-kids). Nested fields mount on first open and stay; one never opened is not drawn,
  // so a long array costs nothing until it is. A first open mounts closed, then opens on the next frame, so it
  // slides too.
  const fold = (keys: string[], value: boolean) => {
    setOpen((o) => ({ ...o, ...Object.fromEntries(keys.map((k) => [k, value && !(k in o) ? false : value])) }));
    if (value) requestAnimationFrame(() => requestAnimationFrame(() => setOpen((o) => ({ ...o, ...Object.fromEntries(keys.map((k) => [k, true])) }))));
  };

  const put = (fn: (fs: Field[]) => Field[]) => setMode((m) => (m ? { ...m, draft: fn(m.draft), err: undefined } : m));
  const change = (id: string, fn: (f: Field) => Field | null) =>
    put(function walk(fs: Field[]): Field[] {
      return fs.flatMap((f) => {
        if (f.id === id) {
          const n = fn(f);
          return n ? [n] : [];
        }
        return f.kids ? [{ ...f, kids: walk(f.kids) }] : [f];
      });
    });
  const origOf = (fs: Field[], id: string): Field | undefined => {
    for (const f of fs) {
      if (f.id === id) return f;
      const k = f.kids && origOf(f.kids, id);
      if (k) return k;
    }
  };

  const start = (kind: Mode["kind"], at: number, focus?: string) => {
    const d = drafts[at];
    setMode({ kind, at, focus, draft: kind === "new" ? asNew(d) : d.map((f) => ({ ...f })) });
  };
  const doc = (i: number) => docs[i] as Record<string, unknown>;
  const noun = extra?.noun ?? "document";
  const idOf = (i: number) => doc(i)?._id;

  async function send() {
    if (!mode || !edit || mode.busy) return;
    const id = idOf(mode.at);
    const [cmd, what] =
      mode.kind === "del"
        ? [deleteCommand(edit.collection, id), { help: `It deletes 1 document from ${edit.collection}.`, label: "Delete" }]
        : mode.kind === "new"
          ? [insertCommand(edit.collection, mode.draft), { help: `It adds 1 document to ${edit.collection}.`, label: "Insert", safe: true }]
          : [updateCommand(edit.collection, id, mode.draft), { help: `It changes 1 document in ${edit.collection}.`, label: "Update" }];
    setMode((m) => m && { ...m, busy: true, err: undefined });
    const err = await st.writeDoc(edit.tabId, cmd, what);
    // null: written, and the page is read again (which closes the card); undefined: the ask was cancelled
    setMode((m) => m && { ...m, busy: false, err: err ?? undefined });
  }

  const onKey = (e: KeyboardEvent) => {
    if (!mode) return;
    if (e.key === "Enter" && isMod(e)) {
      e.preventDefault();
      e.stopPropagation();
      if (canSend) void send();
    } else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
      e.preventDefault();
      (e.target as HTMLElement).blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  const bad = mode && mode.kind !== "del" ? firstInvalid(mode.draft) : null;
  const n = mode?.kind === "edit" ? changeCount(mode.draft) : 0;
  const blocked = mode?.kind === "new" ? uncopyable(mode.draft) : mode?.kind === "edit" ? uncopyable(updateOf(mode.draft).whole) : null;
  const canSend = !!mode && !mode.busy && !bad && !blocked && (mode.kind !== "edit" || n > 0);

  // one line of a field, and its children when open
  // plain functions, not components: a component made inside this one would remount on every keystroke
  function line(f: Field, depth: number, path: string, at: number, editing: boolean, inArray: boolean, fresh: boolean): ReactNode {
    const key = `${at}:${path}`;
    const kids = live(f.kids);
    const folds = isContainer(f) && (kids.length > 0 || editing);
    const isOpen = folds && !!open[key];
    const fixedId = depth === 0 && f.key === "_id";
    const canEdit = editing && !fixedId && f.locked === undefined && !f.removed;
    const err = editing ? invalid(f) : null;
    const toggle = () => folds && fold([key], !open[key]);
    const changed = editing && !fresh && !!f.orig && !f.removed && (f.orig.key !== f.key || f.orig.type !== f.type || (!f.kids && f.orig.text !== f.text));
    const orig = mode ? origOf(drafts[mode.at] ?? [], f.id) : undefined;

    let value: ReactNode;
    if (fixedId && mode?.kind === "new" && editing) value = <span className="jv-newid">new ObjectId, made on insert</span>;
    else if (isContainer(f)) value = kids.length ? <Peek f={f} json={json} /> : <span className="jp">{f.type === "array" ? "[]" : "{}"}</span>;
    else if (canEdit && f.type !== "null") {
      const [pre, post] = WRAP[f.type] ?? ["", ""];
      value = (
        <>
          {pre && <span className={f.type === "string" ? "js" : "jf"}>{pre}</span>}
          <input
            className={`jv-in ${f.type === "string" ? "js" : f.type === "bool" ? "jn" : /^(int|double|decimal)/.test(f.type) ? "jnum" : "js"}`}
            style={{ width: `${Math.max(2, f.text.length + 1)}ch` }}
            value={f.text}
            spellCheck={false}
            autoFocus={mode?.focus === f.id}
            aria-label={`${f.key}, ${TYPE_LABEL[f.type]}`}
            aria-invalid={err ? true : undefined}
            title={err ?? undefined}
            onChange={(e) => change(f.id, (x) => ({ ...x, text: e.target.value }))}
          />
          {post && <span className={f.type === "string" ? "js" : "jf"}>{post}</span>}
        </>
      );
    } else value = <ShellText s={scalarText(f, json)} />;

    return (
      <div key={f.id} className={`jv-node${f.removed ? " jv-del" : ""}`}>
        <div
          className={`jv-row${changed ? " jv-chg" : ""}${editing && !f.orig && !fresh ? " jv-new" : ""}${folds ? " jv-folds" : ""}`}
          style={{ ["--d" as string]: depth }}
          data-fid={f.id}
          onClick={(e) => {
            // a click anywhere on a foldable line folds it, but not on a control or after selecting text
            if ((e.target as HTMLElement).closest("input, select, button:not(.jv-caret)") || String(getSelection())) return;
            toggle();
          }}
          onDoubleClick={(e) => {
            if (!edit || mode || fixedId || f.locked !== undefined || isContainer(f) || f.type === "null") return;
            e.preventDefault();
            start("edit", at, f.id);
          }}
        >
          {folds ? (
            // its click (mouse, Enter or Space) reaches the line, which folds; a handler here too would fold twice
            <button type="button" className="jv-caret" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} ${f.key}`}>
              <ChevronRight {...ico} />
            </button>
          ) : (
            <span className="jv-caret-sp" />
          )}
          {canEdit && !inArray ? (
            <input
              className="jv-in jv-k"
              style={{ width: `${Math.max(2, f.key.length + 1)}ch` }}
              value={f.key}
              spellCheck={false}
              aria-label="Field name"
              onChange={(e) => change(f.id, (x) => ({ ...x, key: e.target.value }))}
            />
          ) : (
            <span className={`jv-k${inArray ? " jv-idx" : ""}`}>{f.key}</span>
          )}
          <span className="jp">:</span>
          <span className="jv-v">{value}</span>
          {editing && (
            <span className="jv-tools">
              {fixedId ? (
                <span className="jv-lock">
                  <Lock {...ico} />
                  {mode?.kind === "new" ? "set by the server" : "_id is fixed"}
                </span>
              ) : f.locked !== undefined ? (
                <>
                  <span className="jv-lock" title="Capy leaves this value just as it is">
                    <Lock {...ico} />
                    {TYPE_LABEL[f.type]}
                  </span>
                  {removeUndo(f, orig, fresh)}
                </>
              ) : (
                <>
                  {isContainer(f) && !f.removed && (
                    <button
                      type="button"
                      className="icon-btn"
                      title={f.type === "array" ? "Add an item" : "Add a field inside"}
                      aria-label={f.type === "array" ? `Add an item to ${f.key}` : `Add a field to ${f.key}`}
                      onClick={() => {
                        const add = newField(f.type === "array" ? String(kids.length) : "field");
                        change(f.id, (x) => ({ ...x, kids: [...(x.kids ?? []), add] }));
                        fold([key], true);
                        setMode((m) => m && { ...m, focus: add.id });
                      }}
                    >
                      <CirclePlus {...ico} />
                    </button>
                  )}
                  <select
                    className="jv-type"
                    aria-label={`Type of ${f.key}`}
                    value={f.type}
                    disabled={f.removed}
                    onChange={(e) => change(f.id, (x) => retype(x, e.target.value as Field["type"]))}
                  >
                    {EDIT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                  {removeUndo(f, orig, fresh)}
                </>
              )}
            </span>
          )}
        </div>
        {folds && key in open && (
          <div className={`jv-kids${isOpen ? " open" : ""}`}>
            <div className="jv-kids-in">{(f.kids ?? []).map((k) => line(k, depth + 1, `${path}.${k.orig?.key ?? k.id}`, at, editing, f.type === "array", fresh))}</div>
          </div>
        )}
      </div>
    );
  }

  // remove (shredder) and its undo; a field added here just goes
  function removeUndo(f: Field, orig: Field | undefined, fresh: boolean): ReactNode {
    const undoable = !fresh && f.orig && (f.removed || touched(f));
    return (
      <>
        {!fresh && (
          <button
            type="button"
            className="icon-btn jv-undo"
            title="Undo this change"
            aria-label={`Undo the change to ${f.orig?.key ?? f.key}`}
            style={{ visibility: undoable ? "visible" : "hidden" }}
            onClick={() => orig && change(f.id, () => orig)}
          >
            <Undo2 {...ico} />
          </button>
        )}
        {!f.removed && (
          <button type="button" className="icon-btn jv-rm" title="Remove this field" aria-label={`Remove ${f.key}`} onClick={() => change(f.id, (x) => (x.orig && !fresh ? { ...x, removed: true } : null))}>
            <Shredder {...ico} />
          </button>
        )}
      </>
    );
  }

  // ⌘C over a selection. Inside one value: the text as selected (an ObjectId's hex). Over an object's or array's
  // line, or over several lines: the fields themselves, as the Copy button writes them, each line's whole value even
  // when it's folded; when the lines are all of one object's fields, that object. A card being edited copies as is.
  function onCopy(e: ClipboardEvent<HTMLElement>, at: number, fields: Field[], editing: boolean) {
    const sel = getSelection();
    if (editing || !sel?.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!e.currentTarget.contains(range.commonAncestorContainer)) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(".jv-row[data-fid]")].filter((r) => range.intersectsNode(r));
    if (!rows.length) return;
    const nodeOf = (r: HTMLElement) => r.parentElement as HTMLElement;
    const up = (n: HTMLElement) => n.parentElement?.closest<HTMLElement>(".jv-node") ?? null;
    const rowOf = (n: HTMLElement) => n.querySelector<HTMLElement>(":scope > .jv-row");
    const fieldOf = (r: HTMLElement | null) => (r ? origOf(fields, r.dataset.fid ?? "") : undefined);
    const touched = new Set(rows.map(nodeOf));
    // the lines whose own object or array isn't selected too: that one carries them
    const top = rows.filter((r) => {
      for (let p = up(nodeOf(r)); p; p = up(p)) if (touched.has(p)) return false;
      return true;
    });
    const first = fieldOf(top[0]);
    if (!first || (top.length === 1 && rows.length === 1 && !isContainer(first))) return;
    const text = (v: unknown) => (json ? JSON.stringify(v, null, 2) : shellPretty(v));
    const parentOf = (r: HTMLElement) => {
      const p = up(nodeOf(r));
      return p ? fieldOf(rowOf(p)) : null;
    };
    const named = (r: HTMLElement) => {
      const f = fieldOf(r);
      if (!f) return "";
      return parentOf(r)?.type === "array" ? text(f.orig?.value) : `${json ? JSON.stringify(f.key) : shellKey(f.key)}: ${text(f.orig?.value)}`;
    };
    let out: string;
    if (top.length === 1) {
      const v = top[0].querySelector(".jv-v");
      out = v?.contains(range.startContainer) && v.contains(range.endContainer) ? text(first.orig?.value) : named(top[0]);
    } else {
      const parents = new Set(top.map((r) => up(nodeOf(r))));
      const [only] = parents;
      const parent = parents.size === 1 ? (only ? fieldOf(rowOf(only)) : null) : undefined;
      const all = parent === null ? live(fields).length : parent ? live(parent.kids).length : -1;
      out = top.length === all ? text(parent ? parent.orig?.value : docs[at]) : top.map(named).join(",\n");
    }
    e.preventDefault();
    e.clipboardData.setData("text/plain", out);
  }

  // Example from fields: the paths and types the Fields tab lists (from the documents on this page; nothing is
  // read), as a document with an empty value of each field's type. An array of objects gets one object; _id is
  // left to the server. A field's first type seen wins, null only when it is all there was.
  function example() {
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
    const draft = [...root.kids].map(([k, n]) => make(k, n));
    setMode((m) => m && { ...m, draft, blank: false, focus: undefined, note: `Example from the ${fields.length} fields on this page, not inserted yet` });
    fold(containers(draft, "", -1), true);
  }

  const containers = (fs: Field[], base: string, at: number): string[] =>
    fs.flatMap((f) => {
      const p = `${base}.${f.orig?.key ?? f.id}`;
      return isContainer(f) && live(f.kids).length ? [`${at}:${p}`, ...containers(f.kids ?? [], p, at)] : [];
    });

  function card(at: number, fresh: boolean): ReactNode {
    const mine = mode && mode.at === at && (mode.kind === "new") === fresh ? mode : null;
    const editing = !!mine && mine.kind !== "del";
    const fields = mine ? mine.draft : drafts[at];
    const all = containers(fields, "", at);
    const allOpen = all.length > 0 && all.every((k) => open[k]);
    const hasId = idOf(at) !== undefined;
    const noId = "The projection leaves _id out, so this document can't be picked out to change";
    return (
      <article key={fresh ? `new${at}` : `doc${at}`} className="jv-doc" data-mode={mine?.kind} aria-label={fresh ? "New document, a copy" : `${noun[0].toUpperCase()}${noun.slice(1)} ${at + 1}`} onKeyDown={onKey} onCopy={(e) => onCopy(e, at, fields, editing)}>
        {!mine && (
          <div className="jv-acts" role="toolbar" aria-label={`${noun[0].toUpperCase()}${noun.slice(1)} ${at + 1}`}>
            <button
              type="button"
              className="icon-btn"
              title={allOpen ? "Collapse all" : "Expand all"}
              aria-label={allOpen ? "Collapse all" : "Expand all"}
              disabled={!all.length}
              onClick={() => fold(all, !allOpen)}
            >
              {allOpen ? <ChevronsDownUp {...ico} /> : <ChevronsUpDown {...ico} />}
            </button>
            {edit && (
              <>
                <button type="button" className="icon-btn" title={hasId ? "Edit document" : noId} aria-label="Edit document" disabled={!hasId || !!mode} onClick={() => start("edit", at)}>
                  <Pencil {...ico} />
                </button>
                <button type="button" className="icon-btn" title="Duplicate document" aria-label="Duplicate document" disabled={!!mode} onClick={() => start("new", at)}>
                  <CopyPlus {...ico} />
                </button>
              </>
            )}
            {extra?.acts?.(at)}
            <button
              type="button"
              className="icon-btn"
              title={copied === at ? "Copied" : `Copy ${noun}`}
              aria-label={`Copy ${noun}`}
              onClick={() =>
                void copyText(json ? JSON.stringify(docs[at], null, 2) : shellPretty(docs[at]), `the ${noun}`).then((ok) => {
                  if (!ok) return;
                  setCopied(at);
                  setTimeout(() => setCopied((c) => (c === at ? null : c)), 1200);
                })
              }
            >
              {copied === at ? <Check {...ico} /> : <Copy {...ico} />}
            </button>
            {extra?.last?.(at)}
            {edit && (
              <button type="button" className="icon-btn jv-danger" title={hasId ? "Delete document" : noId} aria-label="Delete document" disabled={!hasId || !!mode} onClick={() => setMode({ kind: "del", at, draft: drafts[at] })}>
                <Shredder {...ico} />
              </button>
            )}
          </div>
        )}
        <div className="jv-body">
          {fields.map((f) => line(f, 0, `.${f.orig?.key ?? f.id}`, at, editing, false, fresh))}
          {!fresh && extra?.rows?.(at)}
        </div>
        {editing && (
          <button
            type="button"
            className="btn btn--quiet jv-add"
            onClick={() => {
              const add = newField(`field${mine!.draft.filter((f) => !f.orig).length + 1}`);
              setMode((m) => m && { ...m, draft: [...m.draft, add], focus: add.id });
            }}
          >
            <CirclePlus {...ico} />
            Add field
          </button>
        )}
        {mine && (
          <div className="jv-foot">
            <span className={`jv-msg${mine.err || bad || blocked ? " err" : ""}`} role="status">
              {mine.err ??
                (bad ? bad[1] : blocked) ??
                (mine.kind === "del"
                  ? "Delete this document?"
                  : mine.kind === "new"
                    ? (mine.note ??
                      (edit?.projected ? "Copy, not inserted yet. Only the fields on screen are copied: the projection hides some" : "Copy, not inserted yet"))
                    : n
                      ? `${n} change${n > 1 ? "s" : ""}, not sent yet`
                      : "Nothing changed yet")}
            </span>
            {mine.kind === "new" && mine.blank && (
              <button type="button" className="btn btn--quiet jv-example" title="Fill in the fields this page shows (its Fields tab), each with an empty value of its type. Nothing is read." onClick={example}>
                <WandSparkles {...ico} />
                Example from fields
              </button>
            )}
            <button type="button" className="btn" disabled={mine.busy} onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${mine.kind === "del" ? "btn--danger" : "btn--primary"}`}
              disabled={!canSend}
              aria-busy={mine.busy || undefined}
              title={`${mine.kind === "del" ? "Delete" : mine.kind === "new" ? "Insert" : "Update"}  ${keyLabel("⌘↵")}`}
              onClick={() => void send()}
            >
              {mine.busy && <span className="spinner" />}
              {mine.kind === "del" && <Shredder {...ico} />}
              {mine.kind === "del" ? "Delete" : mine.kind === "new" ? "Insert" : "Update"}
            </button>
          </div>
        )}
      </article>
    );
  }

  return (
    <div className="jv-list" tabIndex={0} aria-label={label}>
      {mode?.kind === "new" && mode.at === -1 && card(-1, true)}
      {docs.flatMap((_, i) => [card(i, false), mode?.kind === "new" && mode.at === i ? card(i, true) : null])}
    </div>
  );
}
