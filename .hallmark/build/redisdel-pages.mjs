// Build-time: the "delete every key in a Redis folder" proposal, redisdel.html. A folder in the Redis tree is a key
// prefix (config:app:), not a thing Redis has; its count is of the keys read so far. Its browser script is
// page-redisdel.js.
import { ic, esc, bar, page, js, es, more, app, tabsbar, aConfirm, aGuard, aSubject, aIco } from "./kit.mjs";

// What it proposes.
//   Where       A Redis prefix folder gets the "…" button and the right-click menu a key has: Copy prefix, then
//               Delete all keys (shredder, red). Nothing else on the folder changes; db0's own menu stays as it is.
//   What goes   Every key in db0 whose name starts with the prefix, read or not. The tree may have read only part of
//               db0, so the folder's count isn't the number that goes: the ask says how many were read and that the
//               rest of db0 is scanned too. A key named exactly config:app (no separator) isn't in the folder.
//   How         SCAN cursor MATCH <prefix>* COUNT <the connection's scan count, 1,000>, from 0 until the cursor is 0
//               again; each batch it finds goes in one UNLINK (DEL on a Redis older than 4.0, which has no UNLINK).
//               The *, ?, [ and \ in a prefix are escaped for MATCH, so sale[1]: matches only itself. Never KEYS.
//               UNLINK frees the memory off the main thread, so a big hash doesn't hold the server.
//   Asks        This ask first (like Delete key), then the write guard on Low and Strict, as for DEL. The guard's
//               kinds are UNLINK; Off asks nothing more. The passphrase works as it does for any write.
//   Running     Doesn't block: the folder spins, the sidebar's foot counts what's gone and has Stop. Stop ends after
//               the batch in flight; what's deleted stays deleted. A read-only connection is refused by the guard,
//               the same way Delete key is.
//   After       The deleted keys leave the tree's cache (merge, no rescan), folders left empty go, DBSIZE is read
//               again. A toast says how many went, and how many of them the tree hadn't read.
//   Errors      The first error stops it (NOPERM on an ACL user, READONLY on a replica, a lost connection): the foot
//               shows Redis's own words and how many went before it. Each command is in Console history as sent.

const CONN = "cache_prod", DB = "db0", PREFIX = "config:app:";
const STR = (n) => n.toLocaleString("en-US");

// the tree as the first SCAN read it: [folder, count, keys [suffix, type]], each folder's keys made up to its count
const mk = (stem, n, type) => Array.from({ length: n }, (_, i) => [`${stem}${String(i + 1).padStart(n > 99 ? 3 : 2, "0")}`, type]);
const SUBS = [
  ["billing:", [["webhook_secret", "string"]]],
  ["checkout:", mk("flag_", 30, "string")],
  ["dev.checkout-eu:", mk("flag_", 11, "string")],
  ["notifications:", mk("template_", 214, "hash")],
  ["search:", mk("synonyms_", 236, "set")],
];
const READ_TOTAL = 617, DBSIZE = 1204331;
// left after Stop (312 gone) and after the run (all of them, plus 818 the tree hadn't read)
const LEFT = { stopped: { "billing:": 0, "checkout:": 0, "dev.checkout-eu:": 0, "notifications:": 34, "search:": 146 } };

const TYPES = { string: ["STR", 1], hash: ["HASH", 4], set: ["SET", 3] };
const rtype = (t) => `<span class="rtype" style="--fg: var(--proj-${TYPES[t][1]}-fg); --bg: var(--proj-${TYPES[t][1]}-bg)" title="${t}">${TYPES[t][0]}</span>`;

// a prefix folder: the app's FolderRow, now with the "…" and right-click menu (data-row-menu names it)
const folder = (path, label, count, indent, open, prefix) => `        <div class="row" style="--indent:${indent}px" data-path="${path}" data-row-menu="folder-menu" data-prefix="${esc(prefix)}"><button type="button" class="row-main" data-group="${path}" aria-expanded="${open}">${ic("chevron-right", "caret")}${ic("folder", "folder")}<span class="name">${esc(label)}</span><span class="count" data-n>(${STR(count)})</span><span class="spinner" role="img" aria-label="Deleting" hidden></span></button>${more(label)}</div>`;
const leaf = (path, key, type, indent, folderPath, hidden) => `        <div class="row" style="--indent:${indent}px" data-path="${path}" data-key="${esc(key)}"${hidden ? " hidden" : ""}><button type="button" class="row-main" title="${esc(key)}">${rtype(type)}<span class="name">${esc(key.slice(folderPath.length))}</span></button>${more(key)}</div>`;

const tree = () => {
  const out = [];
  const db = `${DB}`;
  out.push(`        <div class="row collection" data-path="${db}"><button type="button" class="row-main" data-group="${db}" aria-expanded="true">${ic("chevron-right", "caret")}<span class="name">${DB}</span><span class="count" title="DBSIZE" data-dbsize>(${STR(DBSIZE)})</span></button>${more(DB)}</div>`);
  const cfg = `${db}/config:`, appP = `${cfg}/app:`;
  out.push(folder(cfg, "config:", 612, 16, true, "config:"));
  out.push(folder(appP, "app:", 492, 32, true, PREFIX).replace('class="row"', 'class="row" data-target'));
  for (const [sub, keys] of SUBS) {
    const p = `${appP}/${sub}`;
    out.push(folder(p, sub, keys.length, 48, false, PREFIX + sub).replace('class="row"', `class="row" data-sub="${sub}"`));
    keys.forEach(([k, t]) => out.push(leaf(`${p}/${k}`, PREFIX + sub + k, t, 72, PREFIX + sub, true)));
  }
  const flags = `${cfg}/flags:`;
  out.push(folder(flags, "flags:", 120, 32, false, "config:flags:"));
  mk("rollout_", 120, "string").forEach(([k, t]) => out.push(leaf(`${flags}/${k}`, `config:flags:${k}`, t, 56, "config:flags:", true)));
  out.push(folder(`${db}/session:`, "session:", 3, 16, false, "session:"));
  ["7f3a91c2", "8b04de17", "c1e6f09a"].forEach((k) => out.push(leaf(`${db}/session:/${k}`, `session:${k}`, "string", 40, "session:", true)));
  out.push(leaf(`${db}/feature_flags`, "feature_flags", "hash", 24, "", false));
  out.push(leaf(`${db}/maintenance`, "maintenance", "string", 24, "", false));
  return out.join("\n");
};

const side = `
    <aside class="sidebar" data-side="schema">
      <div class="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide"></div>
      <div class="side-head"><h2>Keys</h2></div>
      <div class="side-tools">
        <div class="search">${ic("search")}<input class="field" id="tree-filter" placeholder="Filter keys" aria-label="Filter keys" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--outline ttl-only" aria-pressed="false" title="Show only keys that expire" aria-label="Expiring keys only">${ic("timer")}</button>
        <button type="button" class="icon-btn icon-btn--outline" title="Scan again from the start" aria-label="Scan keys again">${ic("refresh-cw")}</button>
      </div>
      <div class="tree" id="tree">
${tree()}
        <div class="menu row-menu" id="folder-menu" role="menu" aria-label="Folder actions" hidden>
          <button type="button" role="menuitem">${ic("copy")}Copy prefix</button>
          <hr>
          <button type="button" role="menuitem" class="danger" data-rd-ask>${ic("shredder")}Delete all keys</button>
        </div>
        <div class="menu row-menu" id="row-menu" role="menu" aria-label="Key actions" hidden>
          <button type="button" role="menuitem">${ic("key")}Open key</button>
          <button type="button" role="menuitem">${ic("square-code")}New command on this key</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <button type="button" role="menuitem">${ic("info")}Info</button>
          <hr>
          <button type="button" role="menuitem" class="danger">${ic("shredder")}Delete key</button>
        </div>
      </div>
      <div class="side-foot">
        <div class="scan-more" data-foot="read"><span data-read>${READ_TOTAL} of ${STR(DBSIZE)} keys read</span><button type="button" class="link">Scan more</button></div>
        <div class="scan-more rd-run" data-foot="running" hidden><span class="spinner" role="img" aria-label="Deleting"></span><span>Deleting <code>${PREFIX}*</code>: <strong data-gone>0</strong> gone, about <span data-pct>0</span>% of ${DB} scanned</span><button type="button" class="link" data-rd-stop>Stop</button></div>
        <div class="scan-more rd-end" data-foot="stopped" hidden>${ic("circle-stop")}<span>Stopped. 312 keys under <code>${PREFIX}</code> are gone; the rest stay.</span></div>
        <div class="rd-err" data-foot="error" role="alert" hidden><strong>${ic("circle-alert")}Stopped at an error after 312 keys</strong><pre class="db-says"><span class="bad">NOPERM User app_ro has no permissions to run the 'unlink' command</span></pre><span class="rd-err-hint">The keys deleted before it stay deleted. The rest of <code>${PREFIX}</code> is as it was.</span></div>
      </div>
    </aside>`;

// the work area isn't part of this proposal: a key tab from elsewhere in db0, quiet
const TABS = [["key", "key", "feature_flags", "./key.html"], ["q1", "square-code", "Query 1", "./redis.html"]];
const work = `${tabsbar("key", ["q1"], { tabs: TABS, pinned: [], conn: CONN })}
      <div class="work-body">${es({ tone: "yet", icon: "key", title: "Right-click a folder in the tree", line: `Or click the … at its end. ${esc(PREFIX)} is the one this preview deletes.` })}</div>`;

// the ask: what goes, how it finds them, what stays. Two versions: the tree read all of db0, or only part of it.
const subject = aSubject(aIco("folder"), PREFIX, `SCAN MATCH ${PREFIX}*, then UNLINK`, true);
const ask = (k, effects) => `<div class="rd-bd" data-rd="${k}" hidden>${aConfirm({
  tone: "danger", icon: "folder-minus", title: `Delete every key under ${PREFIX}?`,
  sub: `Capy scans ${DB} on ${CONN} for <code>${PREFIX}*</code> and deletes what it finds, 1,000 at a time.`,
  subject, effects, final: true, label: "Delete all keys" })}</div>`;
const asks = ask("ask", [
  ["off", "key", "The 492 keys read so far", "go, in 5 folders"],
  ["off", "scan-search", `Any other key starting ${PREFIX}`, `goes too. The tree has read ${READ_TOTAL} of ${STR(DBSIZE)} keys`],
  ["keep", "folder", `Keys outside ${PREFIX}`, "stay"],
]) + ask("ask-all", [
  ["off", "key", "All 492 keys", "go, in 5 folders"],
  ["keep", "folder", `Keys outside ${PREFIX}`, "stay"],
]);

// then the write guard, as for DEL: Low asks, Strict asks for the passphrase
const CMD = `SCAN 0 MATCH ${PREFIX}* COUNT 1000\nUNLINK <each batch it finds>`;
const G = { conn: CONN, tone: "danger", icon: "shredder", sub: `It deletes keys on ${CONN}, ${DB}.`, kinds: ["UNLINK"], cmd: CMD, final: true, label: "Delete all keys" };
const guards = `<div class="rd-bd" data-rd="guard" hidden>${aGuard(G)}</div><div class="rd-bd" data-rd="strict" hidden>${aGuard({ ...G, verify: true, touch: true })}</div>`;

const STATES = [
  ["menu", "Folder menu: Delete all keys"],
  ["ask", "Ask: db0 only partly read"], ["ask-all", "Ask: every key read"],
  ["guard", "Guard asks (Low)"], ["strict", "Guard asks for the passphrase (Strict)"],
  ["running", "Deleting: counts in the foot, Stop"], ["stopped", "Stopped after 312"],
  ["error", "NOPERM after 312"], ["done", "Done: 1,310 gone, folder gone"],
];

export const redisdelPages = ({ conns }) => ({
  "redisdel.html": page({
    title: "ypacapy preview, delete a Redis folder",
    desc: esc("Design preview of deleting every key under a Redis key prefix in ypacapy: from the folder's menu, found with SCAN, deleted with UNLINK in batches, with Stop."),
    barHtml: bar("redisdel", STATES),
    body: app({ current: CONN, conns, side, work, overlay: asks + guards + `<div class="toast" role="status" id="rd-toast" hidden></div>` + `<script type="application/json" id="rd-data">${JSON.stringify({ LEFT, PREFIX })}</script>` }),
    script: js("page-redisdel.js"),
  }),
});
