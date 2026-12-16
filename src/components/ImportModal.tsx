import "./ImportModal.css";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useStore } from "../store";
import type { Conn } from "../types";
import { dupeOf, type ImportResult, type ReviewKept } from "../lib/connImport";
import { CONN_COLOR_COUNT } from "../lib/connColors";
import { ENGINE_FULL_NAME } from "../lib/caps";
import { COPY } from "../lib/platform";
import { EmptyState } from "./EmptyState";
import { EngineIcon } from "./EngineIcon";
import { Dialog } from "./Dialog";
import { ChevronRight, CircleAlert, ClipboardPaste, ClipboardX, Copy, Database, Eye, EyeOff, KeyRound, Pencil, Plus, RefreshCw, ico, icoC } from "./Icon";

const DOTS = "••••••••";
const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/** "Two connections in the clipboard": two to nine in words, digits above */
const countTitle = (n: number) => `${n < WORDS.length ? WORDS[n] : n} connection${n === 1 ? "" : "s"} in the clipboard`;

/** "a Laravel .env", "key and value rows", "JSON": the label as it reads after "From" */
const fromLabel = (label: string) => (label === "key and value rows" || label === "JSON" ? label : `a ${label}`);

/** user@host:port/db, or the file for SQLite and DuckDB: from the clipboard's fields, or what Review kept */
const whereOf = (k: Partial<Conn>) => {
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

/** the clipboard's lines that went into a connection, and its lines with anything on them */
const lineCounts = (r: ImportResult) => [r.lines.filter((t, i) => r.lineTo[i] >= 0 && t.trim()).length, r.lines.filter((t) => t.trim()).length];

/**
 * Import from clipboard (preview .hallmark/preview/import.html): what one read of the clipboard held. Two or more
 * connections list here to tick and save; none says what ypacapy picks up. Secrets show as dots until an eye is
 * pressed. Read again reads the clipboard once more and replaces this with what it finds.
 */
export function ImportModal({ result, onClose }: { result: ImportResult; onClose: () => void }) {
  const titleId = useId();
  const n = result.candidates.length;
  const [used, total] = lineCounts(result);
  // each read of the clipboard opens anew (Modals keys it), so Read again starts the list over: ticks, eyes, the text folded
  return (
    <Dialog
      className="imp"
      headClass="imp-head"
      titleId={titleId}
      badge={<ClipboardPaste {...ico} />}
      title={n ? countTitle(n) : "Import from the clipboard"}
      sub={n ? `From ${fromLabel(result.label)}, ${used} of ${total} lines used. Tick the ones to save.` : "Read just now. ypacapy doesn't keep the text."}
      onClose={onClose}
    >
      {n ? <ImportList result={result} titleId={titleId} onClose={onClose} /> : <ImportNothing onClose={onClose} />}
    </Dialog>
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
  // what each row's Review kept, by row: unsaved until the list's Save. The ref is what leave reads, so a Review
  // opened from the one before it ("Review redis next") starts on what was kept, not on an old render's copy
  const [kept, setKept] = useState<(ReviewKept | undefined)[]>([]);
  const keptRef = useRef(kept);
  const saveRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    (saveRef.current && !saveRef.current.disabled ? saveRef.current : cancelRef.current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [used, total] = lineCounts(result);
  const n = ticked.size;

  const flip = (set: Set<number>, i: number) => {
    const next = new Set(set);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    return next;
  };

  /** the row's name as the list shows it: renamed in Review, or the clipboard's */
  const nameOf = (i: number, from = kept) => from[i]?.draft.name || cands[i].name;

  const keep = (i: number, k: ReviewKept | undefined) => {
    const next = [...keptRef.current];
    next[i] = k;
    keptRef.current = next;
    setKept(next);
    // an engine picked in Review makes an unknown row saveable, so it's ticked; back to unknown, it can't be
    if (!cands[i].engine) setTicked((t) => (!!k !== t.has(i) ? flip(t, i) : t));
  };

  // Review saves nothing: the form opens over the list, and Back to the list, Escape or "Review <next> next" brings
  // what changed back to the row, for the list's Save to store with the rest
  const review = (i: number) => {
    const from = keptRef.current;
    useStore.getState().pushModal({
      kind: "connect",
      imported: {
        cand: cands[i],
        label: result.label,
        unused: result.unused,
        review: {
          n: i + 1,
          of: cands.length,
          color: ((useStore.getState().conns.length + i) % CONN_COLOR_COUNT) + 1,
          kept: from[i],
          nextName: cands[i + 1] ? nameOf(i + 1, from) : undefined,
          leave: (k, next) => {
            keep(i, k ?? undefined);
            if (next && cands[i + 1]) review(i + 1);
          },
        },
      },
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const picked = cands.flatMap((c, i) => (ticked.has(i) ? [{ c, color: ((conns.length + i) % CONN_COLOR_COUNT) + 1, k: kept[i] }] : []));
      await useStore.getState().saveImported(picked.map((p) => p.c), picked.map((p) => p.color), picked.map((p) => p.k));
    } finally {
      setSaving(false);
    }
    onClose();
  };

  return (
    <>
      <ul className="imp-list" aria-labelledby={titleId}>
        {cands.map((c, i) => {
          const dupe = dupes[i];
          // back from Review: the row shows what the form kept, not the clipboard's values
          const k = kept[i];
          const name = nameOf(i);
          const engine = k?.conn.engine ?? c.engine;
          const password = k ? k.password : c.password;
          const noeng = !engine;
          const id = `${uid}-${i}`;
          const where = whereOf(k?.conn ?? c.conn);
          // a colour picked in Review is the one Save stores
          const color = k?.conn.color ?? ((conns.length + i) % CONN_COLOR_COUNT) + 1;
          const keys = c.keys.length;
          const shown = shownPass.has(i);
          return (
            <li key={i} className="imp-row" data-flag={k ? "edit" : noeng ? "noeng" : dupe ? "dupe" : undefined}>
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
                {engine ? <EngineIcon engine={engine} size={18} /> : <Database {...ico} />}
              </span>
              <div className="imp-main">
                <label className="imp-name" htmlFor={id}>
                  {name}
                  <span className="imp-eng">{engine ? ENGINE_FULL_NAME[engine] : "Engine unknown"}</span>
                </label>
                {where && (
                  <code className="imp-where" id={`${id}-w`}>
                    {where}
                  </code>
                )}
                <p className="imp-meta">
                  {password ? (
                    <span className="imp-pass">
                      Password <span className={`imp-sec${shown ? " shown" : ""}`}>{shown ? password : DOTS}</span>
                      <EyeBtn on={shown} label={`the password for ${name}`} onToggle={() => setShownPass((s) => flip(s, i))} />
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
                {k ? (
                  <span className="imp-flag imp-flag--edit">
                    <Pencil {...ico} />
                    Changed in Review: {k.changed.map((l) => (l === "Name" ? `Name, was ${c.name}` : l)).join("; ")}. Not saved yet.
                  </span>
                ) : (
                  noeng && (
                    <span className="imp-flag imp-flag--warn">
                      <CircleAlert {...ico} />
                      Couldn't tell the engine. Review it to pick one.
                    </span>
                  )
                )}
                {dupe && (
                  <span className="imp-flag">
                    <Copy {...ico} />
                    Already on Home as {dupe.name}
                  </span>
                )}
              </div>
              <button type="button" className="icon-btn imp-review" aria-label={`Review and edit ${name}`} title="Review and edit" onClick={() => review(i)}>
                <Pencil {...ico} />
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
        {/* biome-ignore lint/a11y/useSemanticElements: it must stay a <pre> for its whitespace and line spans; a <section> can't replace it */}
        <pre className="imp-pre" role="region" aria-label="The clipboard text">
          {result.lines.map((t, i) => {
            const to = result.lineTo[i] ?? -1;
            return (
              <span key={i} className="imp-l" data-unused={to < 0 ? "" : undefined}>
                <span className="imp-t">{lineText(t, result.lineSecret[i] ?? "", rawShown)}</span>
                {to >= 0 && t.trim() && cands[to] && <span className="imp-to">{nameOf(to)}</span>}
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
          {n ? `Save ${n} connection${n === 1 ? "" : "s"}` : "Save"}
        </button>
      </footer>
    </>
  );
}

function ImportNothing({ onClose }: { onClose: () => void }) {
  const againRef = useRef<HTMLButtonElement>(null);
  useEffect(() => againRef.current?.focus(), []);
  return (
    <>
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
