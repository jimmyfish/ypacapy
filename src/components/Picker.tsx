import "./Picker.css";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { Engine } from "../types";
import { CONN_COLORS, connColor } from "../lib/connColors";
import { ConnTile } from "./ConnTile";
import { Check, ChevronDown, Search, ico } from "./Icon";
import { EngineIcon } from "./EngineIcon";

export interface PickerOption<T> {
  value: T;
  label: string;
  /** shown before the label, in the field and in the list */
  icon: ReactNode;
}

/**
 * A select drawn by hand, so every option can carry an icon: a field-styled button showing the current option,
 * over a listbox of all of them with a check on the current one.
 * The listbox is portalled to <body> at a fixed position under the field (above it when there is no room below),
 * so a scrolling parent such as .cx-panel cannot clip its ring and shadow.
 * Keyboard: Enter, Space or the arrows open it; arrows, Home and End move; Enter or Space picks; Escape or Tab closes.
 */
export function Picker<T extends string | number>({
  id,
  value,
  options,
  label,
  className,
  onChange,
}: {
  id: string;
  value: T;
  options: readonly PickerOption<T>[];
  /** the listbox's accessible name */
  label: string;
  className?: string;
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const ref = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const curIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const cur = options[curIdx];
  const listId = `${id}-list`;

  const focusAt = (i: number) => {
    const n = (i + options.length) % options.length;
    setActive(n);
    optRefs.current[n]?.focus();
  };
  const show = () => {
    setActive(curIdx);
    setOpen(true);
    // the list renders on this update; focus its current option once it is in the DOM
    requestAnimationFrame(() => optRefs.current[curIdx]?.focus());
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const pick = (v: T) => {
    if (v !== value) onChange(v);
    close();
  };

  // place the list against the field; follow it when anything scrolls or the window resizes
  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const h = menuRef.current?.offsetHeight ?? 0;
      const gap = 4;
      const below = window.innerHeight - r.bottom - gap;
      const up = below < h + 8 && r.top > below;
      setPos({
        left: r.left,
        width: r.width,
        ...(up
          ? { bottom: window.innerHeight - r.top + gap }
          : { top: r.bottom + gap }),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  // a press outside both the field and the list closes it; the list is portalled, so it is checked on its own
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t))
        setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onTriggerKey = (e: KeyboardEvent) => {
    if (open) return;
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      show();
    }
  };
  const onListKey = (e: KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => focusAt(active + 1),
      ArrowUp: () => focusAt(active - 1),
      Home: () => focusAt(0),
      End: () => focusAt(options.length - 1),
      // preventDefault keeps the dialog's own Escape handler from closing the whole dialog
      Escape: () => close(),
    };
    // back on the field before the browser moves focus, so Tab goes to the field after it, not the end of <body>
    if (e.key === "Tab") return close();
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };

  return (
    <span ref={ref} className={`picker${className ? " " + className : ""}`}>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        className="field picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={onTriggerKey}
      >
        {cur.icon}
        <span className="picker-label">{cur.label}</span>
        <ChevronDown {...ico} className="ico select-chev" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={`menu picker-menu${className ? " " + className + "-menu" : ""}`}
            id={listId}
            role="listbox"
            aria-label={label}
            style={pos ?? { visibility: "hidden" }}
            onKeyDown={onListKey}
          >
            {options.map((o, i) => {
              const sel = i === curIdx;
              return (
                <button
                  key={String(o.value)}
                  ref={(el) => {
                    optRefs.current[i] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={sel}
                  tabIndex={i === active ? 0 : -1}
                  className="picker-opt"
                  onClick={() => pick(o.value)}
                  onMouseEnter={() => setActive(i)}
                >
                  {o.icon}
                  <span className="picker-label">{o.label}</span>
                  <Check
                    {...ico}
                    className={`ico picker-check${sel ? "" : " is-off"}`}
                  />
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </span>
  );
}

/** Every convention colour, each previewed as the connection's own tile in that colour. */
export function ColorPicker({
  id,
  value,
  engine,
  onChange,
}: {
  id: string;
  value: number;
  engine: Engine;
  onChange: (id: number) => void;
}) {
  const options = CONN_COLORS.map((c) => ({
    value: c.id,
    label: c.name,
    icon: <ConnTile conn={{ engine, color: c.id }} small />,
  }));
  return (
    <Picker
      id={id}
      value={connColor(value).id}
      options={options}
      label="Connection color"
      className="picker--color"
      onChange={onChange}
    />
  );
}

export const ENGINE_LABELS: Record<Engine, string> = {
  postgres: "PostgreSQL",
  mysql: "MySQL / MariaDB",
  sqlite: "SQLite",
  mongo: "MongoDB",
  redis: "Redis",
  elasticsearch: "Elasticsearch",
  opensearch: "OpenSearch",
  mssql: "SQL Server",
  qdrant: "Qdrant",
  cockroach: "CockroachDB",
};

/** The engines by family, in list order. A family heads its group in the engine list and stands beside the name in the field. */
const ENGINE_FAMILIES: readonly (readonly [string, readonly Engine[]])[] = [
  ["SQL", ["postgres", "mysql", "sqlite", "mssql", "cockroach"]],
  ["Document", ["mongo"]],
  ["Key-value", ["redis"]],
  ["Search", ["elasticsearch", "opensearch"]],
  ["Vector", ["qdrant"]],
];
/** other words the filter matches, besides the name and the family */
const ENGINE_ALIASES: Record<Engine, string> = {
  postgres: "postgresql pg",
  mysql: "mariadb",
  sqlite: "file",
  mongo: "mongodb atlas",
  redis: "cache",
  elasticsearch: "elastic es",
  opensearch: "os",
  mssql: "sql server mssql microsoft azure sql t-sql tsql",
  qdrant: "vector embeddings similarity",
  cockroach: "cockroachdb crdb",
};
const familyOf = (e: Engine) => ENGINE_FAMILIES.find(([, list]) => list.includes(e))?.[0] ?? "";

/**
 * The engine field: the current engine's glyph, name and family, over a list grouped by family with a filter on top,
 * so it keeps working past 20 engines, where a row of chips stops at about 8.
 * Like Picker, the list is portalled to <body> at a fixed position under the field (above it when there is no room
 * below), so the scrolling .cx-panel cannot clip it.
 * Keyboard: Enter, Space or Down opens it with the filter focused; Down goes into the list, Enter takes the first match;
 * the arrows walk the options in reading order (Up from the first goes back to the filter); Escape or Tab closes.
 */
export function EnginePicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: Engine;
  onChange: (e: Engine) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const optRefs = useRef(new Map<Engine, HTMLButtonElement>());
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const listId = `${id}-list`;

  const query = q.trim().toLowerCase();
  const groups = ENGINE_FAMILIES.map(
    ([fam, list]) =>
      [
        fam,
        list.filter((e) => !query || `${ENGINE_LABELS[e]} ${e} ${ENGINE_ALIASES[e]} ${fam}`.toLowerCase().includes(query)),
      ] as const,
  ).filter(([, list]) => list.length > 0);
  const shown = groups.flatMap(([, list]) => list);

  const show = () => {
    setQ("");
    setOpen(true);
    // the list renders on this update; scroll to the current engine and focus the filter once it is in the DOM
    requestAnimationFrame(() => {
      optRefs.current.get(value)?.scrollIntoView({ block: "nearest" });
      findRef.current?.focus();
    });
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const pick = (e: Engine) => {
    if (e !== value) onChange(e);
    close();
  };
  const focusOpt = (i: number) => {
    if (i < 0) return findRef.current?.focus();
    optRefs.current.get(shown[Math.min(i, shown.length - 1)])?.focus();
  };

  // place the list against the field; follow it when anything scrolls or the window resizes
  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const gap = 6;
      const below = window.innerHeight - r.bottom - gap - 12;
      const above = r.top - gap - 12;
      const h = menuRef.current?.scrollHeight ?? 0;
      const up = below < Math.min(h, 280) && above > below;
      setPos({
        left: r.left,
        width: r.width,
        maxHeight: Math.min(420, up ? above : below),
        ...(up ? { bottom: window.innerHeight - r.top + gap } : { top: r.bottom + gap }),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  // a press outside both the field and the list closes it; the list is portalled, so it is checked on its own
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const onTriggerKey = (e: KeyboardEvent) => {
    if (open) return;
    if (["ArrowDown", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      show();
    }
  };
  const onMenuKey = (e: KeyboardEvent) => {
    // back on the field before the browser moves focus, so Tab goes to the field after it, not the end of <body>
    if (e.key === "Tab") return close();
    const inFind = e.target === findRef.current;
    const at = inFind ? -1 : shown.indexOf((e.target as HTMLElement).dataset.engine as Engine);
    const keys: Record<string, () => void> = {
      ArrowDown: () => focusOpt(at + 1),
      ArrowRight: () => !inFind && focusOpt(at + 1),
      ArrowUp: () => focusOpt(at - 1),
      ArrowLeft: () => !inFind && focusOpt(at - 1),
      Home: () => !inFind && focusOpt(0),
      End: () => !inFind && focusOpt(shown.length - 1),
      Enter: () => inFind && shown.length > 0 && pick(shown[0]),
      // stopPropagation keeps the dialog's own Escape handler from closing the whole dialog
      Escape: () => close(),
    };
    const run = keys[e.key];
    if (!run) return;
    // in the filter, the side arrows and Home/End move the caret as usual
    if (inFind && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    // on an option, Enter clicks it as a button does
    if (!inFind && e.key === "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };

  return (
    <span ref={ref} className="picker picker--engine">
      <button
        ref={triggerRef}
        type="button"
        id={id}
        className="field picker-trigger eng-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={onTriggerKey}
      >
        <EngineIcon engine={value} size={18} />
        <span className="picker-label">{ENGINE_LABELS[value]}</span>
        <span className="eng-fam">{familyOf(value)}</span>
        <ChevronDown {...ico} className="ico select-chev" />
      </button>
      {open &&
        createPortal(
          <div ref={menuRef} className="eng-pop" style={pos ?? { visibility: "hidden" }} onKeyDown={onMenuKey}>
            <div className="eng-find">
              <Search {...ico} />
              <input
                ref={findRef}
                className="field"
                placeholder="Find an engine"
                aria-label="Find an engine"
                aria-controls={listId}
                autoComplete="off"
                spellCheck={false}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div className="eng-list" id={listId} role="listbox" aria-label="Engine">
              {groups.map(([fam, list]) => (
                <div key={fam} className="eng-grp" role="group" aria-labelledby={`${id}-fam-${fam}`}>
                  <span className="eng-h" id={`${id}-fam-${fam}`}>
                    {fam}
                  </span>
                  <div className="eng-opts">
                    {list.map((e) => {
                      const sel = e === value;
                      return (
                        <button
                          key={e}
                          ref={(el) => {
                            if (el) optRefs.current.set(e, el);
                            else optRefs.current.delete(e);
                          }}
                          type="button"
                          role="option"
                          aria-selected={sel}
                          tabIndex={-1}
                          className="eng-opt"
                          data-engine={e}
                          onClick={() => pick(e)}
                        >
                          <EngineIcon engine={e} size={18} />
                          <span className="picker-label">{ENGINE_LABELS[e]}</span>
                          <Check {...ico} className={`ico picker-check${sel ? "" : " is-off"}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {shown.length === 0 && <p className="eng-none">No engine matches that.</p>}
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
}
