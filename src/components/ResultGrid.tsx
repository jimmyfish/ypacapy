import "./ResultGrid.css";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isDyType, kindOf } from "../lib/cells";
import { TYPE_ICON } from "../lib/typeIcons";
import { copyText, useCopied } from "../lib/copyText";
import { useModKey } from "../lib/useRunKey";
import { NO_EDITS, addItem, applied, editCell, editCount, editPlan, editWay, isMissing, isRemoved, keyCols, removable, revertCell, toggleDelete, toggleRemove, type CellDone, type Edits, type GridEdit } from "../lib/edit";
import { editsAt, useStore } from "../store";
import type { Approval, ColMeta, DocFormat, DocFormats, ResultSet } from "../types";
import { CellEditor, GridRow } from "./ResultCells";
import { DocsActions, TABLE_DOCS, renderFormat } from "./ResultExport";
import { MenuButton } from "./MenuList";
import { PointerMenu, SEP, type MenuItem } from "./PointerMenu";
import { EnumEditor } from "./EnumEditor";
import { SaveFailure, type SaveError } from "./SaveFailure";
import { Toolbar } from "./ResultTools";
import { ArrowDown, ArrowUp, ArrowUpDown, Braces, Brackets, Check, CircleAlert, CircleDot, CircleSlash, Columns3, Copy, Hash, KeyRound, Link, Lock, Plus, Shredder, ToggleLeft, Type, Undo2, icoC, ico } from "./Icon";
import { isMod, keyLabel } from "../lib/platform";
import { fkLabel, fkValues, type FkLink, type FollowReq } from "../lib/fk";
import { rowWindow } from "../lib/rowWindow";

export interface ColKey {
  primary?: boolean;
  references?: string | null;
}

/** a key of more columns than this is not frozen */
const MAX_PINNED = 4;
/** narrowest a frozen column gets in a small window; below it nothing is frozen */
const MIN_PIN_W = 80;

/** rows drawn beyond the view on either side, so a scroll shows drawn rows before the window moves */
const OVERSCAN = 20;
/** a row's height (34px cell + its 1px rule) until one is measured */
const ROW_H = 35;

/** DynamoDB's types read as the other engines' do: N a number, M braces, L and the sets brackets, BOOL the toggle */
const dyIcon = (t: string): typeof Hash => (/^N\b/.test(t) ? Hash : /^M\b/.test(t) ? Braces : /^(L|SS|NS|BS)\b/.test(t) ? Brackets : /^BOOL\b/.test(t) ? ToggleLeft : /^NULL\b/.test(t) ? CircleSlash : Type);

/** Where the grid's edits go (lib/edit.ts) */
export type { GridEdit };

/** a cell being edited: r is an index into set.rows */
type Editing = { r: number; c: number; draft: string; orig: string | null };
type Cell = { r: number; c: number };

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
 * pager: before Columns, Copy and Export (paging | actions). act: one more action, first in that group (a table's
 * Import CSV…). trail: after them, at the toolbar's right end. The
 * toolbar goes on the pane's subtabs line when the pane has one (ResultTools' ToolbarSlot).
 */
/** formats: the results' own (MongoDB's, whose cells read from its documents); else the table's, from the rows */
/** follow: a table tab's foreign keys by column (T31); a cell with values gets the arrow, open takes it from there */
export function ResultGrid({ set, keys, label, exportName, lead, pager, act, trail, foot, edit, orderBy, onOrderBy, formats: own, follow }: { set: ResultSet; formats?: DocFormats; keys?: Record<string, ColKey>; label: string; exportName: string; lead?: ReactNode; pager?: ReactNode; act?: ReactNode; trail?: ReactNode; foot?: ReactNode; edit?: GridEdit; orderBy?: { col: string; desc?: boolean }; onOrderBy?: (col: string) => void; follow?: { links: Record<number, FkLink>; open: (req: FollowReq) => void } }) {
  const kinds = useMemo(() => set.columns.map((c) => kindOf(c.type)), [set]);
  const target = edit?.target && typeof edit.target === "object" ? edit.target : null;
  // how the changes are written and spoken of: the grid's own (a Redis hash's), else the target engine's (lib/edit.ts)
  const way = edit?.way ?? editWay(target?.engine);
  // rows whose values are attributes (DynamoDB's items, edited as PartiQL: lib/engine/dynamodb.ts) that can be removed and
  // added; and, edited or not, their look: absent attributes hatched, the type tags' icons, the partition and sort keys marked
  const attr = way.attribute;
  const dyLook = !!attr || set.columns.some((c) => c.key) || (set.columns.length > 0 && set.columns.every((c) => isDyType(c.type)));

  // The primary key's columns, in SELECT order, are drawn first and stay on screen while the rest scrolls.
  // Only the drawing order changes: a column keeps its index everywhere else (selection, edits, copy, export).
  // No known key (a join, a group by, a table without one, the key not selected): nothing is frozen.
  const pk = useMemo(() => set.columns.map((c, i) => (keys?.[c.name]?.primary || keyCols(target).includes(i) ? i : -1)).filter((i) => i >= 0), [set.columns, keys, target]);
  const view = useMemo(() => [...pk, ...set.columns.map((_, i) => i).filter((i) => !pk.includes(i))], [set.columns, pk]);
  const pins = useMemo(() => {
    const m: Record<number, string> = {};
    if (pk.length <= MAX_PINNED)
      pk.forEach((c, k) => {
        m[c] = `pin-${k}${k === pk.length - 1 ? " pin-last" : ""}`;
      });
    return m;
  }, [pk]);

  // What's picked holds for the result it was picked on. A new result (other columns) starts over: no sort, the first
  // cell. The same columns after a save keep the sort, and the place, within the rows there are now.
  const [sortAt, setSortAt] = useState<{ cols: ResultSet["columns"]; col: number; dir: 1 | -1 } | null>(null);
  const sort = sortAt?.cols === set.columns ? sortAt : null;
  const [selAt, setSelAt] = useState<{ cols: ResultSet["columns"]; set: ResultSet; at: Cell | null } | null>(null);
  // one object per pick (and per new result), so keeping the selected cell in view runs only when it moves. The first
  // cell is the first drawn when the result came; a key known later (the target) doesn't move it
  // biome-ignore lint/correctness/useExhaustiveDependencies: view[0] left out on purpose: a key known later reorders view, and must not move the first cell
  const sel: Cell | null = useMemo(() => {
    if (selAt?.cols !== set.columns) return set.rows.length && set.columns.length ? { r: 0, c: view[0] } : null;
    if (selAt.set === set) return selAt.at;
    return selAt.at && set.rows.length ? { r: Math.min(selAt.at.r, set.rows.length - 1), c: selAt.at.c } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selAt, set]);
  const setSel = (at: Cell | null) => setSelAt({ cols: set.columns, set, at });
  const [ctx, setCtx] = useState<{ x: number; y: number; r: number; c: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const showToast = useStore((s) => s.showToast);

  // ---- editing ----
  const edits = useStore((s) => (edit ? editsAt(s, edit.tabId, edit.setIdx) : undefined)) ?? NO_EDITS;
  const pending = editCount(edits);
  // the cell being edited and the last save's error belong to the result they were on: a new one (a save, a page)
  // drops them
  const [editAt, setEditAt] = useState<{ set: ResultSet; cell: Editing } | null>(null);
  const editing = editAt?.set === set ? editAt.cell : null;
  const setEditing = (next: Editing | null | ((cur: Editing | null) => Editing | null)) =>
    setEditAt((prev) => {
      const cell = typeof next === "function" ? next(prev?.set === set ? prev.cell : null) : next;
      return cell ? { set, cell } : null;
    });
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const [saving, setSaving] = useState(false);
  // the inspector's Copy value: the check for a moment after it copies
  const insCopy = useCopied();
  /** the last save's error; row: the row (index into set.rows) whose statement failed, when the error names one.
   *  Once every change is dropped there's nothing left to fail, so it shows only while changes are pending */
  const [errAt, setErrAt] = useState<{ set: ResultSet; err: SaveError; row: number | null } | null>(null);
  const saveErr = errAt?.set === set && pending > 0 ? errAt : null;
  const setSaveErr = (e: { err: SaveError; row: number | null } | null) => setErrAt(e && { set, ...e });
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

  // ---- the rows drawn ----
  // Only the rows in view (and OVERSCAN either side) are in the DOM; spacer rows keep the scroll height exact. Rows
  // are one line (nowrap), so one measured row gives every row's height; it's measured again when the grid resizes
  // (a font or density change makes the table taller). The picked row and the row being edited are always drawn, so
  // ⌥↓, the menu and an editor (its draft, an enum box's filter) survive scrolling away.
  const [rowH, setRowH] = useState(ROW_H);
  const metrics = useRef({ rowH: ROW_H, headH: 0, width: 0 });
  const [win, setWin] = useState(() => rowWindow(0, 800, ROW_H, order.length, OVERSCAN));
  const count = order.length;
  const countRef = useRef(count);
  countRef.current = count;
  /** the window for the current scroll position; a new state only when it moves */
  const slide = useCallback(() => {
    const w = wrap.current;
    if (!w) return;
    const { rowH: h, headH } = metrics.current;
    const next = rowWindow(Math.max(0, w.scrollTop - headH), w.clientHeight, h, countRef.current, OVERSCAN);
    setWin((cur) => (cur.start === next.start && cur.end === next.end ? cur : next));
  }, []);
  // a column's width, once seen, holds while the rows under it change (auto layout sizes columns by the rows drawn):
  // no column jumps narrower and back as rows scroll past. A new result or a new pane width starts over.
  const widest = useRef<{ cols: ResultSet["columns"] | null; w: Record<number, number> }>({ cols: null, w: {} });
  const unhold = useCallback(() => {
    widest.current = { cols: null, w: {} };
    for (const th of table.current?.querySelectorAll<HTMLElement>("thead th[data-c]") ?? []) th.style.minWidth = "";
  }, []);
  useLayoutEffect(() => {
    const w = wrap.current;
    const t = table.current;
    if (!w || !t) return;
    const measure = () => {
      const m = metrics.current;
      m.headH = t.tHead?.getBoundingClientRect().height ?? 0;
      const tr = [...t.querySelectorAll<HTMLElement>("tbody tr[data-n]")].find((x) => !x.querySelector(".cell-editing"));
      const h = tr?.getBoundingClientRect().height ?? 0;
      if (h > 0 && Math.abs(h - m.rowH) > 0.25) {
        m.rowH = h;
        setRowH(h);
      }
      if (w.clientWidth !== m.width) {
        if (m.width) unhold();
        m.width = w.clientWidth;
      }
      slide();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(w);
    ro.observe(t);
    return () => ro.disconnect();
  }, [slide, unhold]);
  // more or fewer rows (a page, a new item, a save): the window again
  // biome-ignore lint/correctness/useExhaustiveDependencies: count is the trigger; slide reads it from its ref
  useLayoutEffect(slide, [count, slide]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the window and the columns are the triggers: new rows drawn, a width to hold
  useLayoutEffect(() => {
    const t = table.current;
    if (!t) return;
    if (widest.current.cols !== set.columns) {
      unhold();
      widest.current.cols = set.columns;
    }
    const held = widest.current.w;
    for (const th of t.querySelectorAll<HTMLElement>("thead th[data-c]")) {
      const c = Number(th.dataset.c);
      // a frozen column keeps its cap in a narrow window (--pin-max), so it isn't held
      if (pins[c]) continue;
      const cs = getComputedStyle(th);
      const w = th.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
      if (w > (held[c] ?? 0) + 0.5) {
        held[c] = w;
        th.style.minWidth = `${w}px`;
      }
    }
  }, [win, set.columns, pins]);

  // the display rows drawn, in order: the window, the picked row, the row being edited
  const editDr = useMemo(() => (editing ? order.indexOf(editing.r) : -1), [editing, order]);
  const drawn = useMemo(() => {
    const end = Math.min(win.end, count);
    const out: number[] = [];
    for (let i = win.start; i < end; i++) out.push(i);
    for (const x of [sel?.r ?? -1, editDr]) if (x >= 0 && x < count && (x < win.start || x >= end) && !out.includes(x)) out.push(x);
    return out.sort((a, b) => a - b);
  }, [win, count, sel, editDr]);

  // keep the selected cell in view: the row by its place (it may not be drawn yet), then, once drawn, the cell
  const reveal = useRef<Cell | null>(null);
  useLayoutEffect(() => {
    const w = wrap.current;
    if (!sel || !w) return;
    const { rowH: h, headH } = metrics.current;
    const top = sel.r * h;
    const body = w.clientHeight - headH;
    if (top < w.scrollTop) w.scrollTop = top;
    else if (top + h > w.scrollTop + body) w.scrollTop = top + h - body;
    reveal.current = sel;
    slide();
  }, [sel, slide]);
  useLayoutEffect(() => {
    const at = reveal.current;
    const td = at && tdAt(at.r, at.c);
    if (!td) return;
    reveal.current = null;
    td.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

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
  const missingAt = (r: number, c: number) => isMissing(edits, set, r, c);
  /** an item's attribute marked to remove */
  const removedAt = (r: number, c: number) => isRemoved(edits, r, c);
  const selMissing = sel ? missingAt(order[sel.r], sel.c) || removedAt(order[sel.r], sel.c) : false;
  const formats = own ?? TABLE_DOCS;
  /** rows (indexes into set.rows) in a copy or export format; an engine's own come from the documents */
  const renderAny = (f: DocFormat, idx: number[]) => renderFormat(f, set, idx);

  const putEdits = (e: Edits) => {
    // a save on its way ends by clearing every edit: one made meanwhile would go with them, unsaved
    if (!edit || saving) return;
    useStore.getState().setEdits(edit.tabId, edit.setIdx, e);
    // every change dropped one by one: nothing is left to fail
    if (!editCount(e)) setSaveErr(null);
  };
  const latest = () => (edit ? editsAt(useStore.getState(), edit.tabId, edit.setIdx) : undefined) ?? NO_EDITS;
  /** why a cell cannot be edited, or null */
  const lockedWhy = (r: number, c: number): string | null => {
    if (!edit) return "These rows cannot be edited.";
    if (saving) return "Still saving; edit again in a moment.";
    if (edit.target === null) return "Still reading the table's columns; try again in a moment.";
    if (typeof edit.target === "string") return edit.target;
    if (edit.target.cols[c] === null) return way.save ? `${set.columns[c].name} can't be changed here.` : `${set.columns[c].name} is not a plain column of the table, so it cannot be edited.`;
    if (latest().deleted[r]) return "This row is marked for deletion. Restore it to edit it.";
    return way.lock?.(edit.target, set, r, c) ?? null;
  };
  const setCell = (r: number, c: number, v: string | null) => putEdits(editCell(latest(), set, r, c, v));
  /** a cell back as the page read it: its edit and its removal dropped; on a new item, the attribute left out */
  const revert = (r: number, c: number) => putEdits(revertCell(latest(), set, r, c));
  /** Remove attribute marks it (hatched, green until saved); again, it stays. A value only just set is dropped. */
  const flipRemove = (r: number, c: number) => putEdits(toggleRemove(latest(), set, r, c));
  /** whether Remove attribute applies: an item's attribute it has (or was given), not a key of a read item */
  const canRemove = (r: number, c: number) => !!attr && !lockedWhy(r, c) && removable(edits, set, r, c);
  /** Remove attribute, or Keep attribute once it's marked */
  const removeLabel = (r: number, c: number) => `${removedAt(r, c) ? "Keep" : "Remove"} ${attr}`;
  /** Add item puts a new row last and starts on its partition key */
  const newItem = () => {
    if (!target) return;
    const e = addItem(latest());
    putEdits(e);
    const c = keyCols(target)[0] ?? view[0];
    setSel({ r: order.length, c });
    setEditing({ r: set.rows.length + (e.added?.length ?? 0) - 1, c, draft: "", orig: null });
  };
  const flipDelete = (r: number) => {
    if (!target || saving) {
      showToast(lockedWhy(r, 0) ?? "These rows cannot be edited.");
      return;
    }
    putEdits(toggleDelete(latest(), set, r));
  };
  const startEdit = (dr: number, c: number, typed?: string) => {
    const r = order[dr];
    if (r === undefined) return;
    const why = lockedWhy(r, c);
    if (why) {
      // a key cell's inspector already says why (DynamoDB's dy-key-note)
      if (target && way.keyNote?.(target, set, r, c)) setSel({ r: dr, c });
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
    // a value its type can't take (DynamoDB: a number column, a map) says so; the editor stays open unless left
    const bad = changed && way.check ? way.check(set, e.c, draft) : null;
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
    const saved = (msg?: string) => {
      const n = editCount(e);
      useStore.getState().setEdits(edit.tabId, edit.setIdx, null);
      edit.onSaved(applied(base, e));
      showToast(msg ?? `Saved ${n} change${n === 1 ? "" : "s"}`);
      wrap.current?.focus();
    };
    if (way.save) {
      if (!editCount(e)) return;
      setSaving(true);
      setSaveErr(null);
      const err = await way.save(base, e);
      setSaving(false);
      if (err === undefined) return;
      if (err !== null) {
        failWith({ kind: "error", title: err, says: null, message: err, hint: null, ms: 0 });
        return;
      }
      saved();
      return;
    }
    const plan = (way.plan ?? editPlan)(target, base, e);
    // a change the engine can't write (DynamoDB: a new item without its key, a value its type can't take)
    if (typeof plan === "string") {
      failWith({ kind: "error", title: plan, says: null, message: plan, hint: null, ms: 0 });
      return;
    }
    if (!plan.length) return;
    setSaving(true);
    setSaveErr(null);
    const out = await useStore.getState().applyEdits(edit.connId, { database: edit.database, statements: plan.map((p) => p.sql), approval, table: target.table });
    setSaving(false);
    if (out.kind === "ask") useStore.getState().openModal({ kind: "guard", ask: out, connName: edit.connName, onApprove: (a) => void submit(a) });
    else if (out.kind === "done") saved(way.saved?.(editCount(e), target.table, out));
    else if (out.kind === "cancelled") {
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

  // ---- following a foreign key (T31) ----
  /** the key of display row dr, column c, and its values as shown (an unsaved edit counts); null: nothing to follow */
  const fkAt = (dr: number, c: number) => {
    const r = order[dr];
    const link = follow?.links[c];
    if (r === undefined || r >= set.rows.length || !link) return null;
    const values = fkValues(link, (i) => cur(r, i));
    return values && { r, link, values };
  };
  const tdAt = (dr: number, c: number) => (order[dr] === undefined ? null : (wrap.current?.querySelector<HTMLElement>(`tbody tr[data-n="${order[dr]}"] td[data-c="${c}"]`) ?? null));
  /** opens what the cell points at, under the cell (toTab: its table's tab instead); false when it points at nothing */
  const followAt = (dr: number, c: number, toTab = false) => {
    const at = fkAt(dr, c);
    const td = tdAt(dr, c);
    if (!at || !td || !follow) return false;
    const { r, link, values } = at;
    const ed = edits.cells[r];
    // where it started: the row by its primary key's values, else its number
    const from = pk.length ? `${exportName} ${pk.map((i) => cur(r, i) ?? "null").join(", ")}` : `${exportName} row ${r + 1}`;
    follow.open({ link, values, types: link.at.map((i) => set.columns[i].type), anchor: td.getBoundingClientRect(), edited: !!ed && link.at.some((i) => i in ed), toTab, from });
    return true;
  };
  const selFk = sel && !editing ? fkAt(sel.r, sel.c) : null;

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "c" && sel && value !== undefined && window.getSelection()?.isCollapsed !== false) {
      e.preventDefault();
      void copyText(value ?? "", "the value");
      return;
    }
    // ⌥↓ opens what the picked cell points at; any other cell moves down as ↓ does
    if (e.key === "ArrowDown" && e.altKey && !e.metaKey && !e.ctrlKey && sel && !editing && followAt(sel.r, sel.c)) {
      e.preventDefault();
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
        flipDelete(order[sel.r]);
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
    if (!td || !tr?.parentElement || tr.parentElement.tagName !== "TBODY" || td.dataset.c === undefined || tr.dataset.n === undefined) return null;
    return { r: order.indexOf(Number(tr.dataset.n)), c: Number(td.dataset.c) };
  };
  const onClick = (e: React.MouseEvent) => {
    const at = cellAt(e);
    if (!at) return;
    setSel({ r: at.r, c: at.c });
    // a key's arrow: the peek, or with ⌘ the table's tab
    if ((e.target as HTMLElement).closest(".fk-go")) followAt(at.r, at.c, isMod(e));
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    const at = cellAt(e);
    if (!at || (e.target as HTMLElement).closest(".fk-go")) return;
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
    setSortAt((at) => {
      const s = at?.cols === set.columns ? at : null;
      if (!s || s.col !== i) return { cols: set.columns, col: i, dir: 1 };
      return s.dir === 1 ? { cols: set.columns, col: i, dir: -1 } : null;
    });

  const col = sel ? set.columns[sel.c] : undefined;
  // The frozen columns get at most half the visible width between them: in a narrow window a wide key is cut
  // short (… and the full value in the inspector) rather than unfrozen. Only when each would get less than
  // MIN_PIN_W is nothing frozen. Then their left edges, measured, as --pl0..--pl3.
  const [fits, setFits] = useState(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: set is the trigger: a new result draws new heads, which are measured and observed again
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
  // the failed row by its key's values, else its number; by its number where the engine's words say (an item, as the
  // edit summary says it)
  const failName = failRow === null ? "" : way.failed?.byNumber ? String(failRow + 1) : keyCols(target).map((i) => set.rows[failRow]?.[i]).filter((v) => v != null).join(", ") || String(failRow + 1);
  // the inspector's note on the selected cell (DynamoDB: a key of an item read from the table)
  const keyNote = target && sel && order[sel.r] !== undefined ? way.keyNote?.(target, set, order[sel.r], sel.c) : null;
  const failBlock = saveErr && showFail && <SaveFailure err={saveErr.err} row={failRow === null ? null : { name: failName, deleted: !!edits.deleted[failRow] }} rowWord={way.row} words={way.failed} />;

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
        ...(way.nulls ? [{ label: "Set to NULL", disabled: locked || cur(r, c) === null, run: back(() => setCell(r, c, null)) }] : []),
        // an item's attribute leaves it (not NULL: gone); marked, it can be kept again
        ...(attr ? [{ label: removeLabel(r, c), disabled: !canRemove(r, c), run: back(() => flipRemove(r, c)) }] : []),
        ...(changed ? [{ label: "Revert value", run: back(() => revert(r, c)) }] : []),
        { label: `${edits.deleted[r] ? "Restore" : "Delete"} ${way.row}`, kbd: keyLabel("⌘⌫"), disabled: !target, run: back(() => flipDelete(r)) },
        SEP,
      );
    }
    const v = cur(r, c);
    const fk = fkAt(dr, c);
    return [
      ...(fk ? [{ label: `Open ${fkLabel(fk.link, fk.values)}`, kbd: keyLabel("⌥↓"), run: back(() => followAt(dr, c)) }, SEP] : []),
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
        // biome-ignore lint/a11y/useSemanticElements: a toolbar row; a <fieldset> brings UA border, padding and min-width
        <div className="edit-bar" role="group" aria-label="Unsaved changes">
          {saveErr && !saving ? (
            failRow !== null ? (
              <button type="button" className="edit-fail" title={way.failed?.goTo ?? "Go to the row that wasn't saved"} onClick={goToFail}>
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
          <button type="button" className="btn btn--primary" aria-busy={saving || undefined} disabled={saving} title={`${way.saveTitle}  ${keyLabel("⌘S")}`} onClick={() => void submit()}>
            {saving && <span className="spinner" />}
            Save
          </button>
          <button type="button" className="btn" disabled={saving} title="Discard the changes" onClick={revertAll}>
            {way.failed && saveErr && !saving ? way.failed.discard : "Discard"}
          </button>
        </div>
      )}
      {pager}
      <DocsActions set={set} order={order} exportName={exportName} formats={formats}>
        {act}
        <MenuButton
          label="Go to a column"
          title="Columns"
          icon={<Columns3 {...ico} />}
          menuClass="cols-menu"
          items={[
            { note: `${set.columns.length} columns` },
            ...set.columns.map((c: ColMeta, i) => ({
              label: c.name,
              end: <span className="col-t">{c.type}</span>,
              run: () => {
                setSel({ r: sel?.r ?? 0, c: i });
                wrap.current?.querySelector(`thead th[data-c="${i}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
                wrap.current?.focus();
              },
            })),
          ]}
        />
      </DocsActions>
      {trail}
    </>
  );

  return (
    <>
      <Toolbar>{tools}</Toolbar>
      {/* biome-ignore lint/a11y/useSemanticElements lint/a11y/noNoninteractiveElementInteractions lint/a11y/noNoninteractiveTabindex: the focusable scroll area that takes the grid's keys and clicks for its cells (onKey moves the cell); a <section> would change wrap's element type and CSS hooks */}
      <div className="grid-wrap" role="region" tabIndex={0} aria-label={label} ref={wrap} onScroll={slide} onKeyDown={onKey} onClick={onClick} onDoubleClick={onDoubleClick} onContextMenu={onContextMenu}>
        <table className={`grid${pin ? " pin" : ""}${view.length === 1 ? " one" : ""}`} ref={table}>
          <thead>
            <tr>
              {view.map((i) => {
                const c = set.columns[i];
                // an enum's type is its own name: the one-of glyph says what it is
                const TI = c.enumValues ? CircleDot : dyLook ? dyIcon(c.type) : TYPE_ICON[kinds[i]];
                const k = keys?.[c.name] ?? (keyCols(target).includes(i) ? { primary: true } : undefined);
                // DynamoDB: the partition key (a key) and the sort key (the order items come in under it), as the result
                // says it, else as the target's key has it (the way's keyRole)
                const dk = c.key ?? (target ? way.keyRole?.(target, i) : undefined);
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
            {drawn.flatMap((di, k) => {
              const ri = order[di];
              const gap = di - (k ? drawn[k - 1] + 1 : 0);
              const pad = gap > 0 && (
                <tr key={`pad-${di}`} className="grid-pad">
                  <td colSpan={view.length} style={{ height: gap * rowH }} />
                </tr>
              );
              // DynamoDB: a new item, every value it was given green, the rest absent
              const rec = ri >= set.rows.length ? (edits.added?.[ri - set.rows.length] ?? {}) : undefined;
              const row = (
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
                  fk={follow?.links}
                />
              );
              return pad ? [pad, row] : [row];
            })}
            {drawn.length > 0 && drawn[drawn.length - 1] < count - 1 && (
              <tr className="grid-pad">
                <td colSpan={view.length} style={{ height: (count - 1 - drawn[drawn.length - 1]) * rowH }} />
              </tr>
            )}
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
            {selFk && (
              <button type="button" className="link ins-fk" title={`Open the row  ${keyLabel("⌥↓")}`} onClick={() => followAt(sel.r, sel.c)}>
                <Link {...ico} />
                <span>{`${selFk.link.key.target.table}.${selFk.link.key.target.columns.join(", ")}`}</span>
              </button>
            )}
            {(order[sel.r] >= set.rows.length ? !selMissing : !!edits.cells[order[sel.r]] && sel.c in edits.cells[order[sel.r]]) && <span className="ins-edited">edited</span>}
            {removedAt(order[sel.r], sel.c) && <span className="ins-edited">to remove</span>}
            {edits.deleted[order[sel.r]] && <span className="ins-deleted">to delete</span>}
          </div>
          <div className={`ins-value${value === null || selMissing ? " is-null" : ""}`}>
            {selMissing ? (dyLook ? (removedAt(order[sel.r], sel.c) ? "Removed from this item" : "Not on this item") : "missing, this document has no such field") : value === null ? "null, no value" : value}
          </div>
          {attr ? (
            <div className="dy-ins-btns">
              <button
                type="button"
                className="icon-btn"
                title={removeLabel(order[sel.r], sel.c)}
                aria-label={removeLabel(order[sel.r], sel.c)}
                disabled={!canRemove(order[sel.r], sel.c)}
                onClick={() => {
                  flipRemove(order[sel.r], sel.c);
                  wrap.current?.focus();
                }}
              >
                {removedAt(order[sel.r], sel.c) ? <Undo2 {...ico} /> : <Shredder {...ico} />}
              </button>
              <button type="button" className="icon-btn ins-copy" title={insCopy.copied() ? "Copied" : "Copy value"} aria-label="Copy value" data-copied={insCopy.copied() || undefined} disabled={value == null || selMissing} onClick={() => value != null && void insCopy.copy(value, "the value")}>
                {insCopy.copied() ? <Check {...ico} /> : <Copy {...ico} />}
              </button>
            </div>
          ) : (
            <button type="button" className="icon-btn ins-copy" title={insCopy.copied() ? "Copied" : "Copy value"} aria-label="Copy value" data-copied={insCopy.copied() || undefined} disabled={value == null || selMissing} onClick={() => value != null && void insCopy.copy(value, "the value")}>
              {insCopy.copied() ? <Check {...ico} /> : <Copy {...ico} />}
            </button>
          )}
          {keyNote && (
            <p className="dy-key-note">
              <Lock {...ico} />
              <span>{keyNote}</span>
            </p>
          )}
        </div>
      ) : (
        failBlock && <div className="inspector">{failBlock}</div>
      )}
      {attr && edit && (
        <div className="grid-foot dy-foot">
          <button type="button" className="btn btn--quiet grid-add" disabled={saving} onClick={newItem}>
            <Plus {...ico} />
            {`Add ${way.row}`}
          </button>
          {pending > 0 && way.summary && <span className="edit-what">{way.summary(set, edits)}</span>}
        </div>
      )}
      {ctx && <PointerMenu x={ctx.x} y={ctx.y} label="Cell" items={cellItems(ctx.r, ctx.c)} onClose={closeCtx} />}
      {foot}
    </>
  );
}
