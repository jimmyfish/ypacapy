// Build-time helpers shared by build.mjs and each engine's <engine>-pages.mjs: the icon sprite, cells and column heads,
// empty states, the app shell (strip, rail, tabs, sidebars), the asks, the preview bar and page(). Not a page script:
// page-*.js and common.js run in the browser; this runs in node when build.mjs does.
import fs from "node:fs";
import vm from "node:vm";
import { CAPY_GLYPH } from "./capy-glyphs.mjs";
// this folder: common.js, the page scripts and the CSS sources are read from here
export const SP = new URL(".", import.meta.url).pathname;

// ---------- icons: Lucide nodes, read as text from lucide-react's icon files ----------
// icon nodes are read as text from ypacapy's own lucide-react (the version in package.json, as the app)
const LUCIDE = process.env.LUCIDE_ICONS || new URL("../../node_modules/lucide-react/dist/esm/icons", import.meta.url).pathname;
const LUCIDE_VERSION = JSON.parse(fs.readFileSync(new URL("../../node_modules/lucide-react/package.json", import.meta.url), "utf8")).version;
const ICONS = ["plug-zap", "database", "list-tree", "history", "bookmark", "house", "server", "hard-drive", "x", "plus", "settings-2", "search", "refresh-cw",
  "ellipsis", "ellipsis-vertical", "shredder", "chevron-down", "chevron-right", "chevron-left", "folder", "eye", "square-function", "table-2", "square-code", "panel-left-close", "panel-left-open",
  "columns-2", "play", "circle-check", "copy", "download", "circle-alert", "key-round", "key", "link", "folder-open", "type", "terminal",
  "lock", "lock-open", "type", "hash", "calendar-clock", "toggle-left", "braces", "arrow-up-down", "arrow-up", "arrow-down", "minus", "columns-3", "shield-check", "shield", "shield-off", "fingerprint", "check", "wand-sparkles", "file-plus", "pencil", "folder-input", "folder-minus", "folder-plus", "pin", "pin-off",
  "circle-arrow-down", "loader-circle", "triangle-alert", "external-link", "github", "circle-dot", "copy", "leaf", "hand-heart", "brackets", "id-card", "info", "table-properties", "file-check", "timer",
  "network", "zoom-in", "zoom-out", "maximize", "undo-2", "locate", "list-checks", "eye-off", "save", "image", "file-code", "file-down", "arrow-right", "arrow-left", "chevrons-up-down", "chevrons-down-up", "circle-plus", "copy-plus", "sliders-horizontal", "rotate-ccw", "funnel", "unplug",
  "search-x", "timer-off", "inbox", "circle-slash", "message-square-text", "chevrons-left", "rows-3", "unlink", "circle-stop", "activity", "copy-x", "arrow-right-to-line", "arrow-left-to-line", "chevron-up", "square-terminal", "radio", "circle-x", "layers", "clock", "scan-search", "move-up-right", "camera", "book-open", "clipboard-paste", "clipboard-x", "clipboard-check", "package", "code-xml"];
// Lucide 1.x renamed fingerprint; the old name is what the pages use
const RENAMED = { fingerprint: "fingerprint-pattern" };
// Lucide 1.x has no brand icons: GitHub's mark as lucide-react 0.460.0 drew it (ISC), the same as src/components/Icon.tsx
const CUSTOM = {
  github: `<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>`,
};
// every name the sprite carries, once (icon-packs.mjs maps each one onto the proposed packs)
export const ICON_NAMES = [...new Set(ICONS)];
const symbol = (name) => `  <symbol id="i-${name}" viewBox="0 0 24 24">${lucideBody(name)}</symbol>`;
export function lucideBody(name) {
  if (CUSTOM[name]) return CUSTOM[name];
  let src = fs.readFileSync(`${LUCIDE}/${RENAMED[name] ?? name}.mjs`, "utf8");
  // an old name kept as an alias re-exports the renamed icon's file (history → rotate-ccw-clock)
  for (let m; (m = src.match(/export \{ default \} from '\.\/([\w-]+)\.mjs'/)); ) src = fs.readFileSync(`${LUCIDE}/${m[1]}.mjs`, "utf8");
  // lucide-react 1.x: const __iconData = { name, size, node: [[tag, attrs], …], aliases }
  const start = src.indexOf("node: [");
  const body = src.slice(start, src.indexOf("aliases:", start) > 0 ? src.indexOf("aliases:", start) : src.indexOf("};", start));
  const els = [...body.matchAll(/\[\s*"(\w+)",\s*\{([^}]*)\}\s*\]/g)].map(([, tag, attrs]) =>
    `<${tag} ${[...attrs.matchAll(/(\w+):\s*"([^"]*)"/g)].filter(([, k]) => k !== "key").map(([, k, v]) => `${k}="${v}"`).join(" ")}/>`).join("");
  if (start < 0 || !els) throw new Error(`no nodes for ${name}`);
  return els;
}
const SPRITE = `<!-- icons: Lucide v${LUCIDE_VERSION} (ISC), inlined from lucide-react's icon nodes -->
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
${ICON_NAMES.map(symbol).join("\n")}
</svg>`;
export const ic = (n, cls = "") => `<svg aria-hidden="true" class="ico${cls ? " " + cls : ""}"><use href="#i-${n}"/></svg>`;

// ---------- sample data ----------
export const money = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const tr = (i, cells, sel) => `<tr${sel ? ' aria-selected="true"' : ""}>${cells.join("")}</tr>`;
export const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
// empty states (src/components/EmptyState.tsx): one family, used by every page and the empty-state gallery
export const kb = (k) => `<kbd>${k}</kbd>`;
export const ob = (n) => `<code class="es-obj">${esc(n)}</code>`;
export const qc = (q, label = "Clear the filter") => `<span class="es-q"><code>${esc(q)}</code><button type="button" class="es-q-x" aria-label="${label}" title="${label}">${ic("x")}</button></span>`;
export const es = ({ tone = "yet", icon, art = "", title, line = "", keys, actions = "", size = "", extra = "", titleId = "" }) =>
  `<div class="es${size ? ` es--${size}` : ""}" data-tone="${tone}">${art || `<span class="es-mark" aria-hidden="true"><i></i><i></i>${ic(icon)}</span>`}<strong class="es-title"${titleId ? ` id="${titleId}"` : ""}>${title}</strong>${line ? `<p class="es-line">${line}</p>` : ""}${extra}${keys ? `<dl class="es-keys">${keys.map(([k, d]) => `<div><dt>${k}</dt><dd>${d}</dd></div>`).join("")}</dl>` : ""}${actions ? `<div class="es-actions">${actions}</div>` : ""}</div>`;
export const esRow = (icon, title, line = "") => `<div class="es-row">${ic(icon)}<p><strong>${title}</strong>${line ? ` ${line}` : ""}</p></div>`;
// a chip whose text the page script fills, and whose × the script wires: a filter typed live
export const qcLive = (idQ, idX, label = "Clear the filter", q = "") => `<span class="es-q"><code id="${idQ}">${esc(q)}</code><button type="button" class="es-q-x" id="${idX}" aria-label="${label}" title="${label}">${ic("x")}</button></span>`;
export const esHist = (conn) => es({ size: "sm", icon: "history", title: `No queries on ${ob(conn)} yet`, line: "Each query you run is kept here, on this Mac." });
export const esTree = (line) => `<div id="tree-empty" hidden>${es({ size: "sm", tone: "match", icon: "search-x", title: `Nothing matches ${qcLive("tree-empty-q", "tree-clear")}`, line })}</div>`;
// cells read by their type: the value is what the result set carries; nothing else is fetched
export const NULLC = (cls = "") => `<td class="null${cls}"><span class="null-pill">null</span></td>`;
export const jsonHtml = (o) => "{ " + Object.entries(o).map(([k, v]) => `<span class="jk">"${esc(k)}"</span>: ${v === null ? '<span class="jn">null</span>' : typeof v === "string" ? `<span class="js">"${esc(v)}"</span>` : `<span class="jn">${v}</span>`}`).join(", ") + " }";
export const c = {
  text: (v) => (v === null ? NULLC() : `<td>${esc(v)}</td>`),
  num: (v, frac) => (v === null ? NULLC(" num") : `<td class="num">${frac ? money(v) : v.toLocaleString("en-US")}</td>`),
  id: (v) => `<td class="num">${v}</td>`,
  ts: (v) => {
    if (v === null) return NULLC();
    const [d, t] = v.split(" ");
    return `<td class="ts" data-full="${v}"><span class="d">${d}</span> <span class="t">${t.slice(0, 8)}</span><span class="tz">${t.slice(8)}</span></td>`;
  },
  // booleans as words: true green, false Alizarin (an icon for one and a word for the other read as two kinds of value)
  bool: (v) => (v === null ? NULLC() : `<td class="bool" data-full="${v}"><span class="${v ? "yes" : "no"}">${v ? "True" : "False"}</span></td>`),
  json: (o) => (o === null ? NULLC() : `<td class="json" data-full="${esc(JSON.stringify(o))}">${jsonHtml(o)}</td>`),
};
// BSON types (MongoDB) read the same way: numbers, dates, booleans; objectId gets an id card (the key glyph is the primary-key mark), object braces, array brackets
export const TYPE_ICON = (type) => {
  // each engine's type names to a few families, in order: each rewrite reads the one before's result
  const NAMES = [
    [/^[^(]*\[\]$/, "array("], // PostgreSQL's int[]
    [/^(NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE|INTEGER)\b.*/, "int"], // Oracle
    [/^(DATE|TIMESTAMP)\b.*/, "timestamp"], // Oracle
    [/^(struct|map)\(/, "object("], // DuckDB
    [/^(Nullable|LowCardinality)\((.*)\)$/, "$2"], // ClickHouse's wrappers, then its own names
    [/^(U?Int\d+|Float\d+|Decimal)\b.*/, "int"],
    [/^DateTime64|^DateTime|^Date32|^Date$/, "timestamp"],
    [/^Array\(/, "array("],
    [/^(Map|Tuple)\(/, "object("],
    [/^UUID$/, "uniqueidentifier"],
    [/^Bool$/, "bool"],
  ];
  // a family's glyph: the first that matches
  const ICONS = [
    [/^objectId/, "id-card"],
    [/^object/, "braces"],
    [/^array/, "brackets"],
    [/^uniqueidentifier/, "id-card"],
    [/^(int|numeric|float|real|double|decimal|serial|hugeint|uhugeint|ubigint|uinteger|usmallint|utinyint|bigint|smallint|tinyint|money)/, "hash"],
    [/timestamp|^date|^time|^smalldatetime/, "calendar-clock"],
    [/^(bool|bit$)/, "toggle-left"],
    [/^json/, "braces"],
  ];
  const t = NAMES.reduce((s, [re, to]) => s.replace(re, to), type);
  return ICONS.find(([re]) => re.test(t))?.[1] ?? "type";
};
// a column head: type glyph, name, a key mark when the catalog says so (table views only), the sort control; the type under it
// an enum (o.enum) gets the one-of glyph: its type is the enum's own name, so the name alone can't tell
export const th = (name, type, o = {}) => `<th scope="col"${o.num ? ' class="num"' : ""}${o.enum ? " data-enum" : ""} aria-sort="none"><button type="button" class="th-btn" title="Sort the rows on screen">${ic(o.enum ? "circle-dot" : TYPE_ICON(type), "t-ico")}<span class="col-name">${name}</span>${o.key ? `<span class="col-key" title="${o.key}">${ic(o.key === "Primary key" ? "key-round" : "link", "k-ico")}</span>` : ""}${ic("arrow-up-down", "sort-ico")}</button><span class="col-type">${type}</span></th>`;
// no row-number column: a number beside the rows read as a value (next to id, it read as the id). The inspector says which row.
export const ROWHEAD = "";
// one result state of a query tab, shown by the page script when its data-when (and o: data-for, data-set…) matches
export const STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
export const inspector = (col, type, row, value) => `
            <div class="inspector" aria-live="polite">
              <div class="ins-where"><span class="ins-col">${col}</span><span class="ins-type">${type}</span><span class="ins-row">row ${row}</span></div>
              <div class="ins-value">${value}</div>
              <button type="button" class="icon-btn ins-copy" title="Copy value" aria-label="Copy value">${ic("copy")}</button>
            </div>`;

// ---------- shell: title strip, rail, panel ----------
// where a connection opens: MongoDB on a collection, Redis on its console, SQL engines on the query tab
export const openHref = (engine) => `./${{ mongo: "collection", redis: "redis", elasticsearch: "elastic", opensearch: "elastic", mssql: "mssql", oracle: "oracle", cockroach: "cockroach", supabase: "supabase", clickhouse: "clickhouse", duckdb: "duckdb", cassandra: "cassandra", dynamodb: "dynamodb", qdrant: "qdrant" }[engine] || "index"}.html`;
export const CONNS = [["shop_prod", "server", 6, "postgres"], ["analytics.sqlite", "hard-drive", 2, "sqlite"], ["legacy_cms", "server", 3, "mysql"]];
// Connection heartbeat on (Settings > Queries, or the connection's own Advanced choice): the sidebar ends in the
// connection's status, the word only, and every such connection's tab carries the same mark, so a drop shows while
// another tab is in front. Off, or SQLite (never pinged): neither. The preview has it on for shop_prod and legacy_cms.
const HB = { shop_prod: "localhost:5432", legacy_cms: "10.0.4.12:3306" };
const tabStatus = (name) => (HB[name] ? `<span class="cs-mark cs-tab" data-cs="connected" data-cs-conn="${name}" role="img" aria-label="${name}: Connected" title="Connected">${ic("refresh-cw", "cs-spin")}</span>` : "");
const connStatus = (name) => `
      <div class="conn-status" data-cs="connected" role="status" title="Heartbeat: select 1 answered 8 s ago"><span class="cs-mark" aria-hidden="true">${ic("refresh-cw", "cs-spin")}</span><span class="cs-label">Connected</span></div>`;
export const strip = (current, chip = "", conns = CONNS.slice(0, 2)) => `
  <!-- title strip: on macOS the native traffic lights sit in the empty 84px on the left (not drawn here); Windows and
       Linux keep the OS's own title bar above the window, so the strip starts at the edge (CSS: :root[data-platform]) -->
  <!-- a connection tab carries its colour (--fg/--bg) on the tab itself; the tile inside inherits it, so tab, ring and
       tile are always one colour. The tile shows the engine glyph, as on the Home cards. -->
  <div class="app-strip" data-tauri-drag-region>
    <nav class="ptabs" aria-label="Connections">
      <button type="button" class="ptab" data-href="./home.html"${current === "home" ? ' aria-current="page"' : ""}>${ic("house")}Home</button>
      <span class="ptab-sep" aria-hidden="true"></span>
${conns.map(([name, , n, engine]) => `      <div class="ptab ptab--project" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)"${current === name ? ' aria-current="page"' : ""}>
        <button type="button" class="ptab-main" data-href="${openHref(engine)}"><span class="proj-tile proj-tile--sm">${engIco(engine, 13)}</span>${name}${tabStatus(name)}</button>
        <button type="button" class="icon-btn ptab-close" aria-label="Close ${name}">${ic("x")}</button>
      </div>`).join("\n")}
    </nav>
    <div class="strip-end">${chip}
      <button type="button" class="icon-btn strip-settings" title="Settings  ⌘," aria-label="Settings" data-href="./settings.html${current === "home" ? "?show=home" : ""}">${ic("settings-2")}</button>
    </div>
  </div>`;
const rail = `
  <nav class="rail" aria-label="Sections">
    <div class="rail-mark" aria-hidden="true">${ic("database")}</div>
    <button type="button" class="rail-item" data-rail="schema" aria-label="Schema" title="Schema" aria-current="page">${ic("list-tree", "ico-lg")}</button>
    <button type="button" class="rail-item" data-rail="history" aria-label="History" title="History">${ic("history", "ico-lg")}</button>
    <button type="button" class="rail-item" data-rail="saved" aria-label="Saved queries" title="Saved queries">${ic("bookmark", "ico-lg")}</button>
  </nav>`;
export const more = (name) => `<button type="button" class="icon-btn row-more" aria-label="More actions for ${name}" aria-haspopup="menu" title="More actions">${ic("ellipsis")}</button>`;
// A folder inside a schema (Tables, Views, a Redis prefix) is the app's FolderRow: it opens and closes, no "…" menu and no
// right-click menu. Before this it fell through to the table menu, so Show DDL on Tables opened the first table's DDL.
export const group = (key, label, count, indent, open, folder = true) => `        <div class="row${indent ? "" : " collection"}"${indent ? ` style="--indent:${indent}px"` : ""} data-path="${key}"><button type="button" class="row-main" data-group="${key}" aria-expanded="${open}">${ic("chevron-right", "caret")}${folder ? ic("folder", "folder") : ""}<span class="name">${label}</span><span class="count">(${count})</span></button>${indent && folder ? "" : more(label)}</div>`;
// estTitle: where the estimate comes from, as the engine reads it
export const item = (key, icon, name, est, current, href, estTitle = "Estimate from table statistics") => `        <div class="row" style="--indent:40px" data-path="${key}"${current ? ' aria-current="page"' : ""}><button type="button" class="row-main"${href ? ` data-href="${href}"` : ""}>${ic(icon, "kind")}<span class="name">${name}</span>${est ? `<span class="count est" title="${estTitle}">~${est}</span>` : ""}</button>${more(name)}</div>`;
export const TABLES = [["orders", "12k"], ["order_items", "41k"], ["customers", "3.2k"], ["products", "640"], ["refunds", "318"], ["shipments", "11k"], ["warehouses", "4"], ["schema_migrations", "57"]];
// a schema's own "…" menu (data-row-menu): Refresh schema, Copy name, Show diagram
export const schemaRow = (...a) => group(...a).replace('<div class="row collection"', '<div class="row collection" data-row-menu="schema-menu"');
// shop_prod's tree: the public schema open, audit folded. A tree's markup starts and ends with a newline.
const pgTree = (current) => `
${schemaRow("public", "public", 13, 0, true, false)}
${group("public/tables", "Tables", 8, 16, true)}
${TABLES.map(([n, e]) => item(`public/tables/${n}`, "table-2", n, e, current === n, n === "orders" ? "./table.html" : "")).join("\n")}
${group("public/views", "Views", 2, 16, true)}
${["daily_revenue", "open_orders"].map((n) => item(`public/views/${n}`, "eye", n).replace('class="row"', 'class="row" data-row-menu="view-menu"')).join("\n")}
${group("public/functions", "Functions", 3, 16, false)}
${["order_total", "touch_updated_at", "refund_window"].map((n) => item(`public/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" data-row-menu="fn-menu" hidden')).join("\n")}
${schemaRow("audit", "audit", 2, 0, false, false)}
`;
// The schema sidebar. Another engine passes its own tree and what it calls things: the head (title), the refresh
// button (refresh) and the schema menu's (refreshItem, menuLabel), the filter's label and what it searches
// (filterLabel, searchHelp). erd: false where there are no foreign keys, so no Show diagram in the menus.
export const schemaSide = (current, {
  tree: own, title = "Schema", refresh = "Refresh schema", refreshItem = "Refresh schema", menuLabel = "Schema actions",
  filterLabel = "Filter tables, views and functions", searchHelp = "Searches table, view and function names in the schemas loaded so far.", erd = true,
  // Show sizes (T27): Postgres's tree only for now; another engine opts in once its catalog read is settled
  sizes = !own, sizesHref = "./sizes.html", tree = own ?? pgTree(current),
  // Show DDL (T28): a table's opens its tab on the DDL view, a schema's opens the schema's script in a tab of its own
  ddl = !own,
} = {}) => `
    <aside class="sidebar" data-side="schema">
      <div class="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide"></div>
      <div class="side-head"><h2>${title}</h2></div>
      <div class="side-tools">
        <div class="search">${ic("search")}<input class="field" id="tree-filter" placeholder="Filter tables" aria-label="${filterLabel}" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--outline" title="${refresh}" aria-label="${refresh}">${ic("refresh-cw")}</button>
      </div>
      <div class="tree" id="tree">${tree}        ${esTree(searchHelp)}
        <div class="menu row-menu" id="row-menu" role="menu" aria-label="Table actions" hidden>
          <button type="button" role="menuitem">${ic("table-2")}Open rows</button>
          <button type="button" role="menuitem">${ic("square-code")}New query on this table</button>${erd ? `
          <button type="button" role="menuitem" data-erd-open="table" data-href="./diagram.html?show=table">${ic("network")}Show diagram</button>` : ""}
${ddl ? `
          <button type="button" role="menuitem" data-href="./table.html?show=ddl">${ic("file-code")}Show DDL</button>` : ""}
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <hr>
          <button type="button" role="menuitem" class="danger">Truncate</button>
          <button type="button" role="menuitem" class="danger">Drop</button>
        </div>
        <div class="menu row-menu" id="view-menu" role="menu" aria-label="View actions" hidden>
          <button type="button" role="menuitem">${ic("table-2")}Open rows</button>
          <button type="button" role="menuitem">${ic("square-code")}New query on this view</button>${ddl ? `
          <button type="button" role="menuitem" data-ddl-obj data-href="./ddl.html?show=view-ddl">${ic("file-code")}Show DDL</button>` : ""}
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <hr>
          <button type="button" role="menuitem" class="danger">Drop</button>
        </div>
        <div class="menu row-menu" id="fn-menu" role="menu" aria-label="Function actions" hidden>${ddl ? `
          <button type="button" role="menuitem" data-ddl-obj data-href="./ddl.html?show=fn-ddl">${ic("file-code")}Show DDL</button>` : ""}
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
        </div>
        <div class="menu row-menu" id="schema-menu" role="menu" aria-label="${menuLabel}" hidden>
          <button type="button" role="menuitem">${ic("refresh-cw")}${refreshItem}</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>${erd ? `
          <button type="button" role="menuitem" data-erd-open="schema" data-href="./diagram.html">${ic("network")}Show diagram</button>` : ""}${sizes ? `
          <button type="button" role="menuitem" data-href="${sizesHref}">${ic("hard-drive")}Show sizes</button>` : ""}${ddl ? `
          <button type="button" role="menuitem" data-href="./ddl.html">${ic("file-code")}Show DDL</button>` : ""}
        </div>
      </div>
    </aside>`;
// History belongs to the open connection: only shop_prod's runs show here, and removing a connection removes them.
// The engine label is gone (every row is shop_prod). A row run on another database than the one picked in the query
// line names that database before the SQL; opening a row opens it on shop_prod, on that database.
export const hrow = (sql, time, status, cls, db = "") => `        <div class="row"><button type="button" class="row-main" title="shop_prod / ${db || "shop"}&#10;${esc(sql)}">${db ? `<span class="hdb">${db}</span>` : ""}<span class="name hq">${esc(sql)}</span><span class="htime">${time}</span><span class="hstatus ${cls}">${status}</span></button></div>`;
export const savedSide = `
    <aside class="sidebar" data-side="saved" hidden>
      <div class="side-head"><h2>Saved queries</h2></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search saved queries" aria-label="Search saved queries" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--filled" title="New folder" aria-label="New folder">${ic("plus")}</button></div>
      <div class="tree">
        <div class="row collection"><button type="button" class="row-main" aria-expanded="true">${ic("chevron-right", "caret")}<span class="name">Reports</span><span class="count">(2)</span></button>${more("Reports")}</div>
        <div class="row" style="--indent:24px" aria-current="page"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Refunds by customer</span></button>${more("Refunds by customer")}</div>
        <div class="row" style="--indent:24px"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Daily revenue</span></button>${more("Daily revenue")}</div>
        <div class="row collection"><button type="button" class="row-main" aria-expanded="true">${ic("chevron-right", "caret")}<span class="name">Ops</span><span class="count">(2)</span></button>${more("Ops")}</div>
        <div class="row" style="--indent:24px"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Stuck shipments</span></button>${more("Stuck shipments")}</div>
        <div class="row" style="--indent:24px"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Long-running queries</span></button>${more("Long-running queries")}</div>
      </div>
    </aside>`;
export const TABS = [["orders", "table-2", "orders", "./table.html"], ["q1", "square-code", "Query 1", "./index.html"], ["q2", "square-code", "Query 2", "./index.html?show=sql-error"], ["q3", "square-code", "Query 3", "./index.html?show=wide"], ["q4", "square-code", "Query 4", "./index.html?show=long"], ["q5", "square-code", "Query 5", "./index.html?show=ac-columns"]];
// pinned tabs sit first and are kept with the connection (across a restart and a reconnect); orders starts pinned
const PINNED = ["orders"];
export const tabsbar = (active, local, { tabs = TABS, pinned = PINNED, conn = "shop_prod" } = {}) => `
      <div class="tabsbar">
        <button type="button" class="icon-btn side-toggle" aria-label="Hide sidebar" title="Hide sidebar  ⌘\\">${ic("panel-left-close")}</button>
        <div class="tabs">
${tabs.map(([id, icon, label, href]) => `          <div class="tab" data-tab="${id}"${id === active ? ' aria-current="page"' : ""}${pinned.includes(id) ? " data-pinned" : ""}><button type="button" class="tab-main"${local.includes(id) ? "" : ` data-href="${href}"`}>${ic(icon)}<span class="name">${label}</span>${id === "q2" ? '<span class="dirty" role="img" aria-label="Unsaved changes"></span>' : ""}</button><button type="button" class="icon-btn close" aria-label="Close ${label}">${ic("x")}</button><button type="button" class="icon-btn pin" aria-label="Unpin ${label}" title="Pinned to ${conn}. Click to unpin.">${ic("pin")}</button></div>`).join("\n")}
          <button type="button" class="icon-btn tab-add" aria-label="New query tab">${ic("plus")}</button>
        </div>
        <div class="menu-anchor env-group guard">
          <button type="button" class="env-picker" id="guard-btn" data-menu="guard-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Security level for ${conn}: Low" title="Security level for ${conn}">${ic("shield", "guard-ico")}<span class="env-name" id="guard-name">Low</span>${ic("chevron-down")}</button>
          <div class="menu guard-menu" id="guard-menu" role="menu" aria-label="Security level for ${conn}" hidden>
            <p class="menu-note">Security level for ${conn}</p>
            <button type="button" role="menuitemradio" aria-checked="false" data-guard="none" data-icon="shield-off">${ic("shield-off")}<span class="gm-text"><span>None</span><small>Every statement runs</small></span>${ic("check", "tick")}</button>
            <button type="button" role="menuitemradio" aria-checked="true" data-guard="low" data-icon="shield">${ic("shield")}<span class="gm-text"><span>Low</span><small>Confirm the picked statements</small></span>${ic("check", "tick")}</button>
            <button type="button" role="menuitemradio" aria-checked="false" data-guard="strict" data-icon="lock">${ic("lock")}<span class="gm-text"><span>Strict</span><small>Passphrase for the picked statements</small></span>${ic("check", "tick")}</button>
          </div>
        </div>
      </div>`;
const FORMATS = ["Plain text", "JSON", "Markdown table", "CSV"];
// Fold: the editor and the results each hide behind a chevron. The editor's sits at the end of its title line, the results'
// at the end of their tab strip; folded, the title line and the strip stay (Run, the count and OK still read), the other pane
// takes the room, and the divider goes (nothing to drag). One pane is always open: folding the second opens the first.
export const foldBtn = (which) => `<button type="button" class="icon-btn fold-btn" data-fold-btn="${which}" aria-expanded="true"${which === "editor" ? ' aria-controls="q-editor"' : ""} title="Hide ${which}" aria-label="Hide ${which}">${ic(which === "editor" ? "chevron-up" : "chevron-down")}</button>`;
export const resActions = (id) => `<div class="res-actions"><div class="menu-anchor"><button type="button" class="icon-btn" title="Columns" aria-label="Go to a column" aria-haspopup="menu" aria-expanded="false" data-menu="${id}-cols">${ic("columns-3")}</button><div class="menu cols-menu" id="${id}-cols" role="menu" aria-label="Go to a column" data-cols hidden></div></div>${[["copy", "Copy", "copy"], ["export", "Export", "download"]].map(([k, label, icon]) => `<div class="menu-anchor"><button type="button" class="icon-btn" title="${label}" aria-label="${label} rows" aria-haspopup="menu" aria-expanded="false" data-menu="${id}-${k}">${ic(icon)}</button><div class="menu" id="${id}-${k}" role="menu" aria-label="${label} as" hidden><p class="menu-note">${label} as</p>${FORMATS.map((x) => `<button type="button" role="menuitem">${x}</button>`).join("")}</div></div>`).join("")}</div>`;
// Paging sits in the results toolbar, on the right before Copy and Export: the rows on screen as a range, as a
// collection's "1 – 20" but with no "of N" (nothing is counted), then Previous and Next: out of the grid's height and clear of the
// console history bar under the work area. A query's run: the page number and the hint; a table: rows per page too.
export const qPager = `<div class="pager q-pager" id="q-pager" role="group" aria-label="Pages" hidden><span class="pager-hint" id="q-hint" hidden></span><span class="pager-n" id="q-range"></span><button type="button" class="icon-btn" id="q-prev" aria-label="Previous page" title="Previous page">${ic("chevron-left")}</button><button type="button" class="icon-btn" id="q-next" aria-label="Next page" title="Next page">${ic("chevron-right")}</button></div>`;
export const tPager = (dflt) => `<div class="pager q-pager" role="group" aria-label="Pages">${rowPick(dflt)}<span class="pager-n">1 – ${dflt}</span><button type="button" class="icon-btn" aria-label="Previous page" title="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page" title="Next page">${ic("chevron-right")}</button></div>`;
// Refresh sits just left of Run: it reads the page on screen again (Run starts over from the first page).
// A query tab shows it only while a paged run is on screen.
export const refreshBtn = (id, title, hidden = false) => `<button type="button" class="btn btn-refresh" id="${id}" aria-label="Refresh" title="${title}"${hidden ? " hidden" : ""}>${ic("refresh-cw")}</button>`;
// Run: one button, play icon, its shortcut inside (⌘↵ runs the selection or the statement at the cursor); Run all is ⇧⌘↵
export const runGroup = `
          <button type="button" class="btn btn--primary btn--run" id="run" title="Run  ⌘↵">${ic("play", "run-ico")}${ic("loader-circle", "run-spin")}<span class="btn-label">Run</span><span class="run-kbd" aria-hidden="true">⌘↵</span></button>`;
export const app = ({ current, side = "", work, overlay = "", chip = "", conns }) => `
<div class="app">${strip(current, chip, conns)}${rail}
  <div class="panel">${HB[current] ? side.replace(/\n\s*<\/aside>/g, `${connStatus(current)}\n    </aside>`) : side}
    <main class="work">${work}
    </main>
  </div>
</div>${overlay}`;
// Table and collection tabs: rows per page. The default is the connection's row limit, else Settings' (20 in the
// preview); a pick holds for this tab only and reads from the first page again. Settings stay as they are.
export const rowPick = (dflt, what = "Rows") => `<span class="row-pick"><span class="row-pick-face" aria-hidden="true"><span data-row-face>${dflt}</span>${ic("chevron-down")}</span><select data-row-pick aria-label="${what} per page for this tab" title="${what} per page">${[...new Set([dflt, 50, 100, 200, 500, 1000])].sort((a, b) => a - b).map((n) => `<option value="${n}"${n === dflt ? " selected" : ""}>${n.toLocaleString("en-US")}</option>`).join("")}</select></span>`;
export const sel = (label, opts) => `<span class="ctx-select"><select aria-label="${label}">${opts.map((o) => `<option>${o}</option>`).join("")}</select>${ic("chevron-down")}</span>`;

// ---------- preview bar ----------
export const SCREENS = [["home", "Home"], ["index", "Query"], ["quickopen", "Quick open"], ["table", "Table"], ["diagram", "Diagram"], ["sizes", "Schema sizes"], ["ddl", "Schema DDL"], ["mssql", "SQL Server"], ["oracle", "Oracle"], ["cockroach", "CockroachDB"], ["supabase", "Supabase"], ["clickhouse", "ClickHouse"], ["duckdb", "DuckDB"], ["cassandra", "Cassandra"], ["dynamodb", "DynamoDB"], ["dyntable", "DynamoDB table"], ["mongo", "MongoDB"], ["collection", "Collection"], ["redis", "Redis"], ["key", "Key"], ["elastic", "Elasticsearch"], ["esindex", "Index"], ["qdrant", "Qdrant"], ["qcollection", "Points"], ["settings", "Settings"], ["connect", "New connection"], ["import", "Import from clipboard"], ["updates", "Updates"], ["tasks", "Task manager"], ["console", "Console history"], ["about", "About"], ["modals", "Modals"], ["empty", "Empty states"], ["icons", "Engine icons"], ["checkbox", "Checkbox (proposal)"], ["packs", "Icon packs"], ["solar", "All screens in Solar"], ["phosphor", "All screens in Phosphor"], ["copy", "Copy buttons"]];
const UI_FONTS = `<option value="">System</option><option value="'Helvetica Neue', Helvetica, Arial, sans-serif">Helvetica</option><option value="Avenir Next, Avenir, sans-serif">Avenir</option><option value="Georgia, serif">Georgia</option>`;
const MONO_FONTS = `<option value="">System mono</option><option value="Menlo, monospace">Menlo</option><option value="'Courier New', monospace">Courier</option><option value="Monaco, monospace">Monaco</option>`;
// preview-only: recolour the first connection tab (shop_prod) to try each connection colour on the title strip
const TAB_COLORS = [["5", "Turquoise"], ["2", "Emerald"], ["7", "Sunflower"], ["3", "Carrot"], ["6", "Alizarin (red)"], ["1", "River"], ["8", "Asphalt"], ["4", "Amethyst"]]
  .map(([v, l]) => `<option value="${v}"${v === "6" ? " selected" : ""}>${l}</option>`).join("");
// one row, so the app gets the window: screens and states are pickers, not walls of tabs. [ and ] step the states.
export const bar = (cur, states = [], fonts = false) => `
<header class="pv-bar">
  <label class="pv-pick"><span>Screen</span> <select data-pv-screen>
${SCREENS.map(([f, l]) => `    <option value="./${f}.html"${f === cur ? " selected" : ""}>${l}</option>`).join("\n")}
  </select></label>${states.length ? `
  <div class="pv-states" role="group" aria-label="States">
    <button type="button" class="pv-step" data-pv-step="-1" aria-label="Previous state" title="Previous state ([)">${ic("chevron-left")}</button>
    <label class="pv-pick"><span class="pv-sr">State</span> <select data-pv-state>
${states.map(([k, l]) => `      <option value="${k}">${l}</option>`).join("\n")}
    </select></label>
    <button type="button" class="pv-step" data-pv-step="1" aria-label="Next state" title="Next state (])">${ic("chevron-right")}</button>
    <span class="pv-count" aria-live="polite"></span>
  </div>` : ""}
  <div class="pv-fonts">
    <label>shop_prod colour <select data-tabc>${TAB_COLORS}</select></label>
    <label>Icons <select data-icons><option value="ph">Phosphor duotone (app)</option><option value="lucide">Lucide (before)</option><option value="mingcute">MingCute</option><option value="solar">Solar duotone</option><option value="iconoir">Iconoir</option></select></label>${fonts ? `
    <label>UI font <select data-font="--font-ui">${UI_FONTS}</select></label>
    <label>Table font <select data-font="--font-table">${MONO_FONTS}</select></label>
    <label>Editor font <select data-font="--font-mono">${MONO_FONTS}</select></label>
    <label>Size <select data-size="--font-size-ui"><option value="">14</option><option value="13px">13</option><option value="15px">15</option><option value="16px">16</option></select></label>` : ""}
  </div>
  <div class="pv-theme" role="group" aria-label="Density">
    <button type="button" data-density-set="" aria-pressed="true">Default</button>
    <button type="button" data-density-set="compact" aria-pressed="false">Compact</button>
  </div>
  <div class="pv-theme" role="group" aria-label="Mac appearance">
    <button type="button" data-os-set="light" aria-pressed="true">Light</button>
    <button type="button" data-os-set="dark" aria-pressed="false">Dark</button>
  </div>
  <div class="pv-theme" role="group" aria-label="Platform">
    <button type="button" data-pf-set="mac" aria-pressed="true">macOS</button>
    <button type="button" data-pf-set="windows" aria-pressed="false">Windows</button>
    <button type="button" data-pf-set="linux" aria-pressed="false">Linux</button>
  </div>
</header>`;
const COMMON = fs.readFileSync(`${SP}common.js`, "utf8");
// common.js and the page's own script run as one <script>: a clash (two `const step`) or any syntax error kills the
// whole page, bar included, without a word. Parse it here so the build fails instead
const checkScript = (title, code) => {
  try { new vm.Script(code, { filename: title }); } catch (e) { throw new Error(`${title}: page script doesn't parse: ${e.message}`); }
};
export const page = ({ title, desc, barHtml, body, script = "" }) => (checkScript(title, `${COMMON}\n${script.trim()}\npvStart();`), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="stylesheet" href="./app.css">
<link rel="stylesheet" href="./preview.css">
<script src="./themes.js"></script>
<script src="./icon-packs.js"></script>
</head>
<body>
${SPRITE}
${barHtml}
<div class="pv-stage">${body}
</div>
<script>
${COMMON}
${script.trim()}
pvStart();
</script>
</body>
</html>
`);
export const js = (f) => fs.readFileSync(`${SP}${f}`, "utf8");
export const engIco = (engine, size = 14) => `<svg class="engine-ico" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">${CAPY_GLYPH[engine]}</svg>`;

// ---------- SQL as the editors colour it: keywords, tables, strings ----------
export const K = (t) => `<span class="q-k">${t}</span>`, TB = (t) => `<span class="q-tb">${t}</span>`, S = (t) => `<span class="q-s">'${t}'</span>`;
// the SQL engines' editors share these too: function names, numbers, comments, an indent
export const MF = (t) => `<span class="q-f">${t}</span>`, MN = (t) => `<span class="q-n">${t}</span>`, MC = (t) => `<span class="q-c">${t}</span>`, IND = (n) => `<span class="ind">${" ".repeat(n)}</span>`;

// ---------- the write guard's warnings, by key: the asks below and the Shell guard in build.mjs word them alike ----------
export const WARN = {
  limit: "It can return up to <strong>5,000</strong> rows, more than 100.",
  added: "It can return up to <strong>1,000</strong> rows, the row limit Capy tacks on, more than 100.",
  nolimit: "Nothing limits how many rows it returns, so more than 100 can come back.",
  updateAll: 'This <code class="stmt">UPDATE</code> has no <code class="stmt">WHERE</code>, so it changes every row of its table.',
};

// ---------- The asks in the passphrase asks' shape (.dialog.auth.ask), as src/components/Ask.tsx draws them ----------
// Approved 2026-11-20 over the plain Shell asks above (mConfirm, mPrompt, mSave, mGuard), which stay only as the record.
// A tinted badge says what kind of ask it is (red: something goes for good, amber: something is lost or risky,
// blue: nothing is lost), the title asks, the line under it says why. What it acts on sits in an inset card: the
// connection, the tab, the statements and the exact command. Effects read as off/keep rows. Inputs are the 40px wells.
// An alternative action (Save and close, Use SCAN instead) sits under an "or", like Touch ID. Cancel and the action
// are equal filled halves, and the action says what it does (Rename, Move, Run KEYS), never OK.
const aHead = (tone, icon, title, sub) => `
    <div class="auth-head"><span class="auth-badge${tone ? " auth-badge--" + tone : ""}">${ic(icon)}</span><div class="auth-head-text"><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div></div>`;
const aShell = (title, inner) => `<div class="backdrop"><div class="dialog auth ask" role="dialog" aria-modal="true" aria-label="${esc(title)}">${inner}
  </div></div>`;
const aActions = (action, cancel = "Cancel") => `
      <footer class="auth-actions"><button type="button" class="btn auth-btn">${cancel}</button>${action}</footer>`;
const aBtn = (cls, icon, label) => `<button type="submit" class="btn auth-btn auth-btn--${cls}">${icon ? ic(icon) : ""}${label}</button>`;
const aFinal = (t = "It can't be undone.") => `
      <p class="ask-final">${ic("shredder")}<span>${t}</span></p>`;
export const aIco = (icon) => `<span class="ask-subject-ico">${ic(icon)}</span>`;
export const aTile = (engine, n) => `<span class="proj-tile ask-tile" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engIco(engine, 18)}</span>`;
export const aSubject = (lead, name, meta, mono) => `
    <div class="ask-subject">${lead}<span class="ask-subject-text"><strong>${name}</strong>${meta ? `<small${mono ? ' class="mono"' : ""}>${meta}</small>` : ""}</span></div>`;
const aEffects = (rows) => `
    <ul class="auth-scope auth-effects">${rows.map(([k, icon, strong, rest]) => `<li class="auth-effect--${k}">${ic(icon)}<span><strong>${strong}</strong> ${rest}</span></li>`).join("")}</ul>`;
const aAlt = (icon, label) => `
      <div class="auth-or" aria-hidden="true"><span>or</span></div><button type="button" class="btn auth-btn ask-alt">${ic(icon)}${label}</button>`;
export const aWell = (label, icon, value = "", ph = "") => `
      <label class="auth-field">${label}<span class="auth-input ask-input">${ic(icon)}<input class="field" value="${esc(value)}"${ph ? ` placeholder="${ph}"` : ""} autocomplete="off" spellcheck="false"></span></label>`;
// a confirm: the head, what it acts on, the effects, the shredder line, an alt under "or", Cancel and the action
export const aConfirm = ({ tone, icon, title, sub, subject = "", effects, final, alt, label, btnIcon }) => aShell(title, `${aHead(tone, icon, title, sub)}${subject}${effects ? aEffects(effects) : ""}
    <form>${final ? aFinal(final === true ? undefined : final) : ""}${alt ? aAlt(...alt) : ""}${aActions(aBtn("danger", final ? "shredder" : btnIcon, label))}
    </form>`);
export const aPrompt = ({ icon, title, sub, wells, label, btnIcon }) => aShell(title, `${aHead("", icon, title, sub)}
    <form>${wells.join("")}${aActions(aBtn("primary", btnIcon, label))}
    </form>`);
// the write guard: why, the statements and the exact command in one card, warnings as amber rows, the passphrase well
export const aGuard = ({ conn = "shop_prod", tone = "warn", icon = "shield", sub, kinds = [], cmd, warns = [], final, verify, error, touch, alt, label = "Run", safe }) => {
  const title = `Run this on ${conn}?`;
  return aShell(title, `${aHead(verify ? "" : tone, verify ? "lock" : icon, title, sub)}${kinds.length ? `
    <div class="ask-what"><div class="ask-kinds">${kinds.map((k) => `<code class="ask-chip">${k}</code>`).join("")}</div>${cmd ? `<pre class="ask-cmd">${esc(cmd)}</pre>` : ""}</div>` : ""}${warns.length ? `
    <ul class="auth-scope ask-warns">${warns.map((w) => `<li>${ic("triangle-alert")}<span>${WARN[w]}</span></li>`).join("")}</ul>
    <p class="ask-off">${ic("settings-2")}Turn ${warns.length > 1 ? "these warnings" : "this warning"} off in Settings › Connection › Security.</p>` : ""}${verify ? `
    <p class="auth-note">${ic("lock")}<span>${conn} is Strict, so it needs the passphrase.</span></p>` : ""}
    <form>${final ? aFinal("It can't be undone. Capy keeps no copy of what it shreds or overwrites. Gone is gone.") : ""}${verify ? `
      <label class="auth-field">Passphrase
        <span class="auth-input">${ic("key-round")}<input class="field" type="password" value="${error ? "hunter22" : ""}" placeholder="Capy's passphrase" autocomplete="off" spellcheck="false"${error ? ' aria-invalid="true"' : ""}><button type="button" class="auth-eye" aria-label="Show passphrase" aria-pressed="false" data-auth-eye>${ic("eye")}</button></span>
      </label>${error ? `
      <p class="auth-err" role="alert">${ic("circle-alert")}<span>${error}</span></p>` : ""}${touch ? `
      <div class="auth-or" aria-hidden="true"><span>or</span></div><button type="button" class="btn auth-btn auth-touch-btn">${ic("fingerprint")}Use Touch ID</button>` : ""}` : ""}${alt ? aAlt(...alt) : ""}${aActions(aBtn(safe && !final ? "primary" : "danger", final ? "shredder" : verify ? "lock-open" : "play", label))}
    </form>`);
};
