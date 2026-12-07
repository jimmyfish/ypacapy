import "./InfoModals.css";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useStore, type Modal } from "../store";
import { api, errText } from "../lib/api";
import { bytes } from "../lib/cells";
import type { Engine, CollInfo, KeyInfo } from "../types";
import { ConnTile } from "./ConnTile";
import { RedisType } from "./RedisType";
import { ttlLeft } from "../lib/time";
import { Clock, Layers, LoaderCircle, ShieldCheck, ico, RefreshCw, TimerOff } from "./Icon";
import { EmptyState, Obj } from "./EmptyState";

/** Info on a Redis key and on a MongoDB collection: figures in tiles, inset cards, the read time over Refresh | Close. */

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
export function KeyInfoModal({ m, onClose }: { m: Extract<Modal, { kind: "keyInfo" }>; onClose: () => void }) {
  const [info, setInfo] = useState<KeyInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const db = useStore((s) => s.sessions[m.connId]?.database || "0");
  const read = () => {
    setBusy(true);
    setErr(null);
    api.redisKeyInfo(m.connId, m.key).then(
      (i) => { setInfo(i); setBusy(false); },
      (e) => { setErr(errText(e)); setBusy(false); },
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

/** a bar's width, as a share of the largest */
const share = (n: number | null | undefined, of: number | null | undefined) => `${of && n ? Math.min(100, (n / of) * 100).toFixed(1) : 0}%`;

/**
 * A collection's sizes and shape: one $collStats (storage stats are metadata; nothing is scanned), read when
 * the dialog opens and on Refresh, never before and never on a timer.
 */
export function CollInfoModal({ m, onClose }: { m: Extract<Modal, { kind: "collInfo" }>; onClose: () => void }) {
  const [info, setInfo] = useState<CollInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const read = () => {
    setBusy(true);
    setErr(null);
    api.mongoStats(m.connId, m.database, m.collection).then(
      (i) => { setInfo(i); setBusy(false); },
      (e) => { setErr(errText(e)); setBusy(false); },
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
