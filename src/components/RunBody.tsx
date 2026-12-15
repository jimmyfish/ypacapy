import type { ReactNode } from "react";
import { useStore } from "../store";
import { family } from "../lib/engines";
import { caps } from "../lib/caps";
import type { Conn, RunOutcome } from "../types";
import { ErrorState } from "./RunKit";
import { DriverInstall } from "./DriverInstall";
import { driverNeed } from "../lib/driverApi";
import { CircleStop, RotateCcw, TimerOff, Unplug, ico } from "./Icon";
import { EmptyState, ReadingState } from "./EmptyState";

type Err = Extract<RunOutcome, { kind: "error" }>;

/** What a stop did, under Stopped, in the engine's words: a REST engine's own, else what closing the connection, the
 *  timeout or Cancel did (caps' closed, timedOut, cancelled), else the generic line */
function stoppedLine(conn: Conn, o: Extract<RunOutcome, { kind: "cancelled" }>): ReactNode {
  const rest = family(conn.engine).rest;
  if (rest) return rest.cancelled;
  const can = caps(conn.engine);
  if (o.closed) return can.closed ?? "ypacapy closed the query's connection to stop it. The next run opens a new connection.";
  if (o.timeout) return can.timedOut ?? "Settings › Queries sets how long a statement may run.";
  return can.cancelled ?? "Capy asked the database to stop the statement.";
}

/**
 * A run's screen, in the order its states win: reading, an error (a lost connection: Reconnect, then the read
 * again), stopped (by the timeout, in the family's word for it, or Cancel), and then what it gave (children). Every
 * tab that reads or runs shows these the same way: a query tab, a table, a document tab, a Redis key.
 */
export function RunBody({
  conn,
  busy,
  o,
  reading,
  reread,
  reconnected = reread,
  again = "Read again",
  againHint,
  cancelledLine,
  error,
  onFix,
  onRetry,
  children,
}: {
  conn: Conn;
  /** a read or run is out: Reading wins over what's on screen */
  busy: boolean;
  o: RunOutcome | undefined;
  /** what's being read: Reading's title ("Reading orders") and what goes under it */
  reading: { title: string; children: ReactNode };
  /** reads (or runs) it again: the stopped screen's button, and after Reconnect */
  reread: () => void;
  /** after Reconnect, when that isn't reread (a query tab runs its whole editor again) */
  reconnected?: () => void;
  /** the stopped screen's button and what follows it (its shortcut), and its line: by default, the engine's own
   *  (stoppedLine); null: none */
  again?: string;
  againHint?: ReactNode;
  cancelledLine?: ReactNode;
  /** an error in the tab's way: shown(actions) is ErrorState with the tab's buttons under it (Qdrant: Create an
   *  index); a tab can show its own instead (Elasticsearch's page past max_result_window) */
  error?: (o: Err, shown: (actions?: ReactNode) => ReactNode) => ReactNode;
  onFix?: (command: string) => void;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  if (busy) return <ReadingState title={reading.title}>{reading.children}</ReadingState>;
  if (o?.kind === "error") {
    // DuckDB without its driver: Install, then the run again once it's in
    const need = conn.engine === "duckdb" ? driverNeed(o.says ?? o.message) ?? driverNeed(o.message) : null;
    if (need) return <DriverInstall need={need} onInstalled={reconnected} />;
    const shown = (actions?: ReactNode) => <ErrorState o={o} onReconnect={() => void useStore.getState().reconnect(conn.id).then(reconnected)} onFix={onFix} onRetry={onRetry} actions={actions} />;
    return error ? error(o, shown) : shown();
  }
  if (o?.kind === "cancelled")
    return (
      <div className="state">
        <EmptyState
          tone="stop"
          icon={o.closed ? Unplug : o.timeout ? TimerOff : CircleStop}
          title={o.closed ? "Stopped by closing the connection" : o.timeout ? `Stopped by the ${family(conn.engine).timeout} timeout` : "Cancelled"}
          line={cancelledLine === undefined ? stoppedLine(conn, o) : cancelledLine}
          actions={
            <>
              <button type="button" className="btn" onClick={reread}>
                <RotateCcw {...ico} />
                {again}
              </button>
              {againHint}
            </>
          }
        />
      </div>
    );
  return children;
}
