import "./Modals.css";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { DEFAULT_ROW_LIMIT, useStore, type Modal, type SettingsSection } from "../store";
import { api, errText } from "../lib/api";
import { highlightInline } from "../lib/sql";
import { systemFonts } from "../lib/fonts";
import { BUILTIN, DEFAULT_SCHEME, FAMILIES, SCHEMES, schemeSwatch, type BuiltinId } from "../lib/themes";
import { DEFAULT_LEVEL, type Conn, type Engine, type SecurityLevel, type Settings, type CollInfo, type KeyInfo } from "../types";
import { Select } from "./Select";
import { LevelSelect } from "./LevelPicker";
import { family, kindsOf, queryWords } from "../lib/engines";
import { ConnTile } from "./ConnTile";
import { RedisType } from "./Sidebar";
import { ago, ttlLeft, when } from "../lib/time";
import { useUpdates } from "../updates";
import { RELEASES_URL, mb, releaseDate } from "../lib/updater";
import { DEV_BUILD } from "../build";
import { AboutModal } from "./AboutModal";
import { AuthDialog, PassphraseDialog, type PassKind } from "./AuthDialog";
import { ConfirmAsk, GuardAsk, PromptAsk, SaveQueryAsk } from "./Ask";
import { AlterColumnsAsk } from "./ColumnEditor";
import { TaskManagerModal } from "./TaskManager";
import { heartbeatOn } from "../lib/heartbeat";
import { CONSOLE_KEEP, validKeep } from "../lib/consoleLog";
import { Info, SquareTerminal, CircleArrowDown, CircleCheck, Clock, ExternalLink, FolderOpen, Layers, LoaderCircle, Lock, ShieldCheck, Terminal, TriangleAlert, Type, ico, RefreshCw, TimerOff } from "./Icon";
import { EmptyState, Obj } from "./EmptyState";
import { ConnectModal } from "./ConnectModal";
import { storedList, optNum, OptUnit, Tri, tri, fromTri, SetItem, Protection, Warn, WARNINGS, SecuritySection } from "./ConnFields";

export function Modals() {
  const modal = useStore((s) => s.modal);
  // a guard's ask closed this way was not approved: openModal tells whoever waits on its answer
  const close = () => useStore.getState().openModal(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!modal) return null;
  switch (modal.kind) {
    case "confirm":
      return <ConfirmAsk m={modal} onClose={close} />;
    case "prompt":
      return <PromptAsk m={modal} onClose={close} />;
    case "saveQuery":
      return <SaveQueryAsk tabId={modal.tabId} onClose={close} />;
    case "connect":
      return <ConnectModal conn={modal.conn} group={modal.group} onClose={close} />;
    case "settings":
      return <SettingsModal section={modal.section} onClose={close} />;
    case "guard":
      return <GuardAsk m={modal} onClose={close} />;
    case "alterColumns":
      return <AlterColumnsAsk m={modal} onClose={close} />;
    case "lower":
      return <AuthDialog kind="lower" connName={modal.connName} engine={modal.engine} to={modal.to} touch={modal.touch} submit={modal.submit} onClose={close} />;
    case "about":
      return <AboutModal onClose={close} />;
    case "collInfo":
      return <CollInfoModal m={modal} onClose={close} />;
    case "keyInfo":
      return <KeyInfoModal m={modal} onClose={close} />;
    case "tasks":
      return <TaskManagerModal onClose={close} />;
  }
}

/** the read time under an Info dialog's figures: "10:02" */
const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * The Info dialogs (a Mongo collection, a Redis key), in the asks' family: the connection's tile as the badge, the name
 * and where it lives, the figures in tiles. Reading keeps the same shape: quiet blocks with a sweep where the tiles go.
 * Refresh | Close at the foot; Refresh spins and ignores clicks while it reads (aria-busy, never disabled).
 */
function InfoShell({
  connId,
  engine,
  name,
  sub,
  busy,
  when,
  skel,
  onRefresh,
  onClose,
  children,
}: {
  connId: string;
  engine: Engine;
  name: string;
  sub: ReactNode;
  busy: boolean;
  /** the read line: what was read and when, or what is being read */
  when: string;
  skel: ReactNode;
  onRefresh: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const color = useStore((s) => s.conns.find((c) => c.id === connId)?.color ?? 1);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog auth ask inf-dlg" role="dialog" aria-modal="true" aria-labelledby="info-title">
        <div className="auth-head">
          <ConnTile conn={{ engine, color }} typed />
          <div className="auth-head-text">
            <h2 id="info-title">{name}</h2>
            <p>{sub}</p>
          </div>
        </div>
        <div className="info-body" aria-busy={busy || undefined}>
          {busy ? skel : children}
          {when && (
            <p className="inf-when">
              {busy ? <LoaderCircle {...ico} className="ico spin" /> : <Clock {...ico} />}
              <span>{when}</span>
            </p>
          )}
        </div>
        <footer className="auth-actions">
          <button type="button" className="btn auth-btn" id="info-refresh" aria-busy={busy || undefined} onClick={() => !busy && onRefresh()}>
            {busy ? <LoaderCircle {...ico} className="ico spin" /> : <RefreshCw {...ico} />}
            Refresh
          </button>
          <button type="button" className="btn auth-btn auth-btn--primary" autoFocus onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}

/** a figure in a tile: its name, the value, and a quiet note under it */
function Stat({ k, v, note }: { k: string; v: ReactNode; note?: string }) {
  return (
    <div className="inf-stat">
      <span className="inf-k">{k}</span>
      <strong className="inf-v">{v}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}
/** reading: n quiet tiles where the figures go */
const SkelStats = ({ n }: { n: number }) => (
  <div className="inf-stats inf-skel" aria-hidden="true">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="inf-stat">
        <span className="sk sk-k" />
        <span className="sk sk-v" />
        <span className="sk sk-n" />
      </div>
    ))}
  </div>
);
const SkelCard = ({ rows, bar, tall }: { rows?: number; bar?: boolean; tall?: boolean }) => (
  <div className={`inf-card inf-skel-card${tall ? " inf-skel-tall" : ""}`} aria-hidden="true">
    {bar ? (
      <>
        <span className="sk sk-k" />
        <span className="sk sk-bar" />
      </>
    ) : (
      Array.from({ length: rows ?? 2 }, (_, i) => <span key={i} className="sk sk-row" />)
    )}
  </div>
);

// ---------- Redis key Info ----------

const REDIS_PARTS: Record<string, string> = { string: "bytes", hash: "fields", list: "items", set: "members", zset: "members", stream: "entries" };

/**
 * A key's type, encoding, length, TTL, memory and idle time: TYPE, OBJECT ENCODING, the O(1) length, PTTL, MEMORY
 * USAGE (5 samples) and OBJECT IDLETIME, read when the dialog opens and on Refresh. Never on a timer.
 */
function KeyInfoModal({ m, onClose }: { m: Extract<Modal, { kind: "keyInfo" }>; onClose: () => void }) {
  const [info, setInfo] = useState<KeyInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const db = useStore((s) => s.sessions[m.connId]?.database || "0");
  const read = () => {
    setBusy(true);
    setErr(null);
    api.redisKeyInfo(m.connId, m.key).then(
      (i) => (setInfo(i), setBusy(false)),
      (e) => (setErr(errText(e)), setBusy(false)),
    );
  };
  useEffect(read, [m.connId, m.key]);
  const idle = (s: number) => (s < 60 ? `${s} s` : ttlLeft(s * 1000));
  const skel = (
    <>
      <h3 className="inf-h">Key</h3>
      <SkelStats n={4} />
      <h3 className="inf-h">Memory</h3>
      <SkelStats n={2} />
    </>
  );
  return (
    <InfoShell
      connId={m.connId}
      engine="redis"
      name={m.key}
      sub={
        <>
          A key in <strong>db{db}</strong>
        </>
      }
      busy={busy}
      when={busy ? `Reading ${m.key}` : info && !err ? `Read with TYPE, OBJECT and MEMORY USAGE at ${hhmm(info.readAt)}` : ""}
      skel={skel}
      onRefresh={read}
      onClose={onClose}
    >
      {err ? (
        <div className="error-box">
          <strong>Could not read {m.key}</strong>
          <span className="msg">{err}</span>
        </div>
      ) : info?.type === "none" ? (
        <EmptyState
          tone="empty"
          icon={TimerOff}
          title={
            <>
              <Obj>{m.key}</Obj> is gone
            </>
          }
          line="It expired or was deleted."
        />
      ) : info ? (
        <>
          <h3 className="inf-h">Key</h3>
          <div className="inf-stats">
            <Stat k="Type" v={<RedisType type={info.type} />} />
            <Stat k="Length" v={info.len === null ? "unknown" : `${info.len.toLocaleString("en-US")} ${REDIS_PARTS[info.type] ?? ""}`} />
            <Stat k="Encoding" v={info.encoding ?? "unknown"} />
            <Stat k="Expires" v={info.ttlMs >= 0 ? `in ${ttlLeft(info.ttlMs)}` : "Never"} note={info.ttlMs >= 0 ? undefined : "No TTL set"} />
          </div>
          <h3 className="inf-h">Memory</h3>
          <div className="inf-stats">
            <Stat k="Size" v={info.memory === null ? "unknown" : `~${bytes(info.memory)}`} note={info.memory === null ? "MEMORY USAGE is not allowed for this user" : "MEMORY USAGE, 5 samples"} />
            <Stat k="Idle" v={info.idle === null ? "unknown" : idle(info.idle)} note={info.idle === null ? "Not kept under an LFU eviction policy" : "Since the last read or write"} />
          </div>
        </>
      ) : null}
    </InfoShell>
  );
}

// ---------- MongoDB collection Info ----------

/** 712 B, 12.4 MB: 1024-based, one decimal from MB up */
function bytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return "unknown";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
/** a bar's width, as a share of the largest */
const share = (n: number | null | undefined, of: number | null | undefined) => `${of && n ? Math.min(100, (n / of) * 100).toFixed(1) : 0}%`;

/**
 * A collection's sizes and shape: one $collStats (storage stats are metadata; nothing is scanned), read when
 * the dialog opens and on Refresh, never before and never on a timer.
 */
function CollInfoModal({ m, onClose }: { m: Extract<Modal, { kind: "collInfo" }>; onClose: () => void }) {
  const [info, setInfo] = useState<CollInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const read = () => {
    setBusy(true);
    setErr(null);
    api.mongoStats(m.connId, m.database, m.collection).then(
      (i) => (setInfo(i), setBusy(false)),
      (e) => (setErr(errText(e)), setBusy(false)),
    );
  };
  useEffect(read, [m.connId, m.database, m.collection]);
  const kind = info ? { collection: "Standard", view: "View", timeseries: "Time series" }[info.kind] ?? info.kind : "";
  const idxMax = info ? Math.max(0, ...info.indexes.map(([, size]) => size ?? 0)) : 0;
  const skel = (
    <>
      <SkelStats n={2} />
      <SkelCard bar />
      <SkelCard rows={5} tall />
      <SkelCard rows={2} />
    </>
  );
  return (
    <InfoShell
      connId={m.connId}
      engine="mongo"
      name={m.collection}
      sub={
        <>
          A collection in <strong>{m.database}</strong>
        </>
      }
      busy={busy}
      when={busy ? `Reading stats for ${m.collection}` : info && !err ? `Read with $collStats at ${hhmm(info.readAt)}` : ""}
      skel={skel}
      onRefresh={read}
      onClose={onClose}
    >
      {err ? (
        <div className="error-box">
          <strong>Could not read the stats</strong>
          <span className="msg">{err}</span>
        </div>
      ) : info?.kind === "view" ? (
        <ul className="auth-scope inf-facts">
          <li>
            <Layers {...ico} />
            <span>
              <strong>View</strong>. Reads another collection and stores nothing of its own
            </span>
          </li>
        </ul>
      ) : info ? (
        <>
          <div className="inf-stats">
            <Stat k="Documents" v={info.count === null ? "unknown" : `~${info.count.toLocaleString("en-US")}`} note="Kept by the server, not counted" />
            <Stat k="Average size" v={bytes(info.avgSize)} />
          </div>
          <div className="inf-card inf-store">
            <div className="inf-store-head">
              <span className="inf-k">On disk</span>
              <strong>{bytes(info.storageSize)}</strong>
              <span className="inf-of">of {bytes(info.dataSize)} data</span>
            </div>
            <div className="inf-bar" role="img" aria-label={`${bytes(info.storageSize)} on disk, ${bytes(info.dataSize)} uncompressed`}>
              <span style={{ "--w": share(info.storageSize, info.dataSize) } as CSSProperties} />
            </div>
            <small>{info.compression ? `Compressed, ${info.compression}. ` : ""}Data size is uncompressed.</small>
          </div>
          <div className="inf-card">
            <div className="inf-card-head">
              <span>Indexes</span>
              <small>
                {info.indexes.length}, {bytes(info.indexSize)} in all
              </small>
            </div>
            <ul className="inf-idx">
              {info.indexes.map(([name, size]) => (
                <li key={name}>
                  <code>{name}</code>
                  <span className="inf-idx-bar" aria-hidden="true">
                    <span style={{ "--w": share(size, idxMax) } as CSSProperties} />
                  </span>
                  <span className="inf-idx-v">{bytes(size)}</span>
                </li>
              ))}
            </ul>
          </div>
          <ul className="auth-scope inf-facts">
            <li>
              <Layers {...ico} />
              <span>
                <strong>{info.capped ? `${kind}, capped` : kind}</strong> collection
              </span>
            </li>
            <li>
              <ShieldCheck {...ico} />
              {info.validator ? (
                <span>
                  <strong>{info.validator}</strong> validator
                  {(info.validationLevel || info.validationAction) && <span className="inf-muted">{[info.validationLevel, info.validationAction].filter(Boolean).join(", ")}</span>}
                </span>
              ) : (
                <span>No validator</span>
              )}
            </li>
          </ul>
        </>
      ) : null}
    </InfoShell>
  );
}

function Shell({ title, onClose, children, wide, style }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; style?: React.CSSProperties }) {
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} style={style}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

// ---------- Settings ----------

const UI_FONTS = ["SF Pro", "Helvetica Neue", "Avenir Next", "Inter", "Georgia"];
const MONO_FONTS = ["SF Mono", "Menlo", "Monaco", "Courier New", "JetBrains Mono"];

// Opened from a connection tab, Settings starts with that connection's own settings, in a group above the app-wide
// ones (Global). Opened from Home there is no connection: only Global shows, without its heading.
function SettingsModal({ section: initial, onClose }: { section?: SettingsSection; onClose: () => void }) {
  const conn = useStore((s) => (s.view === "conn" && s.currentId ? s.conns.find((c) => c.id === s.currentId) : undefined));
  const [section, setSection] = useState<SettingsSection>(initial ?? (conn ? "conn-security" : "appearance"));
  const connItems: [SettingsSection, string, ReactNode][] = [
    ["conn-security", "Security", <ShieldCheck {...ico} key="cs" />],
    ["conn-queries", "Queries", <Terminal {...ico} key="cq" />],
  ];
  const items: [SettingsSection, string, ReactNode][] = [
    ["appearance", "Appearance", <Type {...ico} key="a" />],
    ["queries", "Queries", <Terminal {...ico} key="q" />],
    ["console", "Console history", <SquareTerminal {...ico} key="ch" />],
    ["security", "Security", <ShieldCheck {...ico} key="s" />],
    ["data", "Data on this Mac", <Lock {...ico} key="d" />],
    ["updates", "Updates", <CircleArrowDown {...ico} key="u" />],
  ];
  const navItem = ([k, label, icon]: [SettingsSection, string, ReactNode]) => (
    <li key={k}>
      <button type="button" aria-current={section === k} onClick={() => setSection(k)}>
        {icon}
        {label}
      </button>
    </li>
  );
  return (
    <Shell title="Settings" onClose={onClose} wide>
      <div className="vars settings">
        <ul>
          {conn && (
            <li className="group">
              <span>Connection</span>
              <span className="cx-h-note">{conn.name}</span>
            </li>
          )}
          {conn && connItems.map(navItem)}
          {conn && <li className="group">Global</li>}
          {items.map(navItem)}
        </ul>
        {section === "conn-security" && conn ? (
          <ConnSecurityPane key={conn.id} conn={conn} />
        ) : section === "conn-queries" && conn ? (
          <ConnQueriesPane key={conn.id} conn={conn} />
        ) : section === "queries" ? (
          <QueriesPane />
        ) : section === "console" ? (
          <ConsolePane />
        ) : section === "security" ? (
          <SecurityPane />
        ) : section === "updates" ? (
          <UpdatesPane />
        ) : section === "data" ? (
          <DataPane />
        ) : (
          <AppearancePane />
        )}
      </div>
    </Shell>
  );
}

/** Settings › Connection: saves the open connection as its fields change, one save after another. */
function useConnSave(id: string) {
  const chain = useRef(Promise.resolve());
  const [err, setErr] = useState("");
  const save = (patch: Partial<Conn>, opts: { done?: () => void; failed?: () => void } = {}) => {
    chain.current = chain.current.then(async () => {
      const st = useStore.getState();
      const cur = st.conns.find((c) => c.id === id);
      if (!cur) return;
      try {
        // null keeps the keychain password as it is
        await api.saveConnection({ ...cur, ...patch }, null);
        await st.refreshConns();
        setErr("");
        opts.done?.();
      } catch (e) {
        setErr(errText(e));
        opts.failed?.();
      }
    });
  };
  return [save, err] as const;
}

/** Settings › Connection › Security: the level, what it asks about, and the warnings (SQL). */
function ConnSecurityPane({ conn }: { conn: Conn }) {
  const passSet = useStore((st) => st.pass.set);
  const [save, err] = useConnSave(conn.id);
  // SQL only: the warnings
  const sql = family(conn.engine).family === "sql";
  const [level, setLevel] = useState(conn.level);
  const [protection, setProtection] = useState<Protection>({ touchId: !!conn.touchId, window: conn.unlockWindow ?? 0, list: conn.protect ?? kindsOf(conn.engine) });
  const [warn, setWarn] = useState<Warn>({ limit: tri(conn.warnBigLimit), update: tri(conn.warnUpdateAll) });
  // a Strict connection stays open for lowering only while this pane is open
  useEffect(() => () => void api.lockProtect().catch(() => {}), []);
  // a save that failed (Strict still locked) puts back what is saved
  const revert = () => {
    const c = useStore.getState().conns.find((x) => x.id === conn.id);
    if (!c) return;
    setLevel(c.level);
    setProtection({ touchId: !!c.touchId, window: c.unlockWindow ?? 0, list: c.protect ?? kindsOf(c.engine) });
    setWarn({ limit: tri(c.warnBigLimit), update: tri(c.warnUpdateAll) });
  };
  // Touch ID and the unlock window mean something only under Strict
  const strictOnly = (l: SecurityLevel, p: Protection) => ({ touchId: (l === "strict" && p.touchId) || undefined, unlockWindow: l === "strict" && p.window ? p.window : undefined });
  return (
    <div className="set-pane conn-pane">
      <SecuritySection
        title={
          <>
            Security <span className="cx-h-note">{conn.name} only</span>
          </>
        }
        connId={conn.id}
        level={level}
        onLevel={(l) => {
          setLevel(l);
          save({ level: l, ...strictOnly(l, protection) }, { failed: revert });
        }}
        value={protection}
        onChange={(p) => {
          setProtection(p);
          save({ protect: storedList(p.list, conn.engine), ...strictOnly(level, p) }, { failed: revert });
        }}
        lockable={conn.level === "strict" && passSet}
        engine={conn.engine}
        follow="Global"
        warn={sql ? warn : undefined}
        onWarn={(w) => {
          setWarn(w);
          save({ warnBigLimit: fromTri(w.limit), warnUpdateAll: fromTri(w.update) }, { failed: revert });
        }}
      />
      {err && (
        <p className="help err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

/** Settings › Connection › Queries: the values that follow Global › Queries while empty. */
function ConnQueriesPane({ conn }: { conn: Conn }) {
  const settings = useStore((s) => s.settings);
  const [save, err] = useConnSave(conn.id);
  const lite = conn.engine === "sqlite";
  const [qLimit, qLimitDesc, qTimeout, qTimeoutDesc, qBeat] = queryWords(conn.engine);
  const [rowLimit, setRowLimit] = useState(conn.rowLimit ? String(conn.rowLimit) : "");
  const [stmtTimeout, setStmtTimeout] = useState(conn.statementTimeout ? String(conn.statementTimeout) : "");
  const [keepHistory, setKeepHistory] = useState<Tri>(tri(conn.keepHistory));
  const [heartbeat, setHeartbeat] = useState<Tri>(tri(conn.heartbeat));
  // the two numbers save once typing pauses, and when the pane closes
  const nums = useRef({ rowLimit, stmtTimeout });
  nums.current = { rowLimit, stmtTimeout };
  const savedNums = useRef(nums.current);
  const flush = useRef(() => {});
  flush.current = () => {
    const n = nums.current;
    if (n.rowLimit === savedNums.current.rowLimit && n.stmtTimeout === savedNums.current.stmtTimeout) return;
    savedNums.current = n;
    save({ rowLimit: optNum(n.rowLimit), statementTimeout: optNum(n.stmtTimeout) });
  };
  useEffect(() => {
    const t = setTimeout(() => flush.current(), 500);
    return () => clearTimeout(t);
  }, [rowLimit, stmtTimeout]);
  useEffect(() => () => flush.current(), []);
  return (
    <div className="set-pane conn-pane">
      <h3>
        Queries <span className="cx-h-note">{conn.name} only · empty uses Global</span>
      </h3>
      <div className="set-list">
        <SetItem label={qLimit} desc={qLimitDesc} htmlFor="cn-limit">
          <OptUnit id="cn-limit" unit={family(conn.engine).rowUnit} placeholder={String(settings.rowLimit ?? DEFAULT_ROW_LIMIT)} value={rowLimit} onChange={setRowLimit} />
        </SetItem>
        <SetItem label={qTimeout} desc={qTimeoutDesc} htmlFor="cn-timeout">
          <OptUnit id="cn-timeout" unit="s" placeholder={String(settings.statementTimeout ?? 30)} value={stmtTimeout} onChange={setStmtTimeout} />
        </SetItem>
        <SetItem label="Keep query history" desc="Off keeps this connection's runs out of History" htmlFor="cn-hist">
          <Select
            id="cn-hist"
            className="field set-choice"
            value={keepHistory}
            onChange={(e) => {
              const v = e.target.value as Tri;
              setKeepHistory(v);
              save({ keepHistory: fromTri(v) }, { failed: () => setKeepHistory(tri(conn.keepHistory)) });
            }}
          >
            <option value="app">Use Global ({settings.keepHistory !== false ? "on" : "off"})</option>
            <option value="on">On</option>
            <option value="off">Off</option>
          </Select>
        </SetItem>
        {!lite && (
          <SetItem label="Connection heartbeat" desc={qBeat} htmlFor="cn-beat">
            <Select
              id="cn-beat"
              className="field set-choice"
              value={heartbeat}
              onChange={(e) => {
                const v = e.target.value as Tri;
                setHeartbeat(v);
                // the heartbeat is read when the connection opens: a live one reconnects to pick it up
                save(
                  { heartbeat: fromTri(v) },
                  {
                    done: () => {
                      const st = useStore.getState();
                      if (st.sessions[conn.id]) void st.reconnect(conn.id);
                    },
                    failed: () => setHeartbeat(tri(conn.heartbeat)),
                  },
                );
              }}
            >
              <option value="app">Use Global ({heartbeatOn(settings) ? "on" : "off"})</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </Select>
          </SetItem>
        )}
      </div>
      {err && (
        <p className="help err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

function SchemeRow(p: { id: string; label: string; value: string; onChange: (id: string) => void }) {
  const [bg, ...dots] = schemeSwatch(p.value);
  return (
    <SetItem label={p.label} htmlFor={p.id}>
      <span className="scheme-dots" aria-hidden="true" style={{ background: bg }}>
        {dots.map((c, i) => (
          <i key={i} style={{ background: c }} />
        ))}
      </span>
      <Select id={p.id} className="field set-scheme" value={p.value} onChange={(e) => p.onChange(e.target.value)}>
        <optgroup label="ypacapy">
          {(Object.keys(BUILTIN) as BuiltinId[]).map((id) => (
            <option key={id} value={id}>
              {BUILTIN[id].name}
            </option>
          ))}
        </optgroup>
        {FAMILIES.map((f) => (
          <optgroup key={f} label={f}>
            {SCHEMES.filter((s) => s.family === f).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
    </SetItem>
  );
}

function FontRow(p: { id: string; label: string; placeholder: string; fonts: string[]; font?: string; size: number; sizes: number[]; onFont: (v: string | undefined) => void; onSize: (n: number) => void }) {
  return (
    <SetItem label={p.label} htmlFor={p.id}>
      <input
        id={p.id}
        className="field set-font"
        list={`${p.id}-list`}
        placeholder={p.placeholder}
        spellCheck={false}
        value={p.font ?? ""}
        onChange={(e) => p.onFont(e.target.value.trim() ? e.target.value : undefined)}
      />
      <datalist id={`${p.id}-list`}>
        {p.fonts.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <Select className="field set-size" aria-label={`${p.label} size`} value={p.size} onChange={(e) => p.onSize(Number(e.target.value))}>
        {p.sizes.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
    </SetItem>
  );
}

function AppearancePane() {
  const settings = useStore((s) => s.settings);
  const set = useStore((s) => s.setSettings);
  const theme = settings.theme ?? "auto";
  const [fonts, setFonts] = useState({ all: UI_FONTS, mono: MONO_FONTS });
  useEffect(() => {
    let live = true;
    void systemFonts().then((f) => {
      if (live && f.all.length) setFonts({ all: f.all, mono: f.mono.length ? f.mono : MONO_FONTS });
    });
    return () => {
      live = false;
    };
  }, []);
  const size = (def: number, key: keyof Settings) => (n: number) => void set({ [key]: n === def ? undefined : n });
  return (
    <div className="set-pane">
      <h3>Appearance</h3>
      <div className="set-list">
        <SetItem label="Theme">
          <div className="seg seg--lg" role="group" aria-label="Theme">
            {(["auto", "light", "dark"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={theme === t} onClick={() => void set({ theme: t === "auto" ? undefined : t })}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </SetItem>
        {theme === "auto" ? (
          <>
            <SchemeRow id="set-scheme-light" label="Light theme" value={settings.lightScheme ?? DEFAULT_SCHEME.light} onChange={(lightScheme) => void set({ lightScheme })} />
            <SchemeRow id="set-scheme-dark" label="Dark theme" value={settings.darkScheme ?? DEFAULT_SCHEME.dark} onChange={(darkScheme) => void set({ darkScheme })} />
          </>
        ) : (
          <SchemeRow
            id="set-scheme"
            label="Color scheme"
            value={(theme === "dark" ? settings.darkScheme : settings.lightScheme) ?? DEFAULT_SCHEME[theme]}
            onChange={(v) => void set(theme === "dark" ? { darkScheme: v } : { lightScheme: v })}
          />
        )}
        <SetItem label="Compact mode" htmlFor="set-compact">
          <input id="set-compact" className="switch" type="checkbox" role="switch" checked={settings.compact === true} onChange={(e) => void set({ compact: e.target.checked || undefined })} />
        </SetItem>
        <FontRow id="set-ui-font" label="Interface font" placeholder="System default" fonts={fonts.all} font={settings.fontUi} size={settings.fontSizeUi ?? 14} sizes={[12, 13, 14, 15, 16]} onFont={(fontUi) => void set({ fontUi })} onSize={size(14, "fontSizeUi")} />
        <FontRow id="set-table-font" label="Table font" placeholder="System monospace" fonts={fonts.all} font={settings.fontTable} size={settings.fontSizeTable ?? 13} sizes={[11, 12, 13, 14, 15, 16]} onFont={(fontTable) => void set({ fontTable })} onSize={size(13, "fontSizeTable")} />
        <FontRow id="set-console-font" label="Editor font" placeholder="System monospace" fonts={fonts.mono} font={settings.fontMono} size={settings.fontSizeCode ?? 13} sizes={[11, 12, 13, 14, 15, 16, 18]} onFont={(fontMono) => void set({ fontMono })} onSize={size(13, "fontSizeCode")} />
        <div className="set-sample" aria-label="Sample">
          <span className="set-sample-ui">
            Refunds by customer <span className="muted">Saved queries / Reports</span>
          </span>
          <code dangerouslySetInnerHTML={{ __html: highlightInline("select c.email, count(*) from orders") }} />
          <code style={{ fontFamily: "var(--font-table)", fontSize: "var(--text-table)" }}>10482   4,820.00   2026-11-14 09:41:07+07</code>
        </div>
      </div>
      <button
        type="button"
        className="link set-reset"
        onClick={() =>
          void set({ theme: undefined, lightScheme: undefined, darkScheme: undefined, compact: undefined, fontUi: undefined, fontTable: undefined, fontMono: undefined, fontSizeUi: undefined, fontSizeTable: undefined, fontSizeCode: undefined })
        }
      >
        Reset to defaults
      </button>
    </div>
  );
}

/** A number field with its unit; written to settings when it holds a whole number in range. */
function UnitField({ id, value, unit, min, max, onChange }: { id: string; value: number; unit: string; min: number; max: number; onChange: (n: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <span className="unit-field">
      <input
        id={id}
        className="field"
        inputMode="numeric"
        value={v}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, "");
          setV(t);
          const n = Number(t);
          if (t && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => setV(String(value))}
      />
      <span className="unit">{unit}</span>
    </span>
  );
}

function QueriesPane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  return (
    <div className="set-pane">
      <h3>Queries</h3>
      <div className="set-list">
        <SetItem label="Row limit" desc="Added to a select that has no limit of its own" htmlFor="set-limit">
          <UnitField id="set-limit" value={s.rowLimit ?? DEFAULT_ROW_LIMIT} unit="rows" min={1} max={100000} onChange={(n) => void set({ rowLimit: n === DEFAULT_ROW_LIMIT ? undefined : n })} />
        </SetItem>
        <SetItem label="Statement timeout" htmlFor="set-timeout" desc="0 lets a statement run as long as it takes">
          <UnitField id="set-timeout" value={s.statementTimeout ?? 30} unit="s" min={0} max={86400} onChange={(n) => void set({ statementTimeout: n === 30 ? undefined : n })} />
        </SetItem>
        <SetItem label="Keep query history" htmlFor="set-hist">
          <input id="set-hist" className="switch" type="checkbox" role="switch" checked={s.keepHistory !== false} onChange={(e) => void set({ keepHistory: e.target.checked ? undefined : false })} />
        </SetItem>
        <SetItem label="Connection heartbeat" desc="Keeps idle connections open, for servers that drop them" htmlFor="set-beat">
          <input id="set-beat" className="switch" type="checkbox" role="switch" checked={heartbeatOn(s)} onChange={(e) => void set({ heartbeat: e.target.checked ? undefined : false })} />
        </SetItem>
        {heartbeatOn(s) && (
          <SetItem label="Every" desc="Below the server idle timeout" htmlFor="set-beat-every" sub>
            <UnitField id="set-beat-every" value={s.heartbeatEvery ?? 30} unit="s" min={5} max={3600} onChange={(n) => void set({ heartbeatEvery: n === 30 ? undefined : n })} />
          </SetItem>
        )}
      </div>
    </div>
  );
}

// Settings > Console history: how many statements each connection keeps, and whether rows open one at a time (an
// accordion) or as many as you like. The log lives in memory only, so quitting clears it whatever the number says.
const KEEP_RE = /^(-1|0|[1-9]\d*)$/;
function ConsolePane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  const saved = s.consoleKeep !== undefined && validKeep(s.consoleKeep) ? s.consoleKeep : CONSOLE_KEEP;
  const [v, setV] = useState(String(saved));
  useEffect(() => setV(String(saved)), [saved]);
  const t = v.trim();
  const ok = KEEP_RE.test(t);
  const one = s.consoleOpenRows === "one";
  const keepDesc = !ok
    ? "Use -1, 0 or a whole number above 0"
    : t === "0"
      ? "Per connection. 0 keeps none, so nothing is logged"
      : t === "-1"
        ? "Per connection. -1 keeps all of them, until ypacapy quits"
        : "Per connection. -1 keeps all of them, 0 keeps none";
  return (
    <div className="set-pane">
      <h3>Console history</h3>
      <div className="set-list">
        <SetItem label="Statements to keep" desc={keepDesc} htmlFor="set-ch-keep">
          <input
            id="set-ch-keep"
            className="field set-num"
            inputMode="numeric"
            value={v}
            aria-invalid={!ok}
            onChange={(e) => {
              setV(e.target.value);
              const n = e.target.value.trim();
              // a value that is not -1, 0 or above 0 is refused: the field turns red and the last good number stays
              if (KEEP_RE.test(n)) void set({ consoleKeep: Number(n) === CONSOLE_KEEP ? undefined : Number(n) });
            }}
            onBlur={() => setV(String(saved))}
          />
        </SetItem>
        <SetItem label="Open rows" desc={one ? "Opening a row closes the one that's open" : "Open as many as you like; Collapse all closes them"}>
          <div className="seg seg--lg" role="group" aria-label="Open rows">
            <button type="button" aria-pressed={one} onClick={() => void set({ consoleOpenRows: "one" })}>
              One at a time
            </button>
            <button type="button" aria-pressed={!one} onClick={() => void set({ consoleOpenRows: undefined })}>
              Many at once
            </button>
          </div>
        </SetItem>
      </div>
      <p className="set-note">
        <Info {...ico} />
        <span>Console history lives in memory only. Quitting ypacapy always clears it, whatever you keep here.</span>
      </p>
    </div>
  );
}

type SubKind = PassKind;

function SecurityPane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  const passSet = useStore((st) => st.pass.set);
  const level = s.defaultLevel ?? DEFAULT_LEVEL;
  // lowering the default from Strict asks for the passphrase, as lowering a connection does
  const [lowering, setLowering] = useState<SecurityLevel | null>(null);

  return (
    <div className="set-pane">
      <h3>Security</h3>
      <p className="pane-note">
        The passphrase is one for the whole app. Each connection keeps its own security level (None, Low or Strict) and the statements it asks about, set in its
        Options or the tabs bar. The warnings here hold for every SQL connection that does not set its own.
      </p>
      <div className="set-list">
        <SetItem label="Default security level for new connections" desc="Existing connections keep their own" htmlFor="sec-level">
          <LevelSelect
            id="sec-level"
            value={level}
            off={(v) => v === "strict" && !passSet && level !== "strict" && "Set a passphrase below first"}
            onChange={(v) => (level === "strict" && v !== "strict" && passSet ? setLowering(v) : void set({ defaultLevel: v }))}
          />
        </SetItem>
      </div>
      {lowering &&
        createPortal(
          <AuthDialog kind="lower" defaults to={lowering} touch={false} submit={(a) => set({ defaultLevel: lowering }, a)} onClose={() => setLowering(null)} />,
          document.body,
        )}
      <PassphraseManager />
      <h3 className="cx-h">
        Warnings <span className="cx-h-note">For every connection that does not set its own</span>
      </h3>
      <div className="set-list">
        {WARNINGS.map(([k, key, label, desc]) => (
          <SetItem key={k} label={label} desc={desc} htmlFor={`sec-warn-${k}`}>
            <input id={`sec-warn-${k}`} className="switch" type="checkbox" role="switch" checked={s[key] !== false} onChange={(e) => void set({ [key]: e.target.checked ? undefined : false })} />
          </SetItem>
        ))}
      </div>
    </div>
  );
}

/** The passphrase, one for the whole app: set, change, disable, or reset with macOS authentication. Managed only here. */
function PassphraseManager() {
  const s = useStore((st) => st.settings);
  const pass = useStore((st) => st.pass);
  const set = useStore((st) => st.setSettings);
  const [sub, setSub] = useState<SubKind | null>(null);
  const refreshPass = async () => useStore.setState({ pass: await api.passphraseStatus() });

  return (
    <>
      <div className="set-list">
        <div className="set-item set-item--pass">
          <div className="set-text">
            <span className="set-label">Passphrase</span>
            <span className="desc">
              {pass.set ? "Set, in the macOS login keychain" : "Not set. With one, the statements you pick ask for it before they run"}
              {/* a reset cannot be prevented (the Mac's owner can always do it), so it is never silent */}
              {pass.set && s.passphraseResetAt && <span className="pass-reset"> Reset with Touch ID or your login password {when(s.passphraseResetAt)}.</span>}
            </span>
            {pass.set && (
              <button type="button" className="pass-forgot" onClick={() => setSub("reset")}>
                Forgot passphrase?
              </button>
            )}
          </div>
          {pass.set ? (
            <div className="set-ctl" data-pass="set">
              <button type="button" className="btn" onClick={() => setSub("change")}>
                Change passphrase
              </button>
              <button type="button" className="btn btn--danger" onClick={() => setSub("disable")}>
                Disable passphrase
              </button>
            </div>
          ) : (
            <div className="set-ctl" data-pass="none">
              <button type="button" className="btn" onClick={() => setSub("new")}>
                Set passphrase
              </button>
            </div>
          )}
        </div>
      </div>
      {sub &&
        createPortal(
          <PassphraseDialog
            kind={sub}
            onClose={() => setSub(null)}
            onDone={async (k) => {
              setSub(null);
              if (k === "reset") await set({ passphraseResetAt: Date.now() });
              if (k === "disable") {
                // the backend turned every connection's protection off
                await set({ passphraseResetAt: undefined });
                await useStore.getState().refreshConns();
              }
              await refreshPass();
            }}
          />,
          document.body,
        )}
    </>
  );
}

const releaseLink = (label: string) => (
  <button type="button" className="upd-link" onClick={() => void openUrl(RELEASES_URL)}>
    {label}
    <ExternalLink {...ico} />
  </button>
);

/**
 * Settings > Updates (voidHTTP's UpdatesPane), drawn as an onsen (preview .hallmark/preview/settings.html, Updates):
 * the capy soaking in the middle as in About, the version under it, the updater's state as a pill, one line of detail,
 * the action below. Then the launch check and release notes. A dev build never checks, so an update never replaces it.
 */
function UpdatesPane() {
  const auto = useStore((s) => s.settings.autoUpdateCheck !== false);
  const setSettings = useStore((s) => s.setSettings);
  const u = useUpdates();
  const st = u.state;
  const onsen = useRef<HTMLDivElement>(null);

  // a click on the capy drops it back into the water, as in About
  const ping = () => {
    const el = onsen.current;
    if (!el) return;
    el.classList.remove("ping");
    void el.offsetWidth;
    el.classList.add("ping");
  };

  const checkAgain = (
    <button type="button" className="btn" disabled={st.kind === "checking"} onClick={() => void u.check()}>
      <RefreshCw {...ico} />
      Check again
    </button>
  );
  const spin = <LoaderCircle {...ico} className="ico upd-spin" />;

  let pill: [string, ReactNode, ReactNode];
  let sub: string;
  let action: ReactNode = checkAgain;
  let progress: number | undefined;
  if (DEV_BUILD) {
    pill = ["dev", null, "dev build"];
    sub = DEV_BUILD.branch ? `Branch ${DEV_BUILD.branch} · updates are off here` : "Updates are off here";
    action = releaseLink("Get the release");
  } else if (st.kind === "checking") {
    pill = ["busy", spin, "Checking"];
    sub = "Asking GitHub what's new…";
  } else if (st.kind === "current") {
    pill = ["ok", <CircleCheck {...ico} />, "Up to date"];
    sub = `Nothing newer out there.${u.checkedAt ? ` Checked ${ago(u.checkedAt)}.` : ""}`;
  } else if (st.kind === "available") {
    const date = releaseDate(st.date);
    pill = ["new", <CircleArrowDown {...ico} />, `${st.version} is out`];
    sub = date ? `Released ${date}. Grab it whenever.` : "Grab it whenever.";
    action = (
      <button type="button" className="btn btn--primary" onClick={() => void u.install()}>
        <CircleArrowDown {...ico} />
        Install update
      </button>
    );
  } else if (st.kind === "downloading") {
    const pct = st.total ? Math.floor((st.received / st.total) * 100) : undefined;
    pill = ["busy", spin, `Downloading ${st.version}${pct !== undefined ? ` · ${pct}%` : "…"}`];
    sub = `${st.total ? `${mb(st.received)} of ${mb(st.total)} MB` : `${mb(st.received)} MB`} · go on, keep working`;
    action = null;
    progress = pct ?? 0;
  } else if (st.kind === "installing") {
    pill = ["busy", spin, `Installing ${st.version}`];
    sub = "Downloaded, signature checks out";
    action = null;
    progress = 100;
  } else if (st.kind === "ready") {
    pill = ["ok", <CircleCheck {...ico} />, `${st.version} is in`];
    sub = "Restart ypacapy to commit it.";
    action = (
      <button type="button" className="btn btn--primary" onClick={() => void u.restart()}>
        <RefreshCw {...ico} />
        Restart now
      </button>
    );
  } else if (st.kind === "error") {
    const install = u.failed === "install";
    pill = ["bad", <TriangleAlert {...ico} />, install ? `Couldn't install ${u.target ?? "the update"}` : "Couldn't check for updates"];
    sub = st.message;
    if (install)
      action = (
        <button type="button" className="btn" onClick={() => void u.install()}>
          Try again
        </button>
      );
  } else {
    pill = ["", null, "Not checked yet"];
    sub = "Hit the button to take a look.";
  }

  return (
    <div className="set-pane">
      <h3>Updates</h3>
      <div className="upd-hero" aria-live="polite">
        <div className="about-onsen upd-onsen ping" ref={onsen} aria-hidden="true" onClick={ping}>
          <span className="steam">
            <b />
            <b />
            <b />
          </span>
          <i />
          <i />
          <i />
          <img src="/app-icon.png" alt="" />
        </div>
        <div className="upd-hero-name">
          ypa<span>capy</span> <code>{DEV_BUILD?.describe || u.version}</code>
        </div>
        <span className={`upd-pill ${pill[0]}`}>
          {pill[1]}
          {pill[2]}
        </span>
        <p className="upd-hero-sub" title={sub}>
          {sub}
        </p>
        {progress !== undefined && <i className="upd-hero-prog" style={{ "--p": `${progress}%` } as CSSProperties} />}
        {action && <div className="upd-hero-ctl">{action}</div>}
      </div>
      <div className="set-list">
        <div className="set-item" aria-disabled={DEV_BUILD ? "true" : undefined}>
          <div className="set-text">
            <label htmlFor="set-auto-update">Check automatically</label>
            <span className="desc">{DEV_BUILD ? "Off in dev builds, so nothing overwrites this one" : "Peek for a new version every time Capy wakes up"}</span>
          </div>
          <div className="set-ctl">
            {DEV_BUILD ? (
              <input id="set-auto-update" className="switch" type="checkbox" role="switch" checked={false} disabled readOnly />
            ) : (
              <input
                id="set-auto-update"
                className="switch"
                type="checkbox"
                role="switch"
                checked={auto}
                onChange={(e) => void setSettings({ autoUpdateCheck: e.target.checked ? undefined : false })}
              />
            )}
          </div>
        </div>
        <SetItem label="Release notes" desc="What's new, version by version">
          {releaseLink("Open on GitHub")}
        </SetItem>
      </div>
    </div>
  );
}

function DataPane() {
  const [dir, setDir] = useState("");
  useEffect(() => {
    void api.configPath().then(setDir, () => {});
  }, []);
  const show = (p: string) => <span className="set-path">{p}</span>;
  return (
    <div className="set-pane">
      <h3>Data on this Mac</h3>
      <div className="set-list">
        <SetItem label="Settings">{show("~/.config/ypacapy/settings.toml")}</SetItem>
        <SetItem label="Connections" desc="No passwords">
          {show("~/.config/ypacapy/connections.toml")}
        </SetItem>
        <SetItem label="History and saved queries">{show("~/.config/ypacapy/ypacapy.db")}</SetItem>
        <SetItem label="Console history" desc="Cleared when ypacapy quits">
          Memory only
        </SetItem>
        <SetItem label="Passwords" desc="Never synced to iCloud">
          macOS login keychain
        </SetItem>
        <SetItem label="Network">The databases you add, and GitHub for updates</SetItem>
      </div>
      <button type="button" className="btn" disabled={!dir} onClick={() => void revealItemInDir(dir).catch((e) => useStore.getState().showToast(errText(e)))}>
        <FolderOpen {...ico} />
        Show in Finder
      </button>
    </div>
  );
}
