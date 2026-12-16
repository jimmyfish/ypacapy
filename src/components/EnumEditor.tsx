import "./EnumEditor.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CellDone } from "../lib/edit";
import { Check, ChevronDown, icoC } from "./Icon";
import { isMod } from "../lib/platform";
import { placePopup } from "../lib/popup";

/**
 * Editing an enum cell: the box filters the type's labels (prefix matches first, then the rest that contain the
 * text, each in declared order) and the list under the cell picks one. Arrows move, Enter or a click sets, Tab
 * sets and moves on, Esc or leaving keeps the old value. Only a label can be set, so a typo never reaches the
 * server. The current value has the check.
 */
export function EnumEditor({ value, orig, typed, values, type, onDone }: { value: string; orig: string | null; typed: boolean; values: string[]; type: string; onDone: (d: CellDone) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(value);
  const [q, setQ] = useState(typed ? value : "");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return values;
    const starts = values.filter((v) => v.toLowerCase().startsWith(s));
    return [...starts, ...values.filter((v) => !starts.includes(v) && v.toLowerCase().includes(s))];
  }, [q, values]);
  const [at, setAt] = useState(() => (typed ? 0 : Math.max(0, values.indexOf(orig ?? ""))));
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once when the editor opens; typed only picks where the caret starts
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.focus();
    if (typed) t.setSelectionRange(t.value.length, t.value.length);
    else t.select();
  }, []);
  // the list sits under the cell (above it near the window's bottom), fixed, so the grid's overflow doesn't cut it
  // biome-ignore lint/correctness/useExhaustiveDependencies: shown.length is the trigger: a filtered list changes height, so it's placed again
  useLayoutEffect(() => {
    const place = () => {
      const td = ref.current?.closest("td");
      const m = list.current?.parentElement;
      if (!td || !m) return;
      const r = td.getBoundingClientRect();
      const h = m.offsetHeight;
      const w = m.offsetWidth;
      setPos(placePopup(r.left, r.bottom + 4, r.top - 4, w, h));
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [shown.length]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: shown is the trigger: a new filter redraws the rows, so the picked one scrolls back into view
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at, shown]);
  const pick = (v: string | undefined, move?: number) => onDone(v === undefined ? { keep: false } : { keep: true, move, pick: v });
  return (
    <>
      <input
        ref={ref}
        className="cell-input enum-input"
        role="combobox"
        aria-expanded="true"
        aria-controls="enum-list"
        aria-label={`Cell value, one of ${type}`}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setQ(e.target.value);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (isMod(e) && e.key === "s") return;
          e.stopPropagation();
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setAt((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(shown[at]);
          } else if (e.key === "Tab") {
            e.preventDefault();
            pick(shown[at] ?? orig ?? undefined, e.shiftKey ? -1 : 1);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onDone({ keep: false });
          }
        }}
        onBlur={() => onDone({ keep: false, blurred: true })}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      />
      <ChevronDown {...icoC("enum-chev")} />
      {createPortal(
        <div className="menu enum-menu" style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}>
          <div className="enum-head">
            <b>{type}</b>
            <span className="enum-count">{q.trim() ? `${shown.length} of ${values.length}` : `${values.length} values`}</span>
          </div>
          <div className="enum-list" id="enum-list" role="listbox" aria-label={`Values of ${type}`} ref={list}>
            {shown.map((v, i) => (
              <button
                key={v}
                type="button"
                role="option"
                tabIndex={-1}
                data-i={i}
                className="enum-item"
                aria-selected={i === at}
                aria-current={v === orig || undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(v);
                }}
              >
                <Check {...icoC("enum-cur")} />
                <span className="enum-name">{v}</span>
              </button>
            ))}
          </div>
          {!shown.length && <p className="enum-none">No value of {type} has that</p>}
        </div>,
        document.body,
      )}
    </>
  );
}
