  // SSH tunnel (proposal, T29): runs after page-connect.js in the same scope, so f, setLine, selectTab, setEngine and
  // layout are the dialog's own. The SSH tab: a tunnel switch, a Host entry from ~/.ssh/config, the SSH server, how to
  // sign in, and the host key. Test with the tunnel on opens the tunnel first, checks the host key (a new one asks, a
  // changed one stops before anything is sent), then connects to Host and Port on General through it.
  const SSH_CFG = JSON.parse($("#ssh-config").textContent);
  const FP = "ED25519 SHA256:7Kq2vX9mR4tLwP0aZc3NfY8hJ1uB6eDs5GiQoTn2Ukw";
  const sOn = f("s-on"), dlgNew = f("ssh-new-dlg"), dlgChg = f("ssh-changed-dlg");
  let sAuth = "key", hk = "unknown", sTimers = [], hkNext = "new";
  f("c-port").insertAdjacentHTML("afterend", '<span class="help cx-full cx-under" id="s-gen-h" hidden></span>');
  const ICO = (n) => `<svg aria-hidden="true" class="ico"><use href="#i-${n}"/></svg>`;
  const sHost = () => f("s-host").value || "the SSH server";
  const sWho = () => `${f("s-user").value ? `${f("s-user").value}@` : ""}${f("s-host").value}${f("s-port").value && f("s-port").value !== "22" ? `:${f("s-port").value}` : ""}`;

  // what can go through one tunnel: not a file, not AWS's HTTPS, not an SRV name (several hosts)
  function sshCan() {
    const e = f("c-engine").value;
    if (e === "sqlite" || e === "duckdb") return `${e === "duckdb" ? "DuckDB" : "SQLite"} opens a file on this Mac. There's no network to tunnel.`;
    if (e === "dynamodb") return "DynamoDB goes to AWS over HTTPS, so there's nothing to tunnel. An Endpoint like DynamoDB Local's is reached directly.";
    if (e === "mongo" && f("c-srv").checked) return "An SRV name stands for several hosts, and a tunnel goes to one. To tunnel, turn off SRV record on General and give one host and port.";
    return "";
  }
  // a line under the fields when the engine works differently through a tunnel
  function sshNote() {
    const e = f("c-engine").value;
    if (e === "cassandra") return "Every node ypacapy finds is reached through this server too, at the address the cluster gives for it.";
    if (e === "mongo") return "Through a tunnel ypacapy talks to this one host, like Direct connection on Advanced, not the rest of its replica set.";
    const tls = { clickhouse: "c-ctls", elasticsearch: "c-etls", opensearch: "c-etls", qdrant: "c-qtls", mssql: "c-mtls", oracle: "c-otls", redis: "c-rtls", cassandra: "c-atls" }[e];
    // only a check of the certificate's name cares which host it was meant for
    const on = tls ? f(tls)?.value === "on" : f("c-sslmode").value === "verify-full";
    return on ? `TLS still checks the certificate against ${f("c-host").value || "Host"} on General, not against the tunnel.` : "";
  }
  function renderSsh() {
    const no = sshCan();
    $("[data-ssh-can]").hidden = !!no;
    f("s-none").hidden = !no; f("s-none").textContent = no;
    $("[data-ssh-on]").hidden = !sOn.checked;
    $$("[data-sauth]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sauth === sAuth)));
    $$("[data-sauth-for]").forEach((x) => { x.hidden = x.dataset.sauthFor !== sAuth; });
    const kc = f("s-keychain"); kc.hidden = sAuth === "agent";
    kc.lastChild.textContent = sAuth === "password" ? "The SSH password stays in the macOS login keychain on this Mac" : "The key passphrase stays in the macOS login keychain on this Mac";
    const note = sshNote(), sn = f("s-note"); sn.hidden = !note; sn.textContent = note;
    f("s-hk").innerHTML = hk === "trusted"
      ? `<code class="ssh-hk-fp">${FP}</code><span class="ssh-hk-when">in ~/.ssh/known_hosts</span>`
      : "<span class=\"ssh-hk-none\">Not seen yet. The first connect shows its fingerprint and asks.</span>";
    // General says where Host and Port are seen from while the tunnel is on
    const gh = f("s-gen-h"), through = sOn.checked && !no && f("s-host").value;
    gh.hidden = !through; gh.textContent = through ? `Through ${f("s-host").value}: the database as that server sees it.` : "";
  }
  const baseLayout = layout;
  layout = function () { baseLayout(); renderSsh(); };
  sOn.addEventListener("change", () => glide([$("[data-ssh-on]")], renderSsh));
  ["s-host", "c-host", "c-sslmode", "c-srv"].forEach((id) => f(id).addEventListener("input", renderSsh));
  f("c-srv").addEventListener("change", renderSsh);
  $$("[data-sauth]").forEach((b) => b.addEventListener("click", () => { sAuth = b.dataset.sauth; renderSsh(); }));
  function fillFromConfig(k) {
    const c = SSH_CFG[k]; f("s-config").value = k;
    f("s-config-h").textContent = c ? `Filled from Host ${k}: HostName, Port, User and IdentityFile. ypacapy reads the file, never writes it.` : "From ~/.ssh/config. Picking one fills the fields below. ypacapy reads the file, never writes it.";
    if (!c) return;
    f("s-host").value = c.host; f("s-port").value = c.port; f("s-user").value = c.user; f("s-key").value = c.key; sAuth = "key";
  }
  f("s-config").addEventListener("change", (e) => { fillFromConfig(e.target.value); renderSsh(); });

  // Paste an ssh -L command (the owner, 2026-12-13): it fills the SSH fields, and General's Host and Port from -L's
  // target, the database as the SSH server sees it. The local port isn't used: ypacapy makes its own end. -f, -N and
  // the like only matter to a terminal. A jump host (-J, ProxyJump) fills nothing: one SSH server per connection.
  // The app's parser goes in src/lib/sshTunnel.ts (sshCommand), with tests; this one is the preview's.
  const VALUE_FLAGS = "BbcDEeFIiJLlmOoPpQRSWw";
  function words(t) {
    const out = []; let cur = "", q = "", any = false;
    for (const ch of t.trim()) {
      if (q) { if (ch === q) q = ""; else cur += ch; continue; }
      if (ch === "'" || ch === '"') { q = ch; any = true; continue; }
      if (/\s/.test(ch)) { if (cur || any) out.push(cur); cur = ""; any = false; continue; }
      if (ch === "\\") continue;
      cur += ch;
    }
    if (cur || any) out.push(cur);
    return out;
  }
  function sshCommand(text) {
    const w = words(text);
    let i = w.findIndex((x) => x === "ssh" || x.endsWith("/ssh"));
    if (i < 0) return null;
    const o = { L: null, key: null, port: null, user: null, jump: false, dest: null };
    for (i++; i < w.length; i++) {
      const t = w[i];
      if (o.dest) break;
      if (t.startsWith("-") && t.length > 1) {
        for (let j = 1; j < t.length; j++) {
          const flag = t[j];
          if (!VALUE_FLAGS.includes(flag)) continue;
          const v = t.slice(j + 1) || w[++i] || "";
          if (flag === "L" && !o.L) o.L = v;
          if (flag === "i") o.key = v;
          if (flag === "p") o.port = v;
          if (flag === "l") o.user = v;
          if (flag === "J") o.jump = true;
          if (flag === "o") {
            const [k, ...rest] = v.split(/=|\s+/); const val = rest.join("=");
            const key = k.toLowerCase();
            if (key === "port") o.port = val; else if (key === "user") o.user = val; else if (key === "identityfile") o.key = val; else if (key === "proxyjump" || key === "proxycommand") o.jump = true;
          }
          break;
        }
        continue;
      }
      o.dest = t;
    }
    if (!o.dest) return null;
    let d = o.dest.replace(/^ssh:\/\//, "");
    const at = d.lastIndexOf("@");
    if (at >= 0) { o.user ??= d.slice(0, at); d = d.slice(at + 1); }
    const pm = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(d);
    if (pm && o.dest.startsWith("ssh://")) { d = pm[1]; o.port ??= pm[2]; }
    o.host = d.replace(/^\[|\]$/g, "");
    // -L [bind:]port:host:hostport, the host possibly [v6]
    if (o.L) {
      const m = /^(?:(?:\[[^\]]*\]|[^:]*):)?(\d+):(\[[^\]]+\]|[^:]+):(\d+)$/.exec(o.L);
      o.target = m ? { local: m[1], host: m[2].replace(/^\[|\]$/g, ""), port: m[3] } : null;
    }
    return o;
  }
  function fillFromCommand(text) {
    const h = f("s-cmd-h"); h.classList.remove("err");
    const dflt = "Or paste the ssh -L command you use. It fills the fields below, and Host and Port on General. It isn't saved.";
    if (!text.trim()) { h.textContent = dflt; return; }
    const o = sshCommand(text);
    if (!o) { h.classList.add("err"); h.textContent = "That doesn't read as an ssh command. It should start with ssh and name a host, like ssh -L 5470:db:5432 ubuntu@bastion."; return; }
    if (o.jump) { h.classList.add("err"); h.textContent = "It goes through a jump host (-J or ProxyJump), and a connection takes one SSH server for now. Nothing was filled."; return; }
    // a Host alias from ~/.ssh/config fills from there first; what the command says wins
    const cfg = SSH_CFG[o.host];
    if (cfg) fillFromConfig(o.host); else { f("s-config").value = ""; }
    f("s-host").value = cfg ? cfg.host : o.host;
    f("s-port").value = o.port || (cfg ? cfg.port : "22");
    f("s-user").value = o.user || (cfg ? cfg.user : "");
    const key = o.key || (cfg ? cfg.key : "");
    sAuth = key ? "key" : "agent";
    f("s-key").value = key;
    const said = ["SSH host", "port", ...(f("s-user").value ? ["user"] : []), ...(key ? ["key file"] : [])];
    const list = said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : said[0];
    let line = `Filled ${list}${cfg ? ` (Host ${o.host} in ~/.ssh/config)` : ""}`;
    if (o.target) {
      f("c-host").value = o.target.host; f("c-port").value = o.target.port;
      line += `, and Host and Port on General from -L. ypacapy makes its own local end, so ${o.target.local} isn't needed.`;
    } else line += ". There's no -L in it, so Host and Port on General stay as they are.";
    if (!key) line += " No -i, so it signs in with your SSH agent, as ssh does first.";
    if (!f("s-user").value) line += " No user in it: type the one you sign in as.";
    h.textContent = line;
  }
  f("s-cmd").addEventListener("input", (e) => { fillFromCommand(e.target.value); layout(); toUrl(); });

  // Test and Save & Connect with the tunnel on: tunnel, host key, then the database through it
  const later = (fn, ms) => sTimers.push(setTimeout(fn, ms));
  const stopAll = () => { sTimers.forEach(clearTimeout); sTimers = []; };
  const spin = (t) => { setLine("testing"); line.innerHTML = `<span class="spinner"></span>${t}`; };
  function sshLine(kind) {
    const fail = (html, raw) => { setLine(""); line.hidden = false; line.classList.add("fail"); line.innerHTML = ICO("circle-alert") + html; line.title = raw || line.textContent; };
    const db = `${f("c-host").value}:${f("c-port").value}`;
    if (kind === "ok") { setLine("ok"); line.insertAdjacentHTML("beforeend", `. Through ${sWho()}, the tunnel took 41&nbsp;ms`); return; }
    if (kind === "unreachable") return fail(`Couldn't reach ${sHost()}:${f("s-port").value}: no answer in 15&nbsp;s. The database wasn't tried.`, `ssh: connect to host ${sHost()} port ${f("s-port").value}: Operation timed out`);
    if (kind === "auth") return fail(`${sHost()} turned down the key ${f("s-key").value} for ${f("s-user").value}. Check that its public key is in ~/.ssh/authorized_keys for ${f("s-user").value} there.`, `${f("s-user").value}@${sHost()}: Permission denied (publickey)`);
    if (kind === "locked") return fail(`${f("s-key").value} is locked with a passphrase. Type it in Key passphrase, or pick SSH agent if the key is loaded there.`, "the key is encrypted and no passphrase was given");
    if (kind === "refused") { fail(`The tunnel to ${sHost()} is up, but it couldn't reach ${db}: connection refused. Host and Port on General are the database as ${sHost()} sees it. <button type="button" class="link ssh-link" id="s-to-gen">Open General</button>`, "channel open failure: Connect failed (administratively prohibited or refused)"); $("#s-to-gen").addEventListener("click", () => { selectTab("general"); f("c-host").focus(); }); return; }
    if (kind === "untrusted") { setLine("", `Didn't connect: ${sHost()}'s key wasn't trusted. Nothing was sent.`); return; }
    if (kind === "changed") return fail(`${sHost()}'s host key changed, so ypacapy stopped. Nothing was sent.`, `host key mismatch for ${sHost()}: expected ${FP.replace("7Kq2vX9mR4tLwP0aZc3NfY8hJ1uB6eDs5GiQoTn2Ukw", "xH3pQ8LmZ1rT6vB0nYc9WkA4sJd2FgE7uRo5iKt3Nzs")}`);
  }
  function intoDb() { spin(`Connecting to ${f("c-host").value}:${f("c-port").value} through ${sHost()}`); later(() => sshLine("ok"), 700); }
  function sshTest() {
    stopAll();
    spin(`Opening the tunnel to ${sWho()}`);
    later(() => {
      if (hk === "trusted") return intoDb();
      if (hkNext === "changed") { spin(`Waiting on ${sHost()}'s host key`); dlgChg.hidden = false; return; }
      spin(`Waiting for you to check ${sHost()}'s fingerprint`); dlgNew.hidden = false;
    }, 900);
  }
  document.addEventListener("submit", (e) => {
    if (e.target !== form || !sOn.checked || sshCan()) return;
    e.preventDefault(); e.stopPropagation();
    if (e.submitter === test && test.hasAttribute("data-stop")) { stopAll(); setLine("stopped"); test.focus(); return; }
    if (!validate()) { selectTab("general"); name.focus(); return; }
    sshTest();
  }, true);
  dlgNew.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); dlgNew.hidden = true; hk = "trusted"; renderSsh(); intoDb(); });
  dlgChg.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); dlgChg.hidden = true; sshLine("changed"); });
  // Remove the old key: that host's lines leave known_hosts (known_hosts.old keeps the file as it was), and the new
  // key asks at once, as a new one does; nothing connects until it's trusted
  f("ssh-forget").addEventListener("click", () => { dlgChg.hidden = true; hk = "unknown"; hkNext = "new"; renderSsh(); spin(`Removed ${sHost()}'s old key. Waiting for you to check the new fingerprint`); dlgNew.hidden = false; });
  $$("[data-ssh-close]").forEach((b) => b.addEventListener("click", () => { b.closest(".backdrop").hidden = true; stopAll(); sshLine("untrusted"); }));

  const connectShow = window.pvShow;
  window.pvShow = (k) => {
    stopAll(); dlgNew.hidden = true; dlgChg.hidden = true;
    const eng = { "ssh-tls": "ch", "ssh-cassandra": "ca", "ssh-mongo-rs": "mongo-host", "ssh-mongo-srv": "mongo", "ssh-sqlite": "sqlite", "ssh-dynamodb": "dy" }[k] || "postgres";
    connectShow(eng);
    const on = !["ssh-off", "ssh-sqlite", "ssh-dynamodb", "ssh-mongo-srv"].includes(k);
    sOn.checked = on;
    sAuth = k === "ssh-password" ? "password" : k === "ssh-agent" ? "agent" : "key";
    hk = ["ssh-test-ok", "ssh-edit", "ssh-db-refused", "ssh-auth-failed", "ssh-key-locked", "ssh-tls", "ssh-cassandra", "ssh-mongo-rs"].includes(k) ? "trusted" : "unknown";
    hkNext = k === "ssh-hostkey-changed" ? "changed" : "new";
    if (k === "ssh-hostkey-changed") hk = "unknown";
    // the database as the SSH server sees it
    if (eng === "postgres") { f("c-host").value = "db.internal"; f("c-port").value = "5432"; f("c-user").value = "ops"; f("c-db").value = "shop"; name.value = "shop_prod"; }
    if (eng === "ch") { f("c-host").value = "clickhouse.internal.shop.id"; f("c-port").value = "8443"; name.value = "analytics"; }
    if (eng === "ca") { f("c-host").value = "10.0.4.31"; name.value = "shop_ring"; }
    if (eng === "mongo-host") { f("c-host").value = "mongo-1.internal"; f("c-port").value = "27017"; name.value = "events"; }
    f("c-pass").value = on ? "correct-horse" : "";
    // the SSH server
    const pick = ["ssh-config", "ssh-test-ok", "ssh-hostkey-new", "ssh-hostkey-changed", "ssh-hostkey-removed", "ssh-testing", "ssh-edit", "ssh-db-refused", "ssh-auth-failed", "ssh-key-locked", "ssh-unreachable", "ssh-tls", "ssh-cassandra", "ssh-mongo-rs"].includes(k) ? "bastion-prod" : "";
    fillFromConfig("");
    f("s-host").value = on && k !== "ssh-off" ? "bastion.shop.id" : ""; f("s-port").value = "22"; f("s-user").value = on ? "ops" : ""; f("s-key").value = on ? "~/.ssh/id_ed25519" : "";
    if (pick) fillFromConfig(pick);
    f("s-key").value = sAuth === "key" && on ? f("s-key").value || "~/.ssh/id_ed25519" : f("s-key").value;
    f("s-kpass").value = k === "ssh-key-locked" || k === "ssh-edit" ? "" : on && sAuth === "key" ? "capy-tunnel" : "";
    f("s-kpass").placeholder = k === "ssh-edit" ? "Unchanged" : "";
    f("s-pass").value = sAuth === "password" ? "bastion-pass" : "";
    $("#cx-title").textContent = k === "ssh-edit" ? "Edit connection" : "New connection";
    f("s-cmd").value = ""; fillFromCommand("");
    const PASTE = { "ssh-paste": "ssh -i ~/.ssh/roamin -fN -L 5470:postgres-development.cpsewiama6bu.ap-southeast-1.rds.amazonaws.com:5432 ubuntu@54.179.150.191", "ssh-paste-agent": "ssh -fN -L 5432:db.internal:5432 -p 2222 ops@bastion-stg.shop.id", "ssh-paste-jump": "ssh -J ops@bastion.shop.id -L 5470:db.internal:5432 rina@10.0.0.5" }[k];
    if (PASTE) { f("s-host").value = ""; f("s-user").value = ""; f("s-key").value = ""; f("s-kpass").value = ""; f("c-host").value = "localhost"; f("s-cmd").value = PASTE; fillFromCommand(PASTE); }
    selectTab("ssh");
    layout(); toUrl();
    if (k === "ssh-testing") spin(`Opening the tunnel to ${sWho()}`);
    else if (k === "ssh-test-ok") sshLine("ok");
    else if (k === "ssh-hostkey-new") { spin(`Waiting for you to check ${sHost()}'s fingerprint`); dlgNew.hidden = false; }
    else if (k === "ssh-hostkey-removed") { spin(`Removed ${sHost()}'s old key. Waiting for you to check the new fingerprint`); dlgNew.hidden = false; }
    else if (k === "ssh-hostkey-changed") { spin(`Waiting on ${sHost()}'s host key`); dlgChg.hidden = false; }
    else if (k === "ssh-unreachable") sshLine("unreachable");
    else if (k === "ssh-auth-failed") sshLine("auth");
    else if (k === "ssh-key-locked") sshLine("locked");
    else if (k === "ssh-db-refused") sshLine("refused");
    else setLine("");
  };
