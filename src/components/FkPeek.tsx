import "./FkPeek.css";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../store";
import { boolOf, kindOf, tsParts } from "../lib/cells";
import { TYPE_ICON } from "../lib/typeIcons";
import { errText } from "../lib/api";
import { useCopied } from "../lib/copyText";
import { isMod, keyLabel } from "../lib/platform";
import { fkLabel, fkLinks, fkSelect, fkShownWhere, fkValues, fkWhere, type FkLink, type FollowReq, type PeekResult } from "../lib/fk";
import type { Engine } from "../types";
import { EmptyState, Obj } from "./EmptyState";
import { ArrowLeft, Check, ChevronRight, CircleDot, Copy, ExternalLink, KeyRound, Link, MoveUpRight, Pencil, TriangleAlert, Unlink, X, ico, icoC } from "./Icon";

/** one row followed: the key, its values, and what the read brought back (none yet while it reads) */
type Level = { link: FkLink; values: string[]; types: string[]; result?: PeekResult };

/** how long the peek takes to fade out (FkPeek.css's --dur-short) */
const CLOSE_MS = 160;

/** why a key can point at nothing, by engine: the database didn't check it for this row */
const unchecked = (engine: Engine): string => {
  if (engine === "postgres" || engine === "cockroach" || engine === "supabase") return "The key isn't checked for this row. That happens with a key added NOT VALID.";
  if (engine === "sqlite") return "SQLite only checks foreign keys when foreign_keys is on, so a row can point at nothing.";
  if (engine === "mysql" || engine === "mariadb") return "That happens when rows were loaded with foreign_key_checks off.";
  return "The database didn't stop it, so the key isn't checked for this row.";
};

/** a value as the grid reads it by its type */
function PeekValue({ type, v }: { type: string; v: string }) {
  const kind = kindOf(type);
  if (kind === "bool") {
    const b = boolOf(v);
    if (b !== null) return <span className={`fk-bool ${b ? "yes" : "no"}`}>{b ? "True" : "False"}</span>;
  }
  if (kind === "ts") {
    const p = tsParts(v);
    if (p)
      return (
        <span>
          {p.d}
          {p.d && p.t ? " " : ""}
          {p.t && <span className="fk-t">{p.t}</span>}
          {p.tz && <span className="fk-tz">{p.tz}</span>}
        </span>
      );
  }
  if (kind === "json" || kind === "doc" || kind === "arr") return <span className="fk-json">{v}</span>;
  return <>{v}</>;
}

/**
 * The peek of the row a foreign key points at (T31), under the cell it opened from: one select … limit 1, the row as
 * names and values in the table's column order. A key of that row follows on in the peek (the trail, Back ⌥↑); Open
 * in a tab (⌘↵) opens the referenced table filtered to the row. Esc, Close or a click outside closes it.
 */
export function FkPeek({ tabId, engine, req, onClose }: { tabId: string; engine: Engine; req: FollowReq | null; onClose: () => void }) {
  // the request shown: kept while the peek fades out after req goes
  const [shown, setShown] = useState<FollowReq | null>(null);
  const [closing, setClosing] = useState(false);
  const [stack, setStack] = useState<Level[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);
  const titleId = useId();
  const copy = useCopied();
  const top = stack[stack.length - 1];

  /** reads a row and puts it on the stack (keep: on top of what's followed so far) */
  const read = useCallback(
    (lvl: Level, keep: boolean) => {
      setStack((s) => (keep ? [...s, lvl] : [lvl]));
      const done = (result: PeekResult) => setStack((s) => s.map((l) => (l === lvl ? { ...l, result } : l)));
      useStore
        .getState()
        .peekRow(tabId, lvl.link, lvl.values, lvl.types)
        .then(done, (e) => done({ kind: "error", sql: fkSelect(engine, lvl.link, fkWhere(engine, lvl.link, lvl.values, lvl.types)), message: errText(e), says: null }));
    },
    [tabId, engine],
  );

  // a new request starts over; none fades the peek out
  useEffect(() => {
    clearTimeout(hide.current);
    if (req) {
      setShown(req);
      setClosing(false);
      read({ link: req.link, values: req.values, types: req.types }, false);
    } else {
      setClosing(true);
      hide.current = setTimeout(() => {
        setShown(null);
        setStack([]);
        setClosing(false);
      }, CLOSE_MS);
    }
  }, [req, read]);
  useEffect(() => () => clearTimeout(hide.current), []);

  // under the cell, above it when there's more room there; kept in the window
  const place = useCallback(() => {
    const el = ref.current;
    const a = shown?.anchor;
    if (!el || !a) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const gap = 4;
    const below = innerHeight - a.bottom - 8;
    const above = a.top - 8;
    const up = h > below && above > below;
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, a.left))}px`;
    el.style.top = `${up ? Math.max(8, a.top - gap - h) : a.bottom + gap}px`;
    el.style.setProperty("--fk-max", `${Math.max(220, (up ? above : below) - gap)}px`);
  }, [shown]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again whenever what it shows changes (a row lands, a follow, Back)
  useLayoutEffect(() => {
    place();
    if (body.current) body.current.scrollTop = 0;
  }, [place, stack]);
  useEffect(() => {
    if (!shown) return;
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [shown, place]);

  // focus moves in when the row lands
  const landed = top?.result;
  useEffect(() => {
    if (landed && !closing && ref.current && !ref.current.contains(document.activeElement)) closeBtn.current?.focus({ preventScroll: true });
  }, [landed, closing]);

  // a click outside closes it; a key's arrow or the inspector's link opens it again instead, the cell menu's item too
  useEffect(() => {
    if (!shown || closing) return;
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest?.(".fk-go, .ins-fk, .ctx-menu")) onClose();
    };
    // Esc while the first read is out: the focus is still on the grid, so the peek's own onKey can't hear it
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !ref.current?.contains(document.activeElement)) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("mousedown", down);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", esc);
    };
  }, [shown, closing, onClose]);

  if (!shown || !top) return null;
  const { link, values, types, result } = top;
  const target = link.key.target;
  const where = fkWhere(engine, link, values, types);
  const sql = fkSelect(engine, link, where);

  /** follows an inner key, keeping the focus in the peek while it reads */
  const follow = (lvl: Level) => {
    ref.current?.focus({ preventScroll: true });
    read(lvl, true);
  };
  const back = (to = stack.length - 2) => {
    if (to < 0) return;
    ref.current?.focus({ preventScroll: true });
    setStack((s) => s.slice(0, to + 1));
  };
  const toTab = (l: FkLink, vals: string[], tys: string[]) => {
    useStore.getState().openTable(l.key.target.schema, l.key.target.table, { where: fkWhere(engine, l, vals, tys) });
    onClose();
  };
  const canTab = result?.kind === "row";

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.altKey && e.key === "ArrowUp") {
      e.preventDefault();
      back();
    } else if (e.altKey && e.key === "ArrowDown") {
      // the focused row's key, as its arrow
      const go = (document.activeElement as HTMLElement | null)?.closest(".fk-kv")?.querySelector<HTMLButtonElement>(".fk-go--in");
      if (go) {
        e.preventDefault();
        go.click();
      }
    } else if (isMod(e) && e.key === "Enter") {
      // the peek's, not the table tab's re-read
      e.preventDefault();
      e.stopPropagation();
      if (canTab) toTab(link, values, types);
    }
  };

  const rowPane = (r: Extract<PeekResult, { kind: "row" }>) => {
    const row = r.set.rows[0] ?? [];
    const inner = fkLinks(r.info, r.set.columns);
    return (
      <dl className="fk-row">
        {r.set.columns.map((col, i) => {
          const v = row[i] ?? null;
          const ic = r.info?.columns.find((c) => c.name === col.name);
          const l = inner[i];
          const refs = ic?.references ?? (l ? `${l.key.target.table}.${l.key.target.columns.join(", ")}` : null);
          const vals = l && fkValues(l, (c) => row[c]);
          const TI = col.enumValues ? CircleDot : TYPE_ICON[kindOf(col.type)];
          const kind = kindOf(col.type);
          return (
            <div key={i} className={`fk-kv${l ? " fk-kv--fk" : ""}`}>
              <dt>
                <TI {...icoC("t-ico")} />
                <span>{col.name}</span>
                {ic?.primary ? (
                  <span className="col-key" title="Primary key">
                    <KeyRound {...icoC("k-ico")} />
                  </span>
                ) : (
                  refs && (
                    <span className="col-key" title={`References ${refs}`}>
                      <Link {...icoC("k-ico")} />
                    </span>
                  )
                )}
              </dt>
              <dd className={[v === null ? "is-null" : "", kind === "text" || kind === "json" ? "fk-long" : ""].join(" ").trim() || undefined}>
                {v === null ? <span className="null-pill">null</span> : <PeekValue type={col.type} v={v} />}
                {l && vals && (
                  <button
                    type="button"
                    className="fk-go fk-go--in"
                    aria-label={`Open ${fkLabel(l, vals)}`}
                    title={`Open ${fkLabel(l, vals)}  ${keyLabel("⌥↓")}`}
                    onClick={(e) => {
                      const tys = l.at.map((c) => r.set.columns[c].type);
                      if (isMod(e)) toTab(l, vals, tys);
                      else follow({ link: l, values: vals, types: tys });
                    }}
                  >
                    <MoveUpRight {...ico} />
                  </button>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    );
  };

  return createPortal(
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: the peek's own keys (Esc, ⌥↑, ⌥↓, ⌘↵) from anything in it
    <div className="fk-peek" ref={ref} role="dialog" aria-labelledby={titleId} tabIndex={-1} data-closing={closing || undefined} onKeyDown={onKey}>
      <div className="fk-head">
        {stack.length > 1 && (
          <button type="button" className="icon-btn" aria-label="Back" title={`Back  ${keyLabel("⌥↑")}`} onClick={() => back()}>
            <ArrowLeft {...ico} />
          </button>
        )}
        <h2 id={titleId}>
          <span className="fk-tname">{target.table}</span>
          <code className="fk-where">{fkShownWhere(link, values)}</code>
        </h2>
        <button type="button" className="icon-btn" aria-label="Open in a tab" title={`Open ${target.table} in a tab, filtered to this row  ${keyLabel("⌘↵")}`} disabled={!canTab} onClick={() => toTab(link, values, types)}>
          <ExternalLink {...ico} />
        </button>
        <button type="button" className="icon-btn" ref={closeBtn} aria-label="Close" title="Close  Esc" onClick={onClose}>
          <X {...ico} />
        </button>
      </div>
      {stack.length > 1 && (
        <nav className="fk-trail" aria-label="Followed so far">
          <span className="fk-crumb fk-crumb--from">{shown.from}</span>
          {stack.map((l, i) => (
            <Fragment key={i}>
              <ChevronRight {...icoC("fk-sep")} />
              {i === stack.length - 1 ? (
                <span className="fk-crumb" aria-current="true">
                  {fkLabel(l.link, l.values)}
                </span>
              ) : (
                <button type="button" className="fk-crumb link" onClick={() => back(i)}>
                  {fkLabel(l.link, l.values)}
                </button>
              )}
            </Fragment>
          ))}
        </nav>
      )}
      {stack.length === 1 && shown.edited && (
        <p className="fk-note">
          <Pencil {...ico} />
          <span>{values.join(", ")} isn't saved yet. This is the row it'll point at.</span>
        </p>
      )}
      <div className="fk-body" ref={body}>
        {!result ? (
          <div className="fk-pane" data-fk="loading">
            <span className="spinner" />
            <span>Reading {fkLabel(link, values)}</span>
          </div>
        ) : result.kind === "row" ? (
          <div className="fk-pane" data-fk="row">
            {rowPane(result)}
          </div>
        ) : result.kind === "none" ? (
          <div className="fk-pane fk-pane--empty" data-fk="none">
            <EmptyState
              size="sm"
              tone="match"
              icon={Unlink}
              title={
                <>
                  No row of <Obj>{target.table}</Obj> has {fkShownWhere(link, values)}
                </>
              }
              line={unchecked(engine)}
            />
          </div>
        ) : (
          <div className="fk-pane fk-pane--empty" data-fk="error">
            <EmptyState
              size="sm"
              tone="error"
              icon={TriangleAlert}
              title={
                <>
                  Couldn't read <Obj>{target.table}</Obj>
                </>
              }
              line={result.message}
              extra={result.says && <pre className="db-says es-says">{result.says}</pre>}
            />
          </div>
        )}
      </div>
      <p className="fk-foot">
        <code>{sql}</code>
        <button type="button" className="icon-btn fk-copy" aria-label="Copy the query" title={copy.copied() ? "Copied" : "Copy the query"} data-copied={copy.copied() || undefined} onClick={() => void copy.copy(sql, "the query")}>
          {copy.copied() ? <Check {...ico} /> : <Copy {...ico} />}
        </button>
      </p>
    </div>,
    document.body,
  );
}
