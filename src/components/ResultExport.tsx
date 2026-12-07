import "./ResultGrid.css";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { save } from "@tauri-apps/plugin-dialog";
import { FORMATS, FORMAT_EXT, render } from "../lib/cells";
import { api, errText } from "../lib/api";
import { keyLabel } from "../lib/platform";
import { useStore } from "../store";
import type { DocFormat, DocFormats, ResultSet } from "../types";
import { useDismiss } from "./useDismiss";
import { Copy, Download, ico } from "./Icon";

/**
 * Copy and export of results (ResultGrid.tsx and the document panes): the formats, the toolbar's menus, a cell's
 * right-click menu, and Copy and Export for documents shown without the grid. Their rules are in ResultGrid.css.
 */

/** The grid's own formats, from its rows, when the results bring none of their own */
export const TABLE_DOCS: DocFormats = { noun: "row", list: FORMATS.map((name) => ({ name, ext: FORMAT_EXT[name] })) };

/** A format's text for some documents, or rows when it is the table's own */
export const renderFormat = (f: DocFormat, set: ResultSet, idx: number[]) => {
  const rows = idx.map((i) => set.rows[i]);
  if (f.docs === undefined) return render(f.name, set.columns, rows);
  // an engine's format on results that came without documents: the rows as JSON
  return set.docs ? f.docs(idx.map((i) => set.docs![i])) : render("JSON", set.columns, rows);
};

export interface MenuItem {
  label: string;
  kbd?: string;
  disabled?: boolean;
  run: () => void;
}

/** A small menu next to the results: columns to jump to, copy and export formats. */
export function MenuButton({ label, title, icon, children }: { label: string; title: string; icon: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="menu-anchor" ref={ref}>
      <button type="button" className="icon-btn" title={title} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}
      </button>
      {open && children(() => setOpen(false))}
    </div>
  );
}

/** A result cell's right-click menu: copy its value, or its row in the Copy button's formats. Opens at the pointer. */
export function CellMenu({ x, y, isNull, items, formats, onValue, onRow, onClose }: { x: number; y: number; isNull: boolean; items: MenuItem[]; formats: DocFormat[]; onValue: () => void; onRow: (f: DocFormat) => void; onClose: () => void }) {
  const ref = useDismiss(true, onClose);
  const [pos, setPos] = useState({ left: x, top: y });
  // kept inside the window: flips up or left near an edge
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const r = m.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: y + r.height > innerHeight - 8 ? Math.max(8, y - r.height) : y });
    m.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [x, y, ref]);
  // a scroll or resize moves the cell away from the menu
  useEffect(() => {
    const close = () => onClose();
    window.addEventListener("resize", close);
    document.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("resize", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [onClose]);
  return createPortal(
    <div className="menu ctx-menu" role="menu" aria-label="Cell" ref={ref} style={pos} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it) => (
        <button key={it.label} type="button" role="menuitem" disabled={it.disabled} onClick={it.run}>
          {it.label}
          {it.kbd && <kbd>{it.kbd}</kbd>}
        </button>
      ))}
      {items.length > 0 && <hr />}
      <button type="button" role="menuitem" disabled={isNull} onClick={onValue}>
        Copy value<kbd>{keyLabel("⌘C")}</kbd>
      </button>
      <hr />
      <p className="menu-note">Copy row as</p>
      {formats.map((f) => (
        <button key={f.name} type="button" role="menuitem" onClick={() => onRow(f)}>
          {f.name}
        </button>
      ))}
    </div>,
    document.body,
  );
}

/**
 * Copy and Export for MongoDB documents shown without the grid (the JSON view): the grid's two menus, in MongoDB's
 * formats, for every document on the page.
 */
/** formats: the engine's own (MONGO_DOCS, ES_DOCS, QD_DOCS): what a document is called and how it copies */
export function DocsActions({ set, exportName, formats }: { set: ResultSet; exportName: string; formats: DocFormats }) {
  const showToast = useStore((s) => s.showToast);
  type F = DocFormat;
  const text = (f: F) => renderFormat(f, set, set.rows.map((_, i) => i));
  const plural = `${formats.noun}s`;
  const n = `${set.rows.length} ${set.rows.length === 1 ? formats.noun : plural}`;
  const run = async (what: "Copy" | "Export", f: F) => {
    if (what === "Copy")
      return navigator.clipboard?.writeText(text(f)).then(
        () => showToast(`Copied ${n} as ${f.name}`),
        (e) => showToast(errText(e)),
      );
    const path = await save({ defaultPath: `${exportName}.${f.ext}`, title: `Export ${plural} as ${f.name}` }).catch(() => null);
    if (!path) return;
    try {
      await api.writeTextFile(path, text(f));
      showToast(`Exported ${n}`);
    } catch (e) {
      showToast(errText(e));
    }
  };
  return (
    <div className="res-actions">
      {(["Copy", "Export"] as const).map((what) => (
        <MenuButton key={what} label={`${what} ${plural}`} title={what} icon={what === "Copy" ? <Copy {...ico} /> : <Download {...ico} />}>
          {(close) => (
            <div className="menu" role="menu" aria-label={`${what} as`}>
              <p className="menu-note">{what} as</p>
              {formats.list.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close();
                    void run(what, f);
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
  );
}
