import "./ResultGrid.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isDyType, kindOf, type Kind } from "../lib/cells";
import { api, errText } from "../lib/api";
import { copyText } from "../lib/copyText";
import { useModKey } from "../lib/useRunKey";
import { NO_EDITS, applied, dyCheck, dyKeyNote, dyLock, editCount, editPlan, editSummary, type CellDone, type EditTarget, type Edits } from "../lib/edit";
import { editsAt, useStore } from "../store";
import type { Approval, ColMeta, DocFormat, DocFormats, ResultSet, RunOutcome } from "../types";
import { CellEditor, GridRow } from "./ResultCells";
import { DocsActions, MenuButton, TABLE_DOCS, renderFormat } from "./ResultExport";
import { PointerMenu, SEP, type MenuItem } from "./PointerMenu";
import { EnumEditor } from "./EnumEditor";
import { SaveFailure, type SaveError } from "./SaveFailure";
import { Toolbar } from "./ResultTools";
import { ArrowDown, ArrowUp, ArrowUpDown, Braces, Brackets, CalendarClock, CircleAlert, CircleDot, CircleSlash, Columns3, Copy, Hash, IdCard, KeyRound, Link, Lock, Plus, Shredder, ToggleLeft, Type, Undo2, icoC, ico } from "./Icon";
import { isMod, keyLabel } from "../lib/platform";

export interface ColKey {
  primary?: boolean;
  references?: string | null;
}

/** a key of more columns than this is not frozen */
const MAX_PINNED = 4;
/** narrowest a frozen column gets in a small window; below it nothing is frozen */
const MIN_PIN_W = 80;

const TYPE_ICON: Record<Kind, typeof Hash> = { num: Hash, ts: CalendarClock, bool: ToggleLeft, json: Braces, bytes: Type, text: Type, oid: IdCard, doc: Braces, arr: Brackets };
/** DynamoDB's types read as the other engines' do: N a number, M braces, L and the sets brackets, BOOL the toggle */
const dyIcon = (t: string): typeof Hash => (/^N\b/.test(t) ? Hash : /^M\b/.test(t) ? Braces : /^(L|SS|NS|BS)\b/.test(t) ? Brackets : /^BOOL\b/.test(t) ? ToggleLeft : /^NULL\b/.test(t) ? CircleSlash : Type);
/** without one key; an emptied inner record goes too */
function dropIn<T>(m: Record<number, Record<number, T>> | undefined, r: number, c: number): Record<number, Record<number, T>> | undefined {
  if (!m?.[r] || !(c in m[r])) return m;
  const row = { ...m[r] };
  delete row[c];
  const out = { ...m };
  if (Object.keys(row).length) out[r] = row;
  else delete out[r];
  return out;
}

/** Where the grid's edits go, and what to do once they are saved. */
export interface GridEdit {
  /** the table behind the rows; a string says why they cannot be edited; null while the table is being read */
  target: EditTarget | string | null;
  connId: string;
  connName: string;
  database: string;
  /** where the store keeps the unsaved edits: the tab and its result set (editsAt) */
  tabId: string;
  setIdx: number;
  /** the rows as they are after a save */
  onSaved: (set: ResultSet) => void;
  /**
   * writes the changes itself instead of the SQL transaction (a Redis hash's HSET and HDEL). Resolves to the error
   * to show, null when they were written, undefined when the write guard's ask was cancelled.
   */
  save?: (base: ResultSet, edits: Edits) => Promise<string | null | undefined>;
  /** why a cell cannot be edited (beyond the target's columns), or null */
  lockCell?: (r: number, c: number) => string | null;
  /** the Save button's tooltip */
  saveTitle?: string;
  /** what a row is called in the right-click menu (a hash's "field"); and whether its values can be NULL */
  rowWord?: string;
  noNull?: boolean;
}

/**
 * The result grid: values read by their column type, a cell is the unit (click or arrow keys), the inspector
 * under the grid holds the selected cell's full value. A head sorts the rows already on screen (no new query),
 * unless the caller takes the click (onOrderBy: a table tab reads its rows again with order by). There is no
 * row-number column: a number beside the rows read as a value (beside id, as the id); the inspector says which
 * row. When the rows come from one table with its primary
 * key, a double-click (or Enter, or typing) edits a cell; changes stay on screen (green, deleted rows red)
 * until Save (⌘S) writes them in one transaction, or Revert drops them.
 */
/**
 * pager: before Columns, Copy and Export (paging | actions). trail: after them, at the toolbar's right end. The
 * toolbar goes on the pane's subtabs line when the pane has one (ResultTools' ToolbarSlot).
 */
/** formats: the results' own (MongoDB's, whose cells read from its documents); else the table's, from the rows */
export function ResultGrid({ set, keys, label, exportName, lead, pager, trail, foot, edit, orderBy, onOrderBy, formats: own }: { set: ResultSet; formats?: DocFormats; keys?: Record<string, ColKey>; label: string; exportName: string; lead?: ReactNode; pager?: ReactNode; trail?: ReactNode; foot?: ReactNode; edit?: GridEdit; orderBy?: { col: string; desc?: boolean }; onOrderBy?: (col: string) => void }) {
  const kinds = useMemo(() => set.columns.map((c) => kindOf(c.type)), [set]);
  const target = edit?.target && typeof edit.target === "object" ? edit.target : null;
  // DynamoDB: items edited as PartiQL (lib/edit.ts); and, edited or not, its results' look: absent attributes hatched,
  // its type tags' icons, the partition and sort keys marked
  const dy = target?.engine === "dynamodb";
  const dyLook = dy || set.columns.some((c) => c.key) || (set.columns.length > 0 && set.columns.every((c) => isDyType(c.type)));

  // The primary key's columns, in SELECT order, are drawn first and stay on screen while the rest scrolls.
  // Only the drawing order changes: a column keeps its index everywhere else (selection, edits, copy, export).
  // No known key (a join, a group by, a table without one, the key not selected): nothing is frozen.
  const pk = useMemo(() => set.columns.map((c, i) => (keys?.[c.name]?.primary || target?.pk.includes(i) ? i : -1)).filter((i) => i >= 0), [set.columns, keys, target]);
  const view = useMemo(() => [...pk, ...set.columns.map((_, i) => i).filter((i) => !pk.includes(i))], [set.columns, pk]);
  const pins = useMemo(() => {
    const m: Record<number, string> = {};
    if (pk.length <= MAX_PINNED)
      pk.forEach((c, k) => {
        m[c] = `pin-${k}${k === pk.length - 1 ? " pin-last" : ""}`;
      });
    return m;
  }, [pk]);

  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [sel, setSel] = useState<{ r: number; c: number } | null>(() => (set.rows.length && set.columns.length ? { r: 0, c: view[0] } : null));
  const [ctx, setCtx] = useState<{ x: number; y: number; r: number; c: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const showToast = useStore((s) => s.showToast);

  // ---- editing ----
  const edits = useStore((s) => (edit ? editsAt(s, edit.tabId, edit.setIdx) : undefined)) ?? NO_EDITS;
  const pending = editCount(edits);
  /** r: index into set.rows */
  const [editing, setEditing] = useState<{ r: number; c: number; draft: string; orig: string | null } | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const [saving, setSaving] = useState(false);
  /** the last save's error; row: the row (index into set.rows) whose statement failed, when the error names one */
  const [saveErr, setSaveErr] = useState<{ err: SaveError; row: number | null } | null>(null);
  const failWith = (err: SaveError, row: number | null = null) => setSaveErr({ err, row });

  // DynamoDB: new items come after the page's rows, as rows.length + k, in the order they were added
  const addedN = edits.added?.length ?? 0;
  // display order: indexes into set.rows (and the new items after them)
  const order = useMemo(() => {
    const extra = Array.from({ length: addedN }, (_, k) => set.rows.length + k);
    const idx = set.rows.map((_, i) => i);
    if (!sort || onOrderBy) return [...idx, ...extra];
    const { col, dir } = sort;
    const num = kinds[col] === "num";
    const key = (i: number) => {
      const v = set.rows[i][col];
      if (v === null || set.missing?.[i]?.[col]) return null;
      if (num) {
        const n = Number(v);
        return Number.isNaN(n) ? v : n;
      }
      return v;
    };
    return idx.sort((a, b) => {
      const p = key(a);
      const q = key(b);
      if (p === null) return q === null ? 0 : 1;
      if (q === null) return -1;
      const r = typeof p === "number" && typeof q === "number" ? p - q : String(p).localeCompare(String(q), undefined, { numeric: true });
      return r * dir;
    }).concat(extra);
  }, [set, sort, kinds, onOrderBy, addedN]);

  // a new result (other columns) starts over; the same one after a save keeps its sort and place
  useEffect(() => {
    setSort(null);
    setSel(set.rows.length && set.columns.length ? { r: 0, c: view[0] } : null);
  }, [set.columns]);
  useEffect(() => {
    setEditing(null);
    setSaveErr(null);
    setSel((s) => (s && set.rows.length ? { r: Math.min(s.r, set.rows.length - 1), c: s.c } : null));
  }, [set]);
  // every change dropped one by one: nothing is left to fail
  useEffect(() => {
    if (!pending) setSaveErr(null);
  }, [pending]);

  // keep the selected cell in view
  useEffect(() => {
    if (!sel || !wrap.current) return;
    const td = wrap.current.querySelector(`tbody tr:nth-child(${sel.r + 1}) td[data-c="${sel.c}"]`);
    (td as HTMLElement | null)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sel]);

  /** a cell's value as shown: the edit if there is one */
  const cur = (r: number, c: number): string | null | undefined => {
    if (r >= set.rows.length) return edits.added?.[r - set.rows.length]?.[c];
    const e = edits.cells[r];
    if (e && c in e) return e[c];
    // MongoDB: the value itself, in mongosh across lines; a missing field has none
    if (own?.cell && set.docs) return own.cell(set, r, c);
    return set.rows[r]?.[c];
  };
  const value = sel ? cur(order[sel.r], sel.c) : undefined;
  /** no value: the document has no such field, the item no such attribute (unless one was just set) */
  const missingAt = (r: number, c: number) => (r >= set.rows.length ? !(c in (edits.added?.[r - set.rows.length] ?? {})) : !!set.missing?.[r]?.[c] && !(edits.cells[r] && c in edits.cells[r]));
  /** DynamoDB: an attribute marked to remove */
  const removedAt = (r: number, c: number) => !!edits.removed?.[r]?.[c];
  const selMissing = sel ? missingAt(order[sel.r], sel.c) || removedAt(order[sel.r], sel.c) : false;
  const formats = own ?? TABLE_DOCS;
  /** rows (indexes into set.rows) in a copy or export format; an engine's own come from the documents */
  const renderAny = (f: DocFormat, idx: number[]) => renderFormat(f, set, idx);

  const putEdits = (e: Edits) => edit && useStore.getState().setEdits(edit.tabId, edit.setIdx, e);
  const latest = () => (edit ? editsAt(useStore.getState(), edit.tabId, edit.setIdx) : undefined) ?? NO_EDITS;
  /** why a cell cannot be edited, or null */
  const lockedWhy = (r: number, c: number): string | null => {
    if (!edit) return "These rows cannot be edited.";
    if (edit.target === null) return "Still reading the table's columns; try again in a moment.";
    if (typeof edit.target === "string") return edit.target;
    if (edit.target.cols[c] === null) return edit.save ? `${set.columns[c].name} can't be changed here.` : `${set.columns[c].name} is not a plain column of the table, so it cannot be edited.`;
    if (latest().deleted[r]) return "This row is marked for deletion. Restore it to edit it.";
    if (dy) {
      const why = dyLock(edit.target, set, r, c);
      if (why) return why;
    }
    return edit.lockCell?.(r, c) ?? null;
  };
  const setCell = (r: number, c: number, v: string | null) => {
    const e = latest();
    const n = set.rows.length;
    if (r >= n) {
      const added = [...(e.added ?? [])];
      added[r - n] = { ...added[r - n], [c]: v };
      putEdits({ ...e, added });
      return;
    }
    const row = { ...(e.cells[r] ?? {}) };
    // an attribute the item didn't have: any value adds it, even null
    if (v === set.rows[r][c] && !set.missing?.[r]?.[c]) delete row[c];
    else row[c] = v;
    const cells = { ...e.cells };
    if (Object.keys(row).length) cells[r] = row;
    else delete cells[r];
    // a value set on an attribute marked to remove keeps it
    putEdits({ ...e, cells, removed: dropIn(e.removed, r, c) });
  };
  /** a cell back as the page read it: its edit and its removal dropped; on a new item, the attribute left out */
  const revertCell = (r: number, c: number) => {
    const e = latest();
    const n = set.rows.length;
    if (r >= n) {
      const added = [...(e.added ?? [])];
      const rec = { ...added[r - n] };
      delete rec[c];
      added[r - n] = rec;
      putEdits({ ...e, added });
      return;
    }
    putEdits({ ...e, cells: dropIn(e.cells, r, c) ?? {}, removed: dropIn(e.removed, r, c) });
  };
  /** DynamoDB: Remove attribute marks it (hatched, green until saved); again, it stays. A value only just set is dropped. */
  const toggleRemove = (r: number, c: number) => {
    const e = latest();
    if (r >= set.rows.length || e.removed?.[r]?.[c] || set.missing?.[r]?.[c]) {
      revertCell(r, c);
      return;
    }
    const removed = { ...e.removed, [r]: { ...e.removed?.[r], [c]: true as const } };
    putEdits({ ...e, cells: dropIn(e.cells, r, c) ?? {}, removed });
  };
  /** whether Remove attribute applies: a DynamoDB attribute the item has (or was given), not a key of a read item */
  const canRemove = (r: number, c: number) => dy && !lockedWhy(r, c) && (removedAt(r, c) || !missingAt(r, c));
  /** DynamoDB: Add item puts a new row last and starts on its partition key */
  const addItem = () => {
    if (!target) return;
    const e = latest();
    const added = [...(e.added ?? []), {}];
    putEdits({ ...e, added });
    const c = target.pk[0] ?? view[0];
    setSel({ r: order.length, c });
    setEditing({ r: set.rows.length + added.length - 1, c, draft: "", orig: null });
  };
  const toggleDelete = (r: number) => {
    if (!target) {
      showToast(lockedWhy(r, 0) ?? "These rows cannot be edited.");
      return;
    }
    const e = latest();
    if (r >= set.rows.length) {
      // a new item isn't in the table yet: deleting it drops it
      putEdits({ ...e, added: (e.added ?? []).filter((_, k) => k !== r - set.rows.length) });
      return;
    }
    const deleted = { ...e.deleted };
    if (deleted[r]) delete deleted[r];
    else deleted[r] = true;
    putEdits({ ...e, deleted });
  };
  const startEdit = (dr: number, c: number, typed?: string) => {
    const r = order[dr];
    if (r === undefined) return;
    const why = lockedWhy(r, c);
    if (why) {
      // DynamoDB: a key cell's inspector already says why (dy-key-note)
      if (target && dyKeyNote(target, set, r, c)) setSel({ r: dr, c });
      else showToast(why);
      return;
    }
    setSel({ r: dr, c });
    const v = cur(r, c) ?? null;
    setEditing({ r, c, draft: typed ?? v ?? "", orig: v });
  };
  const finishEdit = ({ keep, move, blurred, pick }: CellDone) => {
    const e = editingRef.current;
    if (!e) return;
    const draft = pick ?? e.draft;
    const changed = keep && (e.orig === null ? pick !== undefined || draft !== "" : draft !== e.orig);
    // DynamoDB: a value its type can't take (a number column, a map) says so; the editor stays open unless left
    const bad = changed && dy ? dyCheck(set, e.c, draft) : null;
    if (bad) {
      showToast(bad);
      if (!blurred) return;
    }
    editingRef.current = null;
    setEditing(null);
    if (changed && !bad) setCell(e.r, e.c, draft);
    if (move !== undefined) {
      const dr = order.indexOf(e.r);
      const c = view[Math.max(0, Math.min(view.length - 1, view.indexOf(e.c) + move))];
      setSel({ r: dr, c });
      if (c !== e.c && target?.cols[c] != null && !lockedWhy(e.r, c)) {
        const v = cur(e.r, c) ?? null;
        setEditing({ r: e.r, c, draft: v ?? "", orig: v });
        return;
      }
    }
    if (!blurred) wrap.current?.focus();
  };
  const revertAll = () => {
    editingRef.current = null;
    setEditing(null);
    setSaveErr(null);
    if (edit) useStore.getState().setEdits(edit.tabId, edit.setIdx, null);
    wrap.current?.focus();
  };

  const submit = async (approval?: Approval) => {
    if (!edit || !target || saving) return;
    if (editingRef.current) finishEdit({ keep: true, blurred: true });
    const base = set;
    const e = latest();
    if (edit.save) {
      if (!editCount(e)) return;
      setSaving(true);
      setSaveErr(null);
      const err = await edit.save(base, e);
      setSaving(false);
      if (err === undefined) return;
      if (err !== null) {
        failWith({ kind: "error", title: err, says: null, message: err, hint: null, ms: 0 });
        return;
      }
      const n = editCount(e);
      useStore.getState().setEdits(edit.tabId, edit.setIdx, null);
      edit.onSaved(applied(base, e));
      showToast(`Saved ${n} change${n === 1 ? "" : "s"}`);
      wrap.current?.focus();
      return;
    }
    const plan = editPlan(target, base, e);
    // DynamoDB: a change PartiQL can't write (a new item without its key, a value its type can't take)
    if (typeof plan === "string") {
      failWith({ kind: "error", title: plan, says: null, message: plan, hint: null, ms: 0 });
      return;
    }
    if (!plan.length) return;
    setSaving(true);
    setSaveErr(null);
    const out: RunOutcome & { statement?: number } = await api
      .applyEdits({ connId: edit.connId, database: edit.database, statements: plan.map((p) => p.sql), approval, table: target.table })
      .catch((err) => ({ kind: "error", title: errText(err), says: null, message: errText(err), hint: null, ms: 0 }));
    setSaving(false);
    if (out.kind === "ask") {
      useStore.getState().openModal({ kind: "guard", ask: out, connName: edit.connName, onApprove: (a) => void submit(a) });
      return;
    }
    if (out.kind === "done") {
      const n = editCount(e);
      useStore.getState().setEdits(edit.tabId, edit.setIdx, null);
      edit.onSaved(applied(base, e));
      const units = out.capacity?.write ? `, for ${out.capacity.write} write unit${out.capacity.write === 1 ? "" : "s"}` : "";
      showToast(dy ? `Saved ${n} change${n === 1 ? "" : "s"} to ${target.table} in one transaction${units}` : `Saved ${n} change${n === 1 ? "" : "s"}`);
      wrap.current?.focus();
    } else if (out.kind === "cancelled") {
      failWith({ kind: "error", title: "Stopped by the statement timeout", says: null, message: "The transaction was rolled back, so nothing was saved.", hint: null, ms: out.ms });
    } else failWith(out, out.statement === undefined ? null : (plan[out.statement]?.row ?? null));
  };

  // ⌘S submits the changes; in a query tab the SQL editor keeps ⌘S for saving the query
  useModKey(
    (ev) => {
      if (ev.key !== "s" || !edit || (!editingRef.current && !editCount(latest()))) return false;
      const a = document.activeElement;
      return !(a instanceof HTMLTextAreaElement && !wrap.current?.contains(a));
    },
    () => void submit(),
    true,
  );

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "c" && sel && value !== undefined && window.getSelection()?.isCollapsed !== false) {
      e.preventDefault();
      void copyText(value ?? "", "the value");
      return;
    }
    if (edit && sel && !editing) {
      if ((e.key === "Enter" && !isMod(e)) || e.key === "F2") {
        e.preventDefault();
        startEdit(sel.r, sel.c);
        return;
      }
      if (isMod(e) && e.key === "Backspace") {
        e.preventDefault();
        toggleDelete(order[sel.r]);
        return;
      }
      // typing over a cell starts editing it with that character
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && target && target.cols[sel.c] !== null && !edits.deleted[order[sel.r]]) {
        e.preventDefault();
        startEdit(sel.r, sel.c, e.key);
        return;
      }
    }
    const d = ({ ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!d || !set.rows.length) return;
    e.preventDefault();
    const cur = sel ?? { r: 0, c: view[0] };
    const jump = isMod(e);
    const r = jump ? (d[0] > 0 ? order.length - 1 : d[0] < 0 ? 0 : cur.r) : Math.max(0, Math.min(order.length - 1, cur.r + d[0]));
    // left and right follow the columns as drawn
    const p = view.indexOf(cur.c);
    const c = view[jump ? (d[1] > 0 ? view.length - 1 : d[1] < 0 ? 0 : p) : Math.max(0, Math.min(view.length - 1, p + d[1]))];
    setSel({ r, c });
  };

  /** the body cell under the pointer, as display row and column */
  const cellAt = (e: React.MouseEvent) => {
    const td = (e.target as HTMLElement).closest("td");
    const tr = td?.closest("tr");
    if (!td || !tr?.parentElement || tr.parentElement.tagName !== "TBODY" || td.dataset.c === undefined) return null;
    return { r: [...tr.parentElement.children].indexOf(tr), c: Number(td.dataset.c) };
  };
  const onClick = (e: React.MouseEvent) => {
    const at = cellAt(e);
    if (at) setSel({ r: at.r, c: at.c });
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    const at = cellAt(e);
    if (!at) return;
    window.getSelection()?.removeAllRanges();
    startEdit(at.r, at.c);
  };
  const onContextMenu = (e: React.MouseEvent) => {
    const at = cellAt(e);
    if (!at) return;
    e.preventDefault();
    setSel({ r: at.r, c: at.c });
    setCtx({ x: e.clientX, y: e.clientY, r: at.r, c: at.c });
  };
  const closeCtx = useCallback(() => setCtx(null), []);

  const sortBy = (i: number) =>
    setSort((s) => {
      if (!s || s.col !== i) return { col: i, dir: 1 };
      return s.dir === 1 ? { col: i, dir: -1 } : null;
    });

  const col = sel ? set.columns[sel.c] : undefined;
  // The frozen columns get at most half the visible width between them: in a narrow window a wide key is cut
  // short (… and the full value in the inspector) rather than unfrozen. Only when each would get less than
  // MIN_PIN_W is nothing frozen. Then their left edges, measured, as --pl0..--pl3.
  const table = useRef<HTMLTableElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const t = table.current;
    const w = wrap.current;
    if (!t || !w || !pk.length || pk.length > MAX_PINNED) return;
    const heads = () => pk.map((c) => t.querySelector<HTMLElement>(`thead th[data-c="${c}"]`));
    const measure = () => {
      let left = 0;
      const cap = Math.floor((w.clientWidth / 2 - left) / pk.length);
      if (cap < MIN_PIN_W) {
        w.style.scrollPaddingLeft = "";
        setFits(false);
        return;
      }
      t.style.setProperty("--pin-max", `${cap}px`);
      setFits(true);
      heads().forEach((th, k) => {
        t.style.setProperty(`--pl${k}`, `${left}px`);
        left += th?.getBoundingClientRect().width ?? 0;
      });
      // a cell scrolled into view (arrow keys, Go to a column) lands right of the frozen columns, not under them
      w.style.scrollPaddingLeft = `${left}px`;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(w);
    for (const th of heads()) if (th) ro.observe(th);
    return () => {
      ro.disconnect();
      w.style.scrollPaddingLeft = "";
    };
  }, [pk, set]);
  const pin = pk.length > 0 && pk.length <= MAX_PINNED && fits;
  const enumOf = editing ? set.columns[editing.c]?.enumValues : undefined;
  const editor =
    editing &&
    (enumOf?.length ? (
      <EnumEditor key={`${editing.r}:${editing.c}`} value={editing.draft} orig={editing.orig} typed={editing.draft !== (editing.orig ?? "")} values={enumOf} type={set.columns[editing.c].type} onDone={finishEdit} />
    ) : (
      <CellEditor value={editing.draft} onChange={(draft) => setEditing((x) => (x ? { ...x, draft } : x))} onDone={finishEdit} />
    ));

  // A failed save marks its row and says why in the inspector while that row is selected (always, when the error
  // names no row). Save failed in the edit bar goes to the row.
  const failRow = saveErr?.row ?? null;
  const showFail = !!saveErr && (failRow === null || (!!sel && order[sel.r] === failRow));
  const goToFail = () => {
    if (failRow === null) return;
    const dr = order.indexOf(failRow);
    if (dr < 0) return;
    const ed = edits.cells[failRow];
    const c = ed ? (view.find((i) => i in ed) ?? view[0]) : (sel?.c ?? view[0]);
    setSel({ r: dr, c });
    wrap.current?.focus();
  };
  // the failed row by its key's values, else its number
  // DynamoDB: the item's number, as the edit summary says it
  const failName = failRow === null ? "" : dy ? String(failRow + 1) : target?.pk.map((i) => set.rows[failRow]?.[i]).filter((v) => v != null).join(", ") || String(failRow + 1);
  const failBlock = saveErr && showFail && <SaveFailure err={saveErr.err} row={failRow === null ? null : { name: failName, deleted: !!edits.deleted[failRow] }} item={dy} />;

  /**
   * A cell's right-click menu, for display row dr, column c: its edits (when the rows can be edited), Copy value,
   * then its row in the Copy button's formats. The menu closes first; the grid takes the focus back.
   */
  const cellItems = (dr: number, c: number): MenuItem[] => {
    const r = order[dr];
    const back = (f: () => void) => () => {
      wrap.current?.focus();
      f();
    };
    const edits_: MenuItem[] = [];
    if (edit) {
      const locked = !!lockedWhy(r, c);
      const changed = r < set.rows.length && !!edits.cells[r] && c in edits.cells[r];
      edits_.push(
        { label: "Edit value", kbd: "↵", disabled: locked, run: back(() => startEdit(dr, c)) },
        ...(edit.noNull ? [] : [{ label: "Set to NULL", disabled: locked || cur(r, c) === null, run: back(() => setCell(r, c, null)) }]),
        // DynamoDB: an attribute leaves the item (not NULL: gone); marked, it can be kept again
        ...(dy ? [{ label: removedAt(r, c) ? "Keep attribute" : "Remove attribute", disabled: !canRemove(r, c), run: back(() => toggleRemove(r, c)) }] : []),
        ...(changed ? [{ label: "Revert value", run: back(() => revertCell(r, c)) }] : []),
        { label: `${edits.deleted[r] ? "Restore" : "Delete"} ${edit.rowWord ?? (dy ? "item" : "row")}`, kbd: keyLabel("⌘⌫"), disabled: !target, run: back(() => toggleDelete(r)) },
        SEP,
      );
    }
    const v = cur(r, c);
    return [
      ...edits_,
      { label: "Copy value", kbd: keyLabel("⌘C"), disabled: v === null || v === undefined || missingAt(r, c), run: back(() => v !== null && v !== undefined && void copyText(v, "the value")) },
      // a new item isn't in the result yet: nothing to copy as a row
      ...(r < set.rows.length ? [SEP, { note: "Copy row as" }, ...formats.list.map((f) => ({ label: f.name, run: back(() => set.rows[r] && void copyText(renderAny(f, [r]), `the row as ${f.name}`)) }))] : []),
    ];
  };

  const tools = (
    <>
      {lead}
      {edit && (pending > 0 || saving) && (
        <div className="edit-bar" role="group" aria-label="Unsaved changes">
          {saveErr && !saving ? (
            failRow !== null ? (
              <button type="button" className="edit-fail" title={dy ? "Go to the item that changed" : "Go to the row that wasn't saved"} onClick={goToFail}>
                <CircleAlert {...icoC("edit-fail-ico")} />
                Save failed
              </button>
            ) : (
              <span className="edit-fail">
                <CircleAlert {...icoC("edit-fail-ico")} />
                Save failed
              </span>
            )
          ) : (
            <span className="edit-n">
              {pending} change{pending === 1 ? "" : "s"}
            </span>
          )}
          <button type="button" className="btn btn--primary" aria-busy={saving || undefined} disabled={saving} title={edit.saveTitle ?? `Write ${dy ? "every change" : "the changes"} in one transaction  ${keyLabel("⌘S")}`} onClick={() => void submit()}>
            {saving && <span className="spinner" />}
            Save
          </button>
          <button type="button" className="btn" disabled={saving} title="Discard the changes" onClick={revertAll}>
            {dy && saveErr && !saving ? "Revert" : "Discard"}
          </button>
        </div>
      )}
      {pager}
      <DocsActions set={set} order={order} exportName={exportName} formats={formats}>
        <MenuButton label="Go to a column" title="Columns" icon={<Columns3 {...ico} />}>
          {(close) => (
            <div className="menu cols-menu" role="menu" aria-label="Go to a column">
              <p className="menu-note">{set.columns.length} columns</p>
              {set.columns.map((c: ColMeta, i) => (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close();
                    setSel({ r: sel?.r ?? 0, c: i });
                    wrap.current?.querySelector(`thead th[data-c="${i}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
                    wrap.current?.focus();
                  }}
                >
                  <span>{c.name}</span>
                  <span className="col-t">{c.type}</span>
                </button>
              ))}
            </div>
          )}
        </MenuButton>
      </DocsActions>
      {trail}
    </>
  );

  return (
    <>
      <Toolbar>{tools}</Toolbar>
      <div className="grid-wrap" tabIndex={0} aria-label={label} ref={wrap} onKeyDown={onKey} onClick={onClick} onDoubleClick={onDoubleClick} onContextMenu={onContextMenu}>
        <table className={`grid${pin ? " pin" : ""}${view.length === 1 ? " one" : ""}`} ref={table}>
          <thead>
            <tr>
              {view.map((i) => {
                const c = set.columns[i];
                // an enum's type is its own name: the one-of glyph says what it is
                const TI = c.enumValues ? CircleDot : dyLook ? dyIcon(c.type) : TYPE_ICON[kinds[i]];
                const k = keys?.[c.name] ?? (target?.pk.includes(i) ? { primary: true } : undefined);
                // DynamoDB: the partition key (a key) and the sort key (the order items come in under it)
                const dk = c.key ?? (dy && target ? (target.pk.indexOf(i) === 0 ? "partition" : target.pk.indexOf(i) === 1 ? "sort" : undefined) : undefined);
                const dir = onOrderBy ? (orderBy?.col === c.name ? (orderBy.desc ? -1 : 1) : 0) : sort?.col === i ? sort.dir : 0;
                return (
                  <th key={i} scope="col" data-c={i} data-enum={c.enumValues ? "" : undefined} className={[kinds[i] === "num" ? "num" : "", pins[i] ?? ""].join(" ").trim() || undefined} aria-sort={dir === 1 ? "ascending" : dir === -1 ? "descending" : "none"}>
                    <button type="button" className="th-btn" title={onOrderBy ? "Order the table by this column" : "Sort the rows on screen"} onClick={() => (onOrderBy ? onOrderBy(c.name) : sortBy(i))}>
                      <TI {...icoC("t-ico")} />
                      <span className="col-name">{c.name}</span>
                      {dk ? (
                        <span className="col-key" title={dk === "partition" ? "Partition key" : "Sort key"}>
                          {dk === "partition" ? <KeyRound {...icoC("k-ico")} /> : <ArrowDown {...icoC("k-ico")} />}
                        </span>
                      ) : (
                        k?.primary &&
                        !dyLook && (
                          <span className="col-key" title="Primary key">
                            <KeyRound {...icoC("k-ico")} />
                          </span>
                        )
                      )}
                      {!k?.primary && !dk && k?.references && (
                        <span className="col-key" title={`References ${k.references}`}>
                          <Link {...icoC("k-ico")} />
                        </span>
                      )}
                      {dir === 1 ? <ArrowUp {...icoC("sort-ico")} /> : dir === -1 ? <ArrowDown {...icoC("sort-ico")} /> : <ArrowUpDown {...icoC("sort-ico")} />}
                    </button>
                    <span className="col-type">{c.type}</span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {/* TODO: virtualise rows; today every row is in the DOM (at most the row limit, or 10,000 when none could be added) */}
            {order.map((ri, di) => {
              // DynamoDB: a new item, every value it was given green, the rest absent
              const rec = ri >= set.rows.length ? (edits.added?.[ri - set.rows.length] ?? {}) : undefined;
              return (
                <GridRow
                  key={ri}
                  row={rec ? set.columns.map((_, c) => rec[c] ?? null) : set.rows[ri]}
                  missing={rec ? set.columns.map((_, c) => !(c in rec)) : set.missing?.[ri]}
                  n={ri}
                  kinds={kinds}
                  selCol={sel?.r === di ? sel.c : -1}
                  changed={rec ?? edits.cells[ri]}
                  deleted={edits.deleted[ri]}
                  editCol={editing?.r === ri ? editing.c : -1}
                  editor={editing?.r === ri ? editor : undefined}
                  view={view}
                  pins={pins}
                  failed={failRow === ri}
                  dy={dyLook}
                  removed={edits.removed?.[ri]}
                  added={!!rec}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      {col && sel && order[sel.r] !== undefined ? (
        <div className="inspector" aria-live="polite">
          {failBlock}
          <div className="ins-where">
            <span className="ins-col">{col.name}</span>
            <span className="ins-type">{col.key ? `${col.type}, ${col.key} key` : col.type}</span>
            <span className="ins-row">row {order[sel.r] + 1}</span>
            {(order[sel.r] >= set.rows.length ? !selMissing : !!edits.cells[order[sel.r]] && sel.c in edits.cells[order[sel.r]]) && <span className="ins-edited">edited</span>}
            {removedAt(order[sel.r], sel.c) && <span className="ins-edited">to remove</span>}
            {edits.deleted[order[sel.r]] && <span className="ins-deleted">to delete</span>}
          </div>
          <div className={`ins-value${value === null || selMissing ? " is-null" : ""}`}>
            {selMissing ? (dyLook ? (removedAt(order[sel.r], sel.c) ? "Removed from this item" : "Not on this item") : "missing, this document has no such field") : value === null ? "null, no value" : value}
          </div>
          {dy ? (
            <div className="dy-ins-btns">
              <button
                type="button"
                className="icon-btn"
                title={removedAt(order[sel.r], sel.c) ? "Keep attribute" : "Remove attribute"}
                aria-label={removedAt(order[sel.r], sel.c) ? "Keep attribute" : "Remove attribute"}
                disabled={!canRemove(order[sel.r], sel.c)}
                onClick={() => {
                  toggleRemove(order[sel.r], sel.c);
                  wrap.current?.focus();
                }}
              >
                {removedAt(order[sel.r], sel.c) ? <Undo2 {...ico} /> : <Shredder {...ico} />}
              </button>
              <button type="button" className="icon-btn ins-copy" title="Copy value" aria-label="Copy value" disabled={value == null || selMissing} onClick={() => value != null && void copyText(value, "the value")}>
                <Copy {...ico} />
              </button>
            </div>
          ) : (
            <button type="button" className="icon-btn ins-copy" title="Copy value" aria-label="Copy value" disabled={value == null || selMissing} onClick={() => value != null && void copyText(value, "the value")}>
              <Copy {...ico} />
            </button>
          )}
          {target && dyKeyNote(target, set, order[sel.r], sel.c) && (
            <p className="dy-key-note">
              <Lock {...ico} />
              <span>{dyKeyNote(target, set, order[sel.r], sel.c)}</span>
            </p>
          )}
        </div>
      ) : (
        failBlock && <div className="inspector">{failBlock}</div>
      )}
      {dy && edit && (
        <div className="grid-foot dy-foot">
          <button type="button" className="btn btn--quiet grid-add" disabled={saving} onClick={addItem}>
            <Plus {...ico} />
            Add item
          </button>
          {pending > 0 && <span className="edit-what">{editSummary(set, edits)}</span>}
        </div>
      )}
      {ctx && <PointerMenu x={ctx.x} y={ctx.y} label="Cell" items={cellItems(ctx.r, ctx.c)} onClose={closeCtx} />}
      {foot}
    </>
  );
}
