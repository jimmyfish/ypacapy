import "./VarsForm.css";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Engine } from "../types";
import { findVars, goesIn, type Goes, type SqlVar, type VarValue } from "../lib/vars";
import { comparedColumn } from "../lib/complete";
import { ENGINE_NAME } from "../lib/caps";
import { placePopup } from "../lib/popup";
import { myWire } from "../lib/sql";
import type { Completer } from "./CodeEditor";
import { Braces, Check, CircleDot, CircleSlash, CodeXml, Hash, Info, ListTree, Play, Type, ico, icoC, type IconType } from "./Icon";

/** past this many, the rows pack (name beside the field) and the list scrolls between the head and the buttons */
const MANY = 6;

type Enum = { type: string; labels: string[] };

/** the labels to show for what's typed: all of them for nothing or a label, else prefix matches, then the rest that contain it */
function filterLabels(labels: string[], v: string): string[] {
  const s = v.trim().toLowerCase();
  if (!s || labels.includes(v)) return labels;
  const starts = labels.filter((x) => x.toLowerCase().startsWith(s));
  return [...starts, ...labels.filter((x) => !starts.includes(x) && x.toLowerCase().includes(s))];
}

/**
 * The values form (T33): a popover under Run that asks for the variables of the SQL it would run, one field per name in
 * the order the SQL uses them, each saying how its value goes in. ↵ goes on to the next empty one, then submits; ⌘↵
 * (QueryPane's run key) submits. A :name compared to an enum column lists the enum's labels under its field.
 */
export function VarsForm(p: {
  sql: string;
  engine: Engine;
  /** the tab's title, for the head */
  title: string;
  /** the tab is a saved query: its values are kept with it */
  saved: boolean;
  mode: "run" | "explain";
  initial?: Record<string, VarValue>;
  complete?: Completer;
  formRef: RefObject<HTMLFormElement>;
  /** fading out: onGone when it has */
  leaving?: boolean;
  onSubmit: (values: Record<string, VarValue>) => void;
  onCancel: () => void;
  onGone: () => void;
}) {
  const { sql, engine, complete } = p;
  const vars = useMemo(() => findVars(sql), [sql]);
  const [vals, setVals] = useState<Record<string, VarValue>>(() => ({ ...p.initial }));
  // marked by a submit with empties: shown red while still empty
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const rows = useRef(new Map<string, HTMLDivElement>());
  const uid = useId();
  const input = (key: string) => rows.current.get(key)?.querySelector("input") ?? null;

  const goes = (v: SqlVar): Goes => goesIn(v, vals[v.key], engine);
  const missing = (v: SqlVar) => goes(v).kind === "missing";
  const bad = (v: SqlVar) => marked.has(v.key) && missing(v);
  const typed = (v: SqlVar) => v.raw || !!vals[v.key]?.asTyped;
  const set = (key: string, patch: Partial<VarValue>) => setVals((o) => ({ ...o, [key]: { ...(o[key] ?? { value: "" }), ...patch } }));

  // the enum a :name's first use is compared to; a table whose columns aren't read yet is read
  const enums = useMemo(() => {
    const m = new Map<string, Enum>();
    const todo: [string, string][] = [];
    if (complete)
      for (const v of vars) {
        if (v.raw) continue;
        const c = comparedColumn(sql, v.uses[0][0], complete);
        if (!c) continue;
        const e = complete.columns(c.schema, c.table);
        if (!e) todo.push([c.schema, c.table]);
        if (e?.state !== "loaded") continue;
        const lc = c.column.toLowerCase();
        const col = e.cols.find((x) => x.name === c.column) ?? e.cols.find((x) => x.name.toLowerCase() === lc);
        if (col?.enumValues?.length) m.set(v.key, { type: col.type, labels: col.enumValues });
      }
    return { m, todo };
  }, [sql, vars, complete]);
  useEffect(() => {
    for (const [s, t] of enums.todo) complete?.load(s, t);
  }, [enums, complete]);

  // the enum list: open under the focused enum field unless Esc closed it; at: the highlighted label
  const [focused, setFocused] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [at, setAt] = useState(0);
  const listVar = vars.find((v) => v.key === focused && enums.m.has(v.key) && !typed(v));
  const listEnum = listVar && listOpen ? enums.m.get(listVar.key) : undefined;
  const listValue = listVar ? (vals[listVar.key]?.value ?? "") : "";
  const shown = listEnum ? filterLabels(listEnum.labels, listValue) : [];
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  // fixed under the field and as wide as it, so the scrolling list never cuts it; the line under the field comes and
  // goes, so it's placed on every render
  useLayoutEffect(() => {
    const well = listEnum && listVar ? rows.current.get(listVar.key)?.querySelector(".qv-input") : null;
    if (!well || !menu.current) return;
    const b = well.getBoundingClientRect();
    const np = { ...placePopup(b.left, b.bottom + 4, b.top - 4, b.width, menu.current.offsetHeight), width: b.width };
    setPos((o) => (o && o.left === np.left && o.top === np.top && o.width === np.width ? o : np));
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: listens only while a list is open; keyed on whether it's open so typing a filter doesn't re-add the listener
  useEffect(() => {
    if (!listEnum) return;
    const shut = () => setListOpen(false);
    window.addEventListener("resize", shut);
    return () => window.removeEventListener("resize", shut);
  }, [!!listEnum]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: listEnum is the trigger: a list that opens or changes enum scrolls its highlighted label into view
  useEffect(() => {
    menu.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at, listEnum]);
  const pick = (key: string, x: string) => {
    set(key, { value: x });
    setListOpen(false);
  };

  // the first empty field, else the first, has focus when it opens
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once when the form opens; later edits must not move the focus
  useLayoutEffect(() => {
    const first = vars.find(missing) ?? vars[0];
    const el = first && input(first.key);
    el?.focus();
    el?.select();
  }, []);

  const focusRow = (key: string) => {
    rows.current.get(key)?.scrollIntoView({ block: "nearest" });
    input(key)?.focus();
  };
  const submit = () => {
    if (p.leaving) return;
    const miss = vars.filter(missing);
    if (miss.length) {
      setMarked(new Set(miss.map((v) => v.key)));
      focusRow(miss[0].key);
      return;
    }
    const out: Record<string, VarValue> = {};
    for (const v of vars) out[v.key] = { value: vals[v.key]?.value ?? "", ...(!v.raw && vals[v.key]?.asTyped ? { asTyped: true } : {}) };
    p.onSubmit(out);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, v: SqlVar, i: number) => {
    const en = enums.m.get(v.key);
    // the enum list's keys come first
    if (en && !typed(v)) {
      if (!listOpen && e.key === "ArrowDown") {
        e.preventDefault();
        setListOpen(true);
        return;
      }
      if (listOpen) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          setAt((n) => Math.max(0, Math.min(shown.length - 1, n + (e.key === "ArrowDown" ? 1 : -1))));
          return;
        }
        if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && shown.length && shown[at] !== listValue) {
          e.preventDefault();
          pick(v.key, shown[at]);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setListOpen(false);
          return;
        }
      }
    }
    if (e.key !== "Enter") return;
    // no implicit submit: ⌘↵ is QueryPane's run key, which submits
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) return;
    // ↵: on to the next empty one (after this one, then from the top); none left, it runs
    const left = vars.filter((x, j) => j !== i && missing(x));
    if (!left.length) return submit();
    focusRow((left.find((x) => vars.indexOf(x) > i) ?? left[0]).key);
  };

  const n = vars.length;
  const empty = vars.filter(missing).length;
  const badN = vars.filter(bad).length;
  const what = `${p.title} uses ${n === 1 ? "one variable" : `${n} variables`}.`;
  const many = n > MANY;

  return (
    <div
      className={`dialog auth ask qv-pop${many ? " qv-pop--many" : ""}`}
      role="dialog"
      aria-labelledby={`${uid}-title`}
      data-leaving={p.leaving || undefined}
      onAnimationEnd={(e) => p.leaving && e.target === e.currentTarget && p.onGone()}
    >
      <div className="auth-head">
        <span className="auth-badge">
          <Braces {...ico} />
        </span>
        <div className="auth-head-text">
          <h2 id={`${uid}-title`}>{p.mode === "explain" ? "Values for this plan" : "Values for this run"}</h2>
          <p>
            {what}{" "}
            {badN ? (
              <span className="qv-left qv-left--bad">
                {badN} still need{badN === 1 ? "s" : ""} a value.
              </span>
            ) : empty ? (
              <>
                <span className="qv-left">{empty} still empty.</span> ↵ goes to the next one.
              </>
            ) : (
              `↵ ${p.mode === "explain" ? "plans" : "runs"} it.`
            )}
          </p>
        </div>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: Esc from any field in the form closes the dialog, so the form catches it as its fields' keys bubble up */}
      <form
        ref={p.formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        // Esc closes it (an open enum list takes its own Esc first)
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          p.onCancel();
        }}
      >
        <div className="qv-rows" onScroll={() => setListOpen(false)}>
          {vars.map((v, i) => {
            const id = `${uid}-v${i}`;
            const val = vals[v.key]?.value ?? "";
            const g = goes(v);
            const isBad = bad(v);
            const en = enums.m.get(v.key);
            // MySQL and MariaDB compare an enum's labels ignoring case, and a WHERE there finds no row rather than failing
            const loose = myWire(engine);
            const isLabel = !!en && g.kind === "sql" && g.how === "text" && (loose ? en.labels.some((l) => l.toLowerCase() === val.toLowerCase()) : en.labels.includes(val));
            // a label the enum doesn't have; while its list is open a half-typed label is no mistake yet
            const off = !!en && g.kind === "sql" && g.how === "text" && !isLabel && listEnum !== en;
            const Kind: IconType = typed(v) ? CodeXml : g.kind === "missing" ? Braces : g.how === "null" ? CircleSlash : isLabel ? CircleDot : g.how === "text" ? Type : Hash;
            const asTypedNote = !v.raw && vals[v.key]?.asTyped ? ", as typed" : "";
            return (
              <div
                key={v.key}
                className="qv-row"
                data-raw={v.raw ? "" : undefined}
                data-bad={isBad ? "" : undefined}
                ref={(el) => {
                  if (el) rows.current.set(v.key, el);
                  else rows.current.delete(v.key);
                }}
              >
                <label className="qv-name" htmlFor={id}>
                  {v.key}
                </label>
                <span className="auth-input ask-input qv-input">
                  <Kind {...icoC("qv-kind")} />
                  <input
                    className="field"
                    id={id}
                    value={val}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={isBad}
                    aria-describedby={`${id}-goes`}
                    {...(en && !typed(v)
                      ? {
                          role: "combobox",
                          "aria-expanded": listEnum === en,
                          "aria-controls": `${uid}-enum`,
                          "aria-autocomplete": "list" as const,
                          "aria-activedescendant": listEnum === en && shown.length ? `${uid}-enum-${at}` : undefined,
                        }
                      : {})}
                    onChange={(e) => {
                      set(v.key, { value: e.target.value });
                      setListOpen(true);
                      setAt(0);
                    }}
                    onFocus={() => {
                      setFocused(v.key);
                      setListOpen(true);
                      setAt(Math.max(0, en?.labels.indexOf(val) ?? 0));
                    }}
                    onBlur={() => setFocused((f) => (f === v.key ? null : f))}
                    onKeyDown={(e) => onKey(e, v, i)}
                  />
                  {!v.raw && (
                    <button
                      type="button"
                      className="icon-btn qv-raw"
                      aria-pressed={!!vals[v.key]?.asTyped}
                      aria-label={`Put ${v.key} in as typed`}
                      title="As typed: no quotes. For an expression or a number kept as text"
                      onClick={() => {
                        set(v.key, { asTyped: !vals[v.key]?.asTyped });
                        input(v.key)?.focus();
                      }}
                    >
                      <CodeXml {...ico} />
                    </button>
                  )}
                </span>
                <p className={`qv-goes${off ? " qv-goes--warn" : ""}`} id={`${id}-goes`} aria-live="polite">
                  {isBad ? (
                    <>
                      Needs a value. Type <code>null</code> for NULL
                    </>
                  ) : g.kind === "missing" ? null : g.text === "" ? (
                    "Goes in as nothing"
                  ) : off ? (
                    <>
                      Goes in as <code>{g.text}</code>, not a value of {en.type}. {loose ? "It won't match any row" : `${ENGINE_NAME[engine]} will refuse it`}
                    </>
                  ) : (
                    <>
                      Goes in as{" "}
                      <code>
                        {g.text}
                        {v.cast && <span className="qv-cast">::{v.cast}</span>}
                      </code>
                      {asTypedNote}
                    </>
                  )}
                </p>
              </div>
            );
          })}
        </div>
        <p className="auth-note qv-note">
          <Info {...ico} />
          <span>{p.saved ? "The values stay with this saved query for next time." : "The values stay with this tab."}</span>
        </p>
        <footer className="auth-actions">
          <button type="button" className="btn auth-btn" onClick={p.onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn auth-btn auth-btn--primary">
            {p.mode === "explain" ? <ListTree {...ico} /> : <Play {...ico} />}
            {p.mode === "explain" ? "Explain" : "Run"}
            <span className="run-kbd" aria-hidden="true">
              ↵
            </span>
          </button>
        </footer>
      </form>
      {listEnum &&
        listVar &&
        createPortal(
          <div className="menu enum-menu qv-enum" ref={menu} style={pos ? { left: pos.left, top: pos.top, width: pos.width } : { visibility: "hidden" }}>
            <div className="enum-head">
              <b>{listEnum.type}</b>
              <span className="enum-count">{shown.length !== listEnum.labels.length ? `${shown.length} of ${listEnum.labels.length}` : `${listEnum.labels.length} values`}</span>
            </div>
            <div className="enum-list" id={`${uid}-enum`} role="listbox" aria-label={`Values of ${listEnum.type}`}>
              {shown.map((x, i) => (
                <button
                  key={x}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={`${uid}-enum-${i}`}
                  data-i={i}
                  className="enum-item"
                  aria-selected={i === at}
                  aria-current={x === listValue || undefined}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(listVar.key, x);
                  }}
                >
                  <Check {...icoC("enum-cur")} />
                  <span className="enum-name">{x}</span>
                </button>
              ))}
            </div>
            {!shown.length && <p className="enum-none">No value of {listEnum.type} has that. It still goes in as typed</p>}
          </div>,
          document.body,
        )}
    </div>
  );
}
