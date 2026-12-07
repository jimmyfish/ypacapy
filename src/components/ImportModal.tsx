import "./ImportModal.css";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useStore } from "../store";
import { dupeOf, type ImportCandidate, type ImportResult } from "../lib/connImport";
import { CONN_COLOR_COUNT } from "../lib/connColors";
import { ENGINE_FULL_NAME } from "../lib/caps";
import { COPY } from "../lib/platform";
import { EmptyState } from "./EmptyState";
import { EngineIcon } from "./EngineIcon";
import { ChevronRight, CircleAlert, ClipboardPaste, ClipboardX, Copy, Database, Eye, EyeOff, KeyRound, Plus, RefreshCw, ico, icoC } from "./Icon";

const DOTS = "••••••••";
const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/** "Two connections in the clipboard": two to nine in words, digits above */
const countTitle = (n: number) => `${n < WORDS.length ? WORDS[n] : n} connection${n === 1 ? "" : "s"} in the clipboard`;

/** "a Laravel .env", "key and value rows", "JSON": the label as it reads after "From" */
const fromLabel = (label: string) => (label === "key and value rows" || label === "JSON" ? label : `a ${label}`);

/** user@host:port/db, or the file for SQLite and DuckDB */
const whereOf = (c: ImportCandidate) => {
  const k = c.conn;
  if (k.file) return k.file;
  return `${k.user ? `${k.user}@` : ""}${k.host ?? ""}${k.port ? `:${k.port}` : ""}${k.database ? `/${k.database}` : ""}`;
};

// the key at the start of a line: DB_HOST=, export DB_HOST=, host:, DB_HOST<tab>
const KEY_RE = /^(\s*(?:export\s+)?)([A-Za-z_][\w.]*)(\s*(?:=|:|\t))/;

/** one line of the clipboard text: its key lit, its secret as dots unless shown */
function lineText(t: string, secret: string, shown: boolean): ReactNode {
  if (!t.trim()) return " ";
  const m = KEY_RE.exec(t);
  const head: ReactNode[] = [];
  let rest = t;
  if (m) {
    head.push(m[1], <span key="k" className="imp-k">{m[2]}</span>, m[3].endsWith("\t") ? <span key="s">{m[3].slice(0, -1)}<span className="imp-tab">{"\t"}</span></span> : m[3]);
    rest = t.slice(m[0].length);
  }
  if (!secret) return <>{head}{rest}</>;
  const sec = <span key="sec" className={`imp-sec${shown ? " shown" : ""}`}>{shown ? secret : DOTS}</span>;
  const at = rest.indexOf(secret);
  // not found as written (escaped, say): the whole value goes behind the dots, so nothing leaks
  if (at < 0) return <>{head}{shown ? rest : sec}</>;
  return <>{head}{rest.slice(0, at)}{sec}{rest.slice(at + secret.length)}</>;
}

function EyeBtn({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" className="imp-eye" aria-label={`${on ? "Hide" : "Show"} ${label}`} aria-pressed={on} onClick={onToggle}>
      {on ? <EyeOff {...ico} /> : <Eye {...ico} />}
    </button>
  );
}

// each result read gets its own key, so Read again starts the list over (ticks, eyes, the text folded) in the same dialog
const resultKeys = new WeakMap<ImportResult, number>();
let nextKey = 0;
const keyOf = (r: ImportResult) => {
  let k = resultKeys.get(r);
  if (k === undefined) {
    k = ++nextKey;
    resultKeys.set(r, k);
  }
  return k;
};

/**
 * Import from clipboard (preview .hallmark/preview/import.html): what one read of the clipboard held. Two or more
 * connections list here to tick and save; none says what ypacapy picks up. Secrets show as dots until an eye is
 * pressed. Read again reads the clipboard once more and replaces this with what it finds.
 */
export function ImportModal({ result, onClose }: { result: ImportResult; onClose: () => void }) {
  const titleId = useId();
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog imp" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        {result.candidates.length ? (
          <ImportList key={keyOf(result)} result={result} titleId={titleId} onClose={onClose} />
        ) : (
          <ImportNothing key={keyOf(result)} titleId={titleId} onClose={onClose} />
        )}
      </div>
    </div>
  );
}

const readAgain = () => void useStore.getState().importClipboard();

function ImportList({ result, titleId, onClose }: { result: ImportResult; titleId: string; onClose: () => void }) {
  const conns = useStore((s) => s.conns);
  const uid = useId();
  const cands = result.candidates;
  const dupes = useMemo(() => cands.map((c) => dupeOf(c, conns)), [cands, conns]);
  // ticked to start: every row with an engine that isn't on Home already
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(cands.flatMap((c, i) => (c.engine && !dupes[i] ? [i] : []))));
  const [shownPass, setShownPass] = useState<Set<number>>(() => new Set());
  const [rawOpen, setRawOpen] = useState(false);
  const [rawShown, setRawShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    (saveRef.current && !saveRef.current.disabled ? saveRef.current : cancelRef.current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const used = result.lines.filter((t, i) => result.lineTo[i] >= 0 && t.trim()).length;
  const total = result.lines.filter((t) => t.trim()).length;
  const n = ticked.size;

  const flip = (set: Set<number>, i: number) => {
    const next = new Set(set);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    return next;
  };

  const review = (cand: ImportCandidate) => useStore.getState().openModal({ kind: "connect", imported: { cand, label: result.label, unused: result.unused } });

  const save = async () => {
    setSaving(true);
    try {
      const picked = cands.flatMap((c, i) => (ticked.has(i) ? [{ c, color: ((conns.length + i) % CONN_COLOR_COUNT) + 1 }] : []));
      await useStore.getState().saveImported(picked.map((p) => p.c), picked.map((p) => p.color));
    } finally {
      setSaving(false);
    }
    onClose();
  };

  return (
    <>
      <div className="auth-head imp-head">
        <span className="auth-badge">
          <ClipboardPaste {...ico} />
        </span>
        <div className="auth-head-text">
          <h2 id={titleId}>{countTitle(cands.length)}</h2>
          <p>
            From {fromLabel(result.label)}, {used} of {total} lines used. Tick the ones to save.
          </p>
        </div>
      </div>
      <ul className="imp-list" aria-labelledby={titleId}>
        {cands.map((c, i) => {
          const dupe = dupes[i];
          const noeng = !c.engine;
          const id = `${uid}-${i}`;
          const where = whereOf(c);
          const color = ((conns.length + i) % CONN_COLOR_COUNT) + 1;
          const keys = c.keys.length;
          const shown = shownPass.has(i);
          return (
            <li key={i} className="imp-row" data-flag={noeng ? "noeng" : dupe ? "dupe" : undefined}>
              <input
                type="checkbox"
                className="imp-check"
                id={id}
                checked={ticked.has(i)}
                disabled={noeng}
                aria-describedby={where ? `${id}-w` : undefined}
                onChange={() => setTicked((t) => flip(t, i))}
              />
              <span className="proj-tile imp-tile" style={{ "--fg": `var(--proj-${color}-fg)`, "--bg": `var(--proj-${color}-bg)` } as CSSProperties}>
                {c.engine ? <EngineIcon engine={c.engine} size={18} /> : <Database {...ico} />}
              </span>
              <div className="imp-main">
                <label className="imp-name" htmlFor={id}>
                  {c.name}
                  <span className="imp-eng">{c.engine ? ENGINE_FULL_NAME[c.engine] : "Engine unknown"}</span>
                </label>
                {where && (
                  <code className="imp-where" id={`${id}-w`}>
                    {where}
                  </code>
                )}
                <p className="imp-meta">
                  {c.password ? (
                    <span className="imp-pass">
                      Password <span className={`imp-sec${shown ? " shown" : ""}`}>{shown ? c.password : DOTS}</span>
                      <EyeBtn on={shown} label={`the password for ${c.name}`} onToggle={() => setShownPass((s) => flip(s, i))} />
                    </span>
                  ) : (
                    <span className="imp-pass imp-pass--none">No password</span>
                  )}
                  <span className="imp-why">
                    {keys} key{keys === 1 ? "" : "s"}
                    {c.why ? `, ${c.why}` : ""}
                    {c.passwordNote ? `. ${c.passwordNote}` : ""}
                  </span>
                </p>
                {noeng ? (
                  <span className="imp-flag imp-flag--warn">
                    <CircleAlert {...ico} />
                    Couldn't tell the engine. Review it to pick one.
                  </span>
                ) : (
                  dupe && (
                    <span className="imp-flag">
                      <Copy {...ico} />
                      Already on Home as {dupe.name}
                    </span>
                  )
                )}
              </div>
              <button type="button" className="btn btn--quiet imp-review" onClick={() => review(c)}>
                Review
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="imp-raw-btn" aria-expanded={rawOpen} aria-controls={`${uid}-raw`} onClick={() => setRawOpen((o) => !o)}>
        <ChevronRight {...icoC("imp-caret")} />
        Clipboard text
        <span className="imp-raw-n">
          {used} of {total} lines used
        </span>
      </button>
      <div className="imp-raw" id={`${uid}-raw`} hidden={!rawOpen}>
        <pre className="imp-pre" aria-label="The clipboard text">
          {result.lines.map((t, i) => {
            const to = result.lineTo[i] ?? -1;
            return (
              <span key={i} className="imp-l" data-unused={to < 0 ? "" : undefined}>
                <span className="imp-t">{lineText(t, result.lineSecret[i] ?? "", rawShown)}</span>
                {to >= 0 && t.trim() && cands[to] && <span className="imp-to">{cands[to].name}</span>}
              </span>
            );
          })}
        </pre>
        <EyeBtn on={rawShown} label="the secrets in the text" onToggle={() => setRawShown((s) => !s)} />
      </div>
      <p className="imp-note">
        <KeyRound {...ico} />
        Read just now and not kept. Passwords go to {COPY.store} when you save.
      </p>
      <footer className="imp-foot">
        <button type="button" className="btn btn--quiet imp-again" onClick={readAgain}>
          <RefreshCw {...ico} />
          Read again
        </button>
        <span className="imp-gap" />
        <button type="button" className="btn" ref={cancelRef} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn--primary imp-save" ref={saveRef} disabled={!n || saving} onClick={() => void save()}>
          <Plus {...ico} />
          {n ? `Save ${n}` : "Save"}
        </button>
      </footer>
    </>
  );
}

function ImportNothing({ titleId, onClose }: { titleId: string; onClose: () => void }) {
  const againRef = useRef<HTMLButtonElement>(null);
  useEffect(() => againRef.current?.focus(), []);
  return (
    <>
      <div className="auth-head imp-head">
        <span className="auth-badge">
          <ClipboardPaste {...ico} />
        </span>
        <div className="auth-head-text">
          <h2 id={titleId}>Import from the clipboard</h2>
          <p>Read just now. ypacapy doesn't keep the text.</p>
        </div>
      </div>
      <EmptyState
        size="sm"
        icon={ClipboardX}
        title="Nothing in the clipboard looks like a connection"
        line="Copy the lines that hold it, then hit Read again. ypacapy picks up:"
        // the keys are text, not shortcuts: drawn as code here, where EmptyState's keys would draw keycaps
        extra={
          <dl className="es-keys imp-keys">
            {(
              [
                ["DB_HOST=…", <>a .env, or <code>export</code> lines</>],
                ["host: …", "YAML, nested or flat"],
                ["DB_HOST\t…", "key and value rows, as Infisical copies them"],
                ["postgres://…", "a URL, alone or inside any of these"],
              ] as [string, ReactNode][]
            ).map(([k, d]) => (
              <div key={k}>
                <dt>
                  <code>{k}</code>
                </dt>
                <dd>{d}</dd>
              </div>
            ))}
          </dl>
        }
      />
      <footer className="imp-foot">
        <button type="button" className="btn btn--quiet imp-again" ref={againRef} onClick={readAgain}>
          <RefreshCw {...ico} />
          Read again
        </button>
        <span className="imp-gap" />
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
      </footer>
    </>
  );
}
