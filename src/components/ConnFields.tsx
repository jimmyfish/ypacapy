import "./ConnFields.css";
import { useEffect, useState, type ReactNode } from "react";
import { useStore } from "../store";
import { api } from "../lib/api";
import { DEFAULT_ROW_LIMIT, DEFAULT_STATEMENT_TIMEOUT } from "../lib/connDefaults";
import type { Protection, Tri, Warn } from "../lib/connDraft";
import { GUARD_KINDS, LEVELS, type Approval, type Consistency, type Engine, type SecurityLevel } from "../types";
import { Select } from "./Select";
import { LevelSelect } from "./LevelPicker";
import { family, queryWords } from "../lib/engines";
import { connSpec } from "../lib/connSpec";
import { useLowerLevel } from "./AuthDialog";
import { isMac } from "../lib/platform";
import { Lock, LockOpen, ico } from "./Icon";

/**
 * The connection's fields that New connection and Settings share: the guard's kinds and words, the number and
 * three-way fields, a setting's row, and the Security section with its warnings.
 */

/** A number field with its unit where empty means "use the value in Settings" (shown as the placeholder). */
export function OptUnit({ id, value, unit, placeholder, onChange }: { id: string; value: string; unit: string; placeholder: string; onChange: (v: string) => void }) {
  return (
    <span className="unit-field">
      <input id={id} className="field" inputMode="numeric" autoComplete="off" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} />
      <span className="unit">{unit}</span>
    </span>
  );
}

/** A three-way field: follow `follow` (saying what that is now), On or Off. */
export function TriSelect({ id, value, onChange, on, follow = "Global" }: { id: string; value: Tri; onChange: (v: Tri) => void; on: boolean; follow?: string }) {
  return (
    <Select id={id} className="field set-choice" value={value} onChange={(e) => onChange(e.target.value as Tri)}>
      <option value="app">
        Use {follow} ({on ? "on" : "off"})
      </option>
      <option value="on">On</option>
      <option value="off">Off</option>
    </Select>
  );
}

export function SetItem({ label, desc, htmlFor, children, sub }: { label: ReactNode; desc?: string; htmlFor?: string; children: ReactNode; sub?: boolean }) {
  return (
    <div className={`set-item${sub ? " set-item--sub" : ""}`}>
      <div className="set-text">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span className="set-label">{label}</span>}
        {desc && <span className="desc">{desc}</span>}
      </div>
      <div className="set-ctl">{children}</div>
    </div>
  );
}

/** A connection's row limit and statement timeout, in its Queries: empty uses Global's (shown as the placeholder). */
export function QueryLimits({ id, engine, rowLimit, onRowLimit, stmtTimeout, onStmtTimeout }: { id: string; engine: Engine; rowLimit: string; onRowLimit: (v: string) => void; stmtTimeout: string; onStmtTimeout: (v: string) => void }) {
  const settings = useStore((s) => s.settings);
  const [qLimit, qLimitDesc, qTimeout, qTimeoutDesc] = queryWords(engine);
  return (
    <>
      <SetItem label={qLimit} desc={qLimitDesc} htmlFor={`${id}-limit`}>
        <OptUnit id={`${id}-limit`} unit={family(engine).rowUnit} placeholder={String(settings.rowLimit ?? DEFAULT_ROW_LIMIT)} value={rowLimit} onChange={onRowLimit} />
      </SetItem>
      <SetItem label={qTimeout} desc={qTimeoutDesc} htmlFor={`${id}-timeout`}>
        <OptUnit id={`${id}-timeout`} unit="s" placeholder={String(settings.statementTimeout ?? DEFAULT_STATEMENT_TIMEOUT)} value={stmtTimeout} onChange={onStmtTimeout} />
      </SetItem>
    </>
  );
}

/** Cassandra's consistency levels, as the Options list them; Local one is what a connection without one runs at */
const CASS_CONSISTENCY: [Consistency, string][] = [["LOCAL_ONE", "Local one"], ["LOCAL_QUORUM", "Local quorum"], ["ONE", "One"], ["QUORUM", "Quorum"], ["ALL", "All"]];

/** Cassandra's Consistency: the Connect dialog's Options and Settings › Connection › Queries */
export function ConsistencyItem({ id, value, onChange }: { id: string; value: Consistency; onChange: (v: Consistency) => void }) {
  return (
    <SetItem label="Consistency" desc="For every read and write on this connection. Local quorum waits for most replicas in the datacenter" htmlFor={id}>
      <Select id={id} className="field set-choice" value={value} onChange={(e) => onChange(e.target.value as Consistency)}>
        {CASS_CONSISTENCY.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </Select>
    </SetItem>
  );
}

/** DynamoDB's Reads: where a query tab starts, eventually or strongly consistent. The Connect dialog's Options and
 *  Settings › Connection › Queries */
export function ReadsItem({ id, value, onChange }: { id: string; value: boolean; onChange: (strong: boolean) => void }) {
  return (
    <SetItem label="Reads" desc="Where a query tab starts. Strongly consistent costs twice the read units, and a global index can't do it" htmlFor={id}>
      <Select id={id} className="field set-choice" value={value ? "strong" : "eventual"} onChange={(e) => onChange(e.target.value === "strong")}>
        <option value="eventual">Eventually consistent</option>
        <option value="strong">Strongly consistent</option>
      </Select>
    </SetItem>
  );
}

/** A Strict connection opened for changes locks again when the dialog or pane that opened it goes */
export const useProtectLock = () => useEffect(() => () => void api.lockProtect().catch(() => {}), []);

export const UNLOCK_WINDOWS: [number, string][] = [
  [0, "Ask every time"],
  [60, "1 minute"],
  [300, "5 minutes"],
  [900, "15 minutes"],
];

/**
 * A connection's security level, Strict's Touch ID and Stay unlocked for, and the statements Low and Strict
 * ask about. Strict needs a passphrase (set in Settings › Security). A connection saved as Strict is locked:
 * lowering it, dropping a statement, Touch ID on or a longer unlock needs the passphrase first (unlock_protect).
 */
/** The two warnings: [key in Warn, key in Settings, label, description]. */
export const WARNINGS: [keyof Warn, "warnBigLimit" | "warnUpdateAll", ReactNode, string][] = [
  ["limit", "warnBigLimit", "More than 100 rows", "A select whose LIMIT, or the row limit Capy tacks on, is above 100"],
  [
    "update",
    "warnUpdateAll",
    <>
      <code className="stmt">UPDATE</code> without <code className="stmt">WHERE</code>
    </>,
    "Changes every row of its table, even a table of one row",
  ],
];

export function SecuritySection({
  title,
  connId,
  level,
  onLevel,
  value,
  onChange,
  lockable,
  engine,
  warn,
  onWarn,
  follow = "Global",
}: {
  /** Settings › Connection: the pane's own heading in place of the dialog's sub-head */
  title?: ReactNode;
  connId?: string;
  level: SecurityLevel;
  onLevel: (l: SecurityLevel) => void;
  value: Protection;
  onChange: (p: Protection) => void;
  lockable: boolean;
  /** what it asks about: SQL statements, MongoDB's write methods, Redis's commands, or a REST engine's requests,
   *  each grouped by kind */
  engine: Engine;
  /** SQL only: the warnings, shown when given */
  warn?: Warn;
  onWarn?: (w: Warn) => void;
  /** what "Use …" follows: the Global settings */
  follow?: string;
}) {
  const settings = useStore((st) => st.settings);
  const { guard: { rows: kindRows, all: kinds }, unit } = family(engine);
  const rows: [string, ReactNode, string?][] = kindRows
    ? kindRows.map(([k, methods, tag]) => [k, methods.map((m) => <code key={m} className="stmt">{m}</code>), tag])
    : // the engine's own kinds only; a kind it hides keeps its saved state: text that lands on one anyway (a stray
      // REPLACE on PostgreSQL) asks as before
      GUARD_KINDS[engine].map((k) => [k, <code className="stmt">{k}</code>]);
  const pass = useStore((st) => st.pass);
  // Touch ID opens it for changes only when the connection, as saved, allows Touch ID
  const savedTouch = useStore((st) => !!st.conns.find((c) => c.id === connId)?.touchId);
  const [unlocked, setUnlocked] = useState(false);
  // a lower level picked while Strict is locked: the same ask as the tabs bar's level picker
  const lower = useLowerLevel();
  const connName = useStore((st) => st.conns.find((c) => c.id === connId)?.name ?? "");
  const locked = lockable && !unlocked;
  // the passphrase (or Touch ID) opens the connection for changes; a rejection stays in the ask
  const unlock = async (a: Approval) => {
    await api.unlockProtect(connId ?? "", a.kind === "passphrase" ? a.passphrase : undefined, a.kind === "touchId");
    setUnlocked(true);
  };
  const put = (p: Partial<Protection>) => onChange({ ...value, ...p });
  const desc = LEVELS.find(([l]) => l === level)?.[2]?.replace("statement", unit);

  return (
    <>
      {title ? <h3>{title}</h3> : <h3 className="cx-h">Security</h3>}
      <div className="set-list">
        <SetItem label="Security level" desc={locked ? "Locked. Lowering asks for the passphrase" : desc} htmlFor="c-level">
          <LevelSelect
            id="c-level"
            unit={unit}
            value={level}
            onChange={(v) =>
              locked && v !== "strict"
                ? lower({ to: v, connName, engine, touchId: savedTouch, submit: async (a) => { await unlock(a); onLevel(v); } })
                : onLevel(v)
            }
          />
        </SetItem>
        {level === "strict" && (
          <>
            {/* Touch ID is macOS only: elsewhere the row isn't there at all */}
            {isMac && (
              <SetItem label="Allow Touch ID" htmlFor="c-touch" sub desc={pass.touchIdAvailable ? undefined : "Touch ID isn't set up on this Mac"}>
                <input id="c-touch" className="switch" type="checkbox" role="switch" disabled={locked || !pass.touchIdAvailable} checked={value.touchId} aria-checked={value.touchId} onChange={(e) => put({ touchId: e.target.checked })} />
              </SetItem>
            )}
            <SetItem label="Stay unlocked for" desc="After the passphrase, for this connection only" htmlFor="c-window" sub>
              <Select id="c-window" className="field set-choice" disabled={locked} value={String(value.window)} onChange={(e) => put({ window: Number(e.target.value) })}>
                {UNLOCK_WINDOWS.map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </Select>
            </SetItem>
          </>
        )}
      </div>
      {level !== "none" && (
        <>
          <div className="protect-head cx-protect-head">
            <h3 className="cx-h">
              {unit[0].toUpperCase() + unit.slice(1)}s to ask about <span className="cx-h-note">For this connection</span>
            </h3>
            {lockable && level === "strict" && (
              <button
                type="button"
                className="btn btn--quiet"
                onClick={() => {
                  if (unlocked) {
                    setUnlocked(false);
                    void api.lockProtect();
                  } else useStore.getState().pushModal({ kind: "unlock", connName, engine, touch: savedTouch && pass.touchIdAvailable, submit: unlock });
                }}
              >
                {unlocked ? <LockOpen {...ico} /> : <Lock {...ico} />}
                <span>{unlocked ? "Lock" : "Unlock"}</span>
              </button>
            )}
          </div>
          <div className="set-list stmts">
            {rows.map(([k, label, tag], i) => (
              <SetItem
                key={k}
                htmlFor={`c-prot-${i}`}
                label={
                  <>
                    {label}
                    {tag && <> <span className="tag">{tag}</span></>}
                  </>
                }
              >
                <input
                  id={`c-prot-${i}`}
                  className="switch"
                  type="checkbox"
                  role="switch"
                  disabled={level === "strict" && locked}
                  checked={value.list.includes(k)}
                  aria-checked={value.list.includes(k)}
                  onChange={(e) => put({ list: kinds.filter((x) => (x === k ? e.target.checked : value.list.includes(x))) })}
                />
              </SetItem>
            ))}
          </div>
        </>
      )}
      {warn && onWarn && (
        <>
          <h3 className="cx-h">
            Warnings <span className="cx-h-note">Ask even when the security level is None</span>
          </h3>
          <div className="set-list">
            {/* not behind the passphrase: a locked Strict connection can still change them */}
            {/* DynamoDB: a PartiQL update names one item by its whole key, so it can't change every row */}
            {WARNINGS.filter(([k]) => k !== "update" || !connSpec(engine).noUpdateAll).map(([k, key, label, desc]) => (
              <SetItem key={k} label={label} desc={desc} htmlFor={`c-warn-${k}`}>
                <TriSelect id={`c-warn-${k}`} value={warn[k]} onChange={(v) => onWarn({ ...warn, [k]: v })} on={settings[key] !== false} follow={follow} />
              </SetItem>
            ))}
          </div>
        </>
      )}
    </>
  );
}
