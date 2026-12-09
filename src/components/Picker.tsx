import "./Picker.css";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePopover, type Place } from "../lib/usePopover";
import type { Engine } from "../types";
import { CONN_COLORS, connColor } from "../lib/connColors";
import { ConnTile } from "./ConnTile";
import { Check, ChevronDown, Search, ico } from "./Icon";
import { EngineIcon } from "./EngineIcon";
import { caps, ENGINE_FULL_NAME, ENGINE_GROUPS } from "../lib/caps";

export interface PickerOption<T> {
  value: T;
  label: string;
  /** shown before the label, in the field and in the list */
  icon: ReactNode;
}

/** the list under its field, or above it when there is no room below */
const placeUnder: Place = (r, menu) => {
  const h = menu?.offsetHeight ?? 0;
  const gap = 4;
  const below = window.innerHeight - r.bottom - gap;
  const up = below < h + 8 && r.top > below;
  return { left: r.left, width: r.width, ...(up ? { bottom: window.innerHeight - r.top + gap } : { top: r.bottom + gap }) };
};

/** the engine list: as placeUnder, kept within the window by its height, at most 420px */
const placeEngines: Place = (r, menu) => {
  const gap = 6;
  const below = window.innerHeight - r.bottom - gap - 12;
  const above = r.top - gap - 12;
  const h = menu?.scrollHeight ?? 0;
  const up = below < Math.min(h, 280) && above > below;
  return { left: r.left, width: r.width, maxHeight: Math.min(420, up ? above : below), ...(up ? { bottom: window.innerHeight - r.top + gap } : { top: r.bottom + gap }) };
};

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
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { open, show: pop, close, pos, menuRef, rootRef } = usePopover<HTMLSpanElement>(triggerRef, placeUnder);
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
    pop();
    // the list renders on this update; focus its current option once it is in the DOM
    requestAnimationFrame(() => optRefs.current[curIdx]?.focus());
  };
  const pick = (v: T) => {
    if (v !== value) onChange(v);
    close();
  };

  const onTriggerKey = (e: KeyboardEvent) => {
    if (open) return;
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      show();
    }
  };
  const onListKey = (e: KeyboardEvent) => {
    // Escape and Tab close it (usePopover)
    const keys: Record<string, () => void> = {
      ArrowDown: () => focusAt(active + 1),
      ArrowUp: () => focusAt(active - 1),
      Home: () => focusAt(0),
      End: () => focusAt(options.length - 1),
    };
    const run = keys[e.key];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };

  return (
    <span ref={rootRef} className={`picker${className ? ` ${className}` : ""}`}>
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
            className={`menu picker-menu${className ? ` ${className}-menu` : ""}`}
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

const familyOf = (e: Engine) => ENGINE_GROUPS.find(([, list]) => list.includes(e))?.[0] ?? "";

/** How a SearchPicker looks: its parts' classes and words, so each picker keeps its own CSS */
export interface SearchLook {
  /** the box around the field and its list */
  root: string;
  trigger: string;
  /** the floating box; with popLabel it is a dialog of that name */
  pop: string;
  popLabel?: string;
  /** the search row (an icon and a field) and the field's placeholder and name */
  find: string;
  findText: string;
  list: string;
  listLabel: string;
  /** a group (one heading and its options) and its heading */
  group?: string;
  head: string;
  /** a box around a group's options, when they sit in a grid */
  opts?: string;
  opt?: string;
  /** the line shown when nothing matches, and whether it sits inside the list or in its place */
  empty: string;
  emptyText: string;
  emptyInList?: boolean;
}

const cls = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ") || undefined;

/**
 * A field over a searchable, grouped listbox: the engine field (EnginePicker) and Settings' colour schemes (SchemeRow).
 * Options come in list order; options next to each other with the same group share its heading. Type to filter
 * (`matches` gets the search trimmed and lower-cased), Escape closes (usePopover), a press outside closes.
 *
 * Two ways to move through it:
 * - nav "focus": the arrows move focus into the options and walk them in reading order (Left and Right too, for a
 *   grid); Up from the first goes back to the search; Enter in the search takes the first match; Tab closes.
 * - nav "highlight": focus stays in the search and the arrows move a highlight (wrapping round), which `onHighlight`
 *   hears (the scheme previews on the whole app); Enter takes it, Tab and Escape close, the pointer moves it too.
 *
 * With `place` the list is portalled to <body> and follows the field as anything scrolls; without, it stays in the
 * field's box, fixed to the window beside the field (right edges lined up, above it when only that side has room),
 * and the page moving under it (a scroll outside it, a resize) closes it.
 */
export function SearchPicker<T>({
  id,
  options,
  value,
  keyOf,
  groupOf,
  matches,
  onPick,
  field,
  renderOption,
  look,
  nav,
  place,
  onHighlight,
}: {
  id: string;
  options: readonly T[];
  /** the key of the option the field shows */
  value: string;
  keyOf: (x: T) => string;
  groupOf: (x: T) => string;
  matches: (x: T, query: string) => boolean;
  onPick: (x: T) => void;
  /** what the field shows */
  field: ReactNode;
  renderOption: (x: T, s: { current: boolean; query: string }) => ReactNode;
  look: SearchLook;
  nav: "focus" | "highlight";
  place?: Place;
  onHighlight?: (key: string | null) => void;
}) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pop = usePopover(triggerRef, place);
  const { open, pos, menuRef, rootRef } = pop;
  const listId = `${id}-list`;
  const highlight = useRef(onHighlight);
  highlight.current = onHighlight;

  const query = q.trim().toLowerCase();
  const hits = query ? options.filter((x) => matches(x, query)) : [...options];
  const groups: { name: string; rows: { x: T; i: number }[] }[] = [];
  hits.forEach((x, i) => {
    const name = groupOf(x);
    const g = groups[groups.length - 1];
    if (g?.name === name) g.rows.push({ x, i });
    else groups.push({ name, rows: [{ x, i }] });
  });

  const show = () => {
    setQ("");
    setActive(Math.max(0, options.findIndex((x) => keyOf(x) === value)));
    highlight.current?.(null);
    pop.show();
    // the list renders on this update; focus the search once it is in the DOM (and bring the current option into
    // view: "highlight" scrolls its own list, below, so the page never moves and closes it)
    requestAnimationFrame(() => {
      if (nav === "focus") menuRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
      findRef.current?.focus();
    });
  };
  const close = (refocus = true) => {
    setQ("");
    highlight.current?.(null);
    pop.close(refocus);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  const pick = (x: T) => {
    onPick(x);
    close();
  };
  // "highlight": the highlight moves, and the option under it previews
  const move = (i: number) => {
    setActive(i);
    highlight.current?.(hits[i] ? keyOf(hits[i]) : null);
  };

  // closed another way (a press outside, Escape on an option): the search and the preview go with it
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) {
      setQ("");
      highlight.current?.(null);
    }
    wasOpen.current = open;
  }, [open]);
  // the picker going away (Settings closing) with the list open takes the preview with it
  useEffect(() => () => highlight.current?.(null), []);

  // beside the field, fixed to the window (every render: the list's height follows the search), pinned by its bottom
  // edge when above so the list shrinking as the search narrows keeps it against the field
  useLayoutEffect(() => {
    const m = menuRef.current, t = triggerRef.current;
    if (place || !open || !m || !t) return;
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
  // ...so the page moving under it (scroll, resize) closes it, while its own list may scroll
  const inline = !place;
  useEffect(() => {
    if (!inline || !open) return;
    const drift = (e: Event) => {
      if (!(e.target instanceof Node && menuRef.current?.contains(e.target))) closeRef.current(false);
    };
    window.addEventListener("scroll", drift, true);
    window.addEventListener("resize", drift);
    return () => {
      window.removeEventListener("scroll", drift, true);
      window.removeEventListener("resize", drift);
    };
  }, [inline, open, menuRef]);

  // "highlight": scroll the list only (scrollIntoView could move the page, and the page moving closes it); a group's
  // first option brings its heading along (every render; it moves the list only when the highlight is out of view)
  useLayoutEffect(() => {
    const l = listRef.current, b = l?.querySelector<HTMLElement>(".active");
    if (nav !== "highlight" || !l || !b) return;
    const head = (b.previousElementSibling ?? b.parentElement?.previousElementSibling) as HTMLElement | null;
    const top = head?.classList.contains(look.head) ? head.offsetTop : b.offsetTop;
    if (top < l.scrollTop) l.scrollTop = top;
    else if (b.offsetTop + b.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = b.offsetTop + b.offsetHeight - l.clientHeight;
  });

  const focusOpt = (i: number) => {
    if (i < 0) return findRef.current?.focus();
    menuRef.current?.querySelector<HTMLElement>(`[data-i="${Math.min(i, hits.length - 1)}"]`)?.focus();
  };
  const onTriggerKey = (e: KeyboardEvent) => {
    if (open) return;
    if (["ArrowDown", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      show();
    }
  };
  // "focus": on the list's box; Escape and Tab close it (usePopover)
  const onMenuKey = (e: KeyboardEvent) => {
    const inFind = e.target === findRef.current;
    const at = inFind ? -1 : Number((e.target as HTMLElement).dataset.i ?? -1);
    const keys: Record<string, () => void> = {
      ArrowDown: () => focusOpt(at + 1),
      ArrowRight: () => !inFind && focusOpt(at + 1),
      ArrowUp: () => focusOpt(at - 1),
      ArrowLeft: () => !inFind && focusOpt(at - 1),
      Home: () => !inFind && focusOpt(0),
      End: () => !inFind && focusOpt(hits.length - 1),
      Enter: () => inFind && hits.length > 0 && pick(hits[0]),
    };
    const run = keys[e.key];
    if (!run) return;
    // in the search, the side arrows and Home/End move the caret as usual
    if (inFind && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    // on an option, Enter clicks it as a button does
    if (!inFind && e.key === "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  // "highlight": on the search field
  const onFindKey = (e: KeyboardEvent) => {
    const n = hits.length;
    // preventDefault tells the Dialog this Escape is used: it closes the list, not the dialog
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const x = hits[active];
      if (x) pick(x);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (n) move((active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    }
  };

  const empty = <div className={look.empty}>{look.emptyText}</div>;
  const list = (
    // "highlight": a press in the list keeps focus in the search field, so the arrow keys still work after a click
    <div ref={listRef} className={look.list} id={listId} role="listbox" aria-label={look.listLabel} onMouseDown={nav === "highlight" ? (e) => e.preventDefault() : undefined}>
      {groups.map((g, gi) => {
        const opts = g.rows.map(({ x, i }) => {
          const current = keyOf(x) === value;
          return (
            <button
              key={keyOf(x)}
              type="button"
              role="option"
              id={`${id}-opt-${i}`}
              aria-selected={current}
              tabIndex={nav === "focus" ? -1 : undefined}
              className={cls(look.opt, nav === "highlight" && i === active && "active")}
              data-i={i}
              onMouseMove={nav === "highlight" ? () => i !== active && move(i) : undefined}
              onClick={() => pick(x)}
            >
              {renderOption(x, { current, query: q })}
            </button>
          );
        });
        return (
          <div key={g.name} className={look.group} role="group" aria-labelledby={`${id}-g${gi}`}>
            <div className={look.head} id={`${id}-g${gi}`}>
              {g.name}
            </div>
            {look.opts ? <div className={look.opts}>{opts}</div> : opts}
          </div>
        );
      })}
      {look.emptyInList && hits.length === 0 && empty}
    </div>
  );
  const box = (
    <div
      ref={menuRef}
      className={look.pop}
      role={look.popLabel ? "dialog" : undefined}
      aria-label={look.popLabel}
      style={place ? (pos ?? { visibility: "hidden" }) : undefined}
      onKeyDown={nav === "focus" ? onMenuKey : undefined}
    >
      <div className={look.find}>
        <Search {...ico} />
        <input
          ref={findRef}
          className="field"
          placeholder={look.findText}
          aria-label={look.findText}
          aria-controls={listId}
          aria-activedescendant={nav === "highlight" && hits.length ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (nav === "highlight") {
              setActive(0);
              highlight.current?.(null);
            }
          }}
          onKeyDown={nav === "highlight" ? onFindKey : undefined}
        />
      </div>
      {hits.length || look.emptyInList ? list : empty}
    </div>
  );

  return (
    <div ref={rootRef} className={look.root}>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        className={look.trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={nav === "focus" ? onTriggerKey : undefined}
      >
        {field}
      </button>
      {open && (place ? createPortal(box, document.body) : box)}
    </div>
  );
}

type EngineOpt = { engine: Engine; family: string };
const ENGINE_OPTS: EngineOpt[] = ENGINE_GROUPS.flatMap(([family, list]) => list.map((engine) => ({ engine, family })));

const ENGINE_LOOK: SearchLook = {
  root: "picker picker--engine",
  trigger: "field picker-trigger eng-trigger",
  pop: "eng-pop",
  find: "eng-find",
  findText: "Find an engine",
  list: "eng-list",
  listLabel: "Engine",
  group: "eng-grp",
  head: "eng-h",
  opts: "eng-opts",
  opt: "eng-opt",
  empty: "eng-none",
  emptyText: "No engine matches that.",
  emptyInList: true,
};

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
  return (
    <SearchPicker
      id={id}
      options={ENGINE_OPTS}
      value={value}
      keyOf={(o) => o.engine}
      groupOf={(o) => o.family}
      matches={(o, q) => `${ENGINE_FULL_NAME[o.engine]} ${o.engine} ${caps(o.engine).words} ${o.family}`.toLowerCase().includes(q)}
      onPick={(o) => o.engine !== value && onChange(o.engine)}
      look={ENGINE_LOOK}
      nav="focus"
      place={placeEngines}
      field={
        <>
          <EngineIcon engine={value} size={18} />
          <span className="picker-label">{ENGINE_FULL_NAME[value]}</span>
          <span className="eng-fam">{familyOf(value)}</span>
          <ChevronDown {...ico} className="ico select-chev" />
        </>
      }
      renderOption={(o, { current }) => (
        <>
          <EngineIcon engine={o.engine} size={18} />
          <span className="picker-label">{ENGINE_FULL_NAME[o.engine]}</span>
          <Check {...ico} className={`ico picker-check${current ? "" : " is-off"}`} />
        </>
      )}
    />
  );
}
