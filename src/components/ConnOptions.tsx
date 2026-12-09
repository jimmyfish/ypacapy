import type { ReactNode } from "react";
import { useStore } from "../store";
import type { ConnOptions as Options } from "../lib/connDraft";
import { caps } from "../lib/caps";
import { addrOf, connSpec } from "../lib/connSpec";
import { family, queryWords } from "../lib/engines";
import { heartbeatOn } from "../lib/heartbeat";
import type { Conn, Engine } from "../types";
import { ConsistencyItem, QueryLimits, ReadsItem, SecuritySection, SetItem, TriSelect } from "./ConnFields";

/**
 * A connection's Options rows: Security (the level, what it asks about, the SQL warnings) and Queries (the row limit
 * and statement timeout, the heartbeat, Cassandra's consistency, DynamoDB's reads, history). The connection dialog shows both in its
 * Options tab and keeps them in its draft; Settings › Connection shows each as a pane and saves them as they change.
 */
export function ConnOptions({
  id,
  engine,
  conn,
  value,
  onChange,
  part,
  title,
}: {
  /** the ids' prefix: "c" in the dialog, "cn" in Settings */
  id: string;
  engine: Engine;
  /** the connection as saved: saved Strict, it's locked until the passphrase opens it. None for a new one */
  conn?: Conn;
  value: Options;
  onChange: (patch: Partial<Options>) => void;
  /** one of the two, under its own heading (Settings' panes); without, both under the dialog's sub-heads */
  part?: "security" | "queries";
  title?: ReactNode;
}) {
  const settings = useStore((s) => s.settings);
  const passSet = useStore((s) => s.pass.set);
  // SQL only: the warnings
  const sql = family(engine).family === "sql";
  // a file on this Mac (SQLite, DuckDB) has nothing to keep open
  const lite = addrOf(engine) === "file";
  const qBeat = queryWords(engine)[4];
  return (
    <>
      {part !== "queries" && (
        <SecuritySection
          title={title}
          connId={conn?.id}
          level={value.level}
          onLevel={(level) => onChange({ level })}
          value={value.protection}
          onChange={(protection) => onChange({ protection })}
          lockable={conn?.level === "strict" && passSet}
          engine={engine}
          warn={sql ? value.warn : undefined}
          onWarn={(warn) => onChange({ warn })}
        />
      )}
      {part !== "security" && (
        <>
          {title ? (
            <h3>{title}</h3>
          ) : (
            <h3 className="cx-h">
              Queries <span className="cx-h-note">Empty uses Global</span>
            </h3>
          )}
          <div className="set-list">
            <QueryLimits id={id} engine={engine} rowLimit={value.rowLimit} onRowLimit={(rowLimit) => onChange({ rowLimit })} stmtTimeout={value.statementTimeout} onStmtTimeout={(statementTimeout) => onChange({ statementTimeout })} />
            {!lite && (
              <SetItem label="Connection heartbeat" desc={qBeat} htmlFor={`${id}-beat`}>
                <TriSelect id={`${id}-beat`} value={value.heartbeat} onChange={(heartbeat) => onChange({ heartbeat })} on={heartbeatOn(settings)} />
              </SetItem>
            )}
            {connSpec(engine).consistency && <ConsistencyItem id={`${id}-cl`} value={value.consistency} onChange={(consistency) => onChange({ consistency })} />}
            {caps(engine).itemReads?.consistent && <ReadsItem id={`${id}-reads`} value={value.strongReads} onChange={(strongReads) => onChange({ strongReads })} />}
            <SetItem label="Keep query history" desc="Off keeps this connection's runs out of History" htmlFor={`${id}-hist`}>
              <TriSelect id={`${id}-hist`} value={value.keepHistory} onChange={(keepHistory) => onChange({ keepHistory })} on={settings.keepHistory !== false} />
            </SetItem>
          </div>
        </>
      )}
    </>
  );
}
