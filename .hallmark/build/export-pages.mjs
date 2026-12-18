// Build-time: the export and import of connections proposal, export.html. Export writes the connections you tick to a
// .ypacapy file; Import reads one back on another Mac, or the same one. Passwords travel only when you lock them with
// a passphrase for that file. Its browser script is page-export.js.
import { ic, esc, bar, page, js, strip, es, engIco } from "./kit.mjs";

// What it proposes.
//   Where       Home's header: Import turns into a menu (From the clipboard ⌘V, the one there now; From a .ypacapy
//               file…) and Export… sits beside it. A group's … menu gets "Export this group…", a card's menu
//               "Export…": both open the same dialog with only those ticked. A .ypacapy file dropped on Home, or
//               opened from Finder, goes to Import. File > Export connections… in the Mac menu bar.
//   Export      Every connection is listed by group, all ticked. Export… opens the Mac's save panel, named
//               connections-<date>.ypacapy. A toast says how many went out and where, with Show in Finder.
//   In the file Each connection's settings, as Edit connection shows them: name, engine, host, port, user,
//               database or file path, group, colour, pinned, security level and what it asks about, Options, SSL
//               and TLS, the SSH tunnel's settings. Not in it: query history, saved queries, open tabs, ERD layouts,
//               the app passphrase, ~/.ssh/known_hosts, and no file a path points at (a .sqlite or .duckdb file, an
//               SSH key file, a TLS certificate): only the path.
//   Passwords   Off by default: settings only, and no secret leaves the keychain. On: ypacapy reads each ticked
//               connection's keychain items (the password, the SSH password or key passphrase, the AWS session
//               token), the same reads it does to connect, and locks them in the file with a passphrase you type
//               twice. This passphrase is for this file only: it's not the app passphrase, and ypacapy keeps no copy.
//   The lock    Argon2id turns the passphrase into a key (a fresh random salt each export), AES-256-GCM locks the
//               secrets with a fresh nonce. The settings stay readable JSON so Import can list them before the
//               passphrase, and the settings are bound into the lock (GCM's associated data): a changed file won't
//               open. No plain secret is ever written to disk.
//   Import      Opens the Mac's file picker, then lists what the file holds, all ticked but the ones already on
//               Home. A locked file asks for its passphrase first; the list shows while it asks. "Import without the
//               passwords" brings the settings in, and each password is asked for at its first connect, as now.
//   Already     Same engine, host, port, database and user (or the same file path) as one on Home: left unticked.
//               Ticking it adds a second one named "<name> copy", the name Duplicate gives. Nothing on Home is ever
//               changed or replaced by an import.
//   Groups      A connection joins the group of the same name, made if this Mac doesn't have it. Colour and pin kept.
//   Paths       A file path that isn't on this Mac (a .sqlite file, an SSH key file, a CA file) comes in as it is,
//               with an amber line. Its pencil opens Edit connection to point it elsewhere.
//   Strict      A Strict connection needs the app passphrase. On a Mac with none set, it comes in as Strict and asks
//               as Low does until one is set (Settings › Security), as a Strict connection does now without one.
//   Saved       Imported passwords go to this Mac's keychain, the same way Save does. Then the file isn't needed.
//   Versions    The file carries its format number. A file from a newer ypacapy says so and imports nothing.

const ENG = { postgres: "PostgreSQL", mysql: "MySQL", redis: "Redis", mongo: "MongoDB", sqlite: "SQLite" };
// [name, engine, colour, where, password kept, ssh, flag]
// ssh: "" none, or what the tunnel goes through; flag (import only): dupe, nofile, nokey, strict
const GROUPS = [
  ["Production", [
    ["shop_prod", "postgres", 6, "shop_app@pg-prod.internal:5432/shop", 1, "bastion.shop.id", "strict"],
    ["legacy_cms", "mysql", 3, "cms@10.0.4.12:3306/cms", 1, "bastion.shop.id", "nokey"],
    ["cache_prod", "redis", 5, "cache-prod.internal.shop.id:6379", 1, ""],
  ]],
  ["Staging", [
    ["billing_staging", "postgres", 1, "billing_app@pg-staging.internal:5432/billing", 1, ""],
    ["events_staging", "mongo", 2, "events@cluster0.staging.mongodb.net/events", 1, ""],
  ]],
  ["Local dev", [
    ["shop_dev", "postgres", 1, "postgres@localhost:5432/shop_dev", 1, "", "dupe"],
    ["recon.sqlite", "sqlite", 2, "~/Finance/recon/recon.sqlite", 0, "", "nofile"],
    ["redis_dev", "redis", 3, "localhost:6379", 0, ""],
  ]],
  ["", [["scratch", "postgres", 5, "postgres@localhost:5432/scratch", 1, ""]]],
];
const ALL = GROUPS.flatMap(([g, l]) => l.map((c) => [g, c]));
const SECRETS = ALL.filter(([, c]) => c[4]).length; // 6 passwords
const SSH_SECRETS = 1; // legacy_cms's key passphrase (shop_prod's tunnel uses the agent)
const FILE = "connections-2026-12-18.ypacapy";
const SEC = "••••••••";
const PASS = { shop_prod: "pR0d!shop#71", legacy_cms: "cms-2019!", cache_prod: "rc_8812kq", billing_staging: "B1ll-stg44", events_staging: "Ev3nts!stg", shop_dev: "postgres", scratch: "postgres" };

const tile = (engine, n, size = 14) => `<span class="proj-tile exc-tile" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engIco(engine, size)}</span>`;
const check = (id, on, extra = "") => `<input type="checkbox" class="imp-check exc-check" id="${id}"${on ? " checked" : ""}${extra}>`;

// ---------- the Home header: Import as a menu, Export beside it ----------
const header = (menuOpen) => `
  <div class="home"><div class="home-inner"><div class="home-head"><div><h1>Connections</h1><p class="muted">Everything stays on this Mac, in ~/.config/ypacapy.</p></div><div class="home-actions">
    <span class="menu-anchor">
      <button type="button" class="btn home-import" aria-haspopup="menu" aria-expanded="${menuOpen}" data-menu="exc-imp-menu">${ic("folder-input")}Import${ic("chevron-down", "exc-chev")}</button>
      <div class="menu exc-imp-menu" id="exc-imp-menu" role="menu" aria-label="Import connections"${menuOpen ? "" : " hidden"}>
        <button type="button" role="menuitem" data-href="./import.html">${ic("clipboard-paste")}<span class="menu-name">From the clipboard</span><kbd>⌘V</kbd></button>
        <button type="button" role="menuitem" data-xp-go="i-locked">${ic("file-down")}<span class="menu-name">From a .ypacapy file…</span></button>
      </div>
    </span>
    <button type="button" class="btn home-export" data-xp-go="x-all">${ic("download")}Export…</button>
    <button type="button" class="btn btn--primary" data-href="./connect.html">${ic("plus")}New connection</button>
  </div></div></div></div>`;

// ---------- Export ----------
// o: which groups are ticked (all, or one), passwords on, the passphrases' state, the file list open
const xRow = ([g, [name, engine, n, where, pass, ssh]], on, st) => `
          <li class="exc-row">
            ${check(`x-${st}-${name}`, on, ` data-xp-g="${esc(g)}"`)}
            ${tile(engine, n)}
            <label class="exc-name" for="x-${st}-${name}">${name}</label>
            <code class="exc-where">${esc(where)}</code>
            <span class="exc-marks">${ssh ? `<span title="SSH tunnel through ${ssh}">${ic("network")}<span class="sr-only">SSH tunnel</span></span>` : ""}${pass ? `<span title="Password in the keychain">${ic("key-round")}<span class="sr-only">Password saved</span></span>` : ""}</span>
          </li>`;
const xGroup = ([g, list], o, st) => {
  const on = o.group === undefined || o.group === g;
  return `
        <li class="exc-group">
          <div class="exc-ghead">${check(`xg-${st}-${g || "none"}`, on, ` data-xp-gall="${esc(g)}"`)}<label for="xg-${st}-${g || "none"}">${ic(g ? "folder" : "folder-minus")}${g || "Ungrouped"}</label><span class="exc-gn" data-xp-gn="${esc(g)}">${on ? list.length : 0} of ${list.length}</span></div>
          <ul class="exc-rows">${list.map((c) => xRow([g, c], on, st)).join("")}
          </ul>
        </li>`;
};
const pf = (id, label, auto, val, bad) => `
        <label class="auth-field" for="${id}">${label}
          <span class="auth-input">${ic("key-round")}<input class="field" id="${id}" type="password" autocomplete="${auto}" spellcheck="false" placeholder=" " value="${val}"${bad ? ' aria-invalid="true"' : ""}><button type="button" class="auth-eye" aria-label="Show passphrase" aria-pressed="false" data-auth-eye>${ic("eye")}</button></span>
        </label>`;
const xBlock = ([st, , o]) => {
  const n = o.group ? GROUPS.find(([g]) => g === o.group)[1].length : o.none ? 0 : ALL.length;
  const ready = n && (!o.pass || o.match === "ok");
  const secrets = o.group ? GROUPS.find(([g]) => g === o.group)[1].filter((c) => c[4]).length : SECRETS;
  return `
    <div class="exc-st" data-xp-st="${st}" hidden>
      <div class="auth-head"><span class="auth-badge">${ic("download")}</span><div class="auth-head-text"><h2 id="exc-t-${st}">${o.group ? `Export ${o.group}` : "Export connections"}</h2><p>To a .ypacapy file that ypacapy on another Mac can import.</p></div></div>
      <ul class="exc-list" aria-labelledby="exc-t-${st}">${GROUPS.map((gr) => xGroup(gr, o.none ? { group: "-" } : o, st)).join("")}
      </ul>
      <button type="button" class="imp-raw-btn exc-what-btn" aria-expanded="${!!o.what}" aria-controls="exc-what-${st}">${ic("chevron-right", "imp-caret")}What goes in the file</button>
      <div class="exc-what" id="exc-what-${st}"${o.what ? "" : " hidden"}>
        <div><p class="exc-what-h">${ic("circle-check")}In it</p><p>Each connection's settings as Edit connection shows them: host, port, user, database or file path, group, colour, security level, Options, SSL and TLS, SSH tunnel settings.</p></div>
        <div><p class="exc-what-h exc-what-h--out">${ic("circle-slash")}Not in it</p><p>Query history, saved queries, open tabs, diagram layouts, the app passphrase, SSH host keys. Files a path points at stay where they are: only the path goes.</p></div>
      </div>
      <div class="exc-secret">
        <label class="exc-sw" for="exc-sw-${st}"><span class="exc-sw-text"><strong>Put passwords in the file</strong><span class="exc-sw-desc">${o.pass ? `${secrets} password${secrets > 1 ? "s" : ""}${o.group ? "" : ` and ${SSH_SECRETS} SSH key passphrase`} from the keychain, locked with a passphrase you pick.` : "Off: only the settings go. Whoever imports types each password at its first connect."}</span></span><input id="exc-sw-${st}" class="switch" type="checkbox" role="switch"${o.pass ? " checked" : ""}${n ? "" : " disabled"}></label>${o.pass ? `
        <div class="exc-pass">${pf(`exc-p1-${st}`, "Passphrase for this file", "new-password", o.match ? "correct-horse" : "", false)}${pf(`exc-p2-${st}`, "Type it again", "new-password", o.match === "ok" ? "correct-horse" : o.match === "bad" ? "correct-hose" : "", o.match === "bad")}
          ${o.match ? `<p class="auth-match auth-match--${o.match}">${ic(o.match === "ok" ? "circle-check" : "circle-alert")}${o.match === "ok" ? "They match" : "They don't match"}</p>` : ""}
          <p class="exc-warn">${ic("info")}<span>Not your ypacapy passphrase. ypacapy keeps no copy of this one: lose it and the passwords in the file can't be opened. The settings still import.</span></p>
        </div>` : ""}
      </div>
      <footer class="imp-foot">
        <p class="exc-foot-note">${o.pass ? `${ic("lock")}Passwords locked with AES-256` : `${ic("lock-open")}No password leaves the keychain`}</p>
        <span class="imp-gap"></span>
        <button type="button" class="btn" data-xp-go="entry">Cancel</button>
        <button type="button" class="btn btn--primary exc-go" data-xp-go="x-done"${ready ? "" : " disabled"}>${ic("download")}<span class="exc-go-l">${n ? `Export ${n} connection${n > 1 ? "s" : ""}…` : "Export…"}</span></button>
      </footer>
    </div>`;
};

// ---------- Import ----------
// lock: "locked" (asks), "wrong", "open", "skip" (without passwords), "plain" (a file with no passwords)
const FLAG = {
  dupe: (name) => `<span class="imp-flag">${ic("copy")}Already on Home as ${name}: same host, port, database and user. Tick it to add ${name} copy.</span>`,
  nofile: () => `<span class="imp-flag imp-flag--warn">${ic("circle-alert")}This file isn't on this Mac. The pencil points it elsewhere.</span>`,
  nokey: () => `<span class="imp-flag imp-flag--warn">${ic("circle-alert")}SSH key file ~/.ssh/id_cms isn't on this Mac.</span>`,
  strict: () => `<span class="imp-flag">${ic("shield")}Strict. This Mac has no app passphrase yet, so it asks as Low does until you set one in Settings › Security.</span>`,
};
const iRow = ([g, [name, engine, n, where, pass, ssh, flag]], lock, st) => {
  const on = flag !== "dupe";
  const pw = !pass ? '<span class="imp-pass imp-pass--none">No password</span>'
    : lock === "open" ? `<span class="imp-pass">Password <span class="imp-sec" data-secret="${esc(PASS[name])}">${SEC}</span><button type="button" class="imp-eye" aria-label="Show the password for ${name}" aria-pressed="false" data-imp-eye>${ic("eye")}</button></span>`
    : lock === "skip" || lock === "plain" ? '<span class="imp-pass imp-pass--none">Password not in the file: asked at the first connect</span>'
    : `<span class="imp-pass exc-locked">${ic("lock")}Password, locked</span>`;
  return `
        <li class="imp-row"${flag === "dupe" ? ' data-flag="dupe"' : ""}>
          ${check(`i-${st}-${name}`, on)}
          <span class="proj-tile imp-tile" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engIco(engine, 18)}</span>
          <div class="imp-main">
            <label class="imp-name" for="i-${st}-${name}">${name}<span class="imp-eng">${ENG[engine]}</span></label>
            <code class="imp-where">${esc(where)}</code>
            <p class="imp-meta">${pw}<span class="imp-why">${g ? `Into ${g}${g === "Staging" ? ", a new group" : ""}` : "Ungrouped"}${ssh ? `, SSH through ${ssh}` : ""}</span></p>${flag ? `
            ${FLAG[flag](name)}` : ""}
          </div>
          <button type="button" class="icon-btn imp-review" data-href="./connect.html" aria-label="Review and edit ${name}" title="Review and edit">${ic("pencil")}</button>
        </li>`;
};
const unlock = (lock, st) => lock === "locked" || lock === "wrong" ? `
      <form class="exc-unlock" novalidate>
        <p class="exc-unlock-h">${ic("lock")}<span><strong>The passwords in this file are locked.</strong> Type the passphrase it was exported with.</span></p>
        <div class="exc-unlock-row">${pf(`i-pass-${st}`, '<span class="sr-only">Passphrase for this file</span>', "off", lock === "wrong" ? "correct-hose" : "", lock === "wrong").replace('placeholder=" "', 'placeholder="Passphrase for this file"')}<button type="submit" class="btn exc-unlock-btn">${ic("lock-open")}Unlock</button></div>
        ${lock === "wrong" ? `<p class="auth-err" role="alert">${ic("circle-alert")}<span>That passphrase doesn't open this file.</span></p>` : ""}
        <button type="button" class="link exc-skip" data-xp-go="i-skip">Import without the passwords</button>
      </form>` : lock === "open" ? `
      <p class="exc-unlocked">${ic("lock-open")}Unlocked: ${SECRETS} passwords and ${SSH_SECRETS} SSH key passphrase. They go to this Mac's keychain when you import.</p>` : lock === "skip" ? `
      <p class="exc-unlocked exc-unlocked--skip">${ic("lock")}Passwords left locked in the file. Each one's asked for at its first connect.<button type="button" class="link" data-xp-go="i-locked">Unlock instead</button></p>` : "";
const iBlock = ([st, , o]) => {
  if (o.bad) return `
    <div class="exc-st" data-xp-st="${st}" hidden>
      <div class="auth-head"><span class="auth-badge">${ic("folder-input")}</span><div class="auth-head-text"><h2 id="exc-t-${st}">Import connections</h2><p class="exc-file">${ic("file-down")}${o.file}</p></div></div>
      ${o.bad === "newer" ? es({ size: "sm", tone: "match", icon: "circle-arrow-down", title: "This file is from a newer ypacapy", line: "It was exported by ypacapy 0.3.0, and this is 0.1.8. Update ypacapy, then import it again." })
        : es({ size: "sm", tone: "error", icon: "circle-x", title: "ypacapy can't read this file", line: "It imports .ypacapy files that ypacapy exported. Files from other apps have their own formats." })}
      <footer class="imp-foot"><span class="imp-gap"></span><button type="button" class="btn" data-xp-go="entry">Close</button>${o.bad === "bad" ? `<button type="button" class="btn btn--primary" data-xp-go="i-locked">${ic("file-down")}Pick another file…</button>` : ""}</footer>
    </div>`;
  const lock = o.lock, on = ALL.filter(([, c]) => c[6] !== "dupe").length;
  const lockedOut = lock === "locked" || lock === "wrong";
  return `
    <div class="exc-st" data-xp-st="${st}" hidden>
      <div class="auth-head"><span class="auth-badge">${ic("folder-input")}</span><div class="auth-head-text"><h2 id="exc-t-${st}">${ALL.length} connections in the file</h2><p class="exc-file">${ic("file-down")}${FILE}<span class="exc-file-meta">exported 18 Dec 2026, ypacapy 0.1.8</span><button type="button" class="link" data-xp-go="i-bad">Pick another file…</button></p></div></div>${unlock(lock, st)}
      <ul class="imp-list" aria-labelledby="exc-t-${st}">${ALL.map((r) => iRow(r, lock, st)).join("")}
      </ul>
      <footer class="imp-foot">
        <p class="exc-foot-note">${ic("key-round")}Passwords go to this Mac's keychain</p>
        <span class="imp-gap"></span>
        <button type="button" class="btn" data-xp-go="entry">Cancel</button>
        <button type="button" class="btn btn--primary imp-save" data-xp-go="i-done"${lockedOut ? " disabled" : ""}>${ic("folder-input")}<span class="imp-save-l" data-xp-skip="${lock === "skip" ? 1 : ""}">Import ${on} connection${on > 1 ? "s" : ""}${lock === "skip" ? " without passwords" : ""}</span></button>
      </footer>
    </div>`;
};

// ---------- the states ----------
const X = [
  ["x-all", "Export: all ticked, settings only", {}],
  ["x-what", "Export: what goes in the file", { what: 1 }],
  ["x-pass", "Export: passwords on, nothing typed", { pass: 1 }],
  ["x-match", "Export: passphrase typed twice", { pass: 1, match: "ok" }],
  ["x-mismatch", "Export: passphrases differ", { pass: 1, match: "bad" }],
  ["x-group", "Export: from Production's menu", { group: "Production" }],
  ["x-none", "Export: nothing ticked", { none: 1 }],
];
const I = [
  ["i-locked", "Import: passwords locked", { lock: "locked" }],
  ["i-wrong", "Import: wrong passphrase", { lock: "wrong" }],
  ["i-open", "Import: unlocked", { lock: "open" }],
  ["i-skip", "Import without the passwords", { lock: "skip" }],
  ["i-plain", "Import: a file with no passwords", { lock: "plain" }],
  ["i-bad", "Import: not a ypacapy file", { bad: "bad", file: "tableplus_connection_dump.tableplusconnection" }],
  ["i-newer", "Import: from a newer ypacapy", { bad: "newer", file: "connections-2027-03-02.ypacapy" }],
];
const STATES = [["entry", "Home: Import menu, Export"], ...X, ["x-done", "Exported: toast"], ...I, ["i-done", "Imported: toast"]];
// Exported: the toast names the file and opens its folder with the file picked out (Finder's reveal, Explorer's
// /select, the Linux file manager's folder). With a button in it, it stays 8 seconds, and while the pointer is on it.
const REVEAL = `<button type="button" class="exc-toast-btn">${ic("folder-open")}<span class="exc-pf exc-pf--mac">Show in Finder</span><span class="exc-pf exc-pf--windows">Show in Explorer</span><span class="exc-pf exc-pf--linux">Open folder</span></button>`;
const TOAST = {
  "x-done": `<span title="~/Desktop/${FILE}">Exported ${ALL.length} connections to Desktop</span>${REVEAL}`,
  "i-done": `<span>Imported ${ALL.length - 1} connections. shop_dev was already on Home.</span>`,
};

export const exportPages = () => ({
  "export.html": page({
    title: "ypacapy preview, export and import connections",
    desc: esc("Design preview of exporting connections to a .ypacapy file and importing them on another Mac: settings only by default, passwords only when locked with a passphrase for that file."),
    barHtml: bar("export", STATES.map(([k, l]) => [k, l])),
    body: `
<div class="app">${strip("home")}${header(false)}
</div>
<div class="backdrop exc-bd" hidden>
  <div class="dialog auth exc" role="dialog" aria-modal="true" aria-labelledby="exc-t-x-all">${X.map(xBlock).join("")}${I.map(iBlock).join("")}
  </div>
</div>
<script type="application/json" id="exc-toast-data">${JSON.stringify(TOAST)}</script>
<div class="toast exc-toast" role="status" id="exc-toast" hidden></div>`,
    script: js("page-export.js"),
  }),
});
