import "./ConnHostKey.css";
import { useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { sshLabel } from "../lib/sshTunnel";
import type { HostKeyCheck, HostKeyStatus } from "../types";
import { Actions, Shell } from "./Ask";
import type { Gate } from "./ConnTest";
import { CircleAlert, Fingerprint, Info, Server, ShieldCheck, ShieldOff, Shredder, ico } from "./Icon";

/**
 * The SSH server's host key (T29), checked against ~/.ssh/known_hosts before Test or Save & Connect goes through a
 * tunnel. Known: on it goes. New: an ask with its fingerprint, and Trust adds it to the file. Changed: an ask that
 * stops, or removes the old key (known_hosts.old keeps the file as it was), after which the new key asks like a new
 * one. Nothing is sent to the server until its key is trusted. The asks are the passphrase asks' shape (Ask.tsx).
 */

/** The SSH server as the SSH tab has it */
export type SshServer = { host: string; port?: number; user: string };

/** What this dialog last saw of a server's key: the SSH tab's Host key line */
export type HostKeySeen = { status: HostKeyStatus; keyType: string; fingerprint: string };

type Asking = { kind: "new" | "changed"; chk: HostKeyCheck; user: string; answer: (go: boolean) => void };

const at = (s: { host: string; port?: number }) => `${s.host}:${s.port ?? 22}`;

export function useHostKey() {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [seen, setSeen] = useState<Record<string, HostKeySeen>>({});
  const remember = (s: SshServer, c: HostKeySeen) => setSeen((m) => ({ ...m, [at(s)]: { status: c.status, keyType: c.keyType, fingerprint: c.fingerprint } }));
  // an ask answers once: Trust (or Remove the old key) true, Cancel, Close, Escape false
  const ask = (kind: Asking["kind"], chk: HostKeyCheck, user: string) =>
    new Promise<boolean>((resolve) =>
      setAsking({
        kind,
        chk,
        user,
        answer: (go) => {
          setAsking(null);
          resolve(go);
        },
      }),
    );

  /** The host-key step before s is used: a network error throws (the test line shows it) */
  const gate =
    (s: SshServer): Gate =>
    async ({ say, alive }) => {
      const { host, port, user } = s;
      if (!host) {
        say({ kind: "fail", text: "Give the SSH host on the SSH tab, or turn the tunnel off." });
        return false;
      }
      say({ kind: "testing", text: `Opening the tunnel to ${sshLabel(s)}` });
      let chk = await api.sshHostKey(host, port);
      let removed = false;
      // the fingerprint Trust was pressed for: when Rust lost its pending key, it's checked again and trusted without
      // asking twice for the same key
      let trusted: string | null = null;
      let retried = false;
      for (;;) {
        if (!alive()) return false;
        remember(s, chk);
        if (chk.status === "known") return true;
        if (chk.status === "changed") {
          say({ kind: "testing", text: `Waiting on ${host}'s host key` });
          // a key still changed after the old one was removed stops too
          if (removed || !(await ask("changed", chk, user))) {
            say({ kind: "fail", text: `${host}'s host key changed, so ypacapy stopped. Nothing was sent.` });
            return false;
          }
          if (!alive()) return false;
          await api.sshRemoveHostKey(host, port);
          removed = true;
          chk = await api.sshHostKey(host, port);
          continue;
        }
        if (chk.fingerprint !== trusted) {
          say({ kind: "testing", text: removed ? `Removed ${host}'s old key. Waiting for you to check the new fingerprint` : `Waiting for you to check ${host}'s fingerprint` });
          if (!(await ask("new", chk, user))) {
            say({ kind: "stopped", text: `Didn't connect: ${host}'s key wasn't trusted. Nothing was sent.` });
            return false;
          }
          if (!alive()) return false;
          trusted = chk.fingerprint;
        }
        try {
          await api.sshTrustHostKey(host, port, chk.fingerprint);
        } catch (e) {
          // a second failure is said as it is
          if (retried) throw e;
          retried = true;
          chk = await api.sshHostKey(host, port);
          continue;
        }
        remember(s, { ...chk, status: "known" });
        return true;
      }
    };

  return {
    gate,
    /** what this dialog saw of s's key, if anything */
    seen: (s: { host: string; port?: number }): HostKeySeen | null => seen[at(s)] ?? null,
    /** the ask, over everything; render it outside the connection form, so its submit stays its own */
    node: asking && createPortal(<HostKeyAsk a={asking} />, document.body),
  };
}

/** the server, and its fingerprints in a card */
function Subject({ a, rows }: { a: Asking; rows: [string, string][] }) {
  return (
    <>
      <div className="ask-subject">
        <span className="ask-subject-ico">
          <Server {...ico} />
        </span>
        <span className="ask-subject-text">
          <strong>{a.chk.host}</strong>
          <small className="mono">{`port ${a.chk.port}${a.user ? `, user ${a.user}` : ""}`}</small>
        </span>
      </div>
      <div className="ask-what ssh-fp">
        {rows.map(([k, v]) => (
          <div key={k} className="ssh-fp-row">
            <span className="ssh-fp-k">{k}</span>
            <code>{v}</code>
          </div>
        ))}
      </div>
    </>
  );
}

function HostKeyAsk({ a }: { a: Asking }) {
  const { chk } = a;
  const stay = () => a.answer(false);
  // a new key: blue, nothing is lost, Trust and connect
  if (a.kind === "new")
    return (
      <Shell title={`Trust ${chk.host}?`} sub="ypacapy hasn't reached this SSH server before. Check the fingerprint with whoever runs it." badge={<Fingerprint {...ico} />} onClose={stay}>
        <Subject a={a} rows={[[chk.keyType, chk.fingerprint]]} />
        <p className="auth-note">
          <Info {...ico} />
          <span>Trust adds it to ~/.ssh/known_hosts, so your other connections and ssh in a terminal know it too.</span>
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            a.answer(true);
          }}
        >
          <Actions onClose={stay} icon={<ShieldCheck {...ico} />} label="Trust and connect" autoFocus />
        </form>
      </Shell>
    );
  // a changed key: red, and no way to connect from here. Close, or Remove the old key
  const old = `In ~/.ssh/known_hosts${chk.line ? `, line ${chk.line}` : ""}${chk.oldKeyType ? `, ${chk.oldKeyType}` : ""}`;
  return (
    <Shell
      title={`${chk.host}'s host key changed`}
      sub="It isn't the key in ~/.ssh/known_hosts. Someone may be sitting between you and the server, or the server was rebuilt."
      tone="danger"
      badge={<ShieldOff {...ico} />}
      onClose={stay}
    >
      <Subject a={a} rows={[...(chk.oldFingerprint ? [[old, chk.oldFingerprint] as [string, string]] : []), [`The server sends now, ${chk.keyType}`, chk.fingerprint]]} />
      <p className="auth-note">
        <CircleAlert {...ico} />
        <span>
          Nothing was sent: not the database password, not the key. Ask whoever runs the server if they changed it before you remove the old one. Removing it changes known_hosts for ssh in a terminal too; the file as it was stays in known_hosts.old.
        </span>
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          stay();
        }}
      >
        <footer className="auth-actions">
          <button type="button" className="btn auth-btn" onClick={() => a.answer(true)}>
            <Shredder {...ico} />
            Remove the old key
          </button>
          {/* biome-ignore lint/a11y/noAutofocus: focus lands on Close when the dialog opens, so Enter dismisses it */}
          <button type="submit" className="btn auth-btn auth-btn--primary" autoFocus>
            Close
          </button>
        </footer>
      </form>
    </Shell>
  );
}
