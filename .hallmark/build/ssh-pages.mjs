// Build-time: the SSH tunnel proposal (T29), ssh.html. The New connection dialog from build.mjs (connectBody) with an
// SSH tab between SSL and Advanced, and the two host-key asks over it. Its browser script is page-connect.js, then
// page-ssh.js, in one scope, so the SSH states reuse the dialog's own engine switch, tabs and test line.
import { ic, esc, bar, page, js } from "./kit.mjs";

// What the tab proposes. One tunnel per connection, through one SSH server (no jump chains). Host and Port on General
// stay the database's address, as the SSH server sees it. Every TCP engine gets it; a file (SQLite, DuckDB) and
// DynamoDB (AWS over HTTPS) say there's nothing to tunnel. A MongoDB SRV name is several hosts, so it can't go
// through one tunnel. Sign in with a key file, a password or the SSH agent. The key passphrase and the SSH password
// go in the keychain like the database password. The host key is checked against ~/.ssh/known_hosts (the owner,
// 2026-12-13: one list, shared with every connection and with ssh in a terminal). A new key asks with its fingerprint
// and Trust adds a line to the file. A changed one stops; Remove the old key takes that host's lines out the way
// ssh-keygen -R does (the file as it was stays in known_hosts.old), then the new key asks like any new one.
const lab = (id, t) => `<label for="${id}">${t}</label>`;
const csel = (id, opts, cur) => `<span class="select-wrap"><select class="field" id="${id}">${opts.map(([v, t]) => `<option value="${v}"${v === cur ? " selected" : ""}>${t}</option>`).join("")}</select>${ic("chevron-down", "select-chev")}</span>`;

// Host entries ypacapy read from ~/.ssh/config: picking one fills the fields under it
export const SSH_CONFIG = {
  "bastion-prod": { host: "bastion.shop.id", port: "22", user: "ops", key: "~/.ssh/id_ed25519" },
  "bastion-staging": { host: "bastion-stg.shop.id", port: "2222", user: "ops", key: "~/.ssh/id_ed25519" },
  "jump-erp": { host: "10.0.0.5", port: "22", user: "rina", key: "~/.ssh/erp_rsa" },
};

const sshTab = `<button type="button" class="subtab" role="tab" id="t-ssh" aria-controls="p-ssh" aria-selected="false" tabindex="-1">${ic("terminal")}SSH</button>`;

const sshPanel = `
      <div class="cx-panel" role="tabpanel" id="p-ssh" aria-labelledby="t-ssh" hidden>
        <div class="cx-grid" data-ssh-can>
          <span class="cx-label">Tunnel</span><label class="check cx-full"><input id="s-on" type="checkbox" aria-describedby="s-on-h">Connect through an SSH server</label>
          <span class="help cx-full cx-under" id="s-on-h">For a database only a jump host can reach. Host and Port on General are then as that server sees them, like localhost:5432.</span>
          <span data-ssh-on class="cx-sub" hidden>
          <span class="help cx-full ssh-note" id="s-note" hidden></span>
          ${lab("s-config", "Host entry")}<span class="cx-full">${csel("s-config", [["", "None, type it below"], ...Object.entries(SSH_CONFIG).map(([k, v]) => [k, `${k}  (${v.user}@${v.host}${v.port === "22" ? "" : `:${v.port}`})`])], "")}</span>
          <span class="help cx-full cx-under" id="s-config-h">From ~/.ssh/config. Picking one fills the fields below. ypacapy reads the file, never writes it.</span>
          ${lab("s-cmd", "ssh command")}<input class="field mono cx-full" id="s-cmd" placeholder="ssh -i ~/.ssh/key -L 5470:db.internal:5432 ubuntu@bastion" autocomplete="off" spellcheck="false" aria-describedby="s-cmd-h">
          <span class="help cx-full cx-under" id="s-cmd-h">Or paste the ssh -L command you use. It fills the fields below, and Host and Port on General. It isn't saved.</span>
          ${lab("s-host", "SSH host")}<input class="field mono" id="s-host" placeholder="bastion.example.com" autocomplete="off" spellcheck="false">${lab("s-port", "Port")}<input class="field mono cx-port" id="s-port" value="22" inputmode="numeric" autocomplete="off">
          ${lab("s-user", "User")}<input class="field mono cx-full" id="s-user" autocomplete="off" spellcheck="false">
          <span class="cx-label" id="s-auth-l">Sign in with</span><span class="cx-full"><span class="seg seg--lg" role="group" aria-labelledby="s-auth-l"><button type="button" aria-pressed="true" data-sauth="key">Key file</button><button type="button" aria-pressed="false" data-sauth="password">Password</button><button type="button" aria-pressed="false" data-sauth="agent">SSH agent</button></span></span>
          <span data-sauth-for="key" class="cx-sub">${lab("s-key", "Key file")}<span class="with-btn cx-full"><input class="field mono" id="s-key" placeholder="~/.ssh/id_ed25519" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          ${lab("s-kpass", "Key passphrase")}<span class="cx-full cx-pw"><input class="field" id="s-kpass" type="password" autocomplete="off" aria-describedby="s-kpass-h"></span>
          <span class="help cx-full cx-under" id="s-kpass-h">Leave it empty when the key has none.</span></span>
          <span data-sauth-for="password" class="cx-sub" hidden>${lab("s-pass", "SSH password")}<span class="cx-full cx-pw"><input class="field" id="s-pass" type="password" autocomplete="off"></span></span>
          <span data-sauth-for="agent" class="cx-sub" hidden><span class="help cx-full">Uses the keys your SSH agent holds (SSH_AUTH_SOCK), 1Password's and Secretive's too. ypacapy keeps nothing for it.</span></span>
          <span class="cx-label">Host key</span><span class="cx-full ssh-hk" id="s-hk"></span>
          <span class="help cx-full cx-under">Checked against ~/.ssh/known_hosts, the list ssh in a terminal uses. A key that changed stops the connection.</span>
          <span class="help cx-full cx-under cxn-keychain" id="s-keychain">${ic("key-round")}<span>The key passphrase stays in the macOS login keychain on this Mac</span></span>
          </span>
        </div>
        <p class="cx-none" id="s-none" hidden></p>
      </div>
`;

// the asks, in the passphrase asks' shape. A new host key: blue, nothing is lost, Trust and connect. A changed one:
// red, and no way to connect from here: Close, or Remove the old key, after which the new key asks as a new one does
const FP_NEW = "SHA256:7Kq2vX9mR4tLwP0aZc3NfY8hJ1uB6eDs5GiQoTn2Ukw";
const FP_OLD = "SHA256:xH3pQ8LmZ1rT6vB0nYc9WkA4sJd2FgE7uRo5iKt3Nzs";
const hkSubject = (host, rows) => `
    <div class="ask-subject"><span class="ask-subject-ico">${ic("server")}</span><span class="ask-subject-text"><strong>${host}</strong><small class="mono">port 22, user ops</small></span></div>
    <div class="ask-what ssh-fp">${rows.map(([k, v]) => `<div class="ssh-fp-row"><span class="ssh-fp-k">${k}</span><code>${v}</code></div>`).join("")}</div>`;
const hkNew = `
<div class="backdrop" id="ssh-new-dlg" hidden><div class="dialog auth ask" role="dialog" aria-modal="true" aria-labelledby="ssh-new-t">
    <div class="auth-head"><span class="auth-badge">${ic("fingerprint")}</span><div class="auth-head-text"><h2 id="ssh-new-t">Trust bastion.shop.id?</h2><p>ypacapy hasn't reached this SSH server before. Check the fingerprint with whoever runs it.</p></div></div>${hkSubject("bastion.shop.id", [["ED25519", FP_NEW]])}
    <p class="auth-note">${ic("info")}<span>Trust adds it to ~/.ssh/known_hosts, so your other connections and ssh in a terminal know it too.</span></p>
    <form>
      <footer class="auth-actions"><button type="button" class="btn auth-btn" data-ssh-close>Cancel</button><button type="submit" class="btn auth-btn auth-btn--primary">${ic("shield-check")}Trust and connect</button></footer>
    </form>
  </div></div>`;
const hkChanged = `
<div class="backdrop" id="ssh-changed-dlg" hidden><div class="dialog auth ask" role="dialog" aria-modal="true" aria-labelledby="ssh-chg-t">
    <div class="auth-head"><span class="auth-badge auth-badge--danger">${ic("shield-off")}</span><div class="auth-head-text"><h2 id="ssh-chg-t">bastion.shop.id's host key changed</h2><p>It isn't the key in ~/.ssh/known_hosts. Someone may be sitting between you and the server, or the server was rebuilt.</p></div></div>${hkSubject("bastion.shop.id", [["In ~/.ssh/known_hosts, line 14, ED25519", FP_OLD], ["The server sends now, ED25519", FP_NEW]])}
    <p class="auth-note">${ic("circle-alert")}<span>Nothing was sent: not the database password, not the key. Ask whoever runs the server if they changed it before you remove the old one. Removing it changes known_hosts for ssh in a terminal too; the file as it was stays in known_hosts.old.</span></p>
    <form>
      <footer class="auth-actions"><button type="button" class="btn auth-btn" id="ssh-forget">${ic("shredder")}Remove the old key</button><button type="submit" class="btn auth-btn auth-btn--primary">Close</button></footer>
    </form>
  </div></div>`;

const STATES = [
  ["ssh-off", "SSH tab, tunnel off"], ["ssh-key", "Key file"], ["ssh-config", "Filled from ~/.ssh/config"], ["ssh-paste", "Pasted an ssh -L command"], ["ssh-paste-agent", "Pasted, no -i: SSH agent"], ["ssh-paste-jump", "Pasted with -J: not yet"], ["ssh-password", "Password"], ["ssh-agent", "SSH agent"],
  ["ssh-testing", "Testing through the tunnel"], ["ssh-test-ok", "Test passed"], ["ssh-hostkey-new", "First connect: trust the host key"], ["ssh-hostkey-changed", "Host key changed"],
  ["ssh-unreachable", "Can't reach the SSH server"], ["ssh-auth-failed", "Key refused"], ["ssh-key-locked", "Key needs its passphrase"], ["ssh-db-refused", "Tunnel up, database refused"],
  ["ssh-edit", "Edit: key known, passphrase unchanged"], ["ssh-hostkey-removed", "Old key removed: trust the new one"], ["ssh-tls", "ClickHouse with TLS through the tunnel"], ["ssh-cassandra", "Cassandra: every node through the tunnel"], ["ssh-mongo-rs", "MongoDB host: talks to that host only"],
  ["ssh-mongo-srv", "MongoDB SRV: can't tunnel"], ["ssh-sqlite", "SQLite: nothing to tunnel"], ["ssh-dynamodb", "DynamoDB: nothing to tunnel"],
];

export const sshPages = (connectBody) => {
  const tabAt = '<button type="button" class="subtab" role="tab" id="t-advanced"';
  const panelAt = '<div class="cx-panel" role="tabpanel" id="p-advanced"';
  if (!connectBody.includes(tabAt) || !connectBody.includes(panelAt)) throw new Error("ssh-pages: the connect dialog's Advanced tab moved");
  const body = connectBody.replace(tabAt, `${sshTab}${tabAt}`).replace(panelAt, `${sshPanel.trimStart()}      ${panelAt}`) + hkNew + hkChanged
    + `\n<script type="application/json" id="ssh-config">${JSON.stringify(SSH_CONFIG).replace(/</g, "\\u003c")}</script>`;
  return {
    "ssh.html": page({
      title: "ypacapy preview, SSH tunnel",
      desc: esc("Design preview of an SSH tunnel in ypacapy's connection dialog: a key file, a password or the SSH agent, Host entries from ~/.ssh/config, and the host key checked before anything is sent."),
      barHtml: bar("ssh", STATES),
      body,
      script: js("page-connect.js") + "\n" + js("page-ssh.js"),
    }),
  };
};
