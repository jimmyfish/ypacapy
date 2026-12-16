import "./ConsoleHistory.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { useConsoleLog, type ConsoleEntry } from "../lib/consoleLog";
import { duration, stamp } from "../lib/time";
import { family } from "../lib/engines";
import { caps } from "../lib/caps";
import { EmptyState } from "./EmptyState";
import { Check, ChevronUp, ChevronsDownUp, CircleAlert, CircleCheck, CircleStop, CircleX, Copy, Info, Pencil, Radio, Search, Shredder, SquareCode, SquareTerminal, ico, icoC } from "./Icon";
import type { Engine } from "../types";
import { keyLabel } from "../lib/platform";
import { lineSegs, markErr, type Hist } from "../lib/consoleSegs";
import { Segs } from "./Segs";
import { useCopied } from "../lib/copyText";
import { dragResize } from "../lib/dragResize";
import { useModKey } from "../lib/useRunKey";
import { SegThumb } from "./SegThumb";

const NONE: ConsoleEntry[] = [];
/** the log's height: what the last drag left (kept on this Mac), 160 px until then */
const H_KEY = "ypacapy.console.height";
const OPEN_KEY = "ypacapy.console.open";
const H_DEFAULT = 160;
const H_MIN = 120;

const kept = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const keep = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private storage off: it just isn't remembered */
  }
};

/** SQL in the scheme's colours; Elasticsearch's method and path as the console colours them; MongoDB and Redis as sent.
 * One line (the row folds the newlines), so its runs are the opened statement's, end to end */
function Stmt({ text, history, engine }: { text: string; history: Hist; engine?: Engine }) {
  return <Segs segs={lineSegs(text, history, engine).flat()} />;
}

/** an opened row: the outcome on the left, the statement as the editor shows it on the right */
function EntryCard({ e, history, engine, onOpen }: { e: ConsoleEntry; history: Hist; engine: Engine; onOpen: () => void }) {
  const { copied, copy } = useCopied();
  const lines = useMemo(() => markErr(lineSegs(e.text, history, engine), e.error), [e.text, e.error, history, engine]);
  const { lang, says, name } = caps(engine);
  const [tone, Ico, head, sub] =
    e.flag === "err"
      ? (["err", CircleX, "Failed", /^\d{3}$/.test(e.result) ? `HTTP ${e.result}` : ""] as const)
      : e.flag === "cancel"
        ? (["cancel", CircleStop, "Cancelled", ""] as const)
        : e.flag === "write"
          ? (["write", Pencil, e.result, "written"] as const)
          : (["ok", CircleCheck, e.result, ""] as const);
  return (
    <div className="ch-card">
      <aside className="ch-out" data-tone={tone}>
        <p className="ch-out-head">
          <Ico {...ico} />
          <span>{head}</span>
          {sub && <small>{sub}</small>}
        </p>
        <dl className="ch-facts">
          <div>
            <dt>Took</dt>
            <dd className="num">{duration(Math.round(e.ms))}</dd>
          </div>
          <div>
            <dt>Sent</dt>
            <dd className="num">{stamp(e.at)}</dd>
          </div>
          <div>
            <dt>{e.who === "you" ? "Typed in" : "Sent for"}</dt>
            <dd title={e.what}>{e.what}</dd>
          </div>
          <div>
            <dt>By</dt>
            <dd>{e.who === "you" ? "You" : "ypacapy"}</dd>
          </div>
        </dl>
      </aside>
      <div className="ch-src">
        <div className="ch-src-bar">
          <span className="ch-lang">{lang}</span>
          <span className="ch-count">{lines.length === 1 ? "1 line" : `${lines.length} lines`}</span>
          <span className="ch-x-acts">
            <button type="button" className="icon-btn" aria-label="Copy the statement" title={copied() ? "Copied" : "Copy the statement"} data-copied={copied() || undefined} onClick={() => void copy(e.text, "the statement")}>
              {copied() ? <Check {...ico} /> : <Copy {...ico} />}
            </button>
            <button type="button" className="btn btn--quiet" onClick={onOpen}>
              <SquareCode {...ico} />
              Open in a console
            </button>
          </span>
        </div>
        <pre className="ch-full">
          {lines.map((l, i) => (
            <span key={i} className="ch-l">
              <Segs segs={l} />
            </span>
          ))}
        </pre>
        {e.error && (
          <div className="ch-err" role="note">
            <CircleAlert {...ico} />
            <div>
              <p className="ch-err-who">{says ?? name} says</p>
              <p className="ch-err-msg">{e.error}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** how long a row's details take to fold shut (--dur-short); they stay mounted until then */
const FOLD_MS = 220;

/**
 * A row's details, unfolding from nothing to their own height (CSS grid rows 0fr to 1fr) as the card fades in.
 * Mounted on open, one frame closed and then open, so the unfold plays; on close they fold back and unmount after
 * FOLD_MS. Closed, they are inert: out of focus and the accessibility tree.
 */
function Fold({ open, pane, children }: { open: boolean; pane?: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), FOLD_MS);
    return () => clearTimeout(t);
  }, [open]);
  if (!mounted) return null;
  return (
    <div className={pane ? "ch-x ch-x--pane" : "ch-x"} data-shown={shown} {...(shown ? {} : { inert: "" })}>
      <div className="ch-x-in">{children}</div>
    </div>
  );
}

/**
 * Console history: a bar at the foot of the work area, under every tab, for the connection in front. Closed it is
 * one line (the count and the last statement); ⌘J or the chevron opens the log: newest at the bottom, like a
 * terminal, a row opens to its whole statement. Kept in memory until ypacapy quits, the last few (Settings >
 * Console history) per connection. Rows open as many at once as you like, or one at a time when Settings says so.
 */
export function ConsoleHistory() {
  const { conn } = useCurrent();
  const entries = useConsoleLog((s) => (conn ? s.byConn[conn.id] : undefined)) ?? NONE;
  const cap = useConsoleLog((s) => s.cap);
  const oneAtATime = useStore((s) => s.settings.consoleOpenRows === "one");
  const [open, setOpen] = useState(() => kept(OPEN_KEY) === "1");
  const [height, setHeight] = useState(() => Math.max(H_MIN, Number(kept(H_KEY)) || H_DEFAULT));
  const [who, setWho] = useState<"all" | "you" | "app">("all");
  const [pings, setPings] = useState(false);
  const [errs, setErrs] = useState(false);
  const [q, setQ] = useState("");
  const [opened, setOpened] = useState<Set<number>>(() => new Set());
  const list = useRef<HTMLOListElement | null>(null);
  const stick = useRef(true);
  const history = conn ? family(conn.engine).history : null;

  const toggle = () => setOpen((v) => !v);
  useEffect(() => keep(OPEN_KEY, open ? "1" : "0"), [open]);
  // ⌘J opens and closes it
  useModKey((e) => e.key.toLowerCase() === "j" && !e.shiftKey && !e.altKey, toggle);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (who === "all" || e.who === who) &&
        (pings || e.flag !== "ping") &&
        (!errs || e.flag === "err") &&
        (!needle || e.text.toLowerCase().includes(needle) || e.what.toLowerCase().includes(needle) || (e.error ?? "").toLowerCase().includes(needle)),
    );
  }, [entries, who, pings, errs, q]);
  const count = useMemo(() => entries.reduce((n, e) => n + (e.flag === "ping" ? 0 : 1), 0), [entries]);
  const last = useMemo(() => [...entries].reverse().find((e) => e.flag !== "ping"), [entries]);

  // the newest stays in view while the log sits at its bottom; scrolled up to read, it stays put
  // biome-ignore lint/correctness/useExhaustiveDependencies: shown and height are the triggers: a new entry or a resize scrolls it back to the newest
  useLayoutEffect(() => {
    const l = list.current;
    if (open && l && stick.current) l.scrollTop = l.scrollHeight;
  }, [open, shown, height]);
  // the log mounts a frame after it opens (Fold), so it goes to its newest as it arrives too
  const listRef = useCallback((el: HTMLOListElement | null) => {
    list.current = el;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, []);

  // drag the top edge, the way the query divider works: the log follows the pointer between H_MIN and most of the
  // work area, with no slide while dragging (data-drag). Dragged under H_MIN it dims (data-snap); let go there and it
  // closes, back at the height the drag began with, so it opens at its old size. Closed, a drag up past H_MIN opens
  // it; a nudge that stays under leaves it closed. The height is kept for next time.
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const sec = e.currentTarget.parentElement!;
    const y0 = e.clientY;
    const h0 = open ? height : 0;
    const start = height;
    const max = Math.max(H_MIN, (e.currentTarget.closest(".work")?.getBoundingClientRect().height ?? 600) - 200);
    let shut = !open;
    let snap = false;
    let h = height;
    sec.dataset.drag = "";
    dragResize(
      e,
      (ev) => {
        const raw = h0 + y0 - ev.clientY;
        snap = raw < H_MIN;
        if (shut && snap) return;
        if (shut) {
          setOpen(true);
          shut = false;
        }
        if (snap) sec.dataset.snap = "";
        else delete sec.dataset.snap;
        h = Math.round(Math.max(H_MIN, Math.min(max, raw)));
        setHeight(h);
      },
      (ev) => {
        delete sec.dataset.snap;
        // the drag is over: a close on release slides
        delete sec.dataset.drag;
        if (snap && !shut && ev.type === "pointerup") {
          h = start;
          setHeight(start);
          setOpen(false);
        }
        keep(H_KEY, String(h));
      },
    );
  };
  // keys, as on the query divider: ↑ opens it or makes it taller, ↓ shorter, End closes it
  const gripKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "End") {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    if (!open) {
      if (e.key === "ArrowUp") setOpen(true);
      return;
    }
    const max = Math.max(H_MIN, (e.currentTarget.closest(".work")?.getBoundingClientRect().height ?? 600) - 200);
    const h = Math.round(Math.max(H_MIN, Math.min(max, e.key === "ArrowUp" ? height * 1.1 : height * 0.9)));
    setHeight(h);
    keep(H_KEY, String(h));
  };

  if (!conn) return null;
  const st = useStore.getState();
  // one at a time: opening a row closes whichever was open
  const flip = (k: number) =>
    setOpened((s) => {
      if (s.has(k)) {
        const n = new Set(s);
        n.delete(k);
        return n;
      }
      return oneAtATime ? new Set([k]) : new Set(s).add(k);
    });
  const anyOpen = shown.some((e) => opened.has(e.seq));
  const capped = cap > 0 && cap !== Infinity && entries.length >= cap;
  const toSettings = () => st.openModal({ kind: "settings", section: "console" });

  return (
    <section className="ch" aria-label="Console history" data-open={open}>
      {/* the grip works open or closed: drag it up, or press ↑, and the log opens */}
      {/* biome-ignore lint/a11y/useSemanticElements: a focusable, draggable grip; an <hr> can't take focus or keys and would pick up UA rule styling */}
      <div
        className="ch-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize console history"
        aria-valuenow={open ? height : 0}
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={gripKey}
      />
      <header className="ch-bar">
        <button type="button" className="ch-toggle" aria-expanded={open} title={`Console history  ${keyLabel("⌘J")}`} onClick={() => toggle()}>
          <SquareTerminal {...icoC("ch-ico")} />
          <span className="ch-title">Console history</span>
          <span className="ch-n">{count}</span>
        </button>
        {!open && last && (
          <span className="ch-peek" aria-hidden="true">
            <span className="ch-time">{stamp(last.at, false)}</span>
            <span className="ch-who" data-who={last.who}>
              {last.who}
            </span>
            <code className="ch-sql">
              <Stmt text={last.text.replace(/\s*\n\s*/g, " ")} history={history} engine={conn?.engine} />
            </code>
            <span className="ch-res" data-flag={last.flag}>
              {last.result}
            </span>
          </span>
        )}
        {open && (
          <div className="ch-tools">
            <span className="ch-conn">
              on <strong>{conn.name}</strong>
            </span>
            {/* biome-ignore lint/a11y/useSemanticElements: a segmented control; a <fieldset> brings UA border, padding and min-width that would shift the seg */}
            <div className="seg ch-seg" role="group" aria-label="Show">
              <button type="button" aria-pressed={who === "all"} onClick={() => setWho("all")}>
                All
              </button>
              <button type="button" aria-pressed={who === "you"} title="Statements you typed in a console" onClick={() => setWho("you")}>
                You
              </button>
              <button type="button" aria-pressed={who === "app"} title="Statements ypacapy wrote: table reads, saves, the schema tree, columns, autocomplete" onClick={() => setWho("app")}>
                ypacapy
              </button>
              <SegThumb />
            </div>
            <button type="button" className="ch-chip" aria-pressed={pings} title="Heartbeat pings" onClick={() => setPings(!pings)}>
              <Radio {...ico} />
              Pings
            </button>
            <button type="button" className="ch-chip ch-chip--err" aria-pressed={errs} onClick={() => setErrs(!errs)}>
              <CircleAlert {...ico} />
              Errors
            </button>
            <div className="search ch-search">
              <Search {...ico} />
              <input className="field" placeholder="Filter" aria-label="Filter console history" autoComplete="off" spellCheck={false} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <button type="button" className="icon-btn" aria-label="Collapse all" title="Collapse all" disabled={!anyOpen} onClick={() => setOpened(new Set())}>
              <ChevronsDownUp {...ico} />
            </button>
            <button type="button" className="icon-btn" aria-label="Clear console history" title="Clear. It's only kept until ypacapy quits." disabled={!entries.length} onClick={() => useConsoleLog.getState().clear(conn.id)}>
              <Shredder {...ico} />
            </button>
          </div>
        )}
        <button type="button" className="icon-btn ch-chev" aria-label={open ? "Close console history" : "Open console history"} title={keyLabel("⌘J")} onClick={() => toggle()}>
          <ChevronUp {...ico} />
        </button>
      </header>
      {/* the log slides up from the bar as it opens, and back as it closes (Fold, .ch-x--pane) */}
      <Fold open={open} pane>
        <div className="ch-body" style={{ height }}>
          {cap === 0 ? (
            <div className="ch-none">
              <EmptyState
                size="sm"
                icon={SquareTerminal}
                title="Console history is off"
                line="Settings keeps 0 statements, so nothing is logged."
                actions={
                  <button type="button" className="btn" onClick={toSettings}>
                    Open Settings
                  </button>
                }
              />
            </div>
          ) : !entries.length ? (
            <div className="ch-none">
              <EmptyState size="sm" icon={SquareTerminal} title={`Nothing sent to ${conn.name} yet`} line="Every statement ypacapy sends shows here: yours and its own. Kept until ypacapy quits." />
            </div>
          ) : !shown.length ? (
            <div className="ch-none">
              <p className="muted">Nothing matches this filter.</p>
            </div>
          ) : (
            <>
            {capped && (
              <p className="ch-cap">
                <Info {...ico} />
                <span>
                  Keeping the last {cap.toLocaleString("en-US")} on {conn.name}. Older ones drop off the top.
                </span>
                <button type="button" className="link" onClick={toSettings}>
                  Change
                </button>
              </p>
            )}
            <ol
              className="ch-list"
              ref={listRef}
              onScroll={(e) => {
                const l = e.currentTarget;
                stick.current = l.scrollHeight - l.scrollTop - l.clientHeight < 24;
              }}
            >
              {shown.map((e) => {
                const isOpen = opened.has(e.seq);
                return (
                  <li key={e.seq} className="ch-row" data-who={e.who} data-flag={e.flag} data-open={isOpen || undefined}>
                    <button type="button" className="ch-line" aria-expanded={isOpen} onClick={() => flip(e.seq)}>
                      <span className="ch-time">{stamp(e.at)}</span>
                      <span className="ch-who" title={e.who === "you" ? "You typed it" : "ypacapy wrote it"}>
                        {e.who}
                      </span>
                      <span className="ch-what">{e.what}</span>
                      <code className="ch-sql">
                        <Stmt text={e.text.replace(/\s*\n\s*/g, " ")} history={history} engine={conn?.engine} />
                      </code>
                      <span className="ch-tag-slot">{e.flag === "write" && <span className="ch-tag">write</span>}</span>
                      <span className="ch-res">{e.result}</span>
                      <span className="ch-ms">{duration(Math.round(e.ms))}</span>
                    </button>
                    <Fold open={isOpen}>
                      <EntryCard e={e} history={history} engine={conn.engine} onOpen={() => st.newQueryTab(`${e.text.trimEnd()}\n`)} />
                    </Fold>
                  </li>
                );
              })}
            </ol>
            </>
          )}
        </div>
      </Fold>
    </section>
  );
}
