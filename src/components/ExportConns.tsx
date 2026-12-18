import "./ExportConns.css";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useStore } from "../store";
import type { Conn } from "../types";
import type { SecretFlags } from "../bindings/SecretFlags";
import { api, errText } from "../lib/api";
import { addrOf } from "../lib/connSpec";
import { OS, basename } from "../lib/platform";
import { Caps, Err, PassField } from "./AuthDialog";
import { Dialog } from "./Dialog";
import { EngineIcon } from "./EngineIcon";
import { ChevronRight, CircleAlert, CircleCheck, CircleSlash, Download, Folder, FolderMinus, Info, KeyRound, Lock, LockOpen, Network, ico, icoC } from "./Icon";

/** user@host:port/db, or the file for SQLite and DuckDB, or DynamoDB's endpoint or region */
export const whereOf = (c: Partial<Conn>) => {
  if (c.file) return c.file;
  if (c.engine && addrOf(c.engine) === "aws") return c.endpoint || c.region || c.awsProfile || "";
  const host = c.host || c.cloudId || "";
  return `${c.user ? `${c.user}@` : ""}${host}${c.port ? `:${c.port}` : ""}${c.database ? `/${c.database}` : ""}`;
};

/** "a", "a and b", "a, b and c" */
export const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** "6 passwords", "1 SSH key passphrase" */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** today, local: 2026-12-18 */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** the folder a file sits in, by name: Desktop */
const folderOf = (path: string) => {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return basename(cut > 0 ? path.slice(0, cut) : path) || path;
};

/** the toast's button: the file manager's own words */
const REVEAL = OS === "mac" ? "Show in Finder" : OS === "windows" ? "Show in Explorer" : "Open folder";

/**
 * Export connections (preview .hallmark/preview/export.html, x-*): every connection on Home by group, the ones in ids
 * ticked (all without). Export… asks where with the save panel, then writes the ticked ones' settings to a .ypacapy
 * file; with "Put passwords in the file" their keychain secrets go in too, locked with a passphrase typed twice.
 */
export function ExportConns({ ids, title, onClose }: { ids?: string[]; title?: string; onClose: () => void }) {
  const conns = useStore((s) => s.conns);
  const uid = useId();
  const titleId = `${uid}-t`;
  // groups as Home orders them: by name, Ungrouped last; in each, oldest first. A pinned one sits in its own group
  const groups = useMemo(() => {
    const sorted = [...conns].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    const m = new Map<string, Conn[]>();
    const none: Conn[] = [];
    for (const c of sorted) {
      if (c.group) m.set(c.group, [...(m.get(c.group) ?? []), c]);
      else none.push(c);
    }
    const out: [string, Conn[]][] = [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
    if (none.length) out.push(["", none]);
    return out;
  }, [conns]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(ids ?? conns.map((c) => c.id)));
  // which keychain items each one has: flags only, no secret. Until they come, no marks
  const [flags, setFlags] = useState<Map<string, SecretFlags> | null>(null);
  const [what, setWhat] = useState(false);
  const [withPass, setWithPass] = useState(false);
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [caps, setCaps] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const goRef = useRef<HTMLButtonElement>(null);
  const p1Ref = useRef<HTMLInputElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the dialog opens: the flags for what Home had then
  useEffect(() => {
    let gone = false;
    api.connectionSecrets(conns.map((c) => c.id)).then(
      (f) => !gone && setFlags(new Map(f.map((x) => [x.id, x]))),
      () => !gone && setFlags(new Map()),
    );
    goRef.current?.focus();
    return () => {
      gone = true;
    };
  }, []);

  const picked = groups.flatMap(([, list]) => list.filter((c) => ticked.has(c.id)));
  const n = picked.length;
  const ready = n > 0 && (!withPass || (!!p1 && p1 === p2));

  const setMany = (list: Conn[], on: boolean) =>
    setTicked((t) => {
      const next = new Set(t);
      for (const c of list) {
        if (on) next.add(c.id);
        else next.delete(c.id);
      }
      return next;
    });

  // what the switch locks in, for the ticked ones: passwords, SSH key passphrases and passwords, AWS session tokens
  const secretsLine = () => {
    if (!flags) return "The passwords from the keychain, locked with a passphrase you pick.";
    let pw = 0;
    let key = 0;
    let sshPw = 0;
    let token = 0;
    for (const c of picked) {
      const f = flags.get(c.id);
      if (!f) continue;
      if (f.password) pw++;
      if (f.ssh) {
        if (c.ssh?.auth === "password") sshPw++;
        else key++;
      }
      if (f.session) token++;
    }
    const parts = [
      pw ? count(pw, "password") : "",
      key ? count(key, "SSH key passphrase") : "",
      sshPw ? count(sshPw, "SSH password") : "",
      token ? count(token, "AWS session token") : "",
    ].filter(Boolean);
    return parts.length ? `${andList(parts)} from the keychain, locked with a passphrase you pick.` : "Nothing in the keychain for these, so only the settings go.";
  };

  const go = async () => {
    if (!ready || busy) return;
    setErr("");
    const path = await save({
      title: "Export connections",
      defaultPath: `connections-${today()}.ypacapy`,
      filters: [{ name: "ypacapy", extensions: ["ypacapy"] }],
    }).catch(() => null);
    // the save panel cancelled: the dialog stays as it was
    if (!path) return;
    setBusy(true);
    try {
      const done = await api.exportConnections(
        picked.map((c) => c.id),
        withPass ? p1 : null,
        path,
      );
      onClose();
      const st = useStore.getState();
      st.showToast(`Exported ${count(done.count, "connection")} to ${folderOf(path)}`, {
        label: REVEAL,
        run: () => void revealItemInDir(path).catch((e) => useStore.getState().showToast(errText(e))),
      });
    } catch (e) {
      setErr(errText(e));
      setBusy(false);
    }
  };

  return (
    <Dialog className="auth exc" titleId={titleId} badge={<Download {...ico} />} title={title ?? "Export connections"} sub="To a .ypacapy file that ypacapy on another Mac can import." onClose={onClose}>
      <ul className="exc-list" aria-labelledby={titleId}>
        {groups.map(([g, list]) => {
          const on = list.filter((c) => ticked.has(c.id)).length;
          const gid = `${uid}-g-${g || "none"}`;
          return (
            <li key={g || "\0none"} className="exc-group">
              <div className="exc-ghead">
                <input
                  type="checkbox"
                  className="imp-check exc-check"
                  id={gid}
                  checked={on === list.length}
                  ref={(el) => {
                    if (el) el.indeterminate = on > 0 && on < list.length;
                  }}
                  onChange={() => setMany(list, on < list.length)}
                />
                <label htmlFor={gid}>
                  {g ? <Folder {...ico} /> : <FolderMinus {...ico} />}
                  {g || "Ungrouped"}
                </label>
                <span className="exc-gn">
                  {on} of {list.length}
                </span>
              </div>
              <ul className="exc-rows">
                {list.map((c) => {
                  const id = `${uid}-${c.id}`;
                  const f = flags?.get(c.id);
                  const tunnel = c.ssh?.enabled ? c.ssh.host : "";
                  return (
                    <li key={c.id} className="exc-row">
                      <input type="checkbox" className="imp-check exc-check" id={id} checked={ticked.has(c.id)} onChange={(e) => setMany([c], e.target.checked)} />
                      <span className="proj-tile exc-tile" style={{ "--fg": `var(--proj-${c.color}-fg)`, "--bg": `var(--proj-${c.color}-bg)` } as CSSProperties}>
                        <EngineIcon engine={c.engine} size={14} />
                      </span>
                      <label className="exc-name" htmlFor={id}>
                        {c.name}
                      </label>
                      <code className="exc-where">{whereOf(c)}</code>
                      <span className="exc-marks">
                        {flags && tunnel && (
                          <span title={`SSH tunnel through ${tunnel}`}>
                            <Network {...ico} />
                            <span className="sr-only">SSH tunnel</span>
                          </span>
                        )}
                        {(f?.password || f?.session) && (
                          <span title="Password in the keychain">
                            <KeyRound {...ico} />
                            <span className="sr-only">Password saved</span>
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
      <button type="button" className="imp-raw-btn exc-what-btn" aria-expanded={what} aria-controls={`${uid}-what`} onClick={() => setWhat((o) => !o)}>
        <ChevronRight {...icoC("imp-caret")} />
        What goes in the file
      </button>
      <div className="exc-fold" id={`${uid}-what`} data-open={what || undefined}>
        <div className="exc-fold-in">
          <div className="exc-what">
            <div>
              <p className="exc-what-h">
                <CircleCheck {...ico} />
                In it
              </p>
              <p>Each connection's settings as Edit connection shows them: host, port, user, database or file path, group, colour, security level, Options, SSL and TLS, SSH tunnel settings.</p>
            </div>
            <div>
              <p className="exc-what-h exc-what-h--out">
                <CircleSlash {...ico} />
                Not in it
              </p>
              <p>Query history, saved queries, open tabs, diagram layouts, the app passphrase, SSH host keys. Files a path points at stay where they are: only the path goes.</p>
            </div>
          </div>
        </div>
      </div>
      <div className="exc-secret">
        <label className="exc-sw" htmlFor={`${uid}-sw`}>
          <span className="exc-sw-text">
            <strong>Put passwords in the file</strong>
            <span className="exc-sw-desc">{withPass ? secretsLine() : "Off: only the settings go. Whoever imports types each password at its first connect."}</span>
          </span>
          <input
            id={`${uid}-sw`}
            className="switch"
            type="checkbox"
            role="switch"
            checked={withPass}
            aria-checked={withPass}
            disabled={!n}
            onChange={(e) => {
              const on = e.target.checked;
              setWithPass(on);
              setErr("");
              // switched on: the first passphrase field, once its fold is open
              if (on) requestAnimationFrame(() => p1Ref.current?.focus());
            }}
          />
        </label>
        <div className="exc-fold" data-open={withPass || undefined}>
          <div className="exc-fold-in">
            <div className="exc-pass">
              <PassField
                id={`${uid}-p1`}
                label="Passphrase for this file"
                value={p1}
                onChange={(v) => {
                  setP1(v);
                  setErr("");
                }}
                autoComplete="new-password"
                placeholder=" "
                onCaps={setCaps}
                inputRef={p1Ref}
              />
              <PassField
                id={`${uid}-p2`}
                label="Type it again"
                value={p2}
                onChange={(v) => {
                  setP2(v);
                  setErr("");
                }}
                autoComplete="new-password"
                placeholder=" "
                invalid={!!p2 && p1 !== p2}
                onCaps={setCaps}
              />
              {p2 && (
                <p className={`auth-match ${p1 === p2 ? "auth-match--ok" : "auth-match--bad"}`}>
                  {p1 === p2 ? <CircleCheck {...ico} /> : <CircleAlert {...ico} />}
                  {p1 === p2 ? "They match" : "They don't match"}
                </p>
              )}
              {caps && (
                <div className="exc-span">
                  <Caps on={caps} />
                </div>
              )}
              <p className="exc-warn">
                <Info {...ico} />
                <span>Not your ypacapy passphrase. ypacapy keeps no copy of this one: lose it and the passwords in the file can't be opened. The settings still import.</span>
              </p>
            </div>
          </div>
        </div>
      </div>
      {err && (
        <div className="exc-err">
          <Err text={err} />
        </div>
      )}
      <footer className="imp-foot">
        <p className="exc-foot-note">
          {withPass ? <Lock {...ico} /> : <LockOpen {...ico} />}
          {withPass ? "Passwords locked with AES-256" : "No password leaves the keychain"}
        </p>
        <span className="imp-gap" />
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn--primary" ref={goRef} disabled={!ready || busy} aria-busy={busy || undefined} onClick={() => void go()}>
          <Download {...ico} />
          {n ? `Export ${count(n, "connection")}…` : "Export…"}
        </button>
      </footer>
    </Dialog>
  );
}
