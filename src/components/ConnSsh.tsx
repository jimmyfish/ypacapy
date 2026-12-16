import "./ConnSsh.css";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { ConnDraft, SshDraft } from "../lib/connDraft";
import { glide } from "../lib/motion";
import { COPY } from "../lib/platform";
import { sshCommand, sshNote, sshUnavailable, type SshCommand } from "../lib/sshTunnel";
import type { Conn, KnownHostKey, SshAuth, SshConfigHost, TlsMode } from "../types";
import type { HostKeySeen, SshServer } from "./ConnHostKey";
import { pickFile } from "./ConnTls";
import { FolderOpen, KeyRound, ico } from "./Icon";
import { SegThumb } from "./SegThumb";
import { Select } from "./Select";

/**
 * The Connect dialog's SSH tab (T29): a tunnel through one SSH server, for a database only a jump host can reach.
 * Host and Port on General stay the database's address as that server sees it. A Host entry from ~/.ssh/config fills
 * the fields, and so does a pasted ssh -L command; sign in with a key file, a password or the SSH agent; the host key is
 * checked against ~/.ssh/known_hosts (ConnHostKey). An engine with nothing to tunnel (a file, DynamoDB, an SRV name)
 * says so instead.
 */

const AUTHS: [SshAuth, string][] = [["key", "Key file"], ["password", "Password"], ["agent", "SSH agent"]];

const CONFIG_HELP = "From ~/.ssh/config. Picking one fills the fields below. ypacapy reads the file, never writes it.";
const CMD_HELP = "Or paste the ssh -L command you use. It fills the fields below, and Host and Port on General. It isn't saved.";

/** "a, b and c" */
const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0]);

/** the server as the SSH tab has it: port missing when it isn't a number */
export const sshServer = (s: SshDraft): SshServer => ({ host: s.host.trim(), port: Number(s.port) || undefined, user: s.user.trim() });

export function ConnSsh(p: {
  draft: ConnDraft;
  /** merges a patch into the draft's ssh, as the fields are by then */
  setSsh: (patch: Partial<SshDraft>) => void;
  setSecret: (v: string) => void;
  /** the connection being edited: its secret field starts Unchanged */
  conn?: Conn;
  /** the tab is showing: its first showing reads ~/.ssh/config */
  open: boolean;
  tlsNow: TlsMode;
  /** what the dialog's Test or Save & Connect saw of a server's key */
  seen: (s: SshServer) => HostKeySeen | null;
  /** General's own setter, for Host and Port from a pasted command's -L: the URL and the rest follow as they do there */
  setGeneral: (patch: Partial<ConnDraft>) => void;
}) {
  const { draft, setSsh, conn, open, tlsNow } = p;
  const s = draft.ssh;
  const gridRef = useRef<HTMLDivElement>(null);
  // ~/.ssh/config's Host entries, read once per dialog when the tab first shows (or a pasted command needs them); null
  // until then
  const [hosts, setHosts] = useState<SshConfigHost[] | null>(null);
  const hostsRead = useRef<Promise<SshConfigHost[]> | null>(null);
  const loadHosts = () => {
    hostsRead.current ??= api
      .sshConfigHosts()
      .catch(() => [] as SshConfigHost[])
      .then((h) => {
        setHosts(h);
        return h;
      });
    return hostsRead.current;
  };
  useEffect(() => {
    if (open) void loadHosts();
  });

  // The Host key line: the server's key as ~/.ssh/known_hosts has it, read from the file only (nothing goes on the
  // network until Test or Save & Connect). Read when the tab opens and, a moment after typing stops, when SSH host or
  // Port change; an answer for a server the fields no longer name isn't shown
  const sv = sshServer(s);
  const at = `${sv.host}:${sv.port ?? 22}`;
  const [known, setKnown] = useState<{ at: string; key: KnownHostKey | null } | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const again = wasOpen.current;
    wasOpen.current = open;
    if (!open || !s.enabled || !sv.host) return;
    let live = true;
    const t = setTimeout(
      () =>
        api.sshKnownHost(sv.host, sv.port).then(
          (key) => live && setKnown({ at, key }),
          () => live && setKnown({ at, key: null }),
        ),
      again ? 300 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, s.enabled, at, sv.host, sv.port]);

  // The ssh command field: not saved, and it keeps what was pasted while other fields change. Its help line says what
  // it filled, or why it filled nothing
  const [cmd, setCmd] = useState("");
  const [cmdLine, setCmdLine] = useState<{ text: string; err?: boolean } | null>(null);
  // the latest paste; a fill waiting on ~/.ssh/config for an older one is dropped
  const cmdRun = useRef(0);

  // the rows that come and go glide in and out
  const glideTo = (change: () => void) => glide(gridRef.current, change, ":scope > *");

  // a Host alias from ~/.ssh/config fills from that entry first; what the command says wins. No key file: the SSH agent,
  // as ssh tries it first. -L's target is the database as the SSH server sees it: General's Host and Port
  const fillFromCommand = (o: SshCommand, list: SshConfigHost[]) => {
    const cfg = list.find((h) => h.alias === o.host);
    const user = o.user || cfg?.user || "";
    const keyFile = o.keyFile || cfg?.identityFile || "";
    glideTo(() => setSsh({ configHost: cfg?.alias ?? "", host: cfg?.hostName ?? o.host, port: String(o.port ?? cfg?.port ?? 22), user, auth: keyFile ? "key" : "agent", keyFile }));
    let text = `Filled ${listed(["SSH host", "port", ...(user ? ["user"] : []), ...(keyFile ? ["key file"] : [])])}${cfg ? ` (Host ${o.host} in ~/.ssh/config)` : ""}`;
    if (o.target) {
      p.setGeneral({ host: o.target.host, port: String(o.target.port) });
      text += `, and Host and Port on General from -L. ypacapy makes its own local end, so ${o.target.local} isn't needed.`;
    } else text += ". There's no -L in it, so Host and Port on General stay as they are.";
    if (!keyFile) text += " No -i, so it signs in with your SSH agent, as ssh does first.";
    if (!user) text += " No user in it: type the one you sign in as.";
    setCmdLine({ text });
  };
  const typeCommand = (text: string) => {
    setCmd(text);
    const run = ++cmdRun.current;
    if (!text.trim()) return setCmdLine(null);
    const o = sshCommand(text);
    if (!o) return setCmdLine({ err: true, text: "That doesn't read as an ssh command. It should start with ssh and name a host, like ssh -L 5470:db:5432 ubuntu@bastion." });
    // one SSH server per connection
    if (o.jump) return setCmdLine({ err: true, text: "It goes through a jump host (-J or ProxyJump), and a connection takes one SSH server for now. Nothing was filled." });
    void loadHosts().then((list) => run === cmdRun.current && fillFromCommand(o, list));
  };

  const no = sshUnavailable(draft.engine, draft.srv);
  if (no) return <p className="cx-none">{no}</p>;

  const note = sshNote(draft.engine, { tls: tlsNow, sslMode: draft.sslMode, host: draft.host.trim() });
  // what Test saw this time wins (a key it trusted, or one that changed); else the file's
  const seen = p.seen(sv);
  const fileKey = known?.at === at ? known.key : null;
  // an edit keeps the keychain's secret while the field is empty, for the same way of signing in
  const unchanged = conn?.ssh && conn.ssh.auth === s.auth ? "Unchanged" : "";
  const picked = hosts?.find((h) => h.alias === s.configHost);

  // a Host entry fills HostName, Port, User and IdentityFile; None leaves the fields as they are
  const fill = (alias: string) => {
    const h = hosts?.find((x) => x.alias === alias);
    if (!h) return setSsh({ configHost: "" });
    setSsh({ configHost: alias, host: h.hostName, port: String(h.port ?? 22), ...(h.user ? { user: h.user } : {}), ...(h.identityFile ? { keyFile: h.identityFile, auth: "key" } : {}) });
  };

  return (
    <div className="cx-grid" ref={gridRef}>
      <span className="cx-label">Tunnel</span>
      <label className="check cx-full">
        <input id="s-on" type="checkbox" aria-describedby="s-on-h" checked={s.enabled} onChange={(e) => { const on = e.target.checked; glideTo(() => setSsh({ enabled: on })); }} />
        Connect through an SSH server
      </label>
      <span className="help cx-full cx-under" id="s-on-h">
        For a database only a jump host can reach. Host and Port on General are then as that server sees them, like localhost:5432.
      </span>
      {s.enabled && (
        <>
          {note && <span className="help cx-full ssh-note">{note}</span>}
          <label htmlFor="s-config">Host entry</label>
          <span className="cx-full">
            <Select id="s-config" className="field" aria-describedby="s-config-h" value={s.configHost} onChange={(e) => fill(e.target.value)}>
              <option value="">None, type it below</option>
              {/* a saved entry the file no longer has still shows what it was filled from */}
              {s.configHost && !picked && <option value={s.configHost}>{s.configHost}</option>}
              {(hosts ?? []).map((h) => (
                <option key={h.alias} value={h.alias}>
                  {`${h.alias}  (${h.user ? `${h.user}@` : ""}${h.hostName}${h.port && h.port !== 22 ? `:${h.port}` : ""})`}
                </option>
              ))}
            </Select>
          </span>
          <span className="help cx-full cx-under" id="s-config-h">
            {s.configHost ? `Filled from Host ${s.configHost}: HostName, Port, User and IdentityFile. ypacapy reads the file, never writes it.` : CONFIG_HELP}
          </span>
          <label htmlFor="s-cmd">ssh command</label>
          <input
            className="field mono cx-full"
            id="s-cmd"
            placeholder="ssh -i ~/.ssh/key -L 5470:db.internal:5432 ubuntu@bastion"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="s-cmd-h"
            value={cmd}
            onChange={(e) => typeCommand(e.target.value)}
          />
          <span className={`help cx-full cx-under${cmdLine?.err ? " err" : ""}`} id="s-cmd-h">
            {cmdLine?.text ?? CMD_HELP}
          </span>
          <label htmlFor="s-host">SSH host</label>
          <input className="field mono" id="s-host" placeholder="bastion.example.com" autoComplete="off" spellCheck={false} value={s.host} onChange={(e) => setSsh({ host: e.target.value })} />
          <label htmlFor="s-port">Port</label>
          <input className="field mono" id="s-port" inputMode="numeric" autoComplete="off" value={s.port} onChange={(e) => setSsh({ port: e.target.value.replace(/\D/g, "") })} />
          <label htmlFor="s-user">User</label>
          <input className="field mono cx-full" id="s-user" autoComplete="off" spellCheck={false} value={s.user} onChange={(e) => setSsh({ user: e.target.value })} />
          <span className="cx-label" id="s-auth-l">
            Sign in with
          </span>
          <span className="cx-full">
            {/* biome-ignore lint/a11y/useSemanticElements: .seg is a flex row of toggle buttons; a <fieldset> would add UA border, padding and min-width and break it */}
            <span className="seg seg--lg" role="group" aria-labelledby="s-auth-l">
              {AUTHS.map(([a, label]) => (
                <button key={a} type="button" aria-pressed={s.auth === a} onClick={() => s.auth !== a && glideTo(() => setSsh({ auth: a }))}>
                  {label}
                </button>
              ))}
              <SegThumb />
            </span>
          </span>
          {s.auth === "key" && (
            <>
              <label htmlFor="s-key">Key file</label>
              <span className="with-btn cx-full">
                <input className="field mono" id="s-key" placeholder="~/.ssh/id_ed25519" autoComplete="off" spellCheck={false} value={s.keyFile} onChange={(e) => setSsh({ keyFile: e.target.value })} />
                <button type="button" className="btn" onClick={() => void pickFile("Choose a key file", (v) => setSsh({ keyFile: v }))}>
                  <FolderOpen {...ico} />
                  Choose
                </button>
              </span>
              <label htmlFor="s-kpass">Key passphrase</label>
              <span className="cx-full cx-pw">
                <input className="field" id="s-kpass" type="password" autoComplete="off" aria-describedby="s-kpass-h" placeholder={unchanged} value={draft.sshSecret} onChange={(e) => p.setSecret(e.target.value)} />
              </span>
              <span className="help cx-full cx-under" id="s-kpass-h">
                Leave it empty when the key has none.
              </span>
            </>
          )}
          {s.auth === "password" && (
            <>
              <label htmlFor="s-pass">SSH password</label>
              <span className="cx-full cx-pw">
                <input className="field" id="s-pass" type="password" autoComplete="off" placeholder={unchanged} value={draft.sshSecret} onChange={(e) => p.setSecret(e.target.value)} />
              </span>
            </>
          )}
          {s.auth === "agent" && <span className="help cx-full">Uses the keys your SSH agent holds (SSH_AUTH_SOCK), 1Password's and Secretive's too. ypacapy keeps nothing for it.</span>}
          <span className="cx-label">Host key</span>
          <span className="cx-full ssh-hk">
            {seen?.status === "known" ? (
              <>
                <code className="ssh-hk-fp">{`${seen.keyType} ${seen.fingerprint}`}</code>
                <span className="ssh-hk-when">in ~/.ssh/known_hosts</span>
              </>
            ) : seen?.status === "changed" ? (
              <span className="ssh-hk-none">It changed since it was trusted. Test shows both keys.</span>
            ) : fileKey ? (
              <>
                <code className="ssh-hk-fp">{`${fileKey.keyType} ${fileKey.fingerprint}`}</code>
                <span className="ssh-hk-when">in ~/.ssh/known_hosts</span>
              </>
            ) : (
              <span className="ssh-hk-none">Not seen yet. The first connect shows its fingerprint and asks.</span>
            )}
          </span>
          <span className="help cx-full cx-under">Checked against ~/.ssh/known_hosts, the list ssh in a terminal uses. A key that changed stops the connection.</span>
          {s.auth !== "agent" && (
            <span className="help cx-full cx-under cxn-keychain">
              <KeyRound {...ico} />
              {`The ${s.auth === "password" ? "SSH password" : "key passphrase"} stays in ${COPY.store} on ${COPY.here}`}
            </span>
          )}
        </>
      )}
    </div>
  );
}
