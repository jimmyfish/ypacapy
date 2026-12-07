import "./ResultGrid.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { kindOf, type Kind } from "../lib/cells";
import { api, errText } from "../lib/api";
import { NO_EDITS, applied, editCount, editPlan, type CellDone, type EditTarget, type Edits } from "../lib/edit";
import { useStore } from "../store";
import type { Approval, ColMeta, DocFormat, DocFormats, ResultSet, RunOutcome } from "../types";
import { CellEditor, GridRow } from "./ResultCells";
import { CellMenu, MenuButton, TABLE_DOCS, renderFormat, type MenuItem } from "./ResultExport";
import { EnumEditor } from "./EnumEditor";
import { SaveFailure, type SaveError } from "./SaveFailure";
import { Toolbar } from "./ResultTools";
import { ArrowDown, ArrowUp, ArrowUpDown, Braces, Brackets, CalendarClock, CircleAlert, CircleDot, Columns3, Copy, Download, Hash, IdCard, KeyRound, Link, ToggleLeft, Type, icoC, ico } from "./Icon";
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

/** Where the grid's edits go, and what to do once they are saved. */
export interface GridEdit {
  /** the table behind the rows; a string says why they cannot be edited; null while the table is being read */
  target: EditTarget | string | null;
  connId: string;
  connName: string;
  database: string;
  /** the store key the unsaved edits are kept under */
  key: string;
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
  const edits = useStore((s) => (edit ? s.edits[edit.key] : undefined)) ?? NO_EDITS;
  const pending = editCount(edits);
  /** r: index into set.rows */
  const [editing, setEditing] = useState<{ r: number; c: number; draft: string; orig: string | null } | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const [saving, setSaving] = useState(false);
  /** the last save's error; row: the row (index into set.rows) whose statement failed, when the error names one */
  const [saveErr, setSaveErr] = useState<{ err: SaveError; row: number | null } | null>(null);
  const failWith = (err: SaveError, row: number | null = null) => setSaveErr({ err, row });

  // display order: indexes into set.rows
  const order = useMemo(() => {
    const idx = set.rows.map((_, i) => i);
    if (!sort || onOrderBy) return idx;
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
    });
  }, [set, sort, kinds, onOrderBy]);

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
    const e = edits.cells[r];
    if (e && c in e) return e[c];
    // MongoDB: the value itself, in mongosh across lines; a missing field has none
    if (own?.cell && set.docs) return own.cell(set, r, c);
    return set.rows[r]?.[c];
  };
  const value = sel ? cur(order[sel.r], sel.c) : undefined;
  const missingAt = (r: number, c: number) => !!set.missing?.[r]?.[c];
  const selMissing = sel ? missingAt(order[sel.r], sel.c) : false;
  const formats = (own ?? TABLE_DOCS).list;
  /** rows (indexes into set.rows) in a copy or export format; an engine's own come from the documents */
  const renderAny = (f: DocFormat, idx: number[]) => renderFormat(f, set, idx);
  const copyText = (text: string, what: string) =>
    navigator.clipboard?.writeText(text).then(
      () => showToast(`Copied ${what}`),
      (e) => showToast(errText(e)),
    );

  const putEdits = (e: Edits) => edit && useStore.getState().setEdits(edit.key, e);
  const latest = () => (edit ? useStore.getState().edits[edit.key] : undefined) ?? NO_EDITS;
  /** why a cell cannot be edited, or null */
  const lockedWhy = (r: number, c: number): string | null => {
    if (!edit) return "These rows cannot be edited.";
    if (edit.target === null) return "Still reading the table's columns; try again in a moment.";
    if (typeof edit.target === "string") return edit.target;
    if (edit.target.cols[c] === null) return edit.save ? `${set.columns[c].name} can't be changed here.` : `${set.columns[c].name} is not a plain column of the table, so it cannot be edited.`;
    if (latest().deleted[r]) return "This row is marked for deletion. Restore it to edit it.";
    return edit.lockCell?.(r, c) ?? null;
  };
  const setCell = (r: number, c: number, v: string | null) => {
    const e = latest();
    const row = { ...(e.cells[r] ?? {}) };
    if (v === set.rows[r][c]) delete row[c];
    else row[c] = v;
    const cells = { ...e.cells };
    if (Object.keys(row).length) cells[r] = row;
    else delete cells[r];
    putEdits({ ...e, cells });
  };
  const toggleDelete = (r: number) => {
    if (!target) {
      showToast(lockedWhy(r, 0) ?? "These rows cannot be edited.");
      return;
    }
    const e = latest();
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
      showToast(why);
      return;
    }
    setSel({ r: dr, c });
    const v = cur(r, c) ?? null;
    setEditing({ r, c, draft: typed ?? v ?? "", orig: v });
  };
  const finishEdit = ({ keep, move, blurred, pick }: CellDone) => {
    const e = editingRef.current;
    if (!e) return;
    editingRef.current = null;
    setEditing(null);
    const draft = pick ?? e.draft;
    if (keep && (e.orig === null ? pick !== undefined || draft !== "" : draft !== e.orig)) setCell(e.r, e.c, draft);
    if (move !== undefined) {
      const dr = order.indexOf(e.r);
      const c = view[Math.max(0, Math.min(view.length - 1, view.indexOf(e.c) + move))];
      setSel({ r: dr, c });
      if (c !== e.c && target?.cols[c] != null) {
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
    if (edit) useStore.getState().setEdits(edit.key, null);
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
      useStore.getState().setEdits(edit.key, null);
      edit.onSaved(applied(base, e));
      showToast(`Saved ${n} change${n === 1 ? "" : "s"}`);
      wrap.current?.focus();
      return;
    }
    const plan = editPlan(target, base, e);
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
      useStore.getState().setEdits(edit.key, null);
      edit.onSaved(applied(base, e));
      showToast(`Saved ${n} change${n === 1 ? "" : "s"}`);
      wrap.current?.focus();
    } else if (out.kind === "cancelled") {
      failWith({ kind: "error", title: "Stopped by the statement timeout", says: null, message: "The transaction was rolled back, so nothing was saved.", hint: null, ms: out.ms });
    } else failWith(out, out.statement === undefined ? null : (plan[out.statement]?.row ?? null));
  };

  // ⌘S submits the changes; in a query tab the SQL editor keeps ⌘S for saving the query
  useEffect(() => {
    if (!edit) return;
    const onKey = (ev: KeyboardEvent) => {
      if (!isMod(ev) || ev.key !== "s" || useStore.getState().modal) return;
      if (!editingRef.current && !editCount(latest())) return;
      const a = document.activeElement;
      if (a instanceof HTMLTextAreaElement && !wrap.current?.contains(a)) return;
      ev.preventDefault();
      ev.stopPropagation();
      void submit();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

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

  const exportAs = async (f: DocFormat) => {
    const path = await save({ defaultPath: `${exportName}.${f.ext}`, title: `Export rows as ${f.name}` }).catch(() => null);
    if (!path) return;
    try {
      await api.writeTextFile(path, renderAny(f, order));
      showToast(`Exported ${set.rows.length} rows`);
    } catch (e) {
      showToast(errText(e));
    }
  };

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
  const failName = failRow === null ? "" : target?.pk.map((i) => set.rows[failRow]?.[i]).filter((v) => v != null).join(", ") || String(failRow + 1);
  const failBlock = saveErr && showFail && <SaveFailure err={saveErr.err} row={failRow === null ? null : { name: failName, deleted: !!edits.deleted[failRow] }} />;

  /** the right-click menu's edit items for display row dr, column c */
  const editItems = (dr: number, c: number): MenuItem[] => {
    if (!edit) return [];
    const r = order[dr];
    const locked = !!lockedWhy(r, c);
    const changed = !!edits.cells[r] && c in edits.cells[r];
    const close = (f: () => void) => () => {
      setCtx(null);
      wrap.current?.focus();
      f();
    };
    return [
      { label: "Edit value", kbd: "↵", disabled: locked, run: close(() => startEdit(dr, c)) },
      ...(edit.noNull ? [] : [{ label: "Set to NULL", disabled: locked || cur(r, c) === null, run: close(() => setCell(r, c, null)) }]),
      ...(changed ? [{ label: "Revert value", run: close(() => setCell(r, c, set.rows[r][c])) }] : []),
      { label: `${edits.deleted[r] ? "Restore" : "Delete"} ${edit.rowWord ?? "row"}`, kbd: keyLabel("⌘⌫"), disabled: !target, run: close(() => toggleDelete(r)) },
    ];
  };

  const tools = (
    <>
      {lead}
      {edit && (pending > 0 || saving) && (
        <div className="edit-bar" role="group" aria-label="Unsaved changes">
          {saveErr && !saving ? (
            failRow !== null ? (
              <button type="button" className="edit-fail" title="Go to the row that wasn't saved" onClick={goToFail}>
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
          <button type="button" className="btn btn--primary" aria-busy={saving || undefined} disabled={saving} title={edit.saveTitle ?? `Write the changes in one transaction  ${keyLabel("⌘S")}`} onClick={() => void submit()}>
            {saving && <span className="spinner" />}
            Save
          </button>
          <button type="button" className="btn" disabled={saving} title="Discard the changes" onClick={revertAll}>
            Discard
          </button>
        </div>
      )}
      {pager}
      <div className="res-actions">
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
        {(["Copy", "Export"] as const).map((what) => (
          <MenuButton key={what} label={`${what} rows`} title={what} icon={what === "Copy" ? <Copy {...ico} /> : <Download {...ico} />}>
            {(close) => (
              <div className="menu" role="menu" aria-label={`${what} as`}>
                <p className="menu-note">{what} as</p>
                {formats.map((f) => (
                  <button
                    key={f.name}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      if (what === "Copy") void copyText(renderAny(f, order), `${set.rows.length} rows as ${f.name}`);
                      else void exportAs(f);
                    }}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            )}
          </MenuButton>
        ))}
      </div>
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
                const TI = c.enumValues ? CircleDot : TYPE_ICON[kinds[i]];
                const k = keys?.[c.name] ?? (target?.pk.includes(i) ? { primary: true } : undefined);
                const dir = onOrderBy ? (orderBy?.col === c.name ? (orderBy.desc ? -1 : 1) : 0) : sort?.col === i ? sort.dir : 0;
                return (
                  <th key={i} scope="col" data-c={i} data-enum={c.enumValues ? "" : undefined} className={[kinds[i] === "num" ? "num" : "", pins[i] ?? ""].join(" ").trim() || undefined} aria-sort={dir === 1 ? "ascending" : dir === -1 ? "descending" : "none"}>
                    <button type="button" className="th-btn" title={onOrderBy ? "Order the table by this column" : "Sort the rows on screen"} onClick={() => (onOrderBy ? onOrderBy(c.name) : sortBy(i))}>
                      <TI {...icoC("t-ico")} />
                      <span className="col-name">{c.name}</span>
                      {k?.primary && (
                        <span className="col-key" title="Primary key">
                          <KeyRound {...icoC("k-ico")} />
                        </span>
                      )}
                      {!k?.primary && k?.references && (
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
            {order.map((ri, di) => (
              <GridRow
                key={ri}
                row={set.rows[ri]}
                missing={set.missing?.[ri]}
                n={ri}
                kinds={kinds}
                selCol={sel?.r === di ? sel.c : -1}
                changed={edits.cells[ri]}
                deleted={edits.deleted[ri]}
                editCol={editing?.r === ri ? editing.c : -1}
                editor={editing?.r === ri ? editor : undefined}
                view={view}
                pins={pins}
                failed={failRow === ri}
              />
            ))}
          </tbody>
        </table>
      </div>
      {col && sel ? (
        <div className="inspector" aria-live="polite">
          {failBlock}
          <div className="ins-where">
            <span className="ins-col">{col.name}</span>
            <span className="ins-type">{col.type}</span>
            <span className="ins-row">row {order[sel.r] + 1}</span>
            {edits.cells[order[sel.r]] && sel.c in edits.cells[order[sel.r]] && <span className="ins-edited">edited</span>}
            {edits.deleted[order[sel.r]] && <span className="ins-deleted">to delete</span>}
          </div>
          <div className={`ins-value${value === null || selMissing ? " is-null" : ""}`}>{selMissing ? "missing, this document has no such field" : value === null ? "null, no value" : value}</div>
          <button type="button" className="icon-btn ins-copy" title="Copy value" aria-label="Copy value" disabled={value === null} onClick={() => value !== null && value !== undefined && void copyText(value, "the value")}>
            <Copy {...ico} />
          </button>
        </div>
      ) : (
        failBlock && <div className="inspector">{failBlock}</div>
      )}
      {ctx && (
        <CellMenu
          x={ctx.x}
          y={ctx.y}
          isNull={cur(order[ctx.r], ctx.c) === null || missingAt(order[ctx.r], ctx.c)}
          formats={formats}
          items={editItems(ctx.r, ctx.c)}
          onClose={closeCtx}
          onValue={() => {
            const v = cur(order[ctx.r], ctx.c);
            setCtx(null);
            wrap.current?.focus();
            if (v !== null && v !== undefined) void copyText(v, "the value");
          }}
          onRow={(f) => {
            const ri = order[ctx.r];
            setCtx(null);
            wrap.current?.focus();
            if (set.rows[ri]) void copyText(renderAny(f, [ri]), `the row as ${f.name}`);
          }}
        />
      )}
      {foot}
    </>
  );
}
