// Build-time: the DuckDB driver proposal, driver.html. DuckDB leaves the app: it runs in a helper program of its own,
// downloaded the first time a .duckdb connection needs it. Its browser script is page-driver.js.
import { ic, esc, ob, es, kb, c, th, tr, sel, app, tabsbar, schemaSide, group, item, schemaRow, foldBtn, resActions, runGroup, bar, page, js, engIco, CONNS, K, TB, MF, MN, MC, IND } from "./kit.mjs";

// What it proposes. Written notes, not code: nothing is built before the owner approves this preview.
//   Why         cargo bloat on v0.1.8 (2026-12-15): libduckdb_sys is 19.6 MiB of the app's 45.0 MiB of code, and most of
//               the 9.7 MiB [Unknown] is DuckDB's C++ too. Its features (parquet, json) are about 1.5 MiB of that, and
//               build flags already compile it for size, so only moving it out takes the weight off the app.
//   The helper  A small program, ypacapy-duckdb, built from the same repo in its own Cargo workspace with the duckdb
//               crate (bundled, parquet, json) and the same release profile. The app's Cargo.toml drops duckdb.
//   Talking     The app starts one helper per DuckDB connection (one file each) and talks over its stdin and stdout,
//               one JSON message a line: open, query, cancel, catalog, close. A thread in the helper keeps reading
//               stdin while a query runs, so cancel calls DuckDB's interrupt as today. Each message carries the
//               protocol version; a helper that doesn't match is updated before it's used.
//   What stays  Everything DuckDB does today: types as sent, Parquet and CSV reads, progress, Cancel, Read only,
//               extensions only when asked, grid edits, the column editor, ERD, DDL, CSV import. The write guard
//               stays in the app (sqlparser), so it asks before a statement ever reaches the helper.
//   Download    From the app's own GitHub release: ypacapy-duckdb-<driver id>-<target>.tar.gz, signed
//               with the updater's key and checked with it before anything is unpacked. A file that fails the check
//               is deleted. Unpacked to ~/Library/Application Support/ypacapy/drivers/duckdb/<version>/ (macOS),
//               signed and notarized like the app.
//   When        Only when asked: Install on the connection, or in Settings > Drivers. Never on its own, never at launch.
//   Updates     No driver version to keep (owner, 2026-12-15): its id is a hash of its source (drivers/fingerprint.rs),
//               which the app's build and the driver's both compute. An app release that doesn't touch the driver has
//               the same id and keeps the one installed. When the source changed, "Update with ypacapy" (on) fetches it after the
//               app update; off, the first DuckDB connection after the update says so and updates it then.
//   A crash     Takes down only that connection's helper. ypacapy stays up, the tab keeps its SQL, the query's
//               uncommitted work is gone (DuckDB rolls it back on the next open). Start DuckDB again respawns it.
//   Dev         bun tauri dev uses YPACAPY_DUCKDB_DRIVER=<path to a local build>, so no download while developing.
//   CI          release.yml builds the helper per target, signs and notarizes it, uploads it next to the app.
//   Size        About 20 MB on disk once installed; the real number comes from the release asset. The app gets
//               about 20 to 30 MB smaller. Numbers on this page are the preview's.
//   Open        Install from a file (an offline Mac) is left out for now. Settings > Data on this Mac's Network row
//               adds "and the DuckDB driver".

const CONN = "funnels.duckdb";
const VER = "0.1.8";
const DUCK = "2.0.1";
const DIR = "~/Library/Application Support/ypacapy/drivers/duckdb";
// the install folder is the driver's id, a hash of its source, not a version
const ID = "3f2a9c1e00d4b7a8";
const ASSET = `ypacapy-duckdb-${ID}-aarch64-apple-darwin.tar.gz`;

const SQL = [MC("-- Last week's traffic, by day and country"), `${K("select")} day, country, sum(sessions) ${K("as")} sessions, sum(revenue) ${K("as")} revenue`, `${K("from")} ${TB("daily_traffic")}`, `${K("where")} day &gt;= ${MF("current_date")} - ${MN("7")}`, `${K("group by")} ${K("all")} ${K("order by")} day ${K("desc")}, sessions ${K("desc")};`];
const COUNTRIES = ["ID", "SG", "MY", "TH", "VN", "PH"];
const ROWS = Array.from({ length: 16 }, (_, i) => {
  const s = [48211, 12904, 9877, 6420][i % 4] - i * 311;
  return [`2026-12-${String(14 - Math.floor(i / 4)).padStart(2, "0")}`, COUNTRIES[(i * 5) % 6], s, Math.round(s * [3.41, 5.92, 4.07, 2.66][i % 4] * 100) / 100];
});
const grid = `
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 1">
              <table class="grid"><thead><tr>${th("day", "date")}${th("country", "varchar")}${th("sessions", "hugeint", { num: 1 })}${th("revenue", "decimal(38,2)", { num: 1 })}</tr></thead><tbody>
${ROWS.map((r, i) => tr(i, [`<td class="ts" data-full="${r[0]}"><span class="d">${r[0]}</span></td>`, c.text(r[1]), c.num(r[2]), c.num(r[3], true)])).join("\n")}
              </tbody></table>
            </div>`;

const st = (when, inner) => `          <div class="state" data-drv="${when}" hidden>${inner}</div>`;
const prog = (id, label, p) => `<span class="ch-prog" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" id="${id}" style="--p: ${p / 100}"><i></i></span>`;
const box = (title, hint, says, actions) => `<div class="error-box"><strong>${title}</strong><span class="hint-line">${hint}</span>${says ? `<pre class="db-says"><span class="bad">${says}</span></pre>` : ""}<div class="actions">${actions}</div></div>`;
const installBtn = (label = "Install DuckDB") => `<button type="button" class="btn btn--primary" data-drv-install>${ic("download")}${label}</button>`;

const work = `${tabsbar("q1", ["q1"], { tabs: [["q1", "square-code", "Query 1", "./driver.html"]], pinned: [], conn: CONN })}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-duckdb">DUCK</span><strong>${CONN}</strong><span class="sep">/</span>${sel("Schema", ["main", "staging"])}</div></div>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Last week by country</button><span class="path">Saved queries / Traffic</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor"><pre class="code" tabindex="0" aria-label="SQL editor, Query 1">${SQL.map((l, i) => `<span class="l${i === SQL.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre></div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" aria-pressed="true">Results<span class="n" id="drv-n" hidden>16</span></button>
            <span class="push meta" id="drv-meta" hidden><span class="ok">OK</span><span class="dim">38&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${st("missing", es({ icon: "package", title: "DuckDB isn't installed yet", line: `DuckDB comes as a separate download, so ypacapy stays small if you never open ${ob(".duckdb")} files. Install it once and every DuckDB connection uses it.`, keys: [["Download", "About 20 MB"], ["Checked", "With ypacapy's signing key, before it's unpacked"], ["Goes to", `<span class="set-path">${DIR}</span>`]], actions: `${installBtn()}<button type="button" class="btn" data-drv-settings>${ic("settings-2")}Open Drivers settings</button>` }))}
${st("downloading", `<div class="empty"><span class="spinner"></span><strong>Downloading DuckDB</strong><span class="ch-read" id="drv-dl-read">42%, 8.4 of 20 MB. Other connections keep working.</span>${prog("drv-dl", "Downloaded", 42)}<button type="button" class="btn" data-drv-to="missing">Cancel</button></div>`)}
${st("verifying", `<div class="empty"><span class="spinner"></span><strong>Checking DuckDB's signature</strong><span>Downloaded. Unpacking once the signature checks out.</span></div>`)}
${st("updating", `<div class="empty"><span class="spinner"></span><strong>Updating DuckDB to match ypacapy ${VER}</strong><span class="ch-read">61%, 12.2 of 20 MB. The driver from 0.1.7 stays until this one's in.</span>${prog("drv-up", "Downloaded", 61)}</div>`)}
${st("failed", box("Couldn't download DuckDB", "Nothing was installed. Check the connection to GitHub and try again.", `error sending request for url (https://github.com/jimmyfish/ypacapy/releases/download/v${VER}/${ASSET})`, `<button type="button" class="btn" data-drv-install>${ic("refresh-cw")}Try again</button>`))}
${st("badsig", box("The download didn't pass the signature check", "ypacapy deleted it and installed nothing. It may have been cut short or changed on the way. Try again; if it fails twice, tell us on GitHub.", "", `<button type="button" class="btn" data-drv-install>${ic("refresh-cw")}Try again</button>`))}
${st("ready", grid)}
${st("crashed", box("DuckDB stopped", `The DuckDB driver quit while this query ran. ypacapy is fine and the query is still in the editor. Nothing this query changed was committed.`, `The DuckDB driver quit: signal 11 (SIGSEGV)`, `<button type="button" class="btn btn--primary" data-drv-to="ready">${ic("refresh-cw")}Start DuckDB again</button>`))}
        </section>
      </div>`;

// the tree waits for the helper: nothing to read until DuckDB runs
const TREE = `
<div data-drv-tree>
${schemaRow("main", "main", 5, 0, true, false)}
${group("main/tables", "Tables", 5, 16, true)}
${[["events", "12.4M"], ["sessions", "3.1M"], ["daily_traffic", "41k"], ["users", "210k"], ["countries", "250"]].map(([n, e]) => item(`main/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${schemaRow("staging", "staging", 3, 0, false, false)}
</div>
<div data-drv-notree hidden>${es({ size: "sm", icon: "package", title: "No tables yet", line: "They show once DuckDB is installed and running." })}</div>
`;

// Settings > Drivers: a new pane under Global. The other panes are settings.html's; their buttons go there.
const setItem = (label, desc, ctl, forId) => `
              <div class="set-item">
                <div class="set-text">${forId ? `<label for="${forId}">${label}</label>` : `<span class="set-label">${label}</span>`}${desc ? `<span class="desc">${desc}</span>` : ""}</div>
                <div class="set-ctl">${ctl}</div>
              </div>`;
const NAV = [["appearance", "type", "Appearance"], ["queries", "terminal", "Queries"], ["console", "square-terminal", "Console history"], ["security", "shield-check", "Security"], ["data", "lock", "Data on this Mac"], ["drivers", "package", "Drivers"], ["updates", "circle-arrow-down", "Updates"]];
const pill = (cls, icon, t) => `<span class="upd-pill ${cls}">${icon ? ic(icon, icon === "loader-circle" ? "upd-spin" : "") : ""}${t}</span>`;
// Drivers is a list that grows: one row per driver, its details folded under it. A row's summary (name, what's
// installed, its pill or action) stays on one line; the caret opens Location, Update with ypacapy and Remove inside
// the same card. A driver that isn't installed has nothing to open, so its caret is gone (the space stays, so the
// names line up).
const variant = (k, html) => `<span data-set-drv="${k}" hidden>${html}</span>`;
const drvRow = `
          <section class="drv" aria-label="DuckDB driver">
            <div class="set-item drv-head">
              <button type="button" class="drv-toggle" id="drv-duck-t" aria-expanded="false" aria-controls="drv-duck-body">${ic("chevron-right", "drv-caret")}${engIco("duckdb", 18)}<span class="set-text"><span class="set-label">DuckDB</span><span class="desc">${variant("none", "Not installed. About 20 MB.")}${variant("downloading", "Downloading, 8.4 of 20 MB")}${variant("installed", `DuckDB ${DUCK}, from ypacapy ${VER}. 21 MB on disk.`)}${variant("update", `From ypacapy 0.1.7. ypacapy ${VER} needs a newer one.`)}</span></span></button>
              <div class="set-ctl">${variant("none", installBtn("Install"))}${variant("downloading", `<span class="drv-prog">${prog("drv-set-dl", "Downloaded", 42)}<span class="drv-pct">42%</span></span><button type="button" class="btn" data-drv-to="set-none">Cancel</button>`)}${variant("installed", pill("ok", "circle-check", "Installed"))}${variant("update", `<button type="button" class="btn btn--primary" data-drv-to="set-installed">${ic("download")}Update</button>`)}</div>
            </div>
            <div class="drv-body" id="drv-duck-body" role="group" aria-labelledby="drv-duck-t" hidden>${setItem("Location", `<span class="set-path" title="${DIR}/${ID}">${DIR}/${ID}</span>`, `<button type="button" class="btn">${ic("folder-open")}Show in Finder</button>`).replace('class="set-item"', 'class="set-item set-item--sub"')}${setItem("Update with ypacapy", "Fetches the matching driver along with each ypacapy update", `<input id="drv-auto" class="switch" type="checkbox" role="switch" checked>`, "drv-auto").replace('class="set-item"', 'class="set-item set-item--sub"')}${setItem("Remove DuckDB", "Closes your DuckDB connections. You can reinstall it.", `<button type="button" class="btn" data-drv-to="set-none">Remove</button>`).replace('class="set-item"', 'class="set-item set-item--sub"')}
            </div>
          </section>`;
const settings = `
<div class="backdrop" id="drv-set" hidden>
  <div class="dialog wide set-dlg" role="dialog" aria-modal="true" aria-labelledby="set-t">
    <div class="sh-head">
      <span class="sh-tile">${ic("settings-2")}</span>
      <div class="sh-title"><h2 id="set-t">Settings</h2></div>
      <button type="button" class="icon-btn sh-close" aria-label="Close" title="Close  Esc" data-drv-close>${ic("x")}</button>
    </div>
    <div class="vars settings">
      <ul>
        <li class="group">Global</li>
${NAV.map(([k, i, l]) => `        <li><button type="button"${k === "drivers" ? ' aria-current="true"' : ` data-href="./settings.html?show=${k}"`}>${ic(i)}${l}</button></li>`).join("\n")}
      </ul>
      <div class="set-pane" data-pane="drivers">
        <h3>Drivers</h3>
        <p class="pane-note">Engines too big to ship in everyone's copy of ypacapy. Each one is a separate download, the first time you ask for it.</p>
        <div class="set-list drv-list">${drvRow}
        </div>
      </div>
      </div>
    </div>
  </div>
</div>`;

const STATES = [
  ["missing", "Connect: DuckDB not installed"], ["downloading", "Downloading"], ["verifying", "Checking the signature"],
  ["ready", "Installed, query runs"], ["failed", "Download failed"], ["badsig", "Signature check failed"],
  ["updating", "After a ypacapy update"], ["crashed", "The driver crashed"],
  ["set-none", "Settings: not installed"], ["set-downloading", "Settings: downloading"], ["set-installed", "Settings: installed, folded"], ["set-open", "Settings: installed, open"], ["set-update", "Settings: update waiting"],
];

export const driverPages = ({ historySide, savedSide }) => ({
  "driver.html": page({
    title: "ypacapy preview, DuckDB driver",
    desc: esc("Design preview of DuckDB as a driver downloaded on first use: installed from the connection or Settings > Drivers, signature checked, updated with ypacapy, and a crash that takes down only the driver."),
    barHtml: bar("driver", STATES),
    body: app({ current: CONN, conns: [CONNS[0], [CONN, "hard-drive", 5, "duckdb"]], side: schemaSide("", { tree: TREE }) + historySide + savedSide, work, overlay: settings + `<div class="toast" role="status" id="drv-toast" hidden></div>` }),
    script: js("page-driver.js"),
  }),
});
