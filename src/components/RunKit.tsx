import "./RunKit.css";
import { useEffect, useState, type ReactNode } from "react";
import { shortCount } from "../lib/cells";
import { duration } from "../lib/time";
import { outcomeOf, runMs } from "../lib/runState";
import { lostRun, type RunOutcome, type RunState } from "../types";
import { useDismiss } from "./useDismiss";
import { ChevronDown, LoaderCircle, Play, RefreshCw, ico, icoC } from "./Icon";
import { LinkNote } from "./ConnStatus";

/** The run kit the panes share: Refresh, Run, the elapsed timer, the results bar's chip and the error state. */

/**
 * Run: a play icon, the label and its shortcut inside the button. While a run is out the button is
 * disabled and a turning loader takes the play icon's place. With `items`, a menu opens from a chevron beside it.
 */
/** Refresh, just left of Run: reads the page on screen again (Run starts over from the first page). */
export function RefreshBtn({ title, disabled, onClick }: { title: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="btn btn-refresh" aria-label="Refresh" title={title} disabled={disabled} onClick={onClick}>
      <RefreshCw {...ico} />
    </button>
  );
}

export function RunGroup({ busy, disabled, onRun, kbd, items }: { busy: boolean; disabled?: boolean; onRun: () => void; kbd: string; items?: { label: string; kbd?: string; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const run = (
    <button type="button" className="btn btn--primary btn--run" aria-label="Run" aria-busy={busy || undefined} disabled={disabled || busy} title={`Run  ${kbd}`} onClick={onRun}>
      {busy ? <LoaderCircle {...icoC("run-spin")} /> : <Play {...icoC("run-ico")} />}
      <span className="btn-label">Run</span>
      <span className="run-kbd" aria-hidden="true">
        {kbd}
      </span>
    </button>
  );
  if (!items) return run;
  return (
    <div className="joined" ref={ref}>
      {run}
      <button type="button" className="btn btn--primary joined-tail" aria-label="More run options" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        <ChevronDown {...ico} />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Run">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.run();
              }}
            >
              {it.label}
              {it.kbd && <kbd>{it.kbd}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Started 0.4 s ago", ticking while a run is out (a screen timer; nothing is sent to the database). */
export function Elapsed({ since }: { since?: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  return <span>Started {((now - (since ?? now)) / 1000).toFixed(1)}&nbsp;s ago</span>;
}

/** The OK / Error / Running chip and the timing in the results bar. */
export function RunMeta({ run, extra }: { run: RunState; extra?: ReactNode }) {
  const o = outcomeOf(run);
  if (run.status === "running")
    return (
      <span className="push meta">
        <span className="dim">Running</span>
        {extra}
      </span>
    );
  if (!o) return <span className="push meta">{extra}</span>;
  const ms = runMs(o);
  const [cls, text] = o.kind === "done" ? ["ok", "OK"] : o.kind === "error" ? ["fail", lostRun(o) ? "Disconnected" : "Error"] : ["dim", o.kind === "cancelled" && o.timeout ? "Timed out" : "Cancelled"];
  return (
    <span className="push meta">
      <span className={cls}>{text}</span>
      {ms !== null && <span className="dim">{duration(ms)}</span>}
      {o.kind === "done" && o.limit !== null && <span className="dim">limit {o.limit}</span>}
      {o.kind === "done" && o.read && <span className="dim">read {shortCount(o.read.rows)} rows</span>}
      {extra}
    </span>
  );
}

/** Error states: the database's own words, or a lost connection with Reconnect. */
/** actions: more buttons under the error (Qdrant: create the index an order needs) */
export function ErrorState({ o, onReconnect, onFix, onRetry, actions }: { o: Extract<RunOutcome, { kind: "error" }>; onReconnect: () => void; onFix?: (command: string) => void; onRetry?: () => void; actions?: ReactNode }) {
  if (lostRun(o))
    return (
      <div className="state">
        <div className="error-box">
          <strong>{o.title}</strong>
          <span className="msg">{o.message}</span>
          {o.hint && <span className="hint-line">{o.hint} Run it again once it is back.</span>}
          <LinkNote />
          <div className="actions">
            <button type="button" className="btn" onClick={onReconnect}>
              Reconnect
            </button>
          </div>
        </div>
      </div>
    );
  const [first, ...rest] = (o.says ?? o.message).split("\n");
  const r = o.recover;
  // Redis: the command that reads the key's real type; Elasticsearch: the request with the word it suggests.
  // Cassandra: the select with allow filtering added, which ypacapy never adds on its own. Rust words the button.
  // CockroachDB's 40001: the transaction was rolled back; running it again is the person's call.
  const way =
    r?.kind === "fix" && onFix ? (
      <button type="button" className="btn" onClick={() => onFix(r.command)}>
        {r.label}
      </button>
    ) : r?.kind === "runAgain" && onRetry ? (
      <button type="button" className="btn" onClick={onRetry}>
        Run again
      </button>
    ) : null;
  return (
    <div className="state">
      <div className="error-box">
        <strong>{o.title || "The query did not run"}</strong>
        {o.hint && <span className="hint-line">{o.hint}</span>}
        {first && (
          <pre className="db-says">
            <span className="bad">{first}</span>
            {rest.length ? `\n${rest.join("\n")}` : ""}
          </pre>
        )}
        {way && <div className="actions">{way}</div>}
        {actions && <div className="actions">{actions}</div>}
      </div>
    </div>
  );
}
