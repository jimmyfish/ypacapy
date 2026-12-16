import "./TypeField.css";
import { type InputHTMLAttributes, type KeyboardEvent, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { typeRows } from "../lib/colTypes";
import type { ColType } from "../lib/engine/types";
import { placePopup } from "../lib/popup";
import { Check, ChevronDown, ico, icoC } from "./Icon";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValue: (v: string) => void;
  types: readonly ColType[];
  /** the list's head: "PostgreSQL types" */
  label: string;
};

/**
 * The column editor's Type cell (T29). WKWebView draws no dropdown for a <datalist>, so the cell has its own: the
 * chevron, a click in the field or ↓ opens every type the engine suggests, the current one ticked; typing narrows
 * it. Any text still goes in: Enter keeps what's typed unless an arrow picked a row (numeric(14,4), a domain).
 * Esc closes the list; with it closed, Esc is the cell's own (back to the catalog's value).
 */
export function TypeField({ value, onValue, types, label, onKeyDown, onBlur, disabled, ...input }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  // false: the list was opened, not typed into, so it shows every type
  const [typed, setTyped] = useState(false);
  const [at, setAt] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top: number; minWidth: number } | null>(null);
  const rows = useMemo(() => (open ? typeRows(types, typed ? value : "", value) : []), [open, types, typed, value]);

  const show = () => {
    if (disabled || !types.length) return;
    setOpen(true);
    setTyped(false);
    setAt(typeRows(types, "", value).findIndex((r) => r.current));
  };
  const close = () => {
    setOpen(false);
    setPos(null);
  };
  const pick = (v: string) => {
    onValue(v);
    close();
  };

  // the list sits under the cell (above it near the window's bottom), fixed, so the grid's overflow doesn't cut it
  // biome-ignore lint/correctness/useExhaustiveDependencies: rows.length is the trigger: a filtered list changes height, so it's placed again
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const td = ref.current?.closest("td");
      const m = menu.current;
      if (!td || !m) return;
      const r = td.getBoundingClientRect();
      setPos({ ...placePopup(r.left, r.bottom + 4, r.top - 4, Math.max(m.offsetWidth, r.width), m.offsetHeight), minWidth: r.width });
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    };
  }, [open, rows.length]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: rows is the trigger: a new filter redraws the rows, so the picked one scrolls back into view
  useEffect(() => {
    if (at >= 0) menu.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at, rows]);

  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      setAt((i) => Math.max(-1, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
      return;
    }
    if (open && (e.key === "Enter" || e.key === "Escape")) {
      e.preventDefault();
      e.stopPropagation();
      const row = rows[at];
      if (e.key === "Enter" && row) return pick(row.name);
      close();
      if (e.key === "Enter") e.currentTarget.blur();
      return;
    }
    if (e.key === "Tab") close();
    onKeyDown?.(e);
  };

  const q = value.trim();
  const keeps = typed && at < 0;
  return (
    <>
      <input
        {...input}
        ref={ref}
        value={value}
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && at >= 0 ? `${listId}-${at}` : undefined}
        onChange={(e) => {
          onValue(e.target.value);
          if (!open && !disabled && types.length) setOpen(true);
          setTyped(true);
          setAt(-1);
        }}
        onClick={() => !open && show()}
        onKeyDown={keys}
        onBlur={(e) => {
          close();
          onBlur?.(e);
        }}
      />
      {!disabled && types.length > 0 && (
        <button
          type="button"
          className="tf-btn"
          tabIndex={-1}
          title="Show the types"
          aria-label="Show the types"
          aria-expanded={open}
          // the field keeps the focus, so its caret and blur stay as they were
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (open) return close();
            ref.current?.focus();
            show();
          }}
        >
          <ChevronDown {...ico} />
        </button>
      )}
      {open &&
        createPortal(
          <div className="menu tf-menu" ref={menu} style={pos ? { left: pos.left, top: pos.top, minWidth: Math.max(220, pos.minWidth) } : { visibility: "hidden" }}>
            <div className="tf-head">
              <b>{label}</b>
              <span className="tf-count">{typed && q ? `${rows.length} of ${types.length}` : `${types.length} types`}</span>
            </div>
            {rows.length > 0 && (
              <div className="tf-list" id={listId} role="listbox" aria-label={label}>
                {rows.map((r, i) => {
                  const s = typed ? q.toLowerCase() : "";
                  const hit = s ? r.name.toLowerCase().indexOf(s) : -1;
                  return (
                    <button
                      key={r.name}
                      id={`${listId}-${i}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      data-i={i}
                      className="tf-item"
                      aria-selected={i === at}
                      aria-current={r.current || undefined}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pick(r.name);
                      }}
                    >
                      <Check {...icoC("tf-cur")} />
                      <span className="tf-name">
                        {hit < 0 ? (
                          r.name
                        ) : (
                          <>
                            {r.name.slice(0, hit)}
                            <b>{r.name.slice(hit, hit + s.length)}</b>
                            {r.name.slice(hit + s.length)}
                          </>
                        )}
                      </span>
                      {r.also && <span className="tf-also">{r.also}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {typed && q && !rows.length && (
              <p className="tf-none">
                <b>{q}</b> isn't in the list. It goes in as typed.
              </p>
            )}
            <div className="tf-foot">
              <span>
                <kbd>↑</kbd>
                <kbd>↓</kbd> pick
              </span>
              <span>
                <kbd>Enter</kbd> {keeps ? "keeps what you typed" : "sets it"}
              </span>
              <span>
                <kbd>Esc</kbd> close
              </span>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
