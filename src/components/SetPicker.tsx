import "./SetPicker.css";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Plus, Search, ico } from "./Icon";

/** One row of a SetPicker menu. `use` marks a "Use "…"" row that takes what was typed. */
export interface PickItem {
  value: string;
  label: string;
  /** heading the row sits under; a run of rows with the same group shares one heading */
  group?: string;
  /** muted text on the right, e.g. "default" */
  meta?: string;
  /** drawn on the label, e.g. a font family in its own face */
  style?: CSSProperties;
  /** the "nothing picked" row, drawn muted */
  unset?: boolean;
  use?: boolean;
}

/** the first search word, underlined in a name */
export function Hl({ name, q }: { name: string; q: string }) {
  const w = q.trim().toLowerCase().split(/\s+/)[0];
  const i = w ? name.toLowerCase().indexOf(w) : -1;
  if (i < 0) return <>{name}</>;
  return (
    <>
      {name.slice(0, i)}
      <mark>{name.slice(i, i + w.length)}</mark>
      {name.slice(i + w.length)}
    </>
  );
}

/**
 * A Settings dropdown with the scheme picker's look and keys (voidHTTP's SetPicker): a 40px trigger with an optional
 * glyph, a .menu fixed to the window beside it, an optional search field, grouped rows with a check on the current
 * one. Arrows move, Enter picks, Escape and Tab close the menu (not Settings). `onPeek` hears the highlighted value
 * while the menu is open and null when it closes. Preview: .hallmark/preview/settings.html (Appearance: font menu).
 */
export function SetPicker(p: {
  id: string;
  label: string;
  lead?: ReactNode;
  /** what the trigger shows */
  face: ReactNode;
  value: string;
  items: (q: string) => PickItem[];
  /** search field placeholder; leave out for a short list with no search */
  search?: string;
  empty?: string;
  className?: string;
  menuClass?: string;
  onPick: (v: string) => void;
  onPeek?: (v: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const list = open ? p.items(q) : [];
  const peek = useRef(p.onPeek);
  peek.current = p.onPeek;

  const close = (pick?: string, refocus = true) => {
    setOpen(false);
    setQ("");
    peek.current?.(null);
    if (pick !== undefined) p.onPick(pick);
    if (refocus) trigger.current?.focus();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const move = (i: number) => {
    setActive(i);
    peek.current?.(list[i] && !list[i].use ? list[i].value : null);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && closeRef.current(undefined, false);
    // capture on document, ahead of the Dialog's Escape on window; preventDefault tells it this key is used
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      closeRef.current();
    };
    // fixed where it opened, so the page moving under it closes it; its own list may scroll
    const drift = (e: Event) => !(e.target instanceof Node && menuRef.current?.contains(e.target)) && closeRef.current(undefined, false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("scroll", drift, true);
    window.addEventListener("resize", drift);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("scroll", drift, true);
      window.removeEventListener("resize", drift);
    };
  }, [open]);
  // Settings closing with the menu open must not leave a peek on show
  useEffect(() => () => peek.current?.(null), []);
  // beside the trigger, right edges lined up; above it (pinned by its bottom edge) when only that side has room. Every
  // render: the menu's height follows the search
  useLayoutEffect(() => {
    const m = menuRef.current, t = trigger.current;
    if (!open || !m || !t) return;
    const a = t.getBoundingClientRect(), r = m.getBoundingClientRect();
    const room = innerHeight - a.bottom - 12;
    m.style.left = `${Math.max(8, a.right - r.width)}px`;
    if (r.height > room && a.top - 12 > room) {
      m.style.top = "";
      m.style.bottom = `${innerHeight - a.top + 4}px`;
    } else {
      m.style.bottom = "";
      m.style.top = `${a.bottom + 4}px`;
    }
  });
  // opening focuses the search, or the list when there is none
  useEffect(() => {
    if (open) (findRef.current ?? listRef.current)?.focus();
  }, [open]);
  // keep the highlighted row in view by scrolling the list only (scrollIntoView could move the page and close the menu).
  // Every render; it moves the list only when the highlight is out of view
  useLayoutEffect(() => {
    const l = listRef.current;
    const b = l?.querySelector<HTMLElement>(".active");
    if (!l || !b) return;
    const head = b.previousElementSibling as HTMLElement | null;
    const top = head?.classList.contains("ths-group") ? head.offsetTop : b.offsetTop;
    if (top < l.scrollTop) l.scrollTop = top;
    else if (b.offsetTop + b.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = b.offsetTop + b.offsetHeight - l.clientHeight;
  });

  const keys = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.length) move((active + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (list[active]) close(list[active].value);
    } else if (e.key === "Tab") {
      e.preventDefault();
      close();
    }
  };

  const listId = `${p.id}-list`;
  return (
    <div className="ths" ref={wrap}>
      <button
        ref={trigger}
        id={p.id}
        type="button"
        className={`field ths-trigger${p.className ? ` ${p.className}` : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={p.label}
        onClick={() => {
          if (open) return close();
          setQ("");
          setActive(Math.max(0, p.items("").findIndex((x) => !x.use && x.value === p.value)));
          setOpen(true);
        }}
      >
        {p.lead && <span className="lead">{p.lead}</span>}
        {p.face}
        <ChevronDown {...ico} />
      </button>
      {open && (
        <div ref={menuRef} className={`menu ths-menu${p.menuClass ? ` ${p.menuClass}` : ""}`} role="dialog" aria-label={p.label} onKeyDown={keys}>
          {p.search && (
            <div className="search">
              <Search {...ico} />
              <input
                ref={findRef}
                className="field"
                placeholder={p.search}
                aria-label={p.search}
                aria-controls={listId}
                aria-activedescendant={list[active] ? `${p.id}-o${active}` : undefined}
                spellCheck={false}
                autoComplete="off"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(0);
                  peek.current?.(null);
                }}
              />
            </div>
          )}
          {list.length === 0 ? (
            <div className="ths-empty">{p.empty ?? "No matches"}</div>
          ) : (
            // mousedown keeps focus where it is, so the arrow keys still work after a click
            <div
              className="ths-list"
              id={listId}
              role="listbox"
              aria-label={p.label}
              aria-activedescendant={p.search ? undefined : `${p.id}-o${active}`}
              tabIndex={p.search ? undefined : -1}
              ref={listRef}
              onMouseDown={(e) => e.preventDefault()}
            >
              {list.map((x, i) => {
                const cur = !x.use && x.value === p.value;
                const head = x.group && x.group !== list[i - 1]?.group ? <div className="ths-group">{x.group}</div> : null;
                return (
                  <div key={`${x.use ? "use:" : ""}${x.value}`} role="presentation">
                    {head}
                    <button
                      id={`${p.id}-o${i}`}
                      type="button"
                      role="option"
                      aria-selected={cur}
                      className={i === active ? "active" : undefined}
                      onMouseMove={() => i !== active && move(i)}
                      onClick={() => close(x.value)}
                    >
                      {x.use ? (
                        <>
                          <Plus {...ico} />
                          <span className="name use">
                            Use <q>{x.label}</q>
                          </span>
                        </>
                      ) : (
                        <>
                          {cur ? <Check {...ico} /> : <span className="tick-gap" />}
                          <span className={`name${x.unset ? " unset" : ""}`} style={x.style}>
                            {p.search ? <Hl name={x.label} q={q} /> : x.label}
                          </span>
                          {x.meta && <span className="meta">{x.meta}</span>}
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
