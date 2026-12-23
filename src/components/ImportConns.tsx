import "./ImportConns.css";
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useStore } from "../store";
import type { Conn } from "../types";
import type { FileRead } from "../bindings/FileRead";
import type { ImportPick } from "../bindings/ImportPick";
import type { ImportRow } from "../bindings/ImportRow";
import type { UnlockedSecret } from "../bindings/UnlockedSecret";
import { api, errText } from "../lib/api";
import { addrOf } from "../lib/connSpec";
import { ENGINE_FULL_NAME } from "../lib/caps";
import type { ImportCandidate, ImportSeed, ReviewKept } from "../lib/connImport";
import { basename } from "../lib/platform";
import { useUpdates } from "../updates";
import { Err } from "./AuthDialog";
import { Dialog } from "./Dialog";
import { EmptyState } from "./EmptyState";
import { EngineIcon } from "./EngineIcon";
import { andList, whereOf } from "./ExportConns";
import {
  CircleAlert,
  CircleArrowDown,
  CircleX,
  Copy,
  Eye,
  EyeOff,
  FileDown,
  FolderInput,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Shield,
  ico,
} from "./Icon";

const DOTS = "••••••••";

/** "6 passwords", "1 SSH key passphrase" */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** 18 Dec 2026, from ms (or s) since the epoch */
const dateOf = (t: number) => new Date(t < 1e12 ? t * 1000 : t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Pick another file…: this one closes, the file picker opens, and what's picked opens here anew */
const pickAnother = (onClose: () => void) => {
  onClose();
  void useStore.getState().importConnsFile();
};

/** the paths a connection points at on this Mac: its file, CA, client certificate and key, SSH key file */
const pathsOf = (c: Partial<Conn>) => [c.file, c.sslCa, c.tlsCert, c.tlsKey, c.ssh?.keyFile].filter((p): p is string => !!p);

/** A Review from a .ypacapy file: the form says the file's name where a clipboard Review says "the clipboard" */

/**
 * Import connections from a .ypacapy file (preview .hallmark/preview/export.html, i-*): what read_connections_file
 * found. One ypacapy can't read, or from a newer ypacapy, says so. Otherwise its connections list to tick (those already
 * on Home unticked), with the file's lock above them when its passwords are in it: the passphrase opens them, or the
 * settings come in without them. Each row's pencil reviews it in the connection form, as the clipboard's list does.
 */
export function ImportConns({ path, read, onClose }: { path: string; read: FileRead; onClose: () => void }) {
  const titleId = useId();
  const file = basename(path);
  if (read.kind !== "ok") return <ImportUnread file={file} read={read} titleId={titleId} onClose={onClose} />;
  return <ImportList path={path} file={file} read={read} titleId={titleId} onClose={onClose} />;
}

function ImportUnread({ file, read, titleId, onClose }: { file: string; read: Exclude<FileRead, { kind: "ok" }>; titleId: string; onClose: () => void }) {
  const version = useUpdates((s) => s.version);
  const goRef = useRef<HTMLButtonElement>(null);
  useEffect(() => goRef.current?.focus(), []);
  return (
    <Dialog
      className="auth imp imc"
      headClass="imc-head"
      titleId={titleId}
      badge={<FolderInput {...ico} />}
      title="Import connections"
      sub={
        <>
          <FileDown {...ico} />
          {file}
        </>
      }
      onClose={onClose}
    >
      {read.kind === "newer" ? (
        <EmptyState
          size="sm"
          tone="match"
          icon={CircleArrowDown}
          title="This file is from a newer ypacapy"
          line={`It was exported by ypacapy ${read.app}, and this is ${version || "an older one"}. Update ypacapy, then import it again.`}
        />
      ) : (
        <EmptyState size="sm" tone="error" icon={CircleX} title="ypacapy can't read this file" line="It imports .ypacapy files that ypacapy exported. Files from other apps have their own formats." />
      )}
      <footer className="imp-foot">
        <span className="imp-gap" />
        <button type="button" className="btn" ref={read.kind === "newer" ? goRef : undefined} onClick={onClose}>
          Close
        </button>
        {read.kind === "bad" && (
          <button type="button" className="btn btn--primary" ref={goRef} onClick={() => pickAnother(onClose)}>
            <FileDown {...ico} />
            Pick another file…
          </button>
        )}
      </footer>
    </Dialog>
  );
}

function EyeBtn({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" className="imp-eye" aria-label={`${on ? "Hide" : "Show"} ${label}`} aria-pressed={on} onClick={onToggle}>
      {on ? <EyeOff {...ico} /> : <Eye {...ico} />}
    </button>
  );
}

/** the file's lock: asks (locked), opened (open), passed over (skip), or a file without passwords (plain) */
type LockState = "locked" | "open" | "skip" | "plain";

function ImportList({ path, file, read, titleId, onClose }: { path: string; file: string; read: Extract<FileRead, { kind: "ok" }>; titleId: string; onClose: () => void }) {
  const uid = useId();
  const rows = read.rows;
  const [lock, setLock] = useState<LockState>(read.locked ? "locked" : "plain");
  const [pass, setPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [lockErr, setLockErr] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  // what the passphrase opened, by the file's id
  const [secrets, setSecrets] = useState<Map<string, UnlockedSecret>>(() => new Map());
  // ticked to start: every one that isn't on Home already
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(rows.flatMap((r, i) => (r.dupeOf ? [] : [i]))));
  const [shown, setShown] = useState<Set<number>>(() => new Set());
  // what each row's Review kept, by row: not saved until Import. The ref is what a Review's leave reads, so "Review
  // <next> next" starts on what was kept
  const [kept, setKept] = useState<(ReviewKept | undefined)[]>([]);
  const keptRef = useRef(kept);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const passRef = useRef<HTMLInputElement>(null);
  const goRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // as it opens, a locked file's passphrase first; otherwise Import
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the dialog opens
  useEffect(() => {
    (read.locked ? passRef.current : goRef.current && !goRef.current.disabled ? goRef.current : cancelRef.current)?.focus();
  }, []);

  const flip = (set: Set<number>, i: number) => {
    const next = new Set(set);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    return next;
  };

  // dupeOf is the name of the one on Home
  const homeName = (r: ImportRow) => r.dupeOf ?? "";
  /** the row's name as the list shows it: renamed in Review, or the file's */
  const nameOf = (i: number, from = kept) => from[i]?.conn.name || rows[i].conn.name;

  const unlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!pass || unlocking) return;
    setUnlocking(true);
    setLockErr("");
    try {
      const got = await api.unlockConnectionsFile(path, pass);
      setSecrets(new Map(got.map((s) => [s.id, s])));
      setLock("open");
      requestAnimationFrame(() => goRef.current?.focus());
    } catch (x) {
      setLockErr(errText(x));
      passRef.current?.select();
    } finally {
      setUnlocking(false);
    }
  };

  const keep = (i: number, k: ReviewKept | undefined) => {
    const next = [...keptRef.current];
    next[i] = k;
    keptRef.current = next;
    setKept(next);
  };

  // Review saves nothing: the form opens over the list on the row's connection (and its password, when the file's
  // lock is open), and Back to the list, Escape or "Review <next> next" brings what changed back to the row
  const review = (i: number) => {
    const from = keptRef.current;
    const r = rows[i];
    const password = secrets.get(r.conn.id)?.password ?? undefined;
    // reviewed before the file was unlocked: a password it didn't change is the file's, now that it's known
    const k = from[i];
    const kept = k && !k.changed.includes("Password") ? { ...k, password: password ?? "" } : k;
    const { id: _id, ...rest } = r.conn;
    const cand: ImportCandidate = {
      name: r.conn.name,
      engine: r.conn.engine,
      why: "",
      conn: rest,
      password,
      prefix: "",
      keys: [],
      missing: [],
      lines: [],
    };
    const seed: ImportSeed = {
      cand,
      label: file,
      unused: [],
      file,
      review: {
        n: i + 1,
        of: rows.length,
        color: r.conn.color,
        kept,
        nextName: rows[i + 1] ? nameOf(i + 1, from) : undefined,
        leave: (k, next) => {
          keep(i, k ?? undefined);
          if (next && rows[i + 1]) review(i + 1);
        },
      },
    };
    useStore.getState().pushModal({ kind: "connect", group: r.conn.group, imported: seed });
  };

  const locked = lock === "locked";
  const n = ticked.size;

  const go = async () => {
    if (!n || locked || busy) return;
    setBusy(true);
    setErr("");
    const picks: ImportPick[] = rows.flatMap((r, i) => {
      if (!ticked.has(i)) return [];
      const k = kept[i];
      if (!k) return [{ id: r.conn.id }];
      return [
        {
          id: r.conn.id,
          // the form builds a new connection: pinned isn't one of its fields, so the file's stays
          conn: { ...k.conn, pinned: r.conn.pinned },
          // only what Review changed: an untouched password comes from the file
          password: k.changed.includes("Password") ? (k.secret ?? "") : undefined,
          sshSecret: k.sshSecret || undefined,
          sessionToken: k.sessionToken || undefined,
        },
      ];
    });
    try {
      const done = await api.importConnections(path, picks, lock === "open" ? pass : null);
      onClose();
      const st = useStore.getState();
      await st.refreshConns();
      // the ones already on Home that stayed unticked
      const left = rows.flatMap((r, i) => (r.dupeOf && !ticked.has(i) ? [homeName(r)] : []));
      const also = left.length === 1 ? ` ${left[0]} was already on Home.` : left.length > 1 ? ` ${left.length} were already on Home.` : "";
      st.showToast(`Imported ${count(done.imported, "connection")}.${also}`);
    } catch (x) {
      setErr(errText(x));
      setBusy(false);
    }
  };

  // what the passphrase opened, counted
  const opened = () => {
    let pw = 0;
    let key = 0;
    let sshPw = 0;
    let token = 0;
    for (const r of rows) {
      const s = secrets.get(r.conn.id);
      if (!s) continue;
      if (s.password) pw++;
      if (s.ssh) {
        if (r.conn.ssh?.auth === "password") sshPw++;
        else key++;
      }
      if (s.session) token++;
    }
    const parts = [
      pw ? count(pw, "password") : "",
      key ? count(key, "SSH key passphrase") : "",
      sshPw ? count(sshPw, "SSH password") : "",
      token ? count(token, "AWS session token") : "",
    ].filter(Boolean);
    return parts.length ? `Unlocked: ${andList(parts)}. They go to this Mac's keychain when you import.` : "Unlocked. There were no passwords in it after all.";
  };

  return (
    <Dialog
      className="auth imp imc"
      headClass="imc-head"
      titleId={titleId}
      badge={<FolderInput {...ico} />}
      title={`${count(rows.length, "connection")} in the file`}
      sub={
        <>
          <FileDown {...ico} />
          {file}
          <span className="imc-file-meta">
            exported {dateOf(read.exported)}, ypacapy {read.app}
          </span>
          <button type="button" className="link" onClick={() => pickAnother(onClose)}>
            Pick another file…
          </button>
        </>
      }
      onClose={onClose}
    >
      {locked ? (
        <form className="imc-unlock" noValidate onSubmit={(e) => void unlock(e)}>
          <p className="imc-unlock-h">
            <Lock {...ico} />
            <span>
              <strong>The passwords in this file are locked.</strong> Type the passphrase it was exported with.
            </span>
          </p>
          <div className="imc-unlock-row">
            <label className="auth-field" htmlFor={`${uid}-pass`}>
              <span className="sr-only">Passphrase for this file</span>
              <span className="auth-input">
                <KeyRound {...ico} />
                <input
                  ref={passRef}
                  className="field"
                  id={`${uid}-pass`}
                  type={showPass ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Passphrase for this file"
                  aria-invalid={!!lockErr || undefined}
                  value={pass}
                  onChange={(e) => {
                    setPass(e.target.value);
                    setLockErr("");
                  }}
                />
                <button
                  type="button"
                  className="auth-eye"
                  aria-label={showPass ? "Hide passphrase" : "Show passphrase"}
                  aria-pressed={showPass}
                  onClick={() => {
                    setShowPass(!showPass);
                    passRef.current?.focus();
                  }}
                >
                  {showPass ? <EyeOff {...ico} /> : <Eye {...ico} />}
                </button>
              </span>
            </label>
            <button type="submit" className="btn imc-unlock-btn" disabled={!pass || unlocking} aria-busy={unlocking || undefined}>
              <LockOpen {...ico} />
              Unlock
            </button>
          </div>
          <Err text={lockErr} />
          <button type="button" className="link imc-skip" onClick={() => setLock("skip")}>
            Import without the passwords
          </button>
        </form>
      ) : lock === "open" ? (
        <p className="imc-unlocked">
          <LockOpen {...ico} />
          {opened()}
        </p>
      ) : lock === "skip" ? (
        <p className="imc-unlocked imc-unlocked--skip">
          <Lock {...ico} />
          Passwords left locked in the file. Each one's asked for at its first connect.
          <button
            type="button"
            className="link"
            onClick={() => {
              setLock("locked");
              requestAnimationFrame(() => passRef.current?.focus());
            }}
          >
            Unlock instead
          </button>
        </p>
      ) : null}
      <ul className="imp-list" aria-labelledby={titleId}>
        {rows.map((r, i) => {
          const k = kept[i];
          // back from Review: the row shows what the form kept, not the file's values
          const c: Conn = k ? { ...k.conn, pinned: r.conn.pinned } : r.conn;
          const name = nameOf(i);
          const id = `${uid}-${i}`;
          const where = whereOf(c);
          const fileEngine = addrOf(c.engine) === "file";
          const secret = secrets.get(r.conn.id);
          const password = k?.changed.includes("Password") ? k.password : secret?.password;
          const isShown = shown.has(i);
          const tunnel = c.ssh?.enabled ? c.ssh.host : "";
          // a path Review pointed elsewhere isn't missing any more
          const now = new Set(pathsOf(c));
          const missing = r.missing.filter((p) => now.has(p));
          const dupe = homeName(r);
          return (
            <li key={r.conn.id || i} className="imp-row" data-flag={k ? "edit" : dupe ? "dupe" : undefined}>
              <input type="checkbox" className="imp-check" id={id} checked={ticked.has(i)} aria-describedby={where ? `${id}-w` : undefined} onChange={() => setTicked((t) => flip(t, i))} />
              <span className="proj-tile imp-tile" style={{ "--fg": `var(--proj-${c.color}-fg)`, "--bg": `var(--proj-${c.color}-bg)` } as CSSProperties}>
                <EngineIcon engine={c.engine} size={18} />
              </span>
              <div className="imp-main">
                <label className="imp-name" htmlFor={id}>
                  {name}
                  <span className="imp-eng">{ENGINE_FULL_NAME[c.engine]}</span>
                </label>
                {where && (
                  <code className="imp-where" id={`${id}-w`}>
                    {where}
                  </code>
                )}
                <p className="imp-meta">
                  {password ? (
                    <span className="imp-pass">
                      Password <span className={`imp-sec${isShown ? " shown" : ""}`}>{isShown ? password : DOTS}</span>
                      <EyeBtn on={isShown} label={`the password for ${name}`} onToggle={() => setShown((s) => flip(s, i))} />
                    </span>
                  ) : fileEngine || lock === "open" ? (
                    <span className="imp-pass imp-pass--none">No password</span>
                  ) : locked ? (
                    <span className="imp-pass imc-locked">
                      <Lock {...ico} />
                      Password, locked
                    </span>
                  ) : (
                    <span className="imp-pass imp-pass--none">Password not in the file: asked at the first connect</span>
                  )}
                  <span className="imp-why">
                    {c.group ? `Into ${c.group}${r.newGroup && c.group === r.conn.group ? ", a new group" : ""}` : "Ungrouped"}
                    {tunnel ? `, SSH through ${tunnel}` : ""}
                  </span>
                </p>
                {k && (
                  <span className="imp-flag imp-flag--edit">
                    <Pencil {...ico} />
                    Changed in Review: {k.changed.map((l) => (l === "Name" ? `Name, was ${r.conn.name}` : l)).join("; ")}. Not saved yet.
                  </span>
                )}
                {dupe && (
                  <span className="imp-flag">
                    <Copy {...ico} />
                    Already on Home as {dupe}: {fileEngine ? "the same file" : "same host, port, database and user"}. Tick it to add {dupe} copy.
                  </span>
                )}
                {missing.map((p) => (
                  <span key={p} className="imp-flag imp-flag--warn">
                    <CircleAlert {...ico} />
                    {p === c.ssh?.keyFile ? `SSH key file ${p} isn't on this Mac.` : `${p} isn't on this Mac. The pencil points it elsewhere.`}
                  </span>
                ))}
                {c.level === "strict" && !read.hasPassphrase && (
                  <span className="imp-flag">
                    <Shield {...ico} />
                    Strict. This Mac has no app passphrase yet, so it asks as Low does until you set one in Settings › Security.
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
      {err && (
        <div className="imc-err">
          <Err text={err} />
        </div>
      )}
      <footer className="imp-foot">
        <p className="imc-foot-note">
          <KeyRound {...ico} />
          Passwords go to this Mac's keychain
        </p>
        <span className="imp-gap" />
        <button type="button" className="btn" ref={cancelRef} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn--primary imp-save" ref={goRef} disabled={!n || locked || busy} aria-busy={busy || undefined} onClick={() => void go()}>
          <FolderInput {...ico} />
          {n ? `Import ${count(n, "connection")}${lock === "skip" ? " without passwords" : ""}` : "Import"}
        </button>
      </footer>
    </Dialog>
  );
}
