import "./ConsoleHistory.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { useConsoleLog, type ConsoleEntry } from "../lib/consoleLog";
import { runs } from "../lib/sql";
import { duration, stamp } from "../lib/time";
import { errText } from "../lib/api";
import { family } from "../lib/engines";
import { EmptyState } from "./EmptyState";
import { ChevronUp, ChevronsDownUp, CircleAlert, CircleCheck, CircleStop, CircleX, Copy, Info, Pencil, Radio, Search, Shredder, SquareCode, SquareTerminal, ico, icoC } from "./Icon";
import type { Engine } from "../types";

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

/** SQL in the scheme's colours; Elasticsearch's method and path as the console colours them; MongoDB and Redis as sent */
function Stmt({ text, sql }: { text: string; sql: boolean | "es" }) {
  if (sql === "es") {
    const m = /^(\s*)(GET|POST|PUT|DELETE|HEAD)(\s+)(\S*)([\s\S]*)$/i.exec(text);
    if (!m) return <>{text}</>;
    const [path, qs = ""] = m[4].split(/(?=\?)/);
    return (
      <>
        {m[1]}
        <span className={`el-m el-m-${m[2].toLowerCase()}`}>{m[2]}</span>
        {m[3]}
        <span className="q-tb">{path}</span>
        {qs && <span className="q-f">{qs}</span>}
        {m[5]}
      </>
    );
  }
  if (!sql) return <>{text}</>;
  return (
    <>
      {runs(text).map(([c, t], i) =>
        c ? (
          <span key={i} className={c}>
            {t}
          </span>
        ) : (
          t
        ),
      )}
    </>
  );
}

type Seg = [cls: string, text: string];

/** the opened statement, one array of coloured runs per line: SQL is coloured whole, then cut at the newlines */
function lineSegs(text: string, sql: boolean | "es"): Seg[][] {
  if (sql === true) {
    const lines: Seg[][] = [[]];
    for (const [c, t] of runs(text)) {
      t.split("\n").forEach((part, i) => {
        if (i) lines.push([]);
        if (part) lines[lines.length - 1].push([c, part]);
      });
    }
    return lines;
  }
  return text.split("\n").map((l) => {
    if (sql !== "es") return [["", l]];
    const m = /^(\s*)(GET|POST|PUT|DELETE|HEAD)(\s+)(\S*)(.*)$/i.exec(l);
    if (!m) return [["", l]];
    const [path, qs = ""] = m[4].split(/(?=\?)/);
    return [["", m[1]], [`el-m el-m-${m[2].toLowerCase()}`, m[2]], ["", m[3]], ["q-tb", path], ["q-f", qs], ["", m[5]]];
  });
}

/** the name an error complains about ("column "totl"", "[match_phrse]"): underlined where the statement first uses it */
function markErr(lines: Seg[][], error?: string): Seg[][] {
  const m = error && /"([^"\n]+)"|\[([^\]\n]+)\]/.exec(error);
  const tok = m ? m[1] ?? m[2] : "";
  if (!tok) return lines;
  const re = new RegExp(`(^|[^\\w$])(${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\w$])`);
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const [c, t] = line[i];
      const hit = re.exec(t);
      if (!hit) continue;
      const at = hit.index + hit[1].length;
      line.splice(i, 1, [c, t.slice(0, at)], [`${c} q-err`.trim(), tok], [c, t.slice(at + tok.length)]);
      return lines;
    }
  }
  return lines;
}

const LANG: Record<Engine, [lang: string, says: string]> = {
  postgres: ["SQL", "Postgres"],
  mysql: ["SQL", "MySQL"],
  sqlite: ["SQL", "SQLite"],
  mssql: ["T-SQL", "SQL Server"],
  mongo: ["mongosh", "MongoDB"],
  redis: ["Redis", "Redis"],
  elasticsearch: ["Query DSL", "Elasticsearch"],
  opensearch: ["Query DSL", "OpenSearch"],
  qdrant: ["Request", "Qdrant"],
  cockroach: ["SQL", "CockroachDB"],
};

/** an opened row: the outcome on the left, the statement as the editor shows it on the right */
function EntryCard({ e, sql, engine, onCopy, onOpen }: { e: ConsoleEntry; sql: boolean | "es"; engine: Engine; onCopy: () => void; onOpen: () => void }) {
  const lines = useMemo(() => markErr(lineSegs(e.text, sql), e.error), [e.text, e.error, sql]);
  const [lang, says] = LANG[engine];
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
            <button type="button" className="icon-btn" aria-label="Copy the statement" title="Copy the statement" onClick={onCopy}>
              <Copy {...ico} />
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
              {l.map(([c, t], j) => (c ? <span key={j} className={c}>{t}</span> : t))}
            </span>
          ))}
        </pre>
        {e.error && (
          <div className="ch-err" role="note">
            <CircleAlert {...ico} />
            <div>
              <p className="ch-err-who">{says} says</p>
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
function Fold({ open, children }: { open: boolean; children: ReactNode }) {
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
    <div className="ch-x" data-shown={shown} {...(shown ? {} : { inert: "" })}>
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
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  const history = conn ? family(conn.engine).history : null;
  const sql = history === "rest" ? ("es" as const) : history === "sql";

  const toggle = () => setOpen((v) => !v);
  useEffect(() => keep(OPEN_KEY, open ? "1" : "0"), [open]);
  // ⌘J opens and closes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.key.toLowerCase() !== "j" || e.shiftKey || e.altKey || useStore.getState().modal) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
  useLayoutEffect(() => {
    const l = list.current;
    if (open && l && stick.current) l.scrollTop = l.scrollHeight;
  }, [open, shown, height]);

  // drag the top edge: between H_MIN and most of the work area; the height is kept for next time
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!open) return;
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const y0 = e.clientY;
    const h0 = height;
    const max = Math.max(H_MIN, (grip.closest(".work")?.getBoundingClientRect().height ?? 600) - 200);
    let h = h0;
    document.body.classList.add("row-resizing");
    const move = (ev: PointerEvent) => {
      h = Math.round(Math.max(H_MIN, Math.min(max, h0 + y0 - ev.clientY)));
      setHeight(h);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      document.body.classList.remove("row-resizing");
      keep(H_KEY, String(h));
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
  };

  if (!conn) return null;
  const st = useStore.getState();
  const copy = (text: string) =>
    navigator.clipboard?.writeText(text).then(
      () => st.showToast("Copied the statement"),
      (err) => st.showToast(errText(err)),
    );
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
      <div className="ch-grip" role="separator" aria-orientation="horizontal" aria-label="Resize console history" onPointerDown={startResize} />
      <header className="ch-bar">
        <button type="button" className="ch-toggle" aria-expanded={open} title="Console history  ⌘J" onClick={() => toggle()}>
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
              <Stmt text={last.text.replace(/\s*\n\s*/g, " ")} sql={sql} />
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
        <button type="button" className="icon-btn ch-chev" aria-label={open ? "Close console history" : "Open console history"} title="⌘J" onClick={() => toggle()}>
          <ChevronUp {...ico} />
        </button>
      </header>
      {open && (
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
              ref={list}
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
                        <Stmt text={e.text.replace(/\s*\n\s*/g, " ")} sql={sql} />
                      </code>
                      <span className="ch-tag-slot">{e.flag === "write" && <span className="ch-tag">write</span>}</span>
                      <span className="ch-res">{e.result}</span>
                      <span className="ch-ms">{duration(Math.round(e.ms))}</span>
                    </button>
                    <Fold open={isOpen}>
                      <EntryCard e={e} sql={sql} engine={conn.engine} onCopy={() => void copy(e.text)} onOpen={() => st.newQueryTab(e.text.trimEnd() + "\n")} />
                    </Fold>
                  </li>
                );
              })}
            </ol>
            </>
          )}
        </div>
      )}
    </section>
  );
}
