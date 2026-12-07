import "./ResultCells.css";
import { memo, useLayoutEffect, useRef, type ReactNode } from "react";
import { boolOf, tsParts, type Kind } from "../lib/cells";
import { shellTokens } from "../lib/bson";
import type { CellDone } from "../lib/edit";
import { isMod } from "../lib/platform";

/**
 * The result grid's cells (ResultGrid.tsx): a value drawn by its column's kind, a row of them, and the textbox over a
 * cell being edited. Their rules are in ResultGrid.css.
 */

/** MongoDB: a value in mongosh's words, coloured like the JSON cells */
export function ShellText({ s }: { s: string }) {
  return (
    <>
      {shellTokens(s).map((t, i) => (t.c ? <span key={i} className={{ k: "jk", s: "js", n: "jnum", b: "jn", f: "jf", p: "jp" }[t.c]}>{t.t}</span> : t.t))}
    </>
  );
}

/** JSON on one line, keys, strings and literals coloured (the cell); the inspector shows the text as is. */
function jsonHtml(v: unknown): ReactNode {
  if (v === null) return <span className="jn">null</span>;
  if (typeof v === "string") return <span className="js">{JSON.stringify(v)}</span>;
  if (typeof v !== "object") return <span className="jn">{String(v)}</span>;
  if (Array.isArray(v))
    return (
      <>
        [
        {v.map((x, i) => (
          <span key={i}>
            {i > 0 && ", "}
            {jsonHtml(x)}
          </span>
        ))}
        ]
      </>
    );
  const entries = Object.entries(v as Record<string, unknown>);
  return (
    <>
      {"{ "}
      {entries.map(([k, x], i) => (
        <span key={k}>
          {i > 0 && ", "}
          <span className="jk">{JSON.stringify(k)}</span>: {jsonHtml(x)}
        </span>
      ))}
      {entries.length ? " }" : "}"}
    </>
  );
}

function Cell({ v, kind, sel, ci, edited, editor, pin, missing }: { v: string | null; kind: Kind; sel: boolean; ci: number; edited: boolean; editor?: ReactNode; pin?: string; missing?: boolean }) {
  const s = (sel ? " cell-sel" : "") + (edited ? " cell-edit" : "") + (pin ? ` ${pin}` : "");
  // MongoDB: the document has no such field. Not null: no pill, a faint hatch, and the inspector says so.
  if (missing)
    return (
      <td className={`missing${s}`} data-c={ci}>
        <span className="visually-hidden">missing</span>
      </td>
    );
  if (editor)
    return (
      <td className={`cell-editing${kind === "num" ? " num" : ""}${pin ? ` ${pin}` : ""}`} data-c={ci}>
        {editor}
      </td>
    );
  if (v === null)
    return (
      <td className={`null${kind === "num" ? " num" : ""}${s}`} data-c={ci}>
        <span className="null-pill">null</span>
      </td>
    );
  if (kind === "num")
    return (
      <td className={`num${s}`} data-c={ci}>
        {v}
      </td>
    );
  if (kind === "oid")
    return (
      <td className={`oid${s}`} data-c={ci}>
        {v}
      </td>
    );
  if (kind === "doc" || kind === "arr")
    return (
      <td className={`json${s}`} data-c={ci}>
        <ShellText s={v} />
      </td>
    );
  if (kind === "bool") {
    const b = boolOf(v);
    if (b !== null)
      return (
        <td className={`bool${s}`} data-c={ci}>
          {/* both as words: an icon for one and a word for the other read as two kinds of value */}
          <span className={b ? "yes" : "no"}>{b ? "True" : "False"}</span>
        </td>
      );
  }
  if (kind === "ts") {
    const p = tsParts(v);
    if (p)
      return (
        <td className={`ts${s}`} data-c={ci}>
          {p.d && <span className="d">{p.d}</span>}
          {p.d && p.t ? " " : ""}
          {p.t && <span className="t">{p.t}</span>}
          {p.tz && <span className="tz">{p.tz}</span>}
        </td>
      );
  }
  if (kind === "json") {
    try {
      return (
        <td className={`json${s}`} data-c={ci}>
          {jsonHtml(JSON.parse(v))}
        </td>
      );
    } catch {
      /* not JSON after all: plain text */
    }
  }
  const nl = v.indexOf("\n");
  if (nl >= 0) {
    const more = v.split("\n").length - 1;
    return (
      <td className={`long${s}`} data-c={ci}>
        <span className="first">{v.slice(0, nl)}</span>
        <span className="more">
          +{more} line{more > 1 ? "s" : ""}
        </span>
      </td>
    );
  }
  return (
    <td className={s.trim() || undefined} data-c={ci}>
      {v}
    </td>
  );
}

export const GridRow = memo(function GridRow({
  row,
  n,
  kinds,
  selCol,
  changed,
  deleted,
  editCol,
  editor,
  view,
  pins,
  missing,
  failed,
}: {
  row: (string | null)[];
  /** MongoDB: the cells whose document has no such field */
  missing?: boolean[];
  n: number;
  kinds: Kind[];
  /** the columns in the order they are drawn: indexes into row */
  view: number[];
  /** the frozen columns' classes, by column */
  pins: Record<number, string>;
  selCol: number;
  /** values edited and not yet saved, by column */
  changed?: Record<number, string | null>;
  deleted?: boolean;
  editCol: number;
  editor?: ReactNode;
  /** the last save stopped at this row's statement */
  failed?: boolean;
}) {
  const cls = [deleted ? "row-del" : changed ? "row-edit" : "", failed ? "row-fail" : ""].join(" ").trim();
  return (
    <tr aria-selected={selCol >= 0 ? true : undefined} data-n={n} className={cls || undefined}>
      {view.map((i) => {
        const ed = !!changed && i in changed;
        return <Cell key={i} v={ed ? changed![i] : row[i]} kind={kinds[i]} sel={i === selCol} ci={i} edited={ed} editor={i === editCol ? editor : undefined} pin={pins[i]} missing={missing?.[i]} />;
      })}
    </tr>
  );
});

/** The textbox over a cell being edited. Enter or leaving it keeps the text, Tab moves on, Esc puts the value back. */
export function CellEditor({ value, onChange, onDone }: { value: string; onChange: (v: string) => void; onDone: (d: CellDone) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      className="cell-input"
      rows={1}
      spellCheck={false}
      autoComplete="off"
      aria-label="Cell value"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (isMod(e) && e.key === "s") return;
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onDone({ keep: false });
        } else if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          onDone({ keep: true });
        } else if (e.key === "Tab") {
          e.preventDefault();
          onDone({ keep: true, move: e.shiftKey ? -1 : 1 });
        }
      }}
      onBlur={() => onDone({ keep: true, blurred: true })}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    />
  );
}
