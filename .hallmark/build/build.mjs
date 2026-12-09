// Builds the Hallmark preview in ../preview: app.css (voidHTTP rules in app.css.base + ypacapy.css) and five pages.
// Run: node .hallmark/build/build.mjs
// ypacapy Hallmark preview, on voidHTTP's components and tokens. Writes .hallmark/preview/*.html and app.css.
import fs from "node:fs";
import vm from "node:vm";
// esbuild (Vite's own) bundles src/lib/diagram.ts and diagramExport.ts, types stripped, for the diagram page
import { buildSync } from "esbuild";
import { CAPY_GLYPH } from "./capy-glyphs.mjs";
import { CACONN, CACUST, CAROWS, CACOLS, caTimeuuid, caTs } from "./cassandra-data.mjs";
import { DYCONN, DYREGION, DYPROFILE, DYCUST, DYROWS, DYCOLS, DYUNPAID, DYUNPAID2, DYTABLE, DYKEYS, DYINDEXES, dyOrderId } from "./dynamodb-data.mjs";
import { CHCONN, CHPATHS, CHTOP, CHTOP_COLS, CHEV, CHTAGS, CHPROPS, CHUID, chTs, CHEV_COLS } from "./clickhouse-data.mjs";
import { QCONN, QHOST, QVEC, QPROD, quuid, QPOINTS, QSCROLL, qBy, QSEED, QSIM, QSIM_STOCK, QOUT, QTEES, qvals, QPASTE, QQ1, QQ2, QQ3, QQ4, QQ5, QCOLLS, QD_INDEX, qRaw, QINFO } from "./qdrant-data.mjs";
const SP = new URL(".", import.meta.url).pathname;
const OUT = new URL("../preview", import.meta.url).pathname;
// icon nodes are read as text from ypacapy's own lucide-react (the version in package.json, as the app)
const LUCIDE = process.env.LUCIDE_ICONS || new URL("../../node_modules/lucide-react/dist/esm/icons", import.meta.url).pathname;
const LUCIDE_VERSION = JSON.parse(fs.readFileSync(new URL("../../node_modules/lucide-react/package.json", import.meta.url), "utf8")).version;

fs.writeFileSync(`${OUT}/app.css`, fs.readFileSync(`${SP}app.css.base`, "utf8") + fs.readFileSync(`${SP}ypacapy.css`, "utf8"));
// preview chrome (the bar above the app), kept here so ../preview stays generated only
fs.copyFileSync(`${SP}preview.css`, `${OUT}/preview.css`);

// ---------- icons: Lucide nodes, read as text from lucide-react's icon files ----------
const ICONS = ["plug-zap", "database", "list-tree", "history", "bookmark", "house", "server", "hard-drive", "x", "plus", "settings-2", "search", "refresh-cw",
  "ellipsis", "ellipsis-vertical", "shredder", "chevron-down", "chevron-right", "chevron-left", "folder", "eye", "square-function", "table-2", "square-code", "panel-left-close",
  "columns-2", "play", "circle-check", "copy", "download", "circle-alert", "key-round", "key", "link", "folder-open", "type", "terminal",
  "lock", "lock-open", "type", "hash", "calendar-clock", "toggle-left", "braces", "arrow-up-down", "arrow-up", "arrow-down", "minus", "columns-3", "shield-check", "shield", "shield-off", "fingerprint", "check", "wand-sparkles", "file-plus", "pencil", "folder-input", "folder-minus", "folder-plus", "pin", "pin-off",
  "circle-arrow-down", "loader-circle", "triangle-alert", "external-link", "github", "circle-dot", "copy", "leaf", "hand-heart", "brackets", "id-card", "info", "table-properties", "file-check", "timer",
  "network", "zoom-in", "zoom-out", "maximize", "undo-2", "locate", "list-checks", "eye-off", "save", "image", "file-code", "file-down", "arrow-right", "chevrons-up-down", "chevrons-down-up", "circle-plus", "copy-plus", "sliders-horizontal", "rotate-ccw", "funnel", "unplug",
  "search-x", "timer-off", "inbox", "circle-slash", "message-square-text", "chevrons-left", "rows-3", "unlink", "circle-stop", "activity", "copy-x", "arrow-right-to-line", "arrow-left-to-line", "chevron-up", "square-terminal", "radio", "circle-x", "layers", "clock", "scan-search", "move-up-right", "camera", "book-open", "clipboard-paste", "clipboard-x", "clipboard-check", "package", "code-xml"];
// Lucide 1.x renamed fingerprint; the old name is what the pages use
const RENAMED = { fingerprint: "fingerprint-pattern" };
// Lucide 1.x has no brand icons: GitHub's mark as lucide-react 0.460.0 drew it (ISC), the same as src/components/Icon.tsx
const CUSTOM = {
  github: `<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>`,
};
function symbol(name) {
  if (CUSTOM[name]) return `  <symbol id="i-${name}" viewBox="0 0 24 24">${CUSTOM[name]}</symbol>`;
  let src = fs.readFileSync(`${LUCIDE}/${RENAMED[name] ?? name}.mjs`, "utf8");
  // an old name kept as an alias re-exports the renamed icon's file (history → rotate-ccw-clock)
  for (let m; (m = src.match(/export \{ default \} from '\.\/([\w-]+)\.mjs'/)); ) src = fs.readFileSync(`${LUCIDE}/${m[1]}.mjs`, "utf8");
  // lucide-react 1.x: const __iconData = { name, size, node: [[tag, attrs], …], aliases }
  const start = src.indexOf("node: [");
  const body = src.slice(start, src.indexOf("aliases:", start) > 0 ? src.indexOf("aliases:", start) : src.indexOf("};", start));
  const els = [...body.matchAll(/\[\s*"(\w+)",\s*\{([^}]*)\}\s*\]/g)].map(([, tag, attrs]) =>
    `<${tag} ${[...attrs.matchAll(/(\w+):\s*"([^"]*)"/g)].filter(([, k]) => k !== "key").map(([, k, v]) => `${k}="${v}"`).join(" ")}/>`).join("");
  if (start < 0 || !els) throw new Error(`no nodes for ${name}`);
  return `  <symbol id="i-${name}" viewBox="0 0 24 24">${els}</symbol>`;
}
const SPRITE = `<!-- icons: Lucide v${LUCIDE_VERSION} (ISC), inlined from lucide-react's icon nodes -->
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
${ICONS.map(symbol).join("\n")}
</svg>`;
const ic = (n, cls = "") => `<svg aria-hidden="true" class="ico${cls ? " " + cls : ""}"><use href="#i-${n}"/></svg>`;

// ---------- sample data ----------
const money = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tr = (i, cells, sel) => `<tr${sel ? ' aria-selected="true"' : ""}>${cells.join("")}</tr>`;
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
// empty states (src/components/EmptyState.tsx): one family, used by every page and the empty-state gallery
const kb = (k) => `<kbd>${k}</kbd>`;
const ob = (n) => `<code class="es-obj">${esc(n)}</code>`;
const qc = (q, label = "Clear the filter") => `<span class="es-q"><code>${esc(q)}</code><button type="button" class="es-q-x" aria-label="${label}" title="${label}">${ic("x")}</button></span>`;
const es = ({ tone = "yet", icon, art = "", title, line = "", keys, actions = "", size = "", extra = "", titleId = "" }) =>
  `<div class="es${size ? ` es--${size}` : ""}" data-tone="${tone}">${art || `<span class="es-mark" aria-hidden="true"><i></i><i></i>${ic(icon)}</span>`}<strong class="es-title"${titleId ? ` id="${titleId}"` : ""}>${title}</strong>${line ? `<p class="es-line">${line}</p>` : ""}${extra}${keys ? `<dl class="es-keys">${keys.map(([k, d]) => `<div><dt>${k}</dt><dd>${d}</dd></div>`).join("")}</dl>` : ""}${actions ? `<div class="es-actions">${actions}</div>` : ""}</div>`;
const esRow = (icon, title, line = "") => `<div class="es-row">${ic(icon)}<p><strong>${title}</strong>${line ? ` ${line}` : ""}</p></div>`;
// a chip whose text the page script fills, and whose × the script wires: a filter typed live
const qcLive = (idQ, idX, label = "Clear the filter", q = "") => `<span class="es-q"><code id="${idQ}">${esc(q)}</code><button type="button" class="es-q-x" id="${idX}" aria-label="${label}" title="${label}">${ic("x")}</button></span>`;
const NKEYS = {
  sql: [[`${kb("⌘")}${kb("↵")}`, "the selection, or the statement at the cursor"], [`${kb("⇧")}${kb("⌘")}${kb("↵")}`, "the whole editor"]],
  mongo: [[`${kb("⌘")}${kb("↵")}`, "the selection, or the statement at the cursor"]],
  redis: [[`${kb("⌘")}${kb("↵")}`, "the command on the cursor's line"], [`${kb("⇧")}${kb("⌘")}${kb("↵")}`, "every line, in order"]],
  rest: [[`${kb("⌘")}${kb("↵")}`, "the request at the cursor"], [`${kb("⇧")}${kb("⌘")}${kb("↵")}`, "every request, in order"]],
};
// a query tab before its first run, as QueryPane draws it
const esRun = (k) => es({ icon: "play", title: k === "rest" ? "Send a request to see its response here" : "Run a query to see its rows here", keys: NKEYS[k] });
const esHist = (conn) => es({ size: "sm", icon: "history", title: `No queries on ${ob(conn)} yet`, line: "Each query you run is kept here, on this Mac." });
const esTree = (line) => `<div id="tree-empty" hidden>${es({ size: "sm", tone: "match", icon: "search-x", title: `Nothing matches ${qcLive("tree-empty-q", "tree-clear")}`, line })}</div>`;
// cells read by their type: the value is what the result set carries; nothing else is fetched
const NULLC = (cls = "") => `<td class="null${cls}"><span class="null-pill">null</span></td>`;
const jsonHtml = (o) => "{ " + Object.entries(o).map(([k, v]) => `<span class="jk">"${esc(k)}"</span>: ${v === null ? '<span class="jn">null</span>' : typeof v === "string" ? `<span class="js">"${esc(v)}"</span>` : `<span class="jn">${v}</span>`}`).join(", ") + " }";
const c = {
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
const TYPE_ICON = (t0) => { const t = t0.replace(/^[^(]*\[\]$/, "array(").replace(/^(NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE|INTEGER)\b.*/, "int").replace(/^(DATE|TIMESTAMP)\b.*/, "timestamp").replace(/^(struct|map)\(/, "object(").replace(/^(Nullable|LowCardinality)\((.*)\)$/, "$2").replace(/^(U?Int\d+|Float\d+|Decimal)\b.*/, "int").replace(/^DateTime64|^DateTime|^Date32|^Date$/, "timestamp").replace(/^Array\(/, "array(").replace(/^(Map|Tuple)\(/, "object(").replace(/^UUID$/, "uniqueidentifier").replace(/^Bool$/, "bool"); return (/^objectId/.test(t) ? "id-card" : /^object/.test(t) ? "braces" : /^array/.test(t) ? "brackets" : /^uniqueidentifier/.test(t) ? "id-card" : /^(int|numeric|float|real|double|decimal|serial|hugeint|uhugeint|ubigint|uinteger|usmallint|utinyint|bigint|smallint|tinyint|money)/.test(t) ? "hash" : /timestamp|^date|^time|^smalldatetime/.test(t) ? "calendar-clock" : /^(bool|bit$)/.test(t) ? "toggle-left" : /^json/.test(t) ? "braces" : "type"); };
// a column head: type glyph, name, a key mark when the catalog says so (table views only), the sort control; the type under it
// an enum (o.enum) gets the one-of glyph: its type is the enum's own name, so the name alone can't tell
const th = (name, type, o = {}) => `<th scope="col"${o.num ? ' class="num"' : ""}${o.enum ? " data-enum" : ""} aria-sort="none"><button type="button" class="th-btn" title="Sort the rows on screen">${ic(o.enum ? "circle-dot" : TYPE_ICON(type), "t-ico")}<span class="col-name">${name}</span>${o.key ? `<span class="col-key" title="${o.key}">${ic(o.key === "Primary key" ? "key-round" : "link", "k-ico")}</span>` : ""}${ic("arrow-up-down", "sort-ico")}</button><span class="col-type">${type}</span></th>`;
// no row-number column: a number beside the rows read as a value (next to id, it read as the id). The inspector says which row.
const ROWHEAD = "";
const Q1_DATA = [["a.lindqvist@example.net", true, 4, 1284.5, "2026-11-14 18:02:11+07"], ["r.okonkwo@example.com", false, 3, 979.0, "2026-11-12 09:15:40+07"], ["mei.tanaka@example.org", true, 3, 642.75, "2026-11-16 08:41:07+07"], ["p.haddad@example.net", false, 2, 588.4, "2026-11-03 21:30:52+07"],
  ["s.ferreira@example.com", null, 2, 431.0, "2026-11-09 13:04:18+07"], ["k.nowak@example.org", false, 2, 219.99, "2026-10-29 10:12:00+07"], ["d.mensah@example.net", true, 1, 189.0, "2026-11-15 16:47:33+07"], ["l.bianchi@example.com", false, 1, 154.2, "2026-10-21 07:58:09+07"],
  ["t.nguyen@example.org", false, 1, 120.0, "2026-11-01 19:22:45+07"], ["h.adeyemi@example.net", false, 1, 96.5, "2026-11-10 11:36:27+07"], ["j.moreau@example.com", null, 1, 74.0, "2026-10-25 14:09:51+07"], ["n.kapoor@example.org", false, 1, 59.9, "2026-11-07 08:03:14+07"],
  ["e.vasquez@example.net", false, 1, 42.0, "2026-10-19 22:44:06+07"], ["o.petrov@example.com", true, 1, 18.75, "2026-11-13 12:30:00+07"]];
const Q1 = Q1_DATA.map((r, i) => tr(i + 1, [c.text(r[0]), c.bool(r[1]), c.num(r[2]), c.num(r[3], true), c.ts(r[4])], i === 2)).join("\n");
const p2 = (n) => String(n).padStart(2, "0");
const ST = ["paid", "shipped", "refunded", "shipped", "paid", "shipped", "shipped", "refunded", "paid", "shipped"];
const META = [{ channel: "web" }, { channel: "app", coupon: "FALL10" }, null, { channel: "web", gift: true }, { channel: "pos", store: "Jakarta Selatan" }];
// rows come back in table order (no order by): ids rise down the page
const ORDERS = Array.from({ length: 20 }, (_, r) => {
  const i = 19 - r;
  const st = ST[i % 10], day = 14 - Math.floor(i / 3), h = (9 + i * 7) % 24, m = (41 + i * 13) % 60, sec = (7 + i * 29) % 60;
  const total = [4820, 129.9, 642.75, 88, 1499, 35.5, 210, 979, 64.2, 312.4][i % 10] + (i > 9 ? 12.5 : 0);
  return tr(r + 1, [c.id(10482 - i), c.id(3000 + ((i * 397) % 3200)), c.text(st), c.num(total, true), c.text(i % 4 === 3 ? "SGD" : "USD"),
    c.ts(`2026-11-${p2(day)} ${p2(h)}:${p2(m)}:${p2(sec)}+07`), c.ts(st === "shipped" ? `2026-11-${p2(Math.min(day + 1, 16))} ${p2((h + 5) % 24)}:${p2((m + 17) % 60)}:00+07` : null), c.json(META[i % 5])], r === 0);
}).join("\n");
const Q2 = [[10482, 4820], [10478, 1499], [10474, 64.2], [10473, 129.9], [10469, 1511.5], [10464, 76.7]].map((r, i) => tr(i + 1, [c.id(r[0]), c.num(r[1], true)])).join("\n");
// Query 3: select * from customers, 21 columns, to show a wide result
const CUST_COLS = [["id", "int8"], ["email", "text"], ["full_name", "text"], ["phone", "text"], ["is_vip", "bool"], ["country", "char(2)"], ["city", "text"], ["postal_code", "text"], ["address_line1", "text"], ["address_line2", "text"], ["marketing_opt_in", "bool"], ["signup_source", "text"], ["referred_by", "int8"], ["lifetime_value", "numeric(12,2)"], ["orders_count", "int4"], ["last_order_at", "timestamptz"], ["created_at", "timestamptz"], ["updated_at", "timestamptz"], ["deleted_at", "timestamptz"], ["preferences", "jsonb"], ["notes", "text"]];
const PEOPLE = [["a.lindqvist@example.net", "Astrid Lindqvist", "+46 70 412 8890", "SE", "Göteborg", "411 05"], ["r.okonkwo@example.com", "Rotimi Okonkwo", "+234 803 555 0142", "NG", "Lagos", "101233"], ["mei.tanaka@example.org", "Mei Tanaka", "+81 90 2231 7754", "JP", "Osaka", "530-0001"], ["p.haddad@example.net", "Pierre Haddad", "+961 3 118 204", "LB", "Beirut", "1107"], ["s.ferreira@example.com", "Sofia Ferreira", "+351 912 004 771", "PT", "Porto", "4000-322"], ["k.nowak@example.org", "Kasia Nowak", "+48 601 220 914", "PL", "Kraków", "31-008"], ["d.mensah@example.net", "Daniel Mensah", "+233 24 771 0093", "GH", "Accra", "GA-183"], ["l.bianchi@example.com", "Luca Bianchi", "+39 333 810 2245", "IT", "Torino", "10121"], ["t.nguyen@example.org", "Thao Nguyen", "+84 90 318 4471", "VN", "Hà Nội", "100000"], ["h.adeyemi@example.net", "Halima Adeyemi", "+234 805 661 3320", "NG", "Abuja", "900211"], ["j.moreau@example.com", "Julien Moreau", "+33 6 12 48 90 31", "FR", "Lyon", "69002"], ["n.kapoor@example.org", "Neha Kapoor", "+91 98201 44718", "IN", "Mumbai", "400001"]];
const custRows = (from, n) => Array.from({ length: n }, (_, k) => from + k).map((idx) => [PEOPLE[idx % 12], idx % 12, idx]).map(([[email, name, phone, cc, city, zip], i, idx]) => tr(idx + 1, [c.id(3100 + idx * 7), c.text(email), c.text(name), c.text(phone), c.bool(i % 4 === 0), c.text(cc), c.text(city), c.text(zip),
  c.text(`${12 + i * 9} ${["Harbour", "Station", "Market", "Garden"][i % 4]} Street`), c.text(i % 3 === 0 ? `Floor ${2 + i}` : null), c.bool(i % 3 !== 1), c.text(["web", "app", "referral", "pos"][i % 4]),
  i % 4 === 2 ? c.id(3100 + (i - 1) * 7) : NULLC(" num"), c.num(1800 - i * 117.35, true), c.num(24 - i), c.ts(`2026-11-${p2(16 - (i % 12))} ${p2(8 + i)}:${p2((i * 13) % 60)}:00+07`),
  c.ts(`2025-0${1 + (i % 9)}-${p2(3 + i)} 10:00:00+07`), c.ts(`2026-11-${p2(15 - (i % 10))} 09:${p2(i * 4)}:00+07`), i === 7 ? c.ts("2026-10-30 18:00:00+07") : c.ts(null),
  c.json(i % 2 ? { lang: "en", newsletter: true } : { lang: ["sv", "yo", "ja", "ar"][i % 4], newsletter: false }), c.text(i % 5 === 0 ? "Prefers email over phone; ships to the office on weekdays" : null)], idx === 0)).join("\n");
const CUSTOMERS = custRows(0, 20), CUSTOMERS_P2 = custRows(20, 12);
// Query 4: one column of long, multi-line text
const TICKETS = [
  [812, "open", "Refund not received", "Hi, I returned order 10474 on 2 November and the courier confirmed delivery to your warehouse.\nIt has been two weeks and the refund still shows as pending in my account.\nCould you check whether the parcel was scanned in? Tracking number JX204-55-187.\nThanks, Mei"],
  [811, "waiting", "Change delivery address", "Please send order 10479 to my office instead: 12 Harbour Street, Floor 4, Göteborg 411 05.\nI will not be home this week."],
  [809, "closed", "Coupon FALL10 rejected", "The FALL10 code says it has expired, but the email I got yesterday says it is valid until 30 November.\nScreenshot attached. Order total was 129.90 before the code."],
  [806, "open", "Wrong size", "Ordered a medium, received a large. The label on the box says medium.\nHappy to exchange rather than refund if the medium is still in stock.\nI can drop it at the Jakarta Selatan store if that is faster.\nOrder 10466."],
  [803, "closed", "Invoice name", "Can the invoice show the company name, Mensah Trading Ltd, instead of my own name?"],
  [801, "open", "Duplicate charge", "My card was charged twice for order 10470: 312.40 at 09:14 and again at 09:16.\nThe second charge has not reversed after three days.\nBank reference 88341-A."],
  [798, "waiting", "Gift wrap missing", "The order was marked as a gift but arrived without wrap or the note."],
  [795, "closed", "Account email", "Please move my account from n.kapoor@example.org to my new address; I no longer use the old one."],
];
const longCell = (v) => { const lines = v.split("\n"); const more = lines.length - 1; return `<td class="long" data-full="${esc(v)}"><span class="first">${esc(lines[0])}</span>${more ? `<span class="more">+${more} line${more > 1 ? "s" : ""}</span>` : ""}</td>`; };
const TICKET_ROWS = TICKETS.map(([id, st, subj, body], i) => tr(i + 1, [c.id(id), c.text(st), c.text(subj), longCell(body)], i === 0)).join("\n");
const inspector = (col, type, row, value) => `
            <div class="inspector" aria-live="polite">
              <div class="ins-where"><span class="ins-col">${col}</span><span class="ins-type">${type}</span><span class="ins-row">row ${row}</span></div>
              <div class="ins-value">${value}</div>
              <button type="button" class="icon-btn ins-copy" title="Copy value" aria-label="Copy value">${ic("copy")}</button>
            </div>`;

// ---------- shell: title strip, rail, panel ----------
// where a connection opens: MongoDB on a collection, Redis on its console, SQL engines on the query tab
const openHref = (engine) => `./${{ mongo: "collection", redis: "redis", elasticsearch: "elastic", opensearch: "elastic", mssql: "mssql", oracle: "oracle", cockroach: "cockroach", supabase: "supabase", clickhouse: "clickhouse", duckdb: "duckdb", cassandra: "cassandra", dynamodb: "dynamodb", qdrant: "qdrant" }[engine] || "index"}.html`;
const CONNS = [["shop_prod", "server", 6, "postgres"], ["analytics.sqlite", "hard-drive", 2, "sqlite"], ["legacy_cms", "server", 3, "mysql"]];
const tile = (icon, n, sm = true) => `<span class="proj-tile${sm ? " proj-tile--sm" : ""}" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${ic(icon)}</span>`;
// Connection heartbeat on (Settings > Queries, or the connection's own Advanced choice): the sidebar ends in the
// connection's status, the word only, and every such connection's tab carries the same mark, so a drop shows while
// another tab is in front. Off, or SQLite (never pinged): neither. The preview has it on for shop_prod and legacy_cms.
const HB = { shop_prod: "localhost:5432", legacy_cms: "10.0.4.12:3306" };
const tabStatus = (name) => (HB[name] ? `<span class="cs-mark cs-tab" data-cs="connected" data-cs-conn="${name}" role="img" aria-label="${name}: Connected" title="Connected">${ic("refresh-cw", "cs-spin")}</span>` : "");
const connStatus = (name) => `
      <div class="conn-status" data-cs="connected" role="status" title="Heartbeat: select 1 answered 8 s ago"><span class="cs-mark" aria-hidden="true">${ic("refresh-cw", "cs-spin")}</span><span class="cs-label">Connected</span></div>`;
const strip = (current, chip = "", conns = CONNS.slice(0, 2)) => `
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

const more = (name) => `<button type="button" class="icon-btn row-more" aria-label="More actions for ${name}" aria-haspopup="menu" title="More actions">${ic("ellipsis")}</button>`;
const group = (key, label, count, indent, open, folder = true) => `        <div class="row${indent ? "" : " collection"}"${indent ? ` style="--indent:${indent}px"` : ""} data-path="${key}"><button type="button" class="row-main" data-group="${key}" aria-expanded="${open}">${ic(open ? "chevron-down" : "chevron-right", "caret")}${folder ? ic("folder", "folder") : ""}<span class="name">${label}</span><span class="count">(${count})</span></button>${more(label)}</div>`;
const item = (key, icon, name, est, current, href) => `        <div class="row" style="--indent:40px" data-path="${key}"${current ? ' aria-current="page"' : ""}><button type="button" class="row-main"${href ? ` data-href="${href}"` : ""}>${ic(icon, "kind")}<span class="name">${name}</span>${est ? `<span class="count est" title="Estimate from table statistics">~${est}</span>` : ""}</button>${more(name)}</div>`;
const TABLES = [["orders", "12k"], ["order_items", "41k"], ["customers", "3.2k"], ["products", "640"], ["refunds", "318"], ["shipments", "11k"], ["warehouses", "4"], ["schema_migrations", "57"]];
// a schema's own "…" menu (data-row-menu): Refresh schema, Copy name, Show diagram
const schemaRow = (...a) => group(...a).replace('<div class="row collection"', '<div class="row collection" data-row-menu="schema-menu"');
const schemaSide = (current) => `
    <aside class="sidebar" data-side="schema">
      <div class="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide"></div>
      <div class="side-head"><h2>Schema</h2></div>
      <div class="side-tools">
        <div class="search">${ic("search")}<input class="field" id="tree-filter" placeholder="Filter tables" aria-label="Filter tables, views and functions" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--outline" title="Refresh schema" aria-label="Refresh schema">${ic("refresh-cw")}</button>
      </div>
      <div class="tree" id="tree">
${schemaRow("public", "public", 13, 0, true, false)}
${group("public/tables", "Tables", 8, 16, true)}
${TABLES.map(([n, e]) => item(`public/tables/${n}`, "table-2", n, e, current === n, n === "orders" ? "./table.html" : "")).join("\n")}
${group("public/views", "Views", 2, 16, true)}
${item("public/views/daily_revenue", "eye", "daily_revenue")}
${item("public/views/open_orders", "eye", "open_orders")}
${group("public/functions", "Functions", 3, 16, false)}
${["order_total", "touch_updated_at", "refund_window"].map((n) => item(`public/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("audit", "audit", 2, 0, false, false)}
        ${esTree("Searches table, view and function names in the schemas loaded so far.")}
        <div class="menu row-menu" id="row-menu" role="menu" aria-label="Table actions" hidden>
          <button type="button" role="menuitem">${ic("table-2")}Open rows</button>
          <button type="button" role="menuitem">${ic("square-code")}New query on this table</button>
          <button type="button" role="menuitem" data-erd-open="table" data-href="./diagram.html?show=table">${ic("network")}Show diagram</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <hr>
          <button type="button" role="menuitem" class="danger">Truncate</button>
          <button type="button" role="menuitem" class="danger">Drop</button>
        </div>
        <div class="menu row-menu" id="schema-menu" role="menu" aria-label="Schema actions" hidden>
          <button type="button" role="menuitem">${ic("refresh-cw")}Refresh schema</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <button type="button" role="menuitem" data-erd-open="schema" data-href="./diagram.html">${ic("network")}Show diagram</button>
        </div>
      </div>
    </aside>`;
// History belongs to the open connection: only shop_prod's runs show here, and removing a connection removes them.
// The engine label is gone (every row is shop_prod). A row run on another database than the one picked in the query
// line names that database before the SQL; opening a row opens it on shop_prod, on that database.
const hrow = (sql, time, status, cls, db = "") => `        <div class="row"><button type="button" class="row-main" title="shop_prod / ${db || "shop"}&#10;${esc(sql)}">${db ? `<span class="hdb">${db}</span>` : ""}<span class="name hq">${esc(sql)}</span><span class="htime">${time}</span><span class="hstatus ${cls}">${status}</span></button></div>`;
const historySide = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search shop_prod history" aria-label="Search shop_prod history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${hrow("select c.email, count(*) as refunds from customers c join refunds r on r.customer_id = c.id group by c.email", "09:41", "14", "rows")}
${hrow("select id, totl from orders", "09:38", "error", "fail")}
${hrow("select * from orders where status = 'open'", "09:30", "20", "rows")}
${hrow("select count(*) from orders where created_at > now() - interval '1 day'", "08:55", "1", "rows", "shop_staging")}
        <div class="day">Yesterday</div>
${hrow("update shipments set carrier = 'dhl' where id in (4410, 4411, 4415)", "17:12", "3", "rows")}
${hrow("select pid, state, query from pg_stat_activity", "16:40", "8", "rows")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist("shop_prod")}
      </div>
    </aside>`;
const histClearDlg = `
<div class="backdrop" id="hist-clear-dlg" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="hc-title">
    <h2 id="hc-title">Clear shop_prod history?</h2>
    <form>
      <p class="help">Every query run on shop_prod is removed from ypacapy.db. Other connections' history and saved queries are not touched.</p>
      <footer>
        <button type="button" class="btn" data-hc-close>Cancel</button>
        <button type="submit" class="btn btn--danger">Clear</button>
      </footer>
    </form>
  </div>
</div>`;
const savedSide = `
    <aside class="sidebar" data-side="saved" hidden>
      <div class="side-head"><h2>Saved queries</h2></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search saved queries" aria-label="Search saved queries" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--filled" title="New folder" aria-label="New folder">${ic("plus")}</button></div>
      <div class="tree">
        <div class="row collection"><button type="button" class="row-main" aria-expanded="true">${ic("chevron-down", "caret")}<span class="name">Reports</span><span class="count">(2)</span></button>${more("Reports")}</div>
        <div class="row" style="--indent:24px" aria-current="page"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Refunds by customer</span></button>${more("Refunds by customer")}</div>
        <div class="row" style="--indent:24px"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Daily revenue</span></button>${more("Daily revenue")}</div>
        <div class="row collection"><button type="button" class="row-main" aria-expanded="true">${ic("chevron-down", "caret")}<span class="name">Ops</span><span class="count">(2)</span></button>${more("Ops")}</div>
        <div class="row" style="--indent:24px"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Stuck shipments</span></button>${more("Stuck shipments")}</div>
        <div class="row" style="--indent:24px"><button type="button" class="row-main">${ic("square-code", "kind")}<span class="name">Long-running queries</span></button>${more("Long-running queries")}</div>
      </div>
    </aside>`;

const TABS = [["orders", "table-2", "orders", "./table.html"], ["q1", "square-code", "Query 1", "./index.html"], ["q2", "square-code", "Query 2", "./index.html?show=sql-error"], ["q3", "square-code", "Query 3", "./index.html?show=wide"], ["q4", "square-code", "Query 4", "./index.html?show=long"], ["q5", "square-code", "Query 5", "./index.html?show=ac-columns"]];
// pinned tabs sit first and are kept with the connection (across a restart and a reconnect); orders starts pinned
const PINNED = ["orders"];
const tabsbar = (active, local, { tabs = TABS, pinned = PINNED, conn = "shop_prod" } = {}) => `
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
const foldBtn = (which) => `<button type="button" class="icon-btn fold-btn" data-fold-btn="${which}" aria-expanded="true"${which === "editor" ? ' aria-controls="q-editor"' : ""} title="Hide ${which}" aria-label="Hide ${which}">${ic(which === "editor" ? "chevron-up" : "chevron-down")}</button>`;
const resActions = (id) => `<div class="res-actions"><div class="menu-anchor"><button type="button" class="icon-btn" title="Columns" aria-label="Go to a column" aria-haspopup="menu" aria-expanded="false" data-menu="${id}-cols">${ic("columns-3")}</button><div class="menu cols-menu" id="${id}-cols" role="menu" aria-label="Go to a column" data-cols hidden></div></div>${[["copy", "Copy", "copy"], ["export", "Export", "download"]].map(([k, label, icon]) => `<div class="menu-anchor"><button type="button" class="icon-btn" title="${label}" aria-label="${label} rows" aria-haspopup="menu" aria-expanded="false" data-menu="${id}-${k}">${ic(icon)}</button><div class="menu" id="${id}-${k}" role="menu" aria-label="${label} as" hidden><p class="menu-note">${label} as</p>${FORMATS.map((x) => `<button type="button" role="menuitem">${x}</button>`).join("")}</div></div>`).join("")}</div>`;
// Paging sits in the results toolbar, on the right before Copy and Export: the rows on screen as a range, as a
// collection's "1 – 20" but with no "of N" (nothing is counted), then Previous and Next: out of the grid's height and clear of the
// console history bar under the work area. A query's run: the page number and the hint; a table: rows per page too.
const qPager = `<div class="pager q-pager" id="q-pager" role="group" aria-label="Pages" hidden><span class="pager-hint" id="q-hint" hidden></span><span class="pager-n" id="q-range"></span><button type="button" class="icon-btn" id="q-prev" aria-label="Previous page" title="Previous page">${ic("chevron-left")}</button><button type="button" class="icon-btn" id="q-next" aria-label="Next page" title="Next page">${ic("chevron-right")}</button></div>`;
const tPager = (dflt) => `<div class="pager q-pager" role="group" aria-label="Pages">${rowPick(dflt)}<span class="pager-n">1 – ${dflt}</span><button type="button" class="icon-btn" aria-label="Previous page" title="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page" title="Next page">${ic("chevron-right")}</button></div>`;
// Refresh sits just left of Run: it reads the page on screen again (Run starts over from the first page).
// A query tab shows it only while a paged run is on screen.
const refreshBtn = (id, title, hidden = false) => `<button type="button" class="btn btn-refresh" id="${id}" aria-label="Refresh" title="${title}"${hidden ? " hidden" : ""}>${ic("refresh-cw")}</button>`;
// Run: one button, play icon, its shortcut inside (⌘↵ runs the selection or the statement at the cursor); Run all is ⇧⌘↵
const runGroup = `
          <button type="button" class="btn btn--primary btn--run" id="run" title="Run  ⌘↵">${ic("play", "run-ico")}${ic("loader-circle", "run-spin")}<span class="btn-label">Run</span><span class="run-kbd" aria-hidden="true">⌘↵</span></button>`;

const app = ({ current, side = "", work, overlay = "", chip = "", conns }) => `
<div class="app">${strip(current, chip, conns)}${rail}
  <div class="panel">${HB[current] ? side.replace(/\n\s*<\/aside>/g, `${connStatus(current)}\n    </aside>`) : side}
    <main class="work">${work}
    </main>
  </div>
</div>${overlay}`;

// Table and collection tabs: rows per page. The default is the connection's row limit, else Settings' (20 in the
// preview); a pick holds for this tab only and reads from the first page again. Settings stay as they are.
const rowPick = (dflt, what = "Rows") => `<span class="row-pick"><span class="row-pick-face" aria-hidden="true"><span data-row-face>${dflt}</span>${ic("chevron-down")}</span><select data-row-pick aria-label="${what} per page for this tab" title="${what} per page">${[...new Set([dflt, 50, 100, 200, 500, 1000])].sort((a, b) => a - b).map((n) => `<option value="${n}"${n === dflt ? " selected" : ""}>${n.toLocaleString("en-US")}</option>`).join("")}</select></span>`;
const sel = (label, opts) => `<span class="ctx-select"><select aria-label="${label}">${opts.map((o) => `<option>${o}</option>`).join("")}</select>${ic("chevron-down")}</span>`;
// Query 5's autocomplete: the tables are what the schema tree already loaded; the columns stand in for the
// one catalog read per table that the app makes the first time a statement needs that table
const AC_COLS = {
  orders: [["id", "int8", 1], ["customer_id", "int8"], ["status", "text"], ["total", "numeric(12,2)"], ["currency", "char(3)"], ["created_at", "timestamptz"], ["updated_at", "timestamptz"], ["shipped_at", "timestamptz"], ["meta", "jsonb"]],
  order_items: [["id", "int8", 1], ["order_id", "int8"], ["product_id", "int8"], ["qty", "int4"], ["unit_price", "numeric(10,2)"]],
  customers: CUST_COLS.map(([n, t]) => (n === "id" ? [n, t, 1] : [n, t])),
  products: [["id", "int8", 1], ["sku", "text"], ["name", "text"], ["price", "numeric(10,2)"], ["active", "bool"], ["created_at", "timestamptz"]],
  refunds: [["id", "int8", 1], ["order_id", "int8"], ["amount", "numeric(12,2)"], ["reason", "text"], ["created_at", "timestamptz"]],
  shipments: [["id", "int8", 1], ["order_id", "int8"], ["carrier", "text"], ["tracking_no", "text"], ["shipped_at", "timestamptz"], ["delivered_at", "timestamptz"]],
  warehouses: [["id", "int4", 1], ["code", "text"], ["city", "text"]],
  schema_migrations: [["version", "text", 1], ["applied_at", "timestamptz"]],
  daily_revenue: [["day", "date"], ["orders", "int8"], ["revenue", "numeric"]],
  open_orders: [["id", "int8"], ["customer_id", "int8"], ["total", "numeric(12,2)"], ["created_at", "timestamptz"]],
};
const AC_DATA = {
  schema: "public",
  schemas: { public: { loaded: true, tables: [...TABLES.map(([n, e]) => [n, "table", e]), ["daily_revenue", "view"], ["open_orders", "view"]] }, audit: { loaded: false, tables: [] } },
  columns: AC_COLS,
};
const acOverlay = `
<div class="menu ac-menu" id="ac-menu" role="listbox" aria-label="Suggestions" hidden></div>
<script type="application/json" id="ac-data">${JSON.stringify(AC_DATA).replace(/</g, "\\u003c")}</script>`;
// heartbeat got no answer while nothing ran: a bar over the tab, until a ping answers again or Reconnect works
const hbBanner = (conn, where) => `
      <div class="hb-bar" id="hb-bar" role="status" hidden>
        ${ic("unplug", "hb-bar-ico")}
        <div class="hb-bar-text">
          <strong data-hb-say="down">${conn} stopped answering</strong><strong data-hb-say="retry" hidden>Checking ${conn} again…</strong>
          <span data-hb-say="down">No reply from ${where} since 14:32. Trying again every 30 s.</span><span data-hb-say="retry" hidden>Pinging ${where}. Nothing you typed is lost.</span>
        </div>
        <button type="button" class="btn" id="hb-reconnect">Reconnect</button>
      </div>`;
const queryWork = `${tabsbar("q1", ["q1", "q2", "q3", "q4", "q5"])}${hbBanner("shop_prod", "localhost:5432")}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-postgres">PG</span><strong>shop_prod</strong><span class="sep">/</span>${sel("Database", ["shop", "shop_staging"])}<span class="sep">/</span>${sel("Schema", ["public", "audit"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Refunds by customer</button><span class="path" id="q-path">Saved queries / Reports</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
<pre class="code" id="code-q1" tabindex="0" aria-label="SQL editor, Query 1"><span class="l"><span class="q-c">-- Refunds in the last 30 days, by customer</span></span><span class="l"><span class="q-k">select</span> c.email, c.is_vip,</span><span class="l"><span class="ind">       </span><span class="q-f">count</span>(*) <span class="q-k">as</span> refunds,</span><span class="l"><span class="ind">       </span><span class="q-f">sum</span>(o.total) <span class="q-k">as</span> refunded,</span><span class="l"><span class="ind">       </span><span class="q-f">max</span>(o.created_at) <span class="q-k">as</span> last_refund</span><span class="l"><span class="q-k">from</span> <span class="q-tb">orders</span> o</span><span class="l"><span class="q-k">join</span> <span class="q-tb">customers</span> c <span class="q-k">on</span> c.id = o.customer_id</span><span class="l"><span class="q-k">where</span> o.status = <span class="q-s">'refunded'</span></span><span class="l"><span class="ind">  </span><span class="q-k">and</span> o.created_at &gt; <span class="q-f">now</span>() - <span class="q-k">interval</span> <span class="q-s">'30 days'</span></span><span class="l cur"><span class="q-k">group by</span> c.email, c.is_vip <span class="q-k">order by</span> refunded <span class="q-k">desc</span></span><span class="l"><span class="q-k">limit</span> <span class="q-n">500</span>;</span></pre>
<pre class="code" id="code-q2" tabindex="0" aria-label="SQL editor, Query 2" hidden><span class="l cur"><span class="q-k">select</span> id, <span class="q-err" id="q2-col">totl</span> <span class="q-k">from</span> <span class="q-tb">orders</span> <span class="q-k">where</span> status = <span class="q-s">'paid'</span> <span class="q-k">limit</span> <span class="q-n">500</span>;</span></pre>
<pre class="code" id="code-q3" tabindex="0" aria-label="SQL editor, Query 3" hidden><span class="l cur"><span class="q-k">select</span> * <span class="q-k">from</span> <span class="q-tb">customers</span>;</span></pre>
<pre class="code" id="code-q4" tabindex="0" aria-label="SQL editor, Query 4" hidden><span class="l"><span class="q-k">select</span> id, status, subject, body</span><span class="l"><span class="q-k">from</span> <span class="q-tb">support_tickets</span></span><span class="l cur"><span class="q-k">limit</span> <span class="q-n">50</span>;</span></pre>
<div class="code-edit" id="code-q5" hidden><div class="code-edit-grid"><pre class="code" id="q5-code" aria-hidden="true"></pre><textarea class="code-input" id="q5-input" aria-label="SQL editor, Query 5" spellcheck="false" autocorrect="off" autocapitalize="off" wrap="off" aria-autocomplete="list" aria-controls="ac-menu"></textarea></div></div>
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">14</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">38&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1">
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 1">
              <table class="grid"><thead><tr>${ROWHEAD}${th("email", "text")}${th("is_vip", "bool")}${th("refunds", "int8", { num: 1 })}${th("refunded", "numeric", { num: 1 })}${th("last_refund", "timestamptz")}</tr></thead><tbody>
${Q1}
              </tbody></table>
            </div>${inspector("email", "text", 3, "mei.tanaka@example.org")}
          </div>
          <div class="state" data-when="full" data-for="q2" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 2">
              <table class="grid"><thead><tr>${ROWHEAD}${th("id", "int8", { num: 1 })}${th("total", "numeric(12,2)", { num: 1 })}</tr></thead><tbody>
${Q2}
              </tbody></table>
            </div>${inspector("id", "int8", 1, "10482")}
          </div>
          <div class="state" data-when="full" data-for="q3" data-page="0" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 3">
              <table class="grid pin"><thead><tr>${ROWHEAD}${CUST_COLS.map(([n, t]) => th(n, t, { num: /^(int|numeric)/.test(t) })).join("")}</tr></thead><tbody>
${CUSTOMERS}
              </tbody></table>
            </div>${inspector("id", "int8", 1, "3100")}
          </div>
          <div class="state" data-when="full" data-for="q3" data-page="20" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 3, rows 21 to 32">
              <table class="grid pin"><thead><tr>${ROWHEAD}${CUST_COLS.map(([n, t]) => th(n, t, { num: /^(int|numeric)/.test(t) })).join("")}</tr></thead><tbody>
${CUSTOMERS_P2}
              </tbody></table>
            </div>
          </div>
          <div class="state" data-when="full" data-for="q4" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 4">
              <table class="grid"><thead><tr>${ROWHEAD}${th("id", "int8", { num: 1 })}${th("status", "text")}${th("subject", "text")}${th("body", "text")}</tr></thead><tbody>
${TICKET_ROWS}
              </tbody></table>
            </div>${inspector("id", "int8", 1, "812")}
          </div>
          <div class="state" data-when="full" data-for="q5" hidden>${esRun("sql")}</div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on shop_prod</strong><span>Started 0.4&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "empty", icon: "inbox", title: "The query returned no rows" })}</div>
          <div class="state" data-when="nomore" data-for="q3" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 3, page 3: no rows">
              <table class="grid pin"><thead><tr>${ROWHEAD}${CUST_COLS.map(([n, t]) => th(n, t, { num: /^(int|numeric)/.test(t) })).join("")}</tr></thead><tbody></tbody></table>
            </div>
          </div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>Column totl does not exist</strong>
            <span class="hint-line">PostgreSQL stopped at line 1 and suggests the column you may have meant.</span>
<pre class="db-says"><span class="bad">ERROR:  column "totl" does not exist</span>
LINE 1: select id, totl from orders where status = 'paid' limit 500;
                   ^
HINT:  Perhaps you meant to reference the column "orders.total".</pre>
            <div class="actions"><button type="button" class="btn" id="q2-fix">Use orders.total and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to shop_prod</strong>
            <span class="msg">server closed the connection unexpectedly</span>
            <span class="hint-line">localhost:5432 stopped answering while the query ran. Nothing was changed.</span>
            <span class="hint-line hb-note" hidden>Heartbeat keeps trying every 30 s. The sidebar says Connected when the server's back.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" aria-label="Messages"><span class="l">14 rows in 38 ms, from shop_prod (PostgreSQL 16.4)</span><span class="l">NOTICE: none</span></pre></div>
        </section>
      </div>`;

// ---------- preview bar ----------
const SCREENS = [["home", "Home"], ["index", "Query"], ["table", "Table"], ["diagram", "Diagram"], ["mssql", "SQL Server"], ["oracle", "Oracle"], ["cockroach", "CockroachDB"], ["supabase", "Supabase"], ["clickhouse", "ClickHouse"], ["duckdb", "DuckDB"], ["cassandra", "Cassandra"], ["dynamodb", "DynamoDB"], ["dyntable", "DynamoDB table"], ["mongo", "MongoDB"], ["collection", "Collection"], ["redis", "Redis"], ["key", "Key"], ["elastic", "Elasticsearch"], ["esindex", "Index"], ["qdrant", "Qdrant"], ["qcollection", "Points"], ["settings", "Settings"], ["connect", "New connection"], ["import", "Import from clipboard"], ["updates", "Updates"], ["tasks", "Task manager"], ["console", "Console history"], ["about", "About"], ["modals", "Modals"], ["empty", "Empty states"], ["icons", "Engine icons"]];
const UI_FONTS = `<option value="">System</option><option value="'Helvetica Neue', Helvetica, Arial, sans-serif">Helvetica</option><option value="Avenir Next, Avenir, sans-serif">Avenir</option><option value="Georgia, serif">Georgia</option>`;
const MONO_FONTS = `<option value="">System mono</option><option value="Menlo, monospace">Menlo</option><option value="'Courier New', monospace">Courier</option><option value="Monaco, monospace">Monaco</option>`;
// preview-only: recolour the first connection tab (shop_prod) to try each connection colour on the title strip
const TAB_COLORS = [["5", "Turquoise"], ["2", "Emerald"], ["7", "Sunflower"], ["3", "Carrot"], ["6", "Alizarin (red)"], ["1", "River"], ["8", "Asphalt"], ["4", "Amethyst"]]
  .map(([v, l]) => `<option value="${v}"${v === "6" ? " selected" : ""}>${l}</option>`).join("");
// one row, so the app gets the window: screens and states are pickers, not walls of tabs. [ and ] step the states.
const bar = (cur, states = [], fonts = false) => `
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
    <label>shop_prod colour <select data-tabc>${TAB_COLORS}</select></label>${fonts ? `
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
const page = ({ title, desc, barHtml, body, script = "" }) => (checkScript(title, `${COMMON}\n${script.trim()}\npvStart();`), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="stylesheet" href="./app.css">
<link rel="stylesheet" href="./preview.css">
<script src="./themes.js"></script>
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
const js = (f) => fs.readFileSync(`${SP}${f}`, "utf8");
const pages = {};

// Engine glyphs: the capy-style set from capy-glyphs.mjs (approved 2026-12-07), the same as src/components/EngineIcon.tsx.
// PREV_ENGINE_GLYPH is the set before it, kept only so the Engine icons screen can show the two side by side.
const ENGINE_NAME = { postgres: "PostgreSQL", mysql: "MySQL", mariadb: "MariaDB", sqlite: "SQLite", mongo: "MongoDB", redis: "Redis", elasticsearch: "Elasticsearch", opensearch: "OpenSearch", mssql: "SQL Server", oracle: "Oracle", cockroach: "CockroachDB", supabase: "Supabase", clickhouse: "ClickHouse", duckdb: "DuckDB", cassandra: "Cassandra", dynamodb: "DynamoDB", qdrant: "Qdrant" };
const ld = (l, d) => `light-dark(${l}, ${d})`;
const PREV_ENGINE_GLYPH = {
  postgres: `<path d="M4.2 3C5.4 1.9 7.6 1.5 9.6 1.9C12.4 2.5 14 4.5 13.7 7.4C13.5 9.2 12.6 10.4 11.3 10.7L11.5 13.2C11.5 14 10.7 14.5 10 14L9.1 13.3V11C7.8 11.1 6.6 10.8 5.7 10.1C5.4 11.2 4.8 12.2 3.8 12.5C3 12.7 2.4 11.9 2.8 11.2C3.4 10.1 3.3 8.8 2.9 7.6C2.4 5.9 2.8 4.2 4.2 3Z" style="fill:${ld("#336791", "#4c82b5")};stroke:${ld("#ffffff", "#e6eef5")}" stroke-width="0.8" stroke-linejoin="round"/><path d="M9.6 4.5C10.8 5.3 11.3 6.8 10.8 8.4" style="stroke:${ld("#ffffff", "#e6eef5")}" stroke-width="0.8" stroke-linecap="round"/><circle cx="7.6" cy="5.4" r="0.8" style="fill:${ld("#ffffff", "#e6eef5")}"/>`,
  mysql: `<path d="M1.5 12C3.1 8.3 6.3 5.7 10.2 5.2C11 4.1 12.1 3.3 13.6 3.1C13.2 4 13.1 4.9 13.4 5.7C14.2 6.6 14.6 7.9 14.4 9.3C13.8 8.5 12.8 8 11.7 8C8.7 8 5.4 9.6 1.5 12Z" style="fill:${ld("#00758f", "#2a9bb5")}"/><path d="M11.8 9.7C12.4 10.9 12.3 12.4 11.5 13.7C11.3 12.5 10.6 11.6 9.7 11.1" style="stroke:${ld("#f29111", "#f5a742")}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  sqlite: `<path d="M2 3.5C2 2.67 2.67 2 3.5 2H10.2L7.6 14H3.5C2.67 14 2 13.33 2 12.5V3.5Z" style="fill:${ld("#0f80cc", "#3d8fd1")}"/><path d="M14.2 1.4C11.3 2.4 9.3 5.4 8.6 9.3L8 14H8.9L9.5 9.7C12.6 8.6 14.5 5.4 14.2 1.4Z" style="fill:${ld("#0b4f82", "#9ccbf0")}"/><path d="M13.4 2.9C11.7 4.6 10.4 6.9 9.5 9.6" style="stroke:${ld("#bfe0f7", "#1e3a52")}" stroke-width="0.7" stroke-linecap="round"/>`,
  // Redis: three stacked layers in Redis red; ypacapy's own drawing, not the Redis logo
  redis: `<path d="M8 1.8L14.2 4.4L8 7L1.8 4.4Z" style="fill:${ld("#d82c20", "#ff5a4e")}"/><path d="M1.8 7.4L8 10L14.2 7.4V8.8L8 11.4L1.8 8.8Z" style="fill:${ld("#a41e11", "#e8443a")}"/><path d="M1.8 10.6L8 13.2L14.2 10.6V12L8 14.6L1.8 12Z" style="fill:${ld("#a41e11", "#e8443a")}"/>`,
  // Elasticsearch: three index bars in Elastic's yellow, teal and pink; ypacapy's own drawing, not the Elastic logo
  elasticsearch: `<rect x="1.8" y="2.2" width="12.4" height="3.2" rx="1.6" style="fill:${ld("#f0b400", "#fec514")}"/><rect x="1.8" y="6.4" width="8.6" height="3.2" rx="1.6" style="fill:${ld("#00a69b", "#24d0c4")}"/><rect x="1.8" y="10.6" width="10.8" height="3.2" rx="1.6" style="fill:${ld("#d6337f", "#f76aab")}"/>`,
  // OpenSearch: an arc and a dot in OpenSearch blue; ypacapy's own drawing, not the OpenSearch logo
  opensearch: `<path d="M2.6 13.4A10.8 10.8 0 0 1 13.4 2.6" style="stroke:${ld("#005eb8", "#5aa2ec")}" stroke-width="2.2" stroke-linecap="round"/><circle cx="11.6" cy="11.6" r="2.4" style="fill:${ld("#0089c7", "#3ec0f2")}"/>`,
  // SQL Server: a cylinder in SQL Server red with a light slash across it; ypacapy's own drawing, not the Microsoft logo
  mssql: `<path d="M2.6 3.8V12.2C2.6 13.4 5 14.4 8 14.4C11 14.4 13.4 13.4 13.4 12.2V3.8" style="fill:${ld("#b52e31", "#e5484d")}"/><ellipse cx="8" cy="3.8" rx="5.4" ry="2.2" style="fill:${ld("#d9474b", "#ff6b6f")}"/><path d="M5 12L11.2 6.4" style="stroke:${ld("#ffffff", "#2a1011")}" stroke-width="1.3" stroke-linecap="round"/>`,
  // MariaDB (proposed): the seal from openidea (src/ui/openidea/database/mariadb.svg, Apache-2.0); openidea has no _dark
  // file, so a lighter copper in dark, and the eye goes dark against it
  mariadb: `<path d="M14.5 2.5C13 2.6 12.4 3.6 11.4 4.4C9.6 5.8 7.4 5.4 5.6 6.6C3.6 7.9 3 10.4 1.5 12.6C3.4 11.6 4.4 12.4 6.4 11.3C8.1 10.3 8.8 8.4 10.4 7.4C11.9 6.4 13.9 5.9 14.5 2.5Z" style="fill:${ld("#c0765a", "#e0a084")}"/><circle cx="12.4" cy="4.5" r="0.6" style="fill:${ld("#ffffff", "#2b1a13")}"/>`,
  // CockroachDB: the insect mark from openidea (src/ui/openidea/database/cockroach.svg, Apache-2.0), a lighter violet in dark
  cockroach: `<path d="M8 4.2C6.6 2.6 4.6 1.9 2.6 2.2C2.4 5.6 4.4 8.7 8 10.4C11.6 8.7 13.6 5.6 13.4 2.2C11.4 1.9 9.4 2.6 8 4.2Z" style="stroke:${ld("#6933ff", "#a68bff")}" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 4.2V14" style="stroke:${ld("#6933ff", "#a68bff")}" stroke-width="1.3" stroke-linecap="round"/>`,
  // ClickHouse (proposed): the column bars from openidea (src/ui/openidea/database/clickhouse.svg, Apache-2.0) on its dark tile, a lighter tile in dark
  clickhouse: `<rect x="0.5" y="0.5" width="15" height="15" rx="2" style="fill:${ld("#161616", "#2b2b2b")}"/><g style="fill:${ld("#fcff74", "#fcff74")}"><rect x="2.6" y="2.6" width="1.2" height="10.8" rx="0.1"/><rect x="5" y="2.6" width="1.2" height="10.8" rx="0.1"/><rect x="7.4" y="2.6" width="1.2" height="10.8" rx="0.1"/><rect x="9.8" y="2.6" width="1.2" height="10.8" rx="0.1"/><rect x="12.2" y="6.8" width="1.2" height="2.4" rx="0.1"/></g>`,
  // DuckDB (proposed): a duck's head and bill on a round tile; ypacapy's own 16px drawing (openidea has no DuckDB icon).
  // DuckDB's yellow on near-black; in dark the tile turns yellow and the duck dark, so it doesn't sink into the background.
  duckdb: `<circle cx="8" cy="8" r="7.4" style="fill:${ld("#1c1c1c", "#fff100")}"/><circle cx="6.3" cy="8" r="3.3" style="fill:${ld("#fff100", "#1c1c1c")}"/><rect x="9.3" y="6.8" width="4.5" height="2.4" rx="1.2" style="fill:${ld("#fff100", "#1c1c1c")}"/>`,
  // Cassandra (proposed): an eye with three rays over it, after Apache Cassandra's eye mark; ypacapy's own 16px drawing
  // (openidea has no Cassandra icon). Cassandra's blue, a lighter blue in dark.
  cassandra: `<path d="M1.6 9.2C3.3 6.3 5.5 4.9 8 4.9C10.5 4.9 12.7 6.3 14.4 9.2C12.7 12.1 10.5 13.5 8 13.5C5.5 13.5 3.3 12.1 1.6 9.2Z" style="stroke:${ld("#1287b1", "#5bb8dc")}" stroke-width="1.3" stroke-linejoin="round"/><circle cx="8" cy="9.2" r="2.4" style="fill:${ld("#1287b1", "#5bb8dc")}"/><circle cx="8.8" cy="8.4" r="0.7" style="fill:${ld("#ffffff", "#10222b")}"/><path d="M8 1.2V3M4.2 2L5 3.6M11.8 2L11 3.6" style="stroke:${ld("#1287b1", "#5bb8dc")}" stroke-width="1.3" stroke-linecap="round"/>`,
  // Qdrant (proposed): a vector, an arrow out of the origin, between two points; ypacapy's own drawing, not the Qdrant logo
  qdrant: `<path d="M3.2 12.8L11.6 4.4" style="stroke:${ld("#dc244c", "#ff5c7c")}" stroke-width="1.9" stroke-linecap="round"/><path d="M7.4 3.9H12.1V8.6" style="stroke:${ld("#dc244c", "#ff5c7c")}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="5" r="1.7" style="fill:${ld("#24386c", "#8fa6e0")}"/><circle cx="12.2" cy="12.4" r="1.7" style="fill:${ld("#24386c", "#8fa6e0")}"/>`,
  mongo: `<path d="M8 1.2C8 1.2 3.9 4.7 3.9 9C3.9 11.5 5.6 13.3 7.5 13.8L7.7 15.2H8.3L8.5 13.8C10.4 13.3 12.1 11.5 12.1 9C12.1 4.7 8 1.2 8 1.2Z" style="fill:${ld("#00684a", "#00a35c")}"/><path d="M8 3.4V13.6" style="stroke:${ld("#c1f2d6", "#0b3b2a")}" stroke-width="0.8" stroke-linecap="round"/>`,
};
PREV_ENGINE_GLYPH.dynamodb = CAPY_GLYPH.dynamodb;
PREV_ENGINE_GLYPH.oracle = CAPY_GLYPH.oracle;
const engIco = (engine, size = 14) => `<svg class="engine-ico" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">${CAPY_GLYPH[engine]}</svg>`;
// New connection's engine picker: grouped by family, with a filter. The data-example engines are
// stand-ins for the "20 engines" preview state only (a plain database glyph, never picked).
const ENGINE_FAMILIES = [
  ["SQL", [["postgres", "postgres postgresql pg"], ["mysql", "mysql"], ["mariadb", "mariadb maria mysql"], ["sqlite", "sqlite file"], ["mssql", "sql server mssql microsoft azure sql t-sql tsql"], ["oracle", "oracle ora pl/sql plsql tns sid service name pdb"], ["cockroach", "cockroachdb cockroach crdb postgres wire"], ["supabase", "supabase supa postgres pooler supavisor"]]],
  ["Document", [["mongo", "mongodb mongo atlas"], ["CouchDB", "couchdb"]]],
  ["Key-value", [["redis", "redis cache"], ["Valkey", "valkey"], ["Memcached", "memcached"], ["dynamodb", "dynamodb dynamo aws amazon partiql key-value"]]],
  ["Search", [["elasticsearch", "elasticsearch elastic es"], ["opensearch", "opensearch os"], ["Meilisearch", "meilisearch"], ["Typesense", "typesense"]]],
  ["Vector", [["qdrant", "qdrant vector embeddings similarity"]]],
  ["Columnar", [["clickhouse", "clickhouse ch olap columnar analytics"], ["duckdb", "duckdb duck parquet olap columnar analytics file"]]],
  ["Wide-column", [["cassandra", "cassandra cql scylla scylladb wide column"]]],
  ["Graph", [["Neo4j", "neo4j cypher"]]],
];
const engOpt = ([id, k]) => {
  const real = id in ENGINE_NAME, name = real ? ENGINE_NAME[id] : id;
  return `<button type="button" class="cxn-opt" role="option" aria-selected="${id === "postgres"}" tabindex="-1" data-engine="${real ? id : id.toLowerCase().replace(/\W/g, "")}" data-name="${name}" data-k="${k}"${real ? "" : " data-example hidden"}>${real ? engIco(id, 18) : ic("database", "engine-ico")}<span>${name}</span>${ic("check", "tick")}</button>`;
};
const engPop = `<div class="cxn-eng-pop" id="c-engine-pop" hidden>
        <div class="cxn-eng-find">${ic("search")}<input class="field" id="c-engine-q" placeholder="Find an engine" aria-label="Find an engine" aria-controls="c-engine-list" autocomplete="off" spellcheck="false"></div>
        <div class="cxn-eng-list" id="c-engine-list" role="listbox" aria-labelledby="c-engine-l">${ENGINE_FAMILIES.map(([fam, list], i) => `<div class="cxn-eng-grp" role="group" aria-labelledby="eg-${i}" data-family="${fam}"${list.some(([id]) => id in ENGINE_NAME) ? "" : " hidden"}><span class="cxn-eng-h" id="eg-${i}">${fam}</span><div class="cxn-eng-opts">${list.map(engOpt).join("")}</div></div>`).join("")}</div>
        <p class="cxn-eng-none" id="c-engine-none" hidden>No engine matches that.</p>
      </div>`;

// ---------- Proposed: Info in the asks' shape (.dialog.auth.ask) ----------
// The same family as the approved asks: the engine's tile as the badge, the title and where it lives, the figures in
// tiles, inset cards for storage and indexes with bars, and Refresh | Close as halves. Every id and data hook the
// plain dialog carried stays, so page-mongo-info.js drives it as before. Reading keeps the dialog's shape: placeholder
// tiles with a shimmer sweeping across them, the read line says what it's reading, and Refresh spins.
const sShell = (cls, labelledby, inner, root = "") => `<div class="backdrop"${root}><div class="dialog auth ask ${cls}" role="dialog" aria-modal="true" aria-labelledby="${labelledby}">${inner}
  </div></div>`;
const sHead = (badge, id, title, sub) => `
    <div class="auth-head">${badge}<div class="auth-head-text"><h2 id="${id}">${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div></div>`;
const sBadge = (icon, tone = "") => `<span class="auth-badge${tone ? " auth-badge--" + tone : ""}">${ic(icon)}</span>`;
const sTileBadge = (engine, n) => `<span class="proj-tile inf-badge" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engIco(engine, 20)}</span>`;
const sStat = (k, v, note = "", extra = "") => `<div class="inf-stat"><span class="inf-k">${k}</span><strong class="inf-v">${extra}${v}</strong>${note ? `<small>${note}</small>` : ""}</div>`;
const sSkel = (n) => `<div class="inf-stats inf-skel" aria-hidden="true">${Array.from({ length: n }, () => `<div class="inf-stat"><span class="sk sk-k"></span><span class="sk sk-v"></span><span class="sk sk-n"></span></div>`).join("")}</div>`;
const sSkelCard = (rows, cls = "") => `<div class="inf-card inf-skel-card${cls}" aria-hidden="true">${rows}</div>`;
const sWhen = (busy, t) => `
      <p class="inf-when">${ic(busy ? "loader-circle" : "clock", busy ? "spin" : "")}<span>${t}</span></p>`;
// Refresh carries both icons; the loading state shows the spinning one (CSS), page-mongo-info.js sets aria-busy
const sInfoActions = `
    <footer class="auth-actions"><button type="button" class="btn auth-btn" id="info-refresh">${ic("refresh-cw", "inf-r-idle")}${ic("loader-circle", "spin inf-r-busy")}Refresh</button><button type="button" class="btn auth-btn auth-btn--primary" data-info-close>Close</button></footer>`;
const infoDlg = ({ badge, name, sub, ready, skel, readWhen, readingWhen, dflt = "" }) => sShell("inf-dlg", "info-title", `${sHead(badge, "info-title", `<span id="info-name">${name}</span>`, sub)}
    <div class="info-body" data-info-state="ready">${ready}${sWhen(false, readWhen)}
    </div>
    <div class="info-body" data-info-state="loading" hidden>${skel}${sWhen(true, readingWhen)}
    </div>${sInfoActions}`, ` id="info-dlg"${dflt ? ` data-default="${dflt}"` : ""} hidden`);

// Home
// A connection card. Its "…" shows on hover and holds every action: Edit, Duplicate, Pin to top, Move to group, Remove.
// In Pinned its footer also names the group it belongs to (.pin-from).
const GROUPS = ["Production", "Staging"];
const card = ([name, icon, n, engine], [head, tail], when, o = {}) => `
          <div class="project-card conn-card"${o.id ? ` data-card="${o.id}"` : ""} data-group="${esc(o.group || "")}" data-q="${esc(`${name} ${head}${tail} ${{ postgres: "postgresql pg", mysql: "mysql", mariadb: "mariadb maria", sqlite: "sqlite", mongo: "mongodb mongo", redis: "redis cache", elasticsearch: "elasticsearch elastic search", opensearch: "opensearch search", qdrant: "qdrant vector", mssql: "sql server mssql", oracle: "oracle pl/sql", cockroach: "cockroachdb crdb", supabase: "supabase postgres", clickhouse: "clickhouse", duckdb: "duckdb duck", cassandra: "cassandra cql", dynamodb: "dynamodb dynamo aws" }[engine]} ${o.group || ""}`.toLowerCase())}">
            <button type="button" class="project-open" aria-label="Open ${name}, ${head}${tail}" data-href="${openHref(engine)}"></button>
            <span class="proj-tile" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engIco(engine, 22)}</span>
            <span class="conn-id"><span class="proj-name">${name}</span><span class="proj-cols"><span class="sr-only">${ENGINE_NAME[engine]}</span><span class="addr"><span class="addr-head">${head}</span><span class="addr-tail">${tail}</span></span></span></span>
            <span class="proj-when"><span class="pin-from">${o.group ? `${o.group} · ` : ""}</span>${when}</span>${o.id ? `
            <span class="card-actions">
              <span class="menu-anchor">
                <button type="button" class="icon-btn" title="More actions" aria-label="More actions for ${name}" aria-haspopup="menu" aria-expanded="false" data-menu="cm-${o.id}">${ic("ellipsis-vertical")}</button>
                <div class="menu card-menu" id="cm-${o.id}" role="menu" aria-label="Actions for ${name}" hidden>
                  <button type="button" role="menuitem" data-href="./connect.html">${ic("settings-2")}<span class="menu-name">Edit connection</span></button>
                  <button type="button" role="menuitem" data-duplicate>${ic("copy")}<span class="menu-name">Duplicate</span></button>
                  <button type="button" role="menuitem" data-pin>${ic("pin")}<span class="menu-name">Pin to top</span></button>
                  <hr>
                  <p class="menu-note">Move to group</p>
${(o.groups || GROUPS).map((g) => `                  <button type="button" role="menuitemradio" aria-checked="${g === o.group}">${ic("folder")}<span class="menu-name">${g}</span>${ic("check", "tick")}</button>`).join("\n")}
                  <button type="button" role="menuitem" data-new-group>${ic("folder-plus")}<span class="menu-name">New group…</span></button>${o.group ? `
                  <button type="button" role="menuitem">${ic("folder-minus")}<span class="menu-name">Remove from group</span></button>` : ""}
                  <hr>
                  <button type="button" role="menuitem" class="danger" data-remove="${name}">${ic("shredder")}<span class="menu-name">Remove connection</span></button>
                </div>
              </span>
            </span>` : ""}
          </div>`;
const newCard = (group) => `
          <button type="button" class="project-card project-card--new conn-card" data-href="./connect.html${group ? `?group=${encodeURIComponent(group)}` : ""}">${ic("plus")}New connection</button>`;
// A group: a folding head (name, how many, how many open) with Open all and a "…" menu, over its cards
const groupSection = (id, name, cards, { open = 0 } = {}) => `
      <section class="conn-group" data-group-id="${id}">
        <div class="group-head">
          <button type="button" class="group-toggle" aria-expanded="true" aria-controls="g-${id}">${ic("chevron-down", "g-caret")}<h2 data-group-name>${name}</h2><span class="group-count">${cards.length}</span></button>
          <input class="field group-rename" aria-label="Group name" value="${name}" spellcheck="false" hidden>
          ${open ? `<span class="group-live"><span class="dot" aria-hidden="true"></span>${open} open</span>` : ""}
          <span class="drop-note">Drop to move into ${name}</span>
          <span class="group-actions">
            <button type="button" class="btn" title="Open every connection in ${name}">${ic("plug-zap")}Open all</button>
            <span class="menu-anchor">
              <button type="button" class="icon-btn" title="More actions" aria-label="More actions for ${name}" aria-haspopup="menu" aria-expanded="false" data-menu="gm-${id}">${ic("ellipsis")}</button>
              <div class="menu" id="gm-${id}" role="menu" aria-label="Actions for ${name}" hidden>
                <button type="button" role="menuitem" data-href="./connect.html?group=${encodeURIComponent(name)}">${ic("plus")}New connection here</button>
                <button type="button" role="menuitem" data-rename>${ic("pencil")}Rename group</button>${open ? `
                <button type="button" role="menuitem">${ic("x")}Close ${open} open</button>` : ""}
                <hr>
                <button type="button" role="menuitem">${ic("folder-minus")}Ungroup</button>
                <p class="menu-note">Ungroup keeps the connections. They move to Ungrouped.</p>
              </div>
            </span>
          </span>
        </div>
        <div class="projects" id="g-${id}">${cards.join("")}${newCard(name)}
        </div>
      </section>`;
// Pinned: at the top, above every group. A pinned card leaves its group's grid and sits here, whatever group it's in.
// Hidden while nothing is pinned; dropping a card on it pins it.
const pinnedSection = (id) => `
      <section class="conn-group conn-pinned" data-group-id="${id}" aria-label="Pinned" hidden>
        <div class="group-head"><h2>${ic("pin", "pin-mark")}Pinned</h2><span class="group-count">0</span><span class="drop-note">Drop to pin</span></div>
        <div class="projects"></div>
      </section>`;
const C = {
  shop: card(CONNS[0], ["localhost", ":5432 / shop"], "Opened today at 09:41", { id: "shop", group: "Production" }),
  // what Duplicate makes: same address, group and colour, "copy" on the name, never opened
  shopCopy: card(["shop_prod copy", "server", 6, "postgres"], ["localhost", ":5432 / shop"], "Not opened yet", { id: "shopcopy", group: "Production" }),
  cms: card(CONNS[2], ["10.0.4.12", ":3306 / cms"], "Opened yesterday at 16:40", { id: "cms", group: "Production" }),
  events: card(["events_prod", "server", 2, "mongo"], ["events-prod.x1y2z.mongodb.net", " / events"], "Opened today at 09:58", { id: "events", group: "Production" }),
  cache: card(["cache_prod", "server", 3, "redis"], ["cache-prod.k3j9qa.ng.0001.apse3.cache.amazonaws.com", ":6379 / db0"], "Opened today at 10:02", { id: "cache", group: "Production" }),
  logs: card(["logs_prod", "server", 7, "elasticsearch"], ["logs-prod.es.ap-southeast-1.aws.found.io", ":9243"], "Opened today at 10:04", { id: "logs", group: "Production" }),
  vectors: card(["vectors_prod", "server", 5, "qdrant"], ["a1b2c3d4-5e6f.us-east4-0.gcp.cloud.qdrant.io", ":6333"], "Opened today at 10:12", { id: "vectors", group: "Production" }),
  staging: card(["billing_staging", "server", 4, "postgres"], ["billing-staging.abc123xyz789.ap-southeast-3.rds.amazonaws.com", ":5432 / postgres"], "Opened today at 09:12", { id: "staging", group: "Staging" }),
  analytics: card(CONNS[1], ["~/data/", "analytics.sqlite"], "Opened today at 08:30", { id: "analytics" }),
  backup: card(["production.sqlite", "hard-drive", 2, "sqlite"], ["~/data/backup/", "production.sqlite"], "Opened today at 08:55", { id: "backup" }),
};
// 40 connections: six groups (Archive folded) and nine strays, for how Home reads at scale
const RDS = (h) => `${h}.abc123xyz789.ap-southeast-3.rds.amazonaws.com`;
const MANY = [
  ["Production", 1, [
    ["shop_prod", "postgres", 1, RDS("shop-prod"), ":5432 / shop", "Opened today at 09:41"],
    ["orders_prod", "postgres", 1, RDS("orders-prod"), ":5432 / orders", "Opened today at 09:20"],
    ["inventory_prod", "postgres", 5, RDS("inventory-prod"), ":5432 / inventory", "Opened yesterday at 17:02"],
    ["legacy_cms", "mysql", 3, "10.0.4.12", ":3306 / cms", "Opened yesterday at 16:40"],
    ["events_prod", "mongo", 2, "events-prod.x1y2z.mongodb.net", " / events", "Opened today at 09:58"],
    ["cache_prod", "redis", 3, "cache-prod.k3j9qa.ng.0001.apse3.cache.amazonaws.com", ":6379 / db0", "Opened today at 10:02"],
    ["logs_prod", "elasticsearch", 7, "logs-prod.es.ap-southeast-1.aws.found.io", ":9243", "Opened today at 10:04"],
    ["vectors_prod", "qdrant", 5, "a1b2c3d4-5e6f.us-east4-0.gcp.cloud.qdrant.io", ":6333", "Opened today at 10:12"],
    ["auth_prod", "postgres", 7, RDS("auth-prod"), ":5432 / auth", "Opened 3 days ago"],
    ["search_prod", "mysql", 6, "10.0.4.31", ":3306 / search", "Opened 4 days ago"],
    ["notifications_prod", "postgres", 8, RDS("notifications-prod"), ":5432 / notify", "Opened last week"],
    ["reporting_replica", "postgres", 4, RDS("reporting-replica-1"), ":5432 / reporting", "Opened last week"],
  ]],
  ["Staging", 0, [
    ["billing_staging", "postgres", 4, RDS("billing-staging"), ":5432 / postgres", "Opened today at 09:12"],
    ["shop_staging", "postgres", 1, RDS("shop-staging"), ":5432 / shop", "Opened yesterday at 11:15"],
    ["orders_staging", "postgres", 1, RDS("orders-staging"), ":5432 / orders", "Opened 2 days ago"],
    ["cms_staging", "mysql", 3, "10.1.4.12", ":3306 / cms", "Opened 5 days ago"],
    ["auth_staging", "postgres", 7, RDS("auth-staging"), ":5432 / auth", "Opened last week"],
    ["search_staging", "mysql", 6, "10.1.4.31", ":3306 / search", "Not opened yet"],
    ["sessions_staging", "redis", 3, "sessions-staging.k3j9qa.ng.0001.apse3.cache.amazonaws.com", ":6379 / db2", "Opened 2 days ago"],
  ]],
  ["Analytics", 0, [
    ["warehouse", "postgres", 8, RDS("warehouse"), ":5432 / dwh", "Opened today at 08:12"],
    ["events_2026.sqlite", "sqlite", 2, "~/data/events/", "events_2026.sqlite", "Opened today at 07:58"],
    ["clickstream", "mysql", 6, "10.2.0.8", ":3306 / clicks", "Opened 2 days ago"],
    ["cohorts.sqlite", "sqlite", 2, "~/data/analytics/", "cohorts.sqlite", "Opened 3 days ago"],
    ["funnels.duckdb", "duckdb", 5, "~/data/analytics/", "funnels.duckdb", "Opened yesterday at 17:20"],
    ["metabase_app", "postgres", 5, "10.2.0.15", ":5432 / metabase", "Opened 2 weeks ago"],
  ]],
  ["Payments", 0, [
    ["ledger_prod", "postgres", 7, RDS("ledger-prod"), ":5432 / ledger", "Opened yesterday at 15:30"],
    ["payouts_prod", "postgres", 7, RDS("payouts-prod"), ":5432 / payouts", "Opened 3 days ago"],
    ["ledger_staging", "postgres", 1, RDS("ledger-staging"), ":5432 / ledger", "Opened last week"],
    ["recon.sqlite", "sqlite", 2, "~/Finance/recon/", "recon.sqlite", "Opened 2 weeks ago"],
  ]],
  ["Local dev", 0, [
    ["shop_dev", "postgres", 1, "localhost", ":5432 / shop_dev", "Opened today at 10:02"],
    ["orders_dev", "postgres", 1, "localhost", ":5432 / orders_dev", "Opened yesterday at 18:44"],
    ["cms_dev", "mysql", 3, "localhost", ":3306 / cms", "Opened 2 days ago"],
    ["events_dev", "mongo", 2, "localhost", ":27017 / events", "Opened 3 days ago"],
    ["redis_dev", "redis", 3, "localhost", ":6379 / db0", "Opened 3 days ago"],
    ["audit_local", "opensearch", 1, "localhost", ":9200", "Opened 4 days ago"],
    ["fixtures.sqlite", "sqlite", 2, "~/code/shop/test/", "fixtures.sqlite", "Opened 4 days ago"],
    ["docker_pg16", "postgres", 4, "127.0.0.1", ":55432 / postgres", "Opened last week"],
  ]],
  ["Archive", 0, [
    ["shop_prod_2024", "postgres", 4, RDS("shop-prod-2024-snapshot"), ":5432 / shop", "Opened 3 months ago"],
    ["cms_old", "mysql", 3, "10.0.9.2", ":3306 / cms_old", "Opened 5 months ago"],
    ["migration_2025.sqlite", "sqlite", 2, "~/Archive/", "migration_2025.sqlite", "Not opened yet"],
  ]],
];
const STRAYS = [
  ["analytics.sqlite", "sqlite", 2, "~/data/", "analytics.sqlite", "Opened today at 08:30"],
  ["production.sqlite", "sqlite", 2, "~/data/backup/", "production.sqlite", "Opened today at 08:55"],
  ["scratch", "postgres", 5, "localhost", ":5432 / scratch", "Opened yesterday at 22:10"],
  ["vendor_demo", "mysql", 6, "demo.vendor-db.example.com", ":3306 / demo", "Opened 2 days ago"],
  ["Chinook.sqlite", "sqlite", 2, "~/Downloads/", "Chinook.sqlite", "Opened 3 days ago"],
  ["interview_task", "postgres", 8, "localhost", ":5432 / interview", "Opened last week"],
  ["supabase_side_project", "supabase", 4, "aws-0-ap-southeast-1.pooler.supabase.com", ":5432 / postgres", "Opened last week"],
  ["wp_blog", "mariadb", 3, "127.0.0.1", ":3306 / wordpress", "Opened 3 weeks ago"],
  ["Northwind.sqlite", "sqlite", 2, "~/Downloads/", "Northwind.sqlite", "Not opened yet"],
];
const MANY_GROUPS = MANY.map(([g]) => g);
const manyCard = ([name, engine, n, head, tail, when], group, i) =>
  card([name, engine === "sqlite" || engine === "duckdb" ? "hard-drive" : "server", n, engine], [head, tail], when, { id: `m${i}`, group, groups: MANY_GROUPS });
let mi = 0;
const manyHtml = `
      <div class="conn-groups" data-when="many" hidden>${pinnedSection("m-pinned")}${MANY.map(([g, open, list]) => groupSection(`m-${g.toLowerCase().replace(/\W+/g, "-")}`, g, list.map((c) => manyCard(c, g, mi++)), { open })).join("")}
      <section class="conn-group" data-group-id="m-none">
        <div class="group-head"><h2>Ungrouped</h2><span class="group-count">${STRAYS.length}</span><span class="drop-note">Drop to remove from its group</span></div>
        <div class="projects">${STRAYS.map((c) => manyCard(c, undefined, mi++)).join("")}${newCard("")}
        </div>
      </section>
      <div class="group-drop-new" aria-hidden="true">${ic("folder-plus")}Drop here to make a new group</div>
      </div>`;
pages["home.html"] = page({
  title: "ypacapy preview, home",
  desc: "Design preview of ypacapy's Home: every connection on this Mac, gathered into groups you can open, fold, rename and ungroup, with pinned ones on top.",
  barHtml: bar("home", [["grouped", "Groups"], ["folded", "Group folded"], ["group-menu", "Group menu"], ["card-menu", "Card menu"], ["duplicated", "Duplicated"], ["rename", "Renaming a group"], ["new-group", "New group"], ["no-groups", "No groups yet"], ["many", "40 connections"], ["search", "Search"], ["search-empty", "Search, no match"], ["dragging", "Dragging a card"], ["pinned", "Pinned"], ["pinned-menu", "Pinned card menu"], ["pinned-all", "Whole group pinned"], ["drag-pin", "Dragging to Pinned"], ["remove", "Remove connection"]]),
  body: `
<div class="app">${strip("home")}
  <div class="home">
    <div class="home-inner">
      <div class="home-head">
        <div><h1>Connections</h1><p class="muted">Everything stays on this Mac, in ~/.config/ypacapy.</p></div>
        <div class="home-actions">
          <div class="search home-search">${ic("search")}<input class="field" id="home-q" type="search" placeholder="Search connections" aria-label="Search connections by name, host, user, database, file, engine or group" aria-describedby="home-q-h" autocomplete="off" spellcheck="false"><button type="button" class="icon-btn search-clear" id="home-q-clear" aria-label="Clear search" title="Clear search  Esc" hidden>${ic("x")}</button><kbd aria-hidden="true">⌘F</kbd></div>
          <button type="button" class="btn home-import" data-href="./import.html" title="⌘V on Home does the same">${ic("clipboard-paste")}Import from clipboard</button>
          <button type="button" class="btn btn--primary" data-href="./connect.html">${ic("plus")}New connection</button>
        </div>
      </div>
      <p class="sr-only" id="home-q-h">Enter opens the first match. Escape clears the search.</p>
      <div class="home-empty" id="home-empty" hidden>${es({ size: "xl", tone: "match", icon: "search-x", title: `No connection matches ${qcLive("home-empty-q", "home-clear", "Clear the search")}`, line: "Searches names, hosts, users, databases, files, engines and groups." })}</div>
      <div class="conn-groups" data-when="grouped">${pinnedSection("pinned")}${groupSection("prod", "Production", [C.shop, C.shopCopy, C.events, C.cache, C.logs, C.vectors, C.cms], { open: 2 })}${groupSection("staging", "Staging", [C.staging])}
      <section class="conn-group" data-group-id="none">
        <div class="group-head"><h2>Ungrouped</h2><span class="group-count">2</span><span class="drop-note">Drop to remove from its group</span></div>
        <div class="projects">${C.analytics}${C.backup}${newCard("")}
        </div>
      </section>
      <div class="group-drop-new" aria-hidden="true">${ic("folder-plus")}Drop here to make a new group</div>
      </div>
${manyHtml}
      <section data-when="flat" hidden>
        <h2>On this Mac</h2>
        <div class="projects">${card(CONNS[0], ["localhost", ":5432 / shop"], "Opened today at 09:41", { id: "f-shop" })}${card(["billing_staging", "server", 4, "postgres"], ["billing-staging.abc123xyz789.ap-southeast-3.rds.amazonaws.com", ":5432 / postgres"], "Opened today at 09:12", { id: "f-staging" })}${card(["production.sqlite", "hard-drive", 2, "sqlite"], ["~/data/backup/", "production.sqlite"], "Opened today at 08:55", { id: "f-backup" })}${card(CONNS[2], ["10.0.4.12", ":3306 / cms"], "Opened yesterday at 16:40", { id: "f-cms" })}${newCard("")}
        </div>
        <p class="muted group-hint">${ic("folder-input")}To make a group, drag a card or use its Move to group button. You can also fill in Group when you add a connection.</p>
      </section>
    </div>
  </div>
</div>
<div class="toast" role="status" id="home-toast" hidden>Duplicated as shop_prod copy</div>
<div class="backdrop" id="remove-dlg" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="rm-title">
    <h2 id="rm-title">Remove shop_prod?</h2>
    <form>
      <p class="help">ypacapy removes the connection, its keychain password and its query history from this Mac. Saved queries stay. The database is not touched.</p>
      <p class="guard-final">${ic("shredder")}<span>It cannot be undone. To use the connection again, add it again with its password.</span></p>
      <footer>
        <button type="button" class="btn" data-rm-close>Cancel</button>
        <button type="submit" class="btn btn--danger">${ic("shredder", "final-ico")}Remove</button>
      </footer>
    </form>
  </div>
</div>
<div class="backdrop" id="new-group-dlg" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ng-title">
    <h2 id="ng-title">New group</h2>
    <form>
      <label>Name<input class="field" id="ng-name" autocomplete="off" spellcheck="false" placeholder="Production"></label>
      <p class="help"><span id="ng-who">shop_prod</span> moves into it.</p>
      <footer>
        <button type="button" class="btn" data-ng-close>Cancel</button>
        <button type="submit" class="btn btn--primary">Create</button>
      </footer>
    </form>
  </div>
</div>`,
  script: js("page-home.js"),
});

// The write guard's ask, before a write runs. A statement that deletes or overwrites (DELETE, DROP, TRUNCATE, deleteMany,
// $merge, DEL, FLUSHDB…) also says it cannot be undone, and Run carries the shredder; a dialog with data-final="false" hides both.
// The write guard's ask, before a write runs. Ask to confirm: Run or Cancel. Passphrase protection (the
// statement is in the connection's What to protect, a passphrase is set): the passphrase or Touch ID, whatever the guard.
const guardDialogs = `
<div class="backdrop" id="guard-confirm-dlg" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Run this on shop_prod?">
    <h2>Run this on shop_prod?</h2>
    <form>
      <p class="help">It changes data or structure on shop_prod:</p>
      <div class="guard-kinds"><code class="stmt">DELETE</code></div>
      <p class="guard-final" data-final>${ic("shredder")}<span>It cannot be undone. ypacapy keeps no copy of what it deletes or overwrites.</span></p>
      <footer>
        <button type="button" class="btn" data-guard-close>Cancel</button>
        <button type="submit" class="btn btn--danger">${ic("shredder", "final-ico")}<span data-run-label>Run</span></button>
      </footer>
    </form>
  </div>
</div>
<div class="backdrop" id="guard-warn-dlg" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Run this on shop_prod?">
    <h2>Run this on shop_prod?</h2>
    <form>
      <div data-warn="limit">
        <p class="guard-warn">${ic("triangle-alert")}<span>It can return up to <strong>5,000</strong> rows, more than 100.</span></p>
      </div>
      <div data-warn="update" hidden>
        <p class="guard-warn">${ic("triangle-alert")}<span>This <code class="stmt">UPDATE</code> has no <code class="stmt">WHERE</code>, so it changes every row of its table.</span></p>
        <p class="guard-final">${ic("shredder")}<span>It cannot be undone. ypacapy keeps no copy of what it overwrites.</span></p>
      </div>
      <p class="help guard-warn-off">Turn this warning off in Settings › Connection › Security.</p>
      <footer>
        <button type="button" class="btn" data-guard-close>Cancel</button>
        <button type="submit" class="btn btn--danger"><span data-warn="update" hidden>${ic("shredder")}</span>Run</button>
      </footer>
    </form>
  </div>
</div>
<div class="backdrop" id="guard-pass-dlg" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Enter the passphrase to run this">
    <h2>Enter the passphrase to run this</h2>
    <form>
      <p class="help">It changes data or structure on shop_prod:</p>
      <div class="guard-kinds"><code class="stmt" id="guard-pass-kind">DELETE</code></div>
      <p class="guard-warn" id="guard-pass-warn" hidden>${ic("triangle-alert")}<span>This <code class="stmt">UPDATE</code> has no <code class="stmt">WHERE</code>, so it changes every row of its table.</span></p>
      <p class="guard-final" data-final>${ic("shredder")}<span>It cannot be undone. ypacapy keeps no copy of what it deletes or overwrites.</span></p>
      <label>Passphrase<input class="field" type="password" id="guard-pass-in" autocomplete="current-password"></label>
      <p class="help err" role="alert" id="guard-pass-err" hidden>That passphrase is not right.</p>
      <footer>
        <button type="button" class="btn" id="guard-touch" hidden>${ic("fingerprint")}Use Touch ID</button>
        <button type="button" class="btn" data-guard-close>Cancel</button>
        <button type="submit" class="btn btn--danger">${ic("shredder", "final-ico")}<span data-run-label>Run</span></button>
      </footer>
    </form>
  </div>
</div>`;

// Query
pages["index.html"] = page({
  title: "ypacapy preview",
  desc: "Design preview of ypacapy, a local-only database explorer for macOS: the query console and its result grid.",
  barHtml: bar("index", [["results", "Results"], ["running", "Running"], ["empty", "No rows"], ["sql-error", "SQL error"], ["lost", "Connection lost"], ["hb-connecting", "Status: connecting"], ["hb-live", "Status: connected"], ["hb-run", "Status: drop mid-run"], ["hb-idle", "Status: drop while idle"], ["hb-retry", "Status: reconnecting"], ["hb-bg", "Status: other tab dropped"], ["wide", "Many columns"], ["paged", "Paged: page 1"], ["paged-last", "Paged: page 2"], ["paged-none", "Paged: empty page"], ["long", "Long text"], ["cell-menu", "Cell menu"], ["row-menu", "Sidebar menu"], ["level-menu", "Security level menu"], ["tab-menu", "Tab menu"], ["guard-confirm", "Low: confirm"], ["guard-pass", "Strict: passphrase"], ["guard-pass-touch", "Strict with Touch ID"], ["guard-pass-wrong", "Strict: wrong passphrase"], ["warn-limit", "Warning: more than 100 rows"], ["warn-update", "Warning: UPDATE without WHERE"], ["warn-update-strict", "Strict + UPDATE without WHERE"], ["history", "History"], ["history-clear", "Clear history"], ["history-none", "History, none yet"], ["ac-tables", "Complete: tables"], ["ac-columns", "Complete: columns"], ["ac-mixed", "Complete: two tables"], ["ac-loading", "Complete: reading columns"], ["ac-schema", "Complete: schema not loaded"]], true),
  body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work: queryWork, overlay: guardDialogs + histClearDlg + acOverlay }),
  script: js("page-index.js") + js("page-index-ac.js"),
});

// Table
const structure = `
          <div class="structure col-ed" data-view-of="columns" hidden>
            <div class="res-tools col-tools"><span class="muted" id="col-hint">Click a cell to change it</span><div class="edit-bar" role="group" aria-label="Unsaved changes" id="col-bar" hidden><span class="edit-n" id="col-n">0 changes</span><button type="button" class="btn btn--primary" id="col-review" title="See the SQL, then apply it  ⌘S">Review SQL</button><button type="button" class="btn" id="col-discard" title="Drop the changes">Discard</button></div></div>
            <p class="col-note" id="col-sqlite" hidden>${ic("info")}<span>SQLite can rename, add and drop columns. Changing a type, nullable or default means rebuilding the table, so do that one in a console.</span></p>
            <div class="grid-wrap"><table class="grid col-grid"><colgroup><col class="cg-name"><col class="cg-type"><col class="cg-null"><col class="cg-def"><col class="cg-key"><col class="cg-act"></colgroup><thead><tr><th scope="col">Column</th><th scope="col">Type</th><th scope="col">Nullable</th><th scope="col">Default</th><th scope="col">Key</th><th scope="col"><span class="visually-hidden">Drop</span></th></tr></thead><tbody id="col-body"></tbody></table></div>
            <datalist id="col-types"></datalist>
            <div class="grid-foot col-foot"><button type="button" class="btn btn--quiet grid-add" id="col-add">${ic("plus")}Add column</button><span class="edit-what" id="col-what"></span></div>
          </div>
          <div class="structure" data-view-of="indexes" hidden>
            <h3>Indexes</h3>
            <div class="grid-wrap"><table class="grid"><thead><tr><th scope="col">Name</th><th scope="col">Columns</th><th scope="col">Method</th><th scope="col">Unique</th></tr></thead><tbody>
              <tr><td>orders_pkey</td><td>id</td><td>btree</td><td>yes</td></tr>
              <tr><td>orders_customer_id_idx</td><td>customer_id</td><td>btree</td><td>no</td></tr>
              <tr><td>orders_status_created_at_idx</td><td>status, created_at desc</td><td>btree</td><td>no</td></tr>
            </tbody></table></div>
            <h3>Foreign keys</h3>
            <div class="grid-wrap"><table class="grid"><thead><tr><th scope="col">Name</th><th scope="col">Column</th><th scope="col">References</th><th scope="col">On delete</th></tr></thead><tbody>
              <tr><td>orders_customer_id_fkey</td><td>customer_id</td><td>customers.id</td><td>restrict</td></tr>
            </tbody></table></div>
          </div>`;
// Columns editing: Review SQL shows what runs, in the write guard's own dialog. It stands in for the guard's ask
// (Low: this is the confirm; Strict: the passphrase well shows here). Dropping a column adds the shredder line.
const colReview = `
<div class="backdrop" id="col-dlg" hidden>
  <div class="dialog auth ask col-ask" role="dialog" aria-modal="true" aria-labelledby="col-dlg-t">
    <div class="auth-head"><span class="auth-badge auth-badge--warn">${ic("shield")}</span><div class="auth-head-text"><h2 id="col-dlg-t">Change orders on shop_prod?</h2><p id="col-dlg-sub"></p></div></div>
    <div class="ask-what"><div class="ask-kinds"><code class="ask-chip">ALTER</code></div><pre class="ask-cmd" id="col-sql"></pre></div>
    <ul class="auth-scope ask-warns" id="col-warns" hidden></ul>
    <p class="auth-note" id="col-strict" hidden>${ic("lock")}<span>shop_prod is Strict, so it needs the passphrase.</span></p>
    <form id="col-form">
      <p class="ask-final" id="col-final" hidden>${ic("shredder")}<span></span></p>
      <label class="auth-field" id="col-pass" hidden>Passphrase
        <span class="auth-input">${ic("key-round")}<input class="field" type="password" placeholder="Capy's passphrase" autocomplete="off" spellcheck="false"></span>
      </label>
      <p class="auth-err" role="alert" id="col-err" hidden>${ic("circle-alert")}<span></span></p>
      <div class="auth-or" aria-hidden="true"><span>or</span></div><button type="button" class="btn auth-btn ask-alt" id="col-console">${ic("square-code")}Open in a console instead</button>
      <footer class="auth-actions"><button type="button" class="btn auth-btn" id="col-cancel">Cancel</button><button type="submit" class="btn auth-btn auth-btn--primary" id="col-apply"><span class="col-apply-ico">${ic("play")}</span><span id="col-apply-l">Apply</span></button></footer>
    </form>
  </div>
</div>
<div class="toast" role="status" id="col-toast" hidden></div>
<!-- icons the columns script clones into rows -->
<template id="col-ico">${ic("shredder")}${ic("undo-2")}${ic("x")}${ic("key")}${ic("link")}${ic("lock")}${ic("lock-open")}${ic("play")}${ic("loader-circle")}</template>`;
// Save failed: no banner. The row whose statement failed turns red (its edited cells stronger) and keeps its
// edits; the edit bar says Save failed (a click goes to that row); the inspector, on that row, says why in the
// database's words, with the server's text and the statement behind Details.
const insFail = `
              <div class="ins-fail" id="t-ins-fail" hidden>
                <p class="ins-fail-head">${ic("circle-alert", "ins-fail-ico")}<strong>Row 10463 wasn't saved.</strong> <span>New row for relation "orders" violates check constraint "orders_total_check".</span> <button type="button" class="link ins-fail-more" id="t-save-more" aria-expanded="false" aria-controls="t-save-says">Details</button></p>
                <pre class="db-says" id="t-save-says" hidden>ERROR:  new row for relation "orders" violates check constraint "orders_total_check"
DETAIL:  Failing row contains (10463, 4143, shipped, -12.00, SGD, 2026-11-08 22:48:18+07, null, null).
<span class="bad">update "public"."orders" set "status" = 'shipped', "total" = '-12.00' where "id" = '10463'</span></pre>
              </div>`;
const failBar = `<div class="edit-bar edit-bar--fail" role="group" aria-label="Unsaved changes" id="t-fail-bar" hidden><button type="button" class="edit-fail" id="t-fail-go" title="Go to the row that wasn't saved">${ic("circle-alert", "edit-fail-ico")}Save failed</button><button type="button" class="btn btn--primary" title="Write the changes in one transaction  ⌘S">Save</button><button type="button" class="btn" title="Discard the changes">Revert</button></div>`;
// Editing an enum cell: the text box filters the type's labels (in declared order) and the list picks one, so a
// typo like "sleepys" can't reach the server. The labels come with the result set (one pg_type lookup by OID).
const ENUM_VALUES = ["pending", "paid", "shipped", "refunded", "cancelled"];
const enumMenu = `
<div class="menu ac-menu enum-menu" id="enum-menu" hidden>
  <div class="ac-head"><b>order_status</b><span class="muted ac-count" id="enum-count">${ENUM_VALUES.length} values</span></div>
  <div class="ac-list" role="listbox" aria-label="Values of order_status" id="enum-list">
${ENUM_VALUES.map((v) => `    <button type="button" class="ac-item enum-item" role="option" data-v="${v}" tabindex="-1">${ic("check", "enum-cur")}<span class="ac-name">${v}</span></button>`).join("\n")}
  </div>
  <p class="enum-none muted" id="enum-none" hidden>No value of order_status starts with that</p>
</div>`;

pages["table.html"] = page({
  title: "ypacapy preview, table",
  desc: "Design preview of a table in ypacapy: its rows under a where filter, its columns (edited in place, applied after a SQL review), and its indexes and keys.",
  barHtml: bar("table", [["rows", "Rows"], ["columns", "Columns"], ["col-edit", "Columns: editing"], ["col-review", "Review SQL"], ["col-strict", "Review: Strict"], ["col-fail", "Apply failed"], ["col-mysql", "MySQL: review"], ["col-sqlite", "SQLite"], ["col-sqlite-bad", "SQLite: NOT NULL, no default"], ["indexes", "Indexes"], ["no-match", "Filter matches nothing"], ["loading", "Loading"], ["enum-pick", "Editing an enum"], ["save-error", "Save failed"], ["save-error-open", "Save failed, details"], ["save-error-away", "Save failed, other row"]]),
  body: app({ current: "shop_prod", side: schemaSide("orders") + historySide + savedSide, work: `${tabsbar("orders", ["orders"])}
      <div class="work-body">
        <div class="request-line">
          <div class="url-field"><span class="where-k">where</span><input class="where-in" id="where" aria-label="Where clause for orders" value="status in ('paid', 'shipped', 'refunded')" spellcheck="false" autocomplete="off"></div>${refreshBtn("t-refresh", "Read this page again")}${runGroup}
        </div>
        <div class="req-title"><span class="name name--static">orders</span><span class="path" id="t-path">shop_prod / shop / public</span></div>
        <section class="response" aria-label="orders">
          <nav class="subtabs" aria-label="Table">
            <button type="button" class="subtab" data-view="rows" aria-pressed="true">Rows<span class="n" id="t-n" title="Estimate from table statistics">~12k</span></button>
            <button type="button" class="subtab" data-view="columns" aria-pressed="false">Columns<span class="n" id="col-count">8</span></button>
            <button type="button" class="subtab" data-view="indexes" aria-pressed="false">Indexes<span class="n">3</span></button>
            <span class="push meta"><span class="dim" id="t-ms">6&nbsp;ms</span></span>
            <div class="res-tools sub-tools" id="t-tools">${failBar}${tPager(20)}${resActions("t")}</div>
          </nav>
          <div class="state" data-when="full" data-view-of="rows">
            <div class="grid-wrap" tabindex="0" aria-label="Rows of orders">
              <table class="grid"><thead><tr>${ROWHEAD}${th("id", "int8", { num: 1, key: "Primary key" })}${th("customer_id", "int8", { num: 1, key: "References customers.id" })}${th("status", "order_status", { enum: 1 })}${th("total", "numeric(12,2)", { num: 1 })}${th("currency", "char(3)")}${th("created_at", "timestamptz")}${th("shipped_at", "timestamptz")}${th("meta", "jsonb")}</tr></thead><tbody>
${ORDERS}
              </tbody></table>
            </div>${inspector("id", "int8", 1, "10463").replace(/<\/div>\s*$/, `${insFail}\n            </div>`)}
          </div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Reading orders</strong><span>shop_prod, public.orders</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "match", icon: "search-x", title: `No row of ${ob("orders")} matches this filter`, line: "The where clause is sent as you typed it.", actions: qcLive("t-empty-q", "t-clear", "Clear the filter", "status = 'lost'") })}</div>${structure}
        </section>
      </div>`, overlay: colReview + enumMenu }),
  script: js("page-table.js"),
});

// Diagram: the ER diagram tab, ported from opengrip's DiagramView. Layout and exports are ypacapy's own
// src/lib/diagram.ts and diagramExport.ts, bundled by esbuild and inlined as is, so the preview draws and exports
// what the app will.
const ERD_LIB = buildSync({
  stdin: { contents: 'export * from "./diagram"; export * from "./diagramExport";', resolveDir: new URL("../../src/lib", import.meta.url).pathname, loader: "ts" },
  bundle: true, format: "iife", globalName: "Erd", write: false,
}).outputFiles[0].text;
// schema_diagram's answer for shop_prod / shop / public: what the catalog holds, no row read
const ecol = (spec) => spec.split(", ").map((c) => { const [name, type, flags = ""] = c.trim().split(" "); return { name, type, nullable: flags.includes("?"), primary: flags.includes("!") }; });
const etab = (schema, name, cols, kind = "table", uniques = []) => ({ schema, name, kind, columns: ecol(cols), uniques });
const ekey = (table, cols, refTable, refCols, schema = "public", refSchema = "public") => ({ name: `${table}_${cols.join("_")}_fkey`, schema, table, columns: cols, refSchema, refTable, refColumns: refCols });
const ERD = {
  tables: [
    etab("public", "customers", "id int8 !, email text, full_name text, phone text ?, is_vip bool, country char(2), created_at timestamptz", "table", [["email"]]),
    etab("public", "orders", "id int8 !, customer_id int8, status text, total numeric(12,2), currency char(3), created_at timestamptz, shipped_at timestamptz ?, meta jsonb ?"),
    etab("public", "order_items", "order_id int8 !, line int4 !, product_id int8, qty int4, unit_price numeric(12,2)"),
    etab("public", "products", "id int8 !, sku text, name text, price numeric(12,2), warehouse_id int8 ?", "table", [["sku"]]),
    etab("public", "refunds", "id int8 !, order_id int8, customer_id int8, amount numeric(12,2), reason text ?, created_at timestamptz"),
    etab("public", "shipments", "id int8 !, order_id int8, warehouse_id int8, carrier text, tracking text ?, shipped_at timestamptz ?", "table", [["order_id"]]),
    etab("public", "warehouses", "id int8 !, code text, city text"),
    etab("public", "schema_migrations", "version text !, applied_at timestamptz"),
    etab("audit", "order_events", "id int8 !, order_id int8, kind text, at timestamptz"),
  ],
  keys: [
    ekey("orders", ["customer_id"], "customers", ["id"]),
    ekey("order_items", ["order_id"], "orders", ["id"]),
    ekey("order_items", ["product_id"], "products", ["id"]),
    ekey("products", ["warehouse_id"], "warehouses", ["id"]),
    ekey("refunds", ["order_id"], "orders", ["id"]),
    ekey("refunds", ["customer_id"], "customers", ["id"]),
    ekey("shipments", ["order_id"], "orders", ["id"]),
    ekey("shipments", ["warehouse_id"], "warehouses", ["id"]),
    ekey("order_events", ["order_id"], "orders", ["id"], "audit"),
  ],
};
// schema_links' answer for public: [referencing, referenced] pairs, read when the picker's Add linked tables is pressed
const ERD_LINKS = [...new Set(ERD.keys.filter((k) => k.schema === "public" && k.refSchema === "public").map((k) => `${k.table}\t${k.refTable}`))].map((p) => p.split("\t"));
const ERD_TABS = [TABS[0], TABS[1], ["erd", "network", "public", ""]];
// Export: the image dialog (PNG: fill or transparent background; JPG: nothing to choose), the code dialog for Mermaid
// and DBML (Copy, Save as file), and a toast after a file is saved. Nothing is sent anywhere: the person pastes or opens it.
// Proposed in the asks' shape (.dialog.auth.ask): format and background as picture cards, the code as a numbered,
// coloured listing. Every id and data hook stays; page-diagram.js fills #ei-what, #ec-title, #ec-help and #ec-code.
const mmLine = (l) => {
  const e = esc(l);
  if (/^erDiagram$/.test(l)) return `<span class="q-k">${e}</span>`;
  let m = l.match(/^(\s*)(\w+) (\S+) (\w+) : (".*")$/);
  if (m) return `${m[1]}<span class="q-tb">${m[2]}</span> <span class="q-f">${esc(m[3])}</span> <span class="q-tb">${m[4]}</span> <span class="q-c mm-p">:</span> <span class="q-s">${esc(m[5])}</span>`;
  if ((m = l.match(/^(\s*)(\w+) \{$/))) return `${m[1]}<span class="q-tb">${m[2]}</span> {`;
  if ((m = l.match(/^(\s*)(\w+) (\w+)(?: (PK|FK))?$/))) return `${m[1]}<span class="q-t">${m[2]}</span> ${m[3]}${m[4] ? ` <span class="mm-key mm-key--${m[4].toLowerCase()}">${m[4]}</span>` : ""}`;
  return e;
};
const erdExport = `
${sShell("ei-dlg", "ei-title", `${sHead(sBadge("image"), "ei-title", "Export image", `<span id="ei-what">The whole diagram as drawn, at twice its size for sharp text.</span>`)}
    <form>
      <div class="ei-cards ei-format" role="radiogroup" aria-label="Format">
        <button type="button" class="ei-card" role="radio" data-fmt="png" aria-pressed="true" aria-checked="true"><strong>PNG</strong><small>Can be transparent</small></button>
        <button type="button" class="ei-card" role="radio" data-fmt="jpg" aria-pressed="false" aria-checked="false"><strong>JPG</strong><small>No transparency, always filled</small></button>
      </div>
      <fieldset class="ei-bgs" id="ei-bg">
        <legend>Background</legend>
        <div class="ei-cards">
          <label class="ei-card ei-swatch-card"><input type="radio" name="ei-bg" value="fill" checked><span class="ei-swatch ei-swatch--fill" aria-hidden="true"><span></span><span></span></span><span>Fill with the diagram's background</span></label>
          <label class="ei-card ei-swatch-card"><input type="radio" name="ei-bg" value="none"><span class="ei-swatch ei-swatch--none" aria-hidden="true"><span></span><span></span></span><span>Transparent</span></label>
        </div>
      </fieldset>
      <footer class="auth-actions"><button type="button" class="btn auth-btn" data-ei-close>Cancel</button><button type="submit" class="btn auth-btn auth-btn--primary" id="ei-go">${ic("download")}Export</button></footer>
    </form>`, ' id="erd-img-dlg" hidden')}
${sShell("ec-dlg", "ec-title", `${sHead(sBadge("file-code"), "ec-title", "Mermaid code", "").replace("</h2>", '</h2><p id="ec-help"></p>')}
    <form>
      <div class="ask-what ec-card"><pre class="ec-code" id="ec-code" tabindex="0" aria-label="Code"></pre></div>
      <footer class="ec-actions"><button type="button" class="btn auth-btn ask-alt" id="ec-save">${ic("download")}Save as file…</button><span class="grow"></span><button type="button" class="btn auth-btn" data-ec-close>Close</button><button type="submit" class="btn auth-btn auth-btn--primary" id="ec-copy">${ic("copy")}Copy</button></footer>
    </form>`, ' id="erd-code-dlg" hidden')}
<div class="toast" role="status" id="erd-toast" hidden></div>
<div class="backdrop" id="erd-close-dlg" hidden>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ecl-title">
    <h2 id="ecl-title">Close public?</h2>
    <form>
      <p class="help" id="ecl-msg"></p>
      <footer>
        <button type="button" class="btn" data-ecl-cancel>Cancel</button>
        <button type="button" class="btn" data-ecl-save>${ic("save")}Save and close</button>
        <button type="submit" class="btn btn--primary">Close</button>
      </footer>
    </form>
  </div>
</div>`;
// the picker lists the schema's tables as the tree already has them (load_schema): no extra read to open it.
// Proposed in the asks' shape: the filter in a 40px well, the tools and the count on one line, picked rows tinted.
const pickRow = ([n, est]) => `
          <label class="ep-row"><input type="checkbox" value="${n}">${ic("table-2", "ep-ico")}<span class="ep-name">${n}</span><span class="ep-est" title="Estimate from table statistics">~${est}</span></label>`;
const erdPicker = `
${sShell("ep-dlg", "ep-title", `${sHead(sBadge("network"), "ep-title", "Tables to draw", `Tables of <strong id="ep-schema">public</strong> on shop_prod. Only the tables you pick are read from the catalog and drawn.`)}
    <form>
      <label class="auth-field ep-filter"><span class="auth-input ask-input">${ic("search")}<input class="field" id="ep-filter" type="search" placeholder="Filter tables" aria-label="Filter tables" autocomplete="off" spellcheck="false"></span></label>
      <div class="ep-tools">
        <button type="button" class="ep-tool" id="ep-all">Pick all</button>
        <button type="button" class="ep-tool" id="ep-none">Clear all</button>
        <button type="button" class="ep-tool" id="ep-linked" title="Pick every table one foreign key away from a picked one (reads the schema's foreign keys)">${ic("link")}${ic("loader-circle", "ep-spin")}<span>Add linked tables</span></button>
        <span class="ep-n" id="ep-n" aria-live="polite"></span>
      </div>
      <div class="ep-list" id="ep-list" role="group" aria-label="Tables of public">${TABLES.map(pickRow).join("")}
        <div id="ep-empty" hidden>${es({ size: "sm", tone: "match", icon: "search-x", title: `No table matches ${qcLive("ep-empty-q", "ep-clear")}` })}</div>
      </div>
      <footer class="auth-actions"><button type="button" class="btn auth-btn" data-ep-close>Cancel</button><button type="submit" class="btn auth-btn auth-btn--primary" id="ep-show">${ic("network")}Show diagram</button></footer>
    </form>`, ' id="erd-pick-dlg" hidden')}`;
const erdTool = (icon, label, id, kbd = "") => `<button type="button" class="icon-btn" id="${id}" aria-label="${label}" title="${label}${kbd ? `  ${kbd}` : ""}">${ic(icon)}</button>`;
pages["diagram.html"] = page({
  title: "ypacapy preview, diagram",
  desc: "Design preview of ypacapy's ER diagram: a schema's tables, columns and foreign keys, read from the catalog only.",
  barHtml: bar("diagram", [["picker", "Picker, first open"], ["picker-filtered", "Picker, filtered"], ["picker-table", "Picker from orders"], ["unsaved", "Unsaved changes"], ["saved-new", "Saved, then 3 ticked"], ["saved-altered", "Saved, then orders altered"], ["reopened", "Reopened after Save"], ["drawn", "All picked"], ["few", "Three picked"], ["selected", "Table selected"], ["keys", "Key columns"], ["names", "Table names"], ["moved", "Moved by hand"], ["menu", "Table menu"], ["tree-menu", "Schema menu"], ["tab-menu", "Tab menu"], ["close-ask", "Close, not saved"], ["export-menu", "Export menu"], ["export-png", "Export PNG"], ["export-jpg", "Export JPG"], ["export-mermaid", "Mermaid code"], ["export-dbml", "DBML code"], ["export-drawio", "Saved .drawio"], ["none", "Picker cancelled"], ["loading", "Loading"], ["error", "Catalog error"]]),
  body: app({ current: "shop_prod", side: schemaSide("") + historySide + savedSide, work: `${tabsbar("erd", ["erd"], { tabs: ERD_TABS }).replace('data-tab="erd"', 'data-tab="erd" data-unpinnable')}
      <div class="work-body erd-body">
        <div class="req-title"><span class="name name--static" id="erd-title">public</span><span class="path" id="erd-path">shop_prod / shop / public</span></div>
        <div class="erd-tools" role="toolbar" aria-label="Diagram">
          <button type="button" class="btn btn--quiet erd-pick-btn" id="erd-pick-btn" title="Choose the tables to draw">${ic("list-checks")}Tables<span class="n" id="erd-pick-n"></span></button>
          <div class="menu-anchor">
            <button type="button" class="btn btn--quiet erd-export" id="erd-export" data-menu="erd-export-menu" aria-haspopup="menu" aria-expanded="false" title="Export the diagram">${ic("download")}Export</button>
            <div class="menu" id="erd-export-menu" role="menu" aria-label="Export as" hidden>
              <p class="menu-note">Export as</p>
              <button type="button" role="menuitem" data-ex="image">${ic("image")}Image (PNG or JPG)…</button>
              <button type="button" role="menuitem" data-ex="mermaid">${ic("file-code")}Mermaid code…</button>
              <button type="button" role="menuitem" data-ex="dbml">${ic("file-code")}DBML for dbdiagram.io…</button>
              <button type="button" role="menuitem" data-ex="drawio">${ic("file-down")}diagrams.net file (.drawio)…</button>
            </div>
          </div>
          <button type="button" class="btn btn--quiet erd-save" id="erd-save" title="Save the tables and layout with shop_prod  ⌘S" disabled>${ic("save")}<span>Save</span></button>
          ${erdTool("refresh-cw", "Refresh from the catalog", "erd-refresh")}
          <span class="sep" aria-hidden="true"></span>
          ${erdTool("zoom-out", "Zoom out", "erd-out", "−")}
          ${erdTool("zoom-in", "Zoom in", "erd-in", "+")}
          <button type="button" class="btn btn--quiet erd-zoom" id="erd-actual" title="Actual size  0" aria-label="Zoom 100%, actual size">100%</button>
          ${erdTool("maximize", "Fit the diagram", "erd-fit")}
          ${erdTool("undo-2", "Arrange every table again. Save to keep the new layout.", "erd-reset")}
          <span class="sep" aria-hidden="true"></span>
          ${sel("Columns shown", ["All columns", "Key columns", "Table names"]).replace("<select ", '<select id="erd-detail" ')}
          <span class="push erd-status" id="erd-status" aria-live="polite"></span>
        </div>
        <div class="erd-state" data-erd="ready">
          <div class="erd-host" id="erd-host" tabindex="0" role="img" aria-label="Diagram of public"><div class="erd-world" id="erd-world"></div></div>
          <p class="erd-foot">Drag a table to move it. Drag the background or scroll to pan, ⌘ scroll or pinch to zoom. Double-click a table to open its rows. Save keeps the picked tables and this layout with shop_prod; Show diagram brings them back, after a restart too. Tables ticked after a save are placed to the right of the saved ones.</p>
        </div>
        <div class="erd-state" data-erd="loading" hidden><div class="empty"><span class="spinner"></span><strong>Reading the catalog of public</strong><span>Tables, columns and foreign keys. No row is read.</span></div></div>
        <div class="erd-state" data-erd="none" hidden>${es({ icon: "network", title: "No tables picked", line: `Pick the tables of ${ob("public")} to draw. Only those are read from the catalog.`, actions: `<button type="button" class="btn btn--primary" id="erd-pick-empty">${ic("list-checks")}Pick tables</button>` })}</div>
        <div class="erd-state" data-erd="error" hidden>${es({ tone: "error", icon: "triangle-alert", title: `Could not read the catalog of ${ob("audit")}`, line: "Ask for USAGE on the schema, then refresh.", extra: `<pre class="db-says es-says erd-err">permission denied for schema audit</pre>` })}</div>
      </div>
      <div class="menu ctx-menu" id="erd-menu" role="menu" aria-label="Table" hidden>
        <button type="button" role="menuitem" data-erd-act="rows">${ic("table-2")}Open rows</button>
        <button type="button" role="menuitem" data-erd-act="query">${ic("square-code")}New query on this table</button>
        <hr>
        <button type="button" role="menuitem" data-erd-act="focus">${ic("network")}Show diagram of this table</button>
        <button type="button" role="menuitem" data-erd-act="reveal">${ic("locate")}Select in Schema tree</button>
        <button type="button" role="menuitem" data-erd-act="hide">${ic("eye-off")}Hide from diagram</button>
      </div>`, overlay: erdPicker + erdExport }),
  script: `${ERD_LIB}\nwindow.ERD_DATA = ${JSON.stringify(ERD)};\nwindow.ERD_LINKS = ${JSON.stringify(ERD_LINKS)};\nconst TYPE_ICON = ${TYPE_ICON.toString()};\n` + js("page-diagram.js"),
});

// Settings: voidHTTP's one dialog, its .vars.settings layout
// one font row, voidHTTP's SetPicker: a font trigger (glyph, the family in its own face) and a size trigger;
// page-settings.js opens the searchable menus. list: "all" families or "mono" only
const fontRow = (id, label, desc, ph, prop, sizeProp, sizes, def, lead, list) => `
              <div class="set-item">
                <div class="set-text"><label for="${id}">${label}</label>${desc ? `<span class="desc">${desc}</span>` : ""}</div>
                <div class="set-ctl">
                  <div class="ths" data-fp data-prop="${prop}" data-ph="${ph}" data-list="${list}" data-label="${label}">
                    <button id="${id}" type="button" class="field ths-trigger set-font" data-fp-open aria-haspopup="dialog" aria-expanded="false"><span class="lead">${ic(lead)}</span><span class="name unset">${ph}</span>${ic("chevron-down")}</button>
                  </div>
                  <div class="ths" data-fp data-prop="${sizeProp}" data-sizes="${sizes.join(",")}" data-def="${def}" data-label="${label} size">
                    <button id="${id}-size" type="button" class="field ths-trigger set-size" data-fp-open aria-haspopup="dialog" aria-expanded="false" aria-label="${label} size"><span class="name">${def}</span>${ic("chevron-down")}</button>
                  </div>
                </div>
              </div>`;
const setItem = (label, desc, ctl, forId) => `
              <div class="set-item">
                <div class="set-text">${forId ? `<label for="${forId}">${label}</label>` : `<span class="set-label">${label}</span>`}${desc ? `<span class="desc">${desc}</span>` : ""}</div>
                <div class="set-ctl">${ctl}</div>
              </div>`;
const unit = (id, v, u) => `<span class="unit-field"><input id="${id}" class="field" inputmode="numeric" value="${v}"><span class="unit">${u}</span></span>`;
const choice = (id, opts, value) => `<span class="select-wrap"><select id="${id}" class="field set-choice">${opts.map(([v, l]) => `<option value="${v}"${v === value ? " selected" : ""}>${l}</option>`).join("")}</select>${ic("chevron-down", "select-chev")}</span>`;
const LEVELS = [["none", "None"], ["low", "Low"], ["strict", "Strict"]];
// The security level as a menu in the tab bar's guard style: icon, name, what it does, a tick on the picked one.
// The hidden select keeps the value and fires change, so the page scripts read it as before.
const LEVEL_PICK = [["none", "None", "Every statement runs", "shield-off"], ["low", "Low", "Confirm the picked statements", "shield"], ["strict", "Strict", "Passphrase for the picked statements", "lock"]];
const levelPick = (id, value) => `<div class="menu-anchor level-pick" data-level-pick="${id}">
                  <select id="${id}" hidden aria-hidden="true" tabindex="-1">${LEVEL_PICK.map(([v, l]) => `<option value="${v}"${v === value ? " selected" : ""}>${l}</option>`).join("")}</select>
                  <button type="button" class="field set-choice level-btn" id="${id}-btn" data-menu="${id}-menu" aria-haspopup="menu" aria-expanded="false">${ic("shield-off", "guard-ico")}<span class="env-name">None</span>${ic("chevron-down", "select-chev")}</button>
                  <div class="menu guard-menu" id="${id}-menu" role="menu" aria-label="Security level" hidden>
                    ${LEVEL_PICK.map(([v, l, d, icon]) => `<button type="button" role="menuitemradio" aria-checked="false" data-pick="${v}" data-icon="${icon}">${ic(icon)}<span class="gm-text"><span>${l}</span><small data-desc="${d}">${d}</small></span>${ic("check", "tick")}</button>`).join("")}
                  </div>
                </div>`;
// What each security level does with the statements ticked under it
const LEVEL_DESC = { none: "Every statement runs", low: "Confirm the statements below", strict: "Passphrase for the statements below" };
// MongoDB has no statements: the guard asks about write methods, grouped by what they do. An aggregate that ends in
// $out or $merge writes too, so it is on the list; a plain aggregate is a read.
const MONGO_OPS = [[["insertOne", "insertMany"]], [["updateOne", "updateMany", "replaceOne"]], [["deleteOne", "deleteMany"]], [["findOneAndUpdate", "findOneAndReplace", "findOneAndDelete"]], [["bulkWrite"]],
  [["$out", "$merge"], "In aggregate"], [["drop", "dropDatabase", "dropIndex"]], [["createCollection", "createIndex"]], [["renameCollection", "collMod"]], [["createUser", "grantRolesToUser", "revokeRolesFromUser"]]];
// Redis has commands: the guard asks about the ones that write, grouped by the type they write to, plus KEYS, a read
// that walks every key and holds the server while it does. A script can write, so EVAL and friends are on the list too.
const REDIS_OPS = [[["SET", "MSET", "APPEND", "INCR", "DECR"], "Strings"], [["HSET", "HDEL", "HINCRBY"], "Hashes"], [["LPUSH", "RPUSH", "LPOP", "RPOP", "LREM", "LTRIM"], "Lists"],
  [["SADD", "SREM", "SMOVE"], "Sets"], [["ZADD", "ZREM", "ZINCRBY", "ZREMRANGEBYSCORE"], "Sorted sets"], [["XADD", "XDEL", "XTRIM"], "Streams"], [["DEL", "UNLINK", "RENAME"]], [["EXPIRE", "PERSIST"]],
  [["FLUSHDB", "FLUSHALL"]], [["EVAL", "EVALSHA", "FCALL"], "Scripts can write"], [["CONFIG SET", "SCRIPT FLUSH", "SHUTDOWN"]], [["KEYS"], "A read that blocks the server"]];
// Elasticsearch and OpenSearch: requests are classified by method and endpoint. A POST, PUT or DELETE the list doesn't
// know asks too (the last row), so a new endpoint is never let through as a read.
const EL_OPS = [[["_doc", "_create"], "Index a document"], [["_update", "_update_by_query"], "Update"], [["DELETE _doc", "_delete_by_query"], "Delete documents"], [["_bulk"]], [["_reindex"]],
  [["DELETE &lt;index&gt;", "DELETE _data_stream"], "Drop"], [["PUT &lt;index&gt;", "_index_template", "_ingest/pipeline"], "Create"], [["_mapping", "_settings", "_aliases", "_close", "_open"], "Index settings"],
  [["_security", "_plugins/_security"], "Users, roles, API keys"], [["_snapshot"]], [["Any other POST, PUT or DELETE"], "Not on this list"]];
// Qdrant (proposed): reads go as POST too (points/query, search, scroll, count, recommend, discover, facet), so the
// guard reads the endpoint, not the method. Those and every GET run; the rest are below. A POST, PUT, PATCH or DELETE
// the list doesn't know asks too, so a new endpoint is never let through as a read.
const QD_OPS = [[["PUT points", "points/batch"], "Upsert points"], [["points/payload", "points/vectors"], "Change payload or vectors"], [["points/delete", "points/payload/delete", "points/payload/clear", "points/vectors/delete"], "Delete points or parts of them"],
  [["DELETE collections/&lt;name&gt;"], "Drop"], [["PUT collections/&lt;name&gt;", "PUT …/index"], "Create"], [["PATCH collections/&lt;name&gt;", "DELETE …/index", "collections/aliases"], "Collection settings"],
  [["snapshots"], "Create, recover or delete"], [["cluster", "shards"], "Peers and shards"], [["Any other POST, PUT, PATCH or DELETE"], "Not on this list"]];
// The SQL guard's kinds, as src/types.ts STATEMENTS: `only` the engines that have it, or every SQL engine `not` one
// that lacks it. What to protect lists a connection only its own engine's.
const STMTS = [["INSERT"], ["UPDATE"], ["DELETE"], ["REPLACE", { only: ["mysql", "mariadb", "clickhouse"] }], ["EXEC", { only: ["mssql"] }], ["PL/SQL block", { only: ["oracle"] }], ["MERGE", { only: ["oracle"] }], ["PURGE", { only: ["oracle"] }], ["FLASHBACK", { only: ["oracle"] }], ["SET CLUSTER SETTING", { only: ["cockroach"] }], ["OPTIMIZE", { only: ["clickhouse"] }], ["SYSTEM", { only: ["clickhouse"] }], ["COPY … TO", { only: ["duckdb"] }], ["INSTALL", { only: ["duckdb"] }], ["LOAD", { only: ["duckdb"] }], ["ALTER", { not: ["dynamodb"] }], ["DROP", { not: ["dynamodb"] }], ["TRUNCATE", { not: ["sqlite", "dynamodb"] }], ["CREATE", { not: ["dynamodb"] }], ["GRANT", { not: ["sqlite", "duckdb", "dynamodb"] }], ["REVOKE", { not: ["sqlite", "duckdb", "dynamodb"] }]];
const stmtOn = (e, w) => (w?.only ? w.only.includes(e) : !w?.not?.includes(e));
// the Connect dialog's rows carry where they apply; page-connect.js hides the ones the picked engine lacks
const stmtWhere = (w) => (w?.only ? ` data-only="${w.only.join(" ")}"` : w?.not ? ` data-not="${w.not.join(" ")}"` : "");
const passField = (id, label, auto) => `<label>${label}<input class="field" id="${id}" type="password" autocomplete="${auto}" required aria-required="true"></label>`;
const subDialog = (key, title, body, primary, danger) => `
  <div class="backdrop sub-backdrop" data-sub="${key}" hidden>
    <div class="dialog" role="dialog" aria-modal="true" aria-label="${title}">
      <h2>${title}</h2>
      <form data-sub-form="${key}" novalidate>${body}
        <p class="help err" data-sub-err role="alert"></p>
        <footer><button type="button" class="btn" data-sub-cancel>Cancel</button><button type="submit" class="btn ${danger ? "btn--danger" : "btn--primary"}">${primary}</button></footer>
      </form>
    </div>
  </div>`;
const passDialogs = () =>
  subDialog("unlock", "Change passphrase protection", passField("p-unlock", "Passphrase", "current-password") + '<p class="help" data-touch-hint hidden>Or use Touch ID.</p>', "Unlock") +
  authSub("new") +
  authSub("change") +
  authSub("disable") +
  authSub("reset");
// The passphrase asks of a Strict connection, in one shape: a badge, what is about to change, the passphrase, Touch ID.
// Lower: the level it leaves and the level it goes to, and what that means for writes. Unlock: what opens, and that
// it locks again when the window closes. The button says the action (Lower to None, Unlock), never just OK.
const authLevel = (cls, icon, name, desc) => `<span class="auth-level ${cls}">${ic(icon)}<span class="auth-level-text"><strong>${name}</strong><small>${desc}</small></span></span>`;
const authPass = (id) => `
      <label class="auth-field" for="${id}">Passphrase
        <span class="auth-input">${ic("key-round")}<input class="field" id="${id}" type="password" autocomplete="current-password" placeholder="The app passphrase" spellcheck="false"><button type="button" class="auth-eye" aria-label="Show passphrase" aria-pressed="false" data-auth-eye>${ic("eye")}</button></span>
      </label>
      <p class="auth-caps" data-auth-caps hidden>${ic("arrow-up")}Caps Lock is on</p>
      <p class="auth-err" role="alert" data-auth-err hidden>${ic("circle-alert")}<span>That passphrase is not right.</span></p>
      <div class="auth-touch" data-auth-touch hidden>
        <div class="auth-or" aria-hidden="true"><span>or</span></div>
        <button type="button" class="btn auth-btn auth-touch-btn">${ic("fingerprint")}Use Touch ID</button>
      </div>`;
const authDialogs = () => `
<div class="backdrop auth-backdrop" data-auth="lower" hidden>
  <div class="dialog auth" role="dialog" aria-modal="true" aria-labelledby="auth-lower-t" aria-describedby="auth-lower-d">
    <div class="auth-head">
      <span class="auth-badge auth-badge--warn">${ic("lock-open")}</span>
      <div class="auth-head-text">
        <h2 id="auth-lower-t">Lower shop_prod from Strict?</h2>
        <p id="auth-lower-d">Enter the passphrase to change its security level.</p>
      </div>
    </div>
    <div class="auth-shift">
      ${authLevel("auth-level--from", "lock", "Strict", "Passphrase for the picked statements")}
      <span class="auth-arrow" aria-label="to">${ic("arrow-right")}</span>
      <span data-auth-to="none">${authLevel("auth-level--to", "shield-off", "None", "Every statement runs")}</span>
      <span data-auth-to="low" hidden>${authLevel("auth-level--to", "shield", "Low", "Confirm the picked statements")}</span>
    </div>
    <p class="auth-note"><span data-auth-to="none">Writes on shop_prod will run without asking.</span><span data-auth-to="low" hidden>Writes on shop_prod will ask to confirm, without the passphrase.</span></p>
    <form data-auth-form="lower">${authPass("auth-lower-pass")}
      <footer class="auth-actions"><button type="button" class="btn auth-btn" data-auth-cancel>Abort</button><button type="submit" class="btn auth-btn auth-btn--danger">${ic("lock-open")}<span data-auth-to="none">Lower to None</span><span data-auth-to="low" hidden>Lower to Low</span></button></footer>
    </form>
  </div>
</div>
<div class="backdrop auth-backdrop" data-auth="unlock" hidden>
  <div class="dialog auth" role="dialog" aria-modal="true" aria-labelledby="auth-unlock-t" aria-describedby="auth-unlock-d">
    <div class="auth-head">
      <span class="auth-badge">${ic("lock")}</span>
      <div class="auth-head-text">
        <h2 id="auth-unlock-t">Unlock shop_prod's Strict settings</h2>
        <p id="auth-unlock-d">Enter the passphrase to change what Strict asks about.</p>
      </div>
    </div>
    <ul class="auth-scope">
      <li>${ic("list-checks")}<span>Statements to ask about</span></li>
      <li>${ic("fingerprint")}<span>Allow Touch ID</span></li>
      <li>${ic("timer")}<span>Stay unlocked for</span></li>
    </ul>
    <p class="auth-note">${ic("lock")}It locks again when you close Settings or the connection dialog.</p>
    <form data-auth-form="unlock">${authPass("auth-unlock-pass")}
      <footer class="auth-actions"><button type="button" class="btn auth-btn" data-auth-cancel>Abort</button><button type="submit" class="btn auth-btn auth-btn--primary">${ic("lock-open")}Unlock</button></footer>
    </form>
  </div>
</div>`;
// The app passphrase's own dialogs (Set, Change, Reset, Disable) in the passphrase asks' shape: a badge, what it does,
// each field with its key and show/hide, Caps Lock, "They match" under a new pair, Abort and the action in equal halves.
const AUTH_SUB = {
  new: { title: "Set passphrase", sub: "One passphrase for the whole app. Strict connections ask for it.", badge: "", icon: "key-round", primary: "Set passphrase",
    fields: [["p-new", "Passphrase", "new-password"], ["p-new2", "Type it again", "new-password"]],
    note: ["info", "It cannot be shown again. If you forget it, reset it with Touch ID or your login password."] },
  change: { title: "Change passphrase", sub: "Enter the current one, then the new one twice.", badge: "", icon: "key-round", primary: "Change passphrase",
    fields: [["p-cur", "Current passphrase", "current-password"], ["p-chg", "New passphrase", "new-password"], ["p-chg2", "Type it again", "new-password"]],
    note: ["shield-check", "Connections keep their protection; the new passphrase opens them."] },
  reset: { title: "Reset passphrase", sub: "The old passphrase can only be replaced.", badge: "warn", icon: "key-round", primary: "Reset passphrase",
    fields: [["p-rst", "New passphrase", "new-password"], ["p-rst2", "Type it again", "new-password"]],
    note: ["fingerprint", "macOS asks for Touch ID or your login password first. Connections keep their protection."] },
  disable: { title: "Disable passphrase", sub: "Enter the current passphrase to turn it off for the whole app.", badge: "danger", icon: "shield-off", primary: "Disable passphrase", danger: true,
    fields: [["p-cur2", "Current passphrase", "current-password"]],
    effects: [["off", "lock-open", "Strict connections", "ask to confirm, as Low does"], ["off", "fingerprint", "Allow Touch ID", "turns off on every connection"], ["keep", "shield-check", "Security levels and warnings", "stay as they are"]],
    note: ["key-round", "You can set a new one any time, here in Security."] },
};
const authSub = (key) => {
  const d = AUTH_SUB[key], pair = d.fields.length > 1 && key !== "disable";
  return `
  <div class="backdrop sub-backdrop" data-sub="${key}" hidden>
    <div class="dialog auth" role="dialog" aria-modal="true" aria-labelledby="auth-${key}-t" aria-describedby="auth-${key}-d">
      <div class="auth-head">
        <span class="auth-badge${d.badge ? " auth-badge--" + d.badge : ""}">${ic(d.icon)}</span>
        <div class="auth-head-text"><h2 id="auth-${key}-t">${d.title}</h2><p id="auth-${key}-d">${d.sub}</p></div>
      </div>${d.effects ? `
      <ul class="auth-scope auth-effects">${d.effects.map(([k, icon, strong, rest]) => `<li class="auth-effect--${k}">${ic(icon)}<span><strong>${strong}</strong> ${rest}</span></li>`).join("")}</ul>` : ""}
      <p class="auth-note">${ic(d.note[0])}<span>${d.note[1]}</span></p>
      <form data-sub-form="${key}"${pair ? " data-auth-pair" : ""} novalidate>${d.fields.map(([id, label, auto]) => `
        <label class="auth-field" for="${id}">${label}
          <span class="auth-input">${ic("key-round")}<input class="field" id="${id}" type="password" autocomplete="${auto}" required aria-required="true" spellcheck="false"><button type="button" class="auth-eye" aria-label="Show passphrase" aria-pressed="false" data-auth-eye>${ic("eye")}</button></span>
        </label>`).join("")}${pair ? `
        <p class="auth-match" data-auth-match hidden></p>` : ""}
        <p class="auth-caps" data-auth-caps hidden>${ic("arrow-up")}Caps Lock is on</p>
        <p class="auth-err" role="alert" data-auth-err>${ic("circle-alert")}<span data-sub-err></span></p>
        <footer class="auth-actions"><button type="button" class="btn auth-btn" data-sub-cancel>Abort</button><button type="submit" class="btn auth-btn ${d.danger ? "auth-btn--danger" : "auth-btn--primary"}">${ic(d.icon)}${d.primary}</button></footer>
      </form>
    </div>
  </div>`;
};
const securityPane = () => `
      <div class="set-pane" data-pane="security" hidden>
        <h3>Security</h3>
        <p class="pane-note">The passphrase is one for the whole app. Each connection keeps its own security level (None, Low or Strict) and the statements it asks about, set in its Options or the tabs bar. The warnings here hold for every SQL connection that does not set its own.</p>
        <div class="set-list">${setItem("Default security level for new connections", "Existing connections keep their own", levelPick("sec-level", "none"), "sec-level-btn")}
        </div>
        <div class="set-list">
              <div class="set-item set-item--pass">
                <div class="set-text"><span class="set-label">Passphrase</span><span class="desc" data-pass-desc>Not set</span><button type="button" class="pass-forgot" data-pass="set" data-open-sub="reset" hidden>Forgot passphrase?</button></div>
                <div class="set-ctl" data-pass="none"><button type="button" class="btn" data-open-sub="new">Set passphrase</button></div>
                <div class="set-ctl" data-pass="set" hidden><button type="button" class="btn" data-open-sub="change">Change passphrase</button><button type="button" class="btn btn--danger" data-open-sub="disable">Disable passphrase</button></div>
              </div>
        </div>
        ${warnRows("sec")}
      </div>`;
const sw = (id, on) => `<input id="${id}" class="switch" type="checkbox" role="switch"${on ? " checked" : ""}>`;
// one colour scheme slot: the scheme's chip and a trigger; common.js opens the searchable menu (voidHTTP's theme picker)
const schemeRow = (slot) => `
              <div class="set-item" data-scheme-row="${slot}">
                <div class="set-text"><span class="set-label" id="set-scheme-${slot}-label" data-scheme-label></span><span class="desc" data-scheme-desc></span></div>
                <div class="set-ctl"><span class="scheme-chip" aria-hidden="true"></span><div class="ths" data-ths="${slot}">
                  <button type="button" class="field ths-trigger" data-ths-open="${slot}" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="set-scheme-${slot}-label"><span class="name"></span>${ic("chevron-down")}</button>
                </div></div>
              </div>`;
// Settings > Updates (voidHTTP's UpdatesPane), drawn as an onsen: the capy soaking in the middle as in About, the version
// under it, the updater's state as a pill, one line of detail, the action below. Then the launch check and release notes.
// Each hero is one updater state; the preview bar picks which one shows.
const REL = "https://github.com/jimmyfish/ypacapy/releases";
const relLink = (label) => `<button type="button" class="upd-link" title="${REL}">${label}${ic("external-link")}</button>`;
const U_ERR = "error sending request for url (https://github.com/jimmyfish/ypacapy/releases/latest/download/latest.json)";
const checkBtn = (dis) => `<button type="button" class="btn"${dis ? " disabled" : ""}>${ic("refresh-cw")}Check again</button>`;
const UPD = [
  { st: "current", pill: ["ok", "circle-check", "Up to date"], sub: "Nothing newer out there. Checked just now.", ctl: checkBtn() },
  { st: "idle", pill: ["", "", "Not checked yet"], sub: "Hit the button to take a look.", ctl: checkBtn() },
  { st: "checking", pill: ["busy", "loader-circle", "Checking"], sub: "Asking GitHub what's new…", ctl: checkBtn(true) },
  { st: "available", pill: ["new", "circle-arrow-down", "0.0.2 is out"], sub: "Released 20 Nov 2026. Grab it whenever.",
    ctl: `<button type="button" class="btn btn--primary" data-href="./updates.html?show=downloading">${ic("circle-arrow-down")}Install update</button>` },
  { st: "downloading", pill: ["busy", "loader-circle", "Downloading 0.0.2 · 42%"], sub: "4.1 of 9.8 MB · go on, keep working", prog: 42 },
  { st: "installing", pill: ["busy", "loader-circle", "Installing 0.0.2"], sub: "Downloaded, signature checks out", prog: 100 },
  { st: "ready", pill: ["ok", "circle-check", "0.0.2 is in"], sub: "Restart ypacapy to commit it.", ctl: `<button type="button" class="btn btn--primary">${ic("refresh-cw")}Restart now</button>` },
  { st: "error", pill: ["bad", "triangle-alert", "Couldn't check for updates"], sub: U_ERR, ctl: checkBtn() },
  { st: "dev", pill: ["dev", "", "dev build"], sub: "Branch v0.0.1 · updates are off here", ctl: relLink("Get the release"), ver: "v0.0.1-4-g1a19d06+" },
];
const updHero = (u) => `
          <div class="upd-hero" data-upd-st="${u.st}" aria-live="polite" hidden>
            <div class="about-onsen ping upd-onsen" aria-hidden="true"><span class="steam"><b></b><b></b><b></b></span><i></i><i></i><i></i><img src="../../public/app-icon.png" alt=""></div>
            <div class="upd-hero-name">ypa<span>capy</span> <code>${u.ver ?? "0.0.1"}</code></div>
            <span class="upd-pill ${u.pill[0]}">${u.pill[1] ? ic(u.pill[1], u.pill[1] === "loader-circle" ? "upd-spin" : "") : ""}${u.pill[2]}</span>
            <p class="upd-hero-sub" title="${u.sub}">${u.sub}</p>${u.prog !== undefined ? `<i class="upd-hero-prog" style="--p:${u.prog}%"></i>` : ""}${u.ctl ? `
            <div class="upd-hero-ctl">${u.ctl}</div>` : ""}
          </div>`;
const updatesPane = () => `
      <div class="set-pane" data-pane="updates" hidden>
        <h3>Updates</h3>${UPD.map(updHero).join("")}
        <div class="set-list">
              <div class="set-item" data-upd-auto>
                <div class="set-text"><label for="set-auto-update">Check automatically</label><span class="desc" data-auto-desc>Peek for a new version every time ypacapy opens</span></div>
                <div class="set-ctl">${sw("set-auto-update", true)}</div>
              </div>${setItem("Release notes", "What's new, version by version", relLink("Open on GitHub"))}
        </div>
      </div>`;
// Settings, opened from a connection tab: that connection's own settings come first, in their own group above the
// app-wide ones. Opened from Home there is no connection, so only Global shows (and without its heading).
// Connection > Security: its level, What to ask about, and the warnings (SQL only; they ask whatever the level).
// Connection > Queries: the values that follow Global > Queries while empty. Edits save as they are made.
// Warnings: Global sets them for every connection (switches, on by default); a connection follows Global unless it
// picks On or Off. `follow` names what it follows ("Global" in Settings, "Settings" in the Connect dialog).
const warnCtl = (id, follow) => (follow ? choice(id, [["app", `Use ${follow} (on)`], ["on", "On"], ["off", "Off"]], "app") : sw(id, true));
const warnRows = (p, follow, h = "h4", attrs = "") => `<${h} class="cx-h"${attrs}>Warnings <span class="cx-h-note">${follow ? "Ask even when the security level is None" : "For every connection that does not set its own"}</span></${h}>
        <div class="set-list"${attrs}>${setItem("More than 100 rows", "A select whose LIMIT, or the row limit ypacapy adds, is above 100", warnCtl(p + "-warn-limit", follow), p + "-warn-limit")}${setItem('<code class="stmt">UPDATE</code> without <code class="stmt">WHERE</code>', "Changes every row of its table, even a table of one row", warnCtl(p + "-warn-update", follow), p + "-warn-update")}
        </div>`;
const connSecurityPane = () => `
      <div class="set-pane" data-pane="conn-security">
        <h3>Security <span class="cx-h-note">shop_prod only</span></h3>
        <div class="set-list">${setItem("Security level", "Low asks to confirm before a write", levelPick("cn-level", "low"), "cn-level-btn")}
        </div>
        <div data-cn-guarded>
        <div class="protect-head cx-protect-head">
          <h4 class="cx-h">Statements to ask about</h4>
          <button type="button" class="btn btn--quiet" id="cn-protect-toggle" data-cn-strict hidden>${ic("lock")}<span>Unlock</span></button>
        </div>
        <div class="set-list stmts">${STMTS.filter(([, w]) => stmtOn("postgres", w)).map(([k], i) => setItem(`<code class="stmt">${k}</code>`, "", sw(`cn-prot-${i}`, true), `cn-prot-${i}`)).join("")}
        </div>
        </div>
        ${warnRows("cn", "Global")}
      </div>`;
const connQueriesPane = () => `
      <div class="set-pane" data-pane="conn-queries" hidden>
        <h3>Queries <span class="cx-h-note"><span data-cn-name>shop_prod</span> only · empty uses Global</span></h3>
        <div class="set-list">${setItem("Row limit", '<span data-cn-for="sql">Added to a select that has no limit of its own</span><span data-cn-for="ca" hidden>Added to a select that has no limit of its own. On Cassandra it\'s the page size: Next page sends the paging state</span>', '<span class="unit-field"><input id="cn-limit" class="field" inputmode="numeric" placeholder="100"><span class="unit">rows</span></span>', "cn-limit")}${setItem("Statement timeout", '<span data-cn-for="sql">0 lets a statement run as long as it takes</span><span data-cn-for="ca" hidden>0 lets a statement run as long as it takes. ypacapy stops waiting then. Cassandra\'s own read and write timeouts apply first</span>', '<span class="unit-field"><input id="cn-timeout" class="field" inputmode="numeric" placeholder="30"><span class="unit">s</span></span>', "cn-timeout")}${setItem("Keep query history", "", choice("cn-hist", [["app", "Use Global (on)"], ["on", "On"], ["off", "Off"]], "app"), "cn-hist")}${setItem("Connection heartbeat", '<span data-cn-for="sql">Keeps idle connections open with select 1</span><span data-cn-for="ca" hidden>Keeps idle connections open with select release_version from system.local</span>', choice("cn-beat", [["app", "Use Global (on)"], ["on", "On"], ["off", "Off"]], "app"), "cn-beat")}${setItem("Consistency", "For every read and write on this connection. Local quorum waits for most replicas in the datacenter", choice("cn-cl", [["LOCAL_ONE", "Local one"], ["LOCAL_QUORUM", "Local quorum"], ["ONE", "One"], ["QUORUM", "Quorum"], ["ALL", "All"]], "LOCAL_ONE"), "cn-cl").replace('class="set-item"', 'class="set-item" data-cn-for="ca" hidden')}
        </div>
      </div>`;
// Settings > Console history: how many statements each connection keeps, and whether rows open one at a time (an
// accordion: opening a row closes the open one) or many at once, as the log does today.
// The log is memory only, so quitting always clears it, whatever the number says.
const consolePane = () => `
      <div class="set-pane" data-pane="console" hidden>
        <h3>Console history</h3>
        <div class="set-list">${setItem("Statements to keep", '<span data-keep-desc>Per connection. -1 keeps all of them, 0 keeps none</span>', '<input id="set-ch-keep" class="field set-num" inputmode="numeric" value="1000" aria-describedby="set-ch-keep-desc">', "set-ch-keep").replace('<span class="desc">', '<span class="desc" id="set-ch-keep-desc">')}${setItem("Open rows", '<span data-open-desc>Open as many as you like; Collapse all closes them</span>', `<div class="seg seg--lg" role="group" aria-label="Open rows"><button type="button" data-ch-detail="one" aria-pressed="false">One at a time</button><button type="button" data-ch-detail="many" aria-pressed="true">Many at once</button></div>`)}
        </div>
        <p class="set-note">${ic("info")}<span>Console history lives in memory only. Quitting ypacapy always clears it, whatever you keep here.</span></p>
      </div>`;
pages["settings.html"] = page({
  title: "ypacapy preview, settings",
  desc: "Design preview of ypacapy Settings: theme and color scheme per appearance, compact mode, three fonts, query defaults and where data lives.",
  barHtml: bar("settings", [["conn-security", "Connection: Security"], ["conn-strict", "Connection: Strict"], ["lower-ask", "Lower from Strict"], ["lower-low", "Lower to Low, Touch ID"], ["lower-wrong", "Lower, wrong passphrase"], ["unlock-ask", "Unlock protection"], ["conn-queries", "Connection: Queries"], ["conn-queries-ca", "Connection: Queries, Cassandra"], ["home", "Opened from Home"], ["appearance", "Appearance"], ["fonts-menu", "Appearance: font menu"], ["fonts-search", "Appearance: font search"], ["fonts-size", "Appearance: size menu"], ["queries", "Queries"], ["console", "Console history"], ["console-bad", "Console: invalid number"], ["console-none", "Console: keep none"], ["console-one", "Console: one at a time"], ["security", "Security"], ["pass-set", "Passphrase set"], ["pass-new", "Set passphrase"], ["pass-new-differ", "Set, they differ"], ["pass-change", "Change passphrase"], ["pass-disable", "Disable passphrase"], ["pass-disable-wrong", "Disable, wrong passphrase"], ["pass-reset", "Forgot passphrase"], ["data", "Data on this Mac"], ["updates", "Updates"], ["upd-idle", "Not checked yet"], ["upd-checking", "Checking"], ["upd-available", "Update available"], ["upd-downloading", "Downloading"], ["upd-installing", "Installing"], ["upd-ready", "Ready to restart"], ["upd-error", "Check failed"], ["upd-dev", "Dev build"]]),
  body: app({ current: "shop_prod", side: schemaSide("") + historySide + savedSide, work: queryWork, overlay: `
<div class="backdrop" data-close="./index.html">
  <div class="dialog wide set-dlg" role="dialog" aria-modal="true" aria-labelledby="set-t">
    <div class="sh-head">
      <span class="sh-tile">${ic("settings-2")}</span>
      <div class="sh-title"><h2 id="set-t">Settings</h2></div>
      <button type="button" class="icon-btn sh-close" aria-label="Close" title="Close  Esc" data-href="./index.html">${ic("x")}</button>
    </div>
    <div class="vars settings">
      <ul>
        <li class="group" data-conn-group><span>Connection</span><span class="cx-h-note" data-cn-name>shop_prod</span></li>
        <li data-conn-group><button type="button" data-section="conn-security" aria-current="true">${ic("shield-check")}Security</button></li>
        <li data-conn-group><button type="button" data-section="conn-queries">${ic("terminal")}Queries</button></li>
        <li class="group" data-conn-group>Global</li>
        <li><button type="button" data-section="appearance">${ic("type")}Appearance</button></li>
        <li><button type="button" data-section="queries">${ic("terminal")}Queries</button></li>
        <li><button type="button" data-section="console">${ic("square-terminal")}Console history</button></li>
        <li><button type="button" data-section="security">${ic("shield-check")}Security</button></li>
        <li><button type="button" data-section="data">${ic("lock")}Data on this Mac</button></li>
        <li><button type="button" data-section="updates">${ic("circle-arrow-down")}Updates</button></li>
      </ul>
${connSecurityPane()}
${connQueriesPane()}
      <div class="set-pane" data-pane="appearance" hidden>
        <h3>Appearance</h3>
        <div class="set-list">${setItem("Theme", "Auto follows your Mac's appearance", `<div class="seg seg--lg" role="group" aria-label="Theme"><button type="button" data-set-theme="auto" aria-pressed="true">Auto</button><button type="button" data-set-theme="light" aria-pressed="false">Light</button><button type="button" data-set-theme="dark" aria-pressed="false">Dark</button></div>`)}${schemeRow("light")}${schemeRow("dark")}${setItem("Compact mode", "UI elements take up less screen space", sw("set-compact", false), "set-compact")}${fontRow("set-ui-font", "Interface font", "Menus, tabs and dialogs", "System default", "--font-ui", "--font-size-ui", [12, 13, 14, 15, 16], 14, "type", "all")}${fontRow("set-table-font", "Table font", "Result grids and row details", "System monospace", "--font-table", "--font-size-table", [11, 12, 13, 14, 15, 16], 13, "table-2", "all")}${fontRow("set-console-font", "Editor font", "The query editor and console", "System monospace", "--font-mono", "--font-size-code", [11, 12, 13, 14, 15, 16, 18], 13, "code-xml", "mono")}
          <div class="set-sample" aria-label="Sample">
            <span class="set-sample-ui" data-peek="--font-ui --font-size-ui">Refunds by customer <span class="muted">Saved queries / Reports</span></span>
            <code data-peek="--font-mono --font-size-code"><span class="q-k">select</span> c.email, <span class="q-f">count</span>(*) <span class="q-k">from</span> <span class="q-tb">orders</span></code>
            <code data-peek="--font-table --font-size-table" style="font-family: var(--font-table); font-size: var(--text-table)">10482   4,820.00   2026-11-14 09:41:07+07</code>
          </div>
        </div>
        <button type="button" class="btn set-reset" id="set-reset">${ic("rotate-ccw")}Reset to defaults</button>
      </div>
      <div class="set-pane" data-pane="queries" hidden>
        <h3>Queries</h3>
        <div class="set-list">${setItem("Row limit", "Added to a select that has no limit of its own", unit("set-limit", "100", "rows"), "set-limit")}${setItem("Statement timeout", "0 lets a statement run as long as it takes", unit("set-timeout", "30", "s"), "set-timeout")}${setItem("Keep query history", "Every statement you run, in the History rail", sw("set-hist", true), "set-hist")}${setItem("Connection heartbeat", "Sends select 1 on every open connection, for servers that drop idle ones", sw("set-beat", true), "set-beat")}${setItem("Every", "Below the server idle timeout", unit("set-beat-every", "30", "s"), "set-beat-every").replace("class=\"set-item\"", "class=\"set-item set-item--sub\" data-when-beat")}
        </div>
      </div>
${consolePane()}
${securityPane()}
      <div class="set-pane" data-pane="data" hidden>
        <h3>Data on this Mac</h3>
        <div class="set-list">${setItem("Settings", "", '<span class="set-path">~/.config/ypacapy/settings.toml</span>')}${setItem("Connections", "No passwords", '<span class="set-path">~/.config/ypacapy/connections.toml</span>')}${setItem("History and saved queries", "", '<span class="set-path">~/.config/ypacapy/ypacapy.db</span>')}${setItem("Console history", "Cleared when ypacapy quits", "Memory only")}${setItem("Passwords", "Never synced to iCloud", "macOS login keychain")}${setItem("Network", "", "The databases you add, and GitHub for updates")}
        </div>
        <button type="button" class="btn">${ic("folder-open")}Show in Finder</button>
      </div>
${updatesPane()}
    </div>
  </div>${passDialogs()}${authDialogs()}
</div>` }),
  script: js("page-settings.js"),
});

// New connection: a data-source dialog. Name and colour on top, then tabs; right-aligned labels, fields to the right
const csel = (id, opts, cur, extra = "") => `<span class="select-wrap"${extra}><select class="field" id="${id}">${opts.map(([v, t]) => `<option value="${v}"${v === cur ? " selected" : ""}>${t}</option>`).join("")}</select>${ic("chevron-down", "select-chev")}</span>`;
const lab = (id, t) => `<label for="${id}">${t}</label>`;
const COLORS = [["5", "Turquoise"], ["2", "Emerald"], ["7", "Sunflower"], ["3", "Carrot"], ["6", "Alizarin"], ["1", "River"], ["8", "Asphalt"], ["4", "Amethyst"]];
pages["connect.html"] = page({
  title: "ypacapy preview, new connection",
  desc: "Design preview of adding a PostgreSQL, MySQL, SQLite, SQL Server, Oracle, CockroachDB, Supabase, ClickHouse, Cassandra, DynamoDB, MongoDB, Redis, Elasticsearch, OpenSearch or Qdrant connection in ypacapy, with its password kept in the macOS login keychain.",
  barHtml: bar("connect", [["postgres", "PostgreSQL"], ["mysql", "MySQL"], ["md", "MariaDB"], ["md-url", "MariaDB URL pasted"], ["md-test-ok", "MariaDB test passed"], ["md-mismatch", "Picked MySQL, found MariaDB"], ["sqlite", "SQLite"], ["dk", "DuckDB"], ["dk-ro", "DuckDB read only"], ["dk-new", "DuckDB, no file yet"], ["dk-test-ok", "DuckDB test passed"], ["dk-locked", "DuckDB file locked by another program"], ["dk-sqlite", "Picked DuckDB, found SQLite"], ["dk-advanced", "DuckDB Advanced"], ["mongo", "MongoDB (SRV)"], ["mongo-host", "MongoDB host and port"], ["mongo-url", "MongoDB URL only"], ["mongo-options", "MongoDB Options"], ["mongo-tls", "MongoDB TLS"], ["mongo-advanced", "MongoDB Advanced"], ["mongo-test-ok", "MongoDB test passed"], ["mongo-test-failed", "MongoDB test failed"], ["redis", "Redis"], ["redis-url", "Redis URL only"], ["redis-options", "Redis Options"], ["redis-tls", "Redis TLS"], ["redis-advanced", "Redis Advanced"], ["redis-test-ok", "Redis test passed"], ["redis-test-failed", "Redis test failed"], ["es", "Elasticsearch"], ["es-cloud", "Elasticsearch Cloud ID"], ["es-apikey", "Elasticsearch API key"], ["es-url", "Elasticsearch URL only"], ["es-options", "Elasticsearch Options"], ["es-tls", "Elasticsearch TLS"], ["es-advanced", "Elasticsearch Advanced"], ["es-test-ok", "Elasticsearch test passed"], ["es-test-failed", "Elasticsearch test failed"], ["es-mismatch", "Picked Elasticsearch, found OpenSearch"], ["os", "OpenSearch"], ["os-test-ok", "OpenSearch test passed"], ["qd", "Qdrant"], ["qd-url", "Qdrant URL only"], ["qd-local", "Qdrant on this Mac, no key"], ["qd-options", "Qdrant Options"], ["qd-tls", "Qdrant TLS"], ["qd-test-ok", "Qdrant test passed"], ["qd-test-failed", "Qdrant test failed"], ["ms", "SQL Server"], ["ms-instance", "SQL Server named instance"], ["ms-url", "SQL Server connection string only"], ["ms-options", "SQL Server Options"], ["ms-tls", "SQL Server TLS"], ["ms-advanced", "SQL Server Advanced"], ["ms-test-ok", "SQL Server test passed"], ["ms-test-failed", "SQL Server test failed"], ["or", "Oracle, service name"], ["or-sid", "Oracle, SID"], ["or-url", "Oracle Easy Connect pasted"], ["or-tns", "Oracle TNS descriptor pasted"], ["or-local", "Oracle Free on this Mac"], ["or-tls", "Oracle TLS (TCPS)"], ["or-options", "Oracle Options"], ["or-advanced", "Oracle Advanced: SYSDBA"], ["or-test-ok", "Oracle test passed"], ["or-test-failed", "Oracle test failed"], ["or-12514", "Oracle: no such service, maybe a SID"], ["cr", "CockroachDB Cloud"], ["cr-local", "CockroachDB on this Mac, insecure"], ["cr-url", "CockroachDB URL pasted"], ["cr-tls", "CockroachDB SSL, client certificate"], ["cr-test-ok", "CockroachDB test passed"], ["cr-test-failed", "CockroachDB test failed"], ["sb", "Supabase, Session pooler"], ["sb-url", "Supabase URL pasted from Connect"], ["sb-6543", "Supabase, Transaction pooler"], ["sb-direct", "Supabase, direct host"], ["sb-ssl", "Supabase SSL"], ["sb-test-ok", "Supabase test passed"], ["sb-direct-failed", "Supabase direct host, no IPv6 here"], ["sb-test-failed", "Supabase test failed"], ["sb-mismatch", "Picked PostgreSQL, found Supabase"], ["ch", "ClickHouse Cloud"], ["ch-local", "ClickHouse on this Mac"], ["ch-url", "ClickHouse URL pasted"], ["ch-tls", "ClickHouse TLS"], ["ch-test-ok", "ClickHouse test passed"], ["ch-test-failed", "ClickHouse test failed"], ["ch-native", "ClickHouse on the native port"], ["ca", "Cassandra"], ["ca-local", "Cassandra on this Mac, no auth"], ["ca-options", "Cassandra Options"], ["ca-tls", "Cassandra TLS"], ["ca-test-ok", "Cassandra test passed"], ["ca-test-failed", "Cassandra test failed"], ["ca-dc", "Cassandra, wrong datacenter"], ["dy", "DynamoDB, AWS profile"], ["dy-keys", "DynamoDB, access key"], ["dy-local", "DynamoDB Local"], ["dy-options", "DynamoDB Options"], ["dy-tls", "DynamoDB TLS"], ["dy-test-ok", "DynamoDB test passed"], ["dy-local-ok", "DynamoDB Local test passed"], ["dy-sso", "DynamoDB, SSO sign-in expired"], ["dy-keys-failed", "DynamoDB, access key refused"], ["dy-denied", "DynamoDB, can't list tables"], ["url-only", "URL only"], ["options", "Options tab"], ["options-low", "Low"], ["options-strict", "Strict"], ["options-nopass", "No passphrase set"], ["level-menu", "Security level menu"], ["group-menu", "Group menu"], ["group-new", "New group"], ["ssl", "SSL tab"], ["advanced", "Advanced tab"], ["name-missing", "Name missing"], ["pass-shown", "Password shown"], ["edit-pass", "Editing, password unchanged"], ["testing", "Testing"], ["test-stopped", "Test stopped"], ["test-ok", "Test passed"], ["test-failed", "Test failed"], ["engine-menu", "Engine picker"], ["engine-filter", "Engine picker, filtered"], ["engines-20", "Engine picker with 20 engines (13 made up)"], ["clip-env", "From clipboard, one in a .env"], ["clip-keys", "From clipboard, keys shown"], ["clip-pass", "From clipboard, password shown"], ["clip-missing", "From clipboard, host and engine missing"]]),
  body: `
<div class="app">${strip("home")}
  <div class="home"><div class="home-inner"><div class="home-head"><div><h1>Connections</h1><p class="muted">Everything stays on this Mac, in ~/.config/ypacapy.</p></div></div></div></div>
</div>
<div class="backdrop" data-close="./home.html">
  <div class="dialog cx cxn" role="dialog" aria-modal="true" aria-labelledby="cx-title">
    <div class="auth-head cxn-head"><span class="proj-tile cxn-badge" id="c-badge" style="--fg: var(--proj-1-fg); --bg: var(--proj-1-bg)" title="How it shows on Home and in the tab strip">${engIco("postgres", 22)}</span><div class="auth-head-text"><h2 id="cx-title">New connection</h2><p>Everything stays on this Mac, in ~/.config/ypacapy.</p></div><button type="button" class="btn btn--quiet cxn-paste" id="c-paste" data-href="./connect.html?show=clip-env" title="Fill this form from the clipboard">${ic("clipboard-paste")}Import from clipboard</button></div>
    <!-- Import from the clipboard: what was filled, from which keys, and what wasn't there. Filled fields carry data-imp until edited. -->
    <div class="cxn-imp" id="c-imp" role="status" hidden>
      <div class="cxn-imp-top">${ic("clipboard-check", "cxn-imp-ico")}<p><strong>Filled from the clipboard.</strong> <span id="c-imp-sum"></span></p><button type="button" class="btn btn--quiet cxn-imp-more" id="c-imp-more" aria-expanded="false" aria-controls="c-imp-map">Show keys</button><button type="button" class="icon-btn cxn-imp-x" id="c-imp-x" aria-label="Hide this note" title="Hide this note">${ic("x")}</button></div>
      <p class="cxn-imp-miss" id="c-imp-miss" hidden>${ic("triangle-alert")}<span></span></p>
      <dl class="cxn-imp-map" id="c-imp-map" hidden></dl>
    </div>
    <form id="connect-form" data-endpoint="" novalidate>
      <div class="cxn-id">
        <div class="cxn-f cxn-name">${lab("c-name", "Name")}<input class="field" id="c-name" name="name" required aria-required="true" aria-describedby="c-name-h" placeholder="shop_prod" autocomplete="off" spellcheck="false"><span class="help" id="c-name-h"></span></div>
        <div class="cxn-f">${lab("c-color", "Color")}<span class="cx-color" style="--fg: var(--proj-1-fg)">${csel("c-color", COLORS, "1")}</span></div>
        <div class="cxn-f cxn-group">${lab("c-group-btn", "Group")}<div class="menu-anchor cx-group group-pick" data-groups="Production,Staging">
          <input type="hidden" id="c-group" name="group" value="">
          <button type="button" class="field group-btn" id="c-group-btn" data-menu="c-group-menu" aria-haspopup="menu" aria-expanded="false">${ic("folder-minus", "grp-ico")}<span class="env-name">No group</span>${ic("chevron-down", "select-chev")}</button>
          <input class="field group-new" id="c-group-new" placeholder="New group name" aria-label="New group name" aria-describedby="c-group-h" autocomplete="off" spellcheck="false" hidden>
          <div class="menu group-menu" id="c-group-menu" role="menu" aria-label="Group" hidden></div>
        </div>
        <span class="help group-help" id="c-group-h" hidden>Enter keeps the name. Escape goes back.</span></div>
      </div>
      <div class="subtabs cx-tabs" role="tablist" aria-label="Connection settings">
        ${[["general", "General", "plug-zap"], ["options", "Options", "shield"], ["ssl", "SSL", "lock"], ["advanced", "Advanced", "sliders-horizontal"]].map(([k, t, icon], i) => `<button type="button" class="subtab" role="tab" id="t-${k}" aria-controls="p-${k}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${ic(icon)}${t}</button>`).join("")}
      </div>

      ${engPop}
      <div class="cx-panel" role="tabpanel" id="p-general" aria-labelledby="t-general">
        <div class="cx-grid">
          <span class="cx-label" id="c-engine-l">Engine</span><span class="cx-full"><button type="button" class="field cxn-eng-btn" id="c-engine-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="c-engine-pop" aria-labelledby="c-engine-l c-engine-btn"><span class="cxn-eng-glyph">${engIco("postgres", 18)}</span><span class="cxn-eng-name">PostgreSQL</span><span class="cxn-eng-fam">SQL</span>${ic("chevron-down", "select-chev")}</button></span>
          <span class="cx-driver" hidden>${ic("server", "drv-ico")}${csel("c-engine", [["postgres", "PostgreSQL"], ["mysql", "MySQL"], ["mariadb", "MariaDB"], ["sqlite", "SQLite"], ["mssql", "SQL Server"], ["oracle", "Oracle"], ["cockroach", "CockroachDB"], ["supabase", "Supabase"], ["clickhouse", "ClickHouse"], ["duckdb", "DuckDB"], ["cassandra", "Cassandra"], ["dynamodb", "DynamoDB"], ["mongo", "MongoDB"], ["redis", "Redis"], ["elasticsearch", "Elasticsearch"], ["opensearch", "OpenSearch"], ["qdrant", "Qdrant"]], "postgres")}</span>
          <span class="cx-label" id="c-type-l" data-for="server">Connection type</span><span class="cx-full" data-for="server"><span class="seg seg--lg" role="group" aria-labelledby="c-type-l"><button type="button" aria-pressed="true" data-type="default">Default</button><button type="button" aria-pressed="false" data-type="url" data-for="has-url">URL only</button><button type="button" aria-pressed="false" data-type="cloud" data-for="es-only" hidden>Cloud ID</button></span></span>
          <span data-for="el-cloud" class="cx-sub" hidden>${lab("c-cloud", "Cloud ID")}<input class="field mono cx-full" id="c-cloud" name="cloudId" autocomplete="off" spellcheck="false" aria-describedby="c-cloud-h">
          <span class="help cx-full cx-under" id="c-cloud-h">Copy it from the deployment's page in Elastic Cloud. It holds the host and port, and turns TLS on.</span></span>
          <span data-for="el-fields" class="cx-sub" hidden><span class="cx-label" id="c-auth-l">Sign in with</span><span class="cx-full"><span class="seg seg--lg" role="group" aria-labelledby="c-auth-l"><button type="button" aria-pressed="true" data-auth="basic">Password</button><button type="button" aria-pressed="false" data-auth="key">API key</button><button type="button" aria-pressed="false" data-auth="none">Nothing</button></span></span></span>
          <span data-for="el-key" class="cx-sub" hidden>${lab("c-apikey", "API key")}<input class="field mono cx-full" id="c-apikey" name="apiKey" type="password" autocomplete="off" spellcheck="false" aria-describedby="c-apikey-h">
          <span class="help cx-full cx-under" id="c-apikey-h">The encoded key, as Kibana shows it once. ypacapy sends it as ApiKey in the Authorization header.</span></span>
          <span data-for="dy" class="cx-sub" hidden><span class="cx-label" id="c-dyauth-l">Sign in with</span><span class="cx-full"><span class="seg seg--lg" role="group" aria-labelledby="c-dyauth-l"><button type="button" aria-pressed="true" data-dyauth="profile">AWS profile</button><button type="button" aria-pressed="false" data-dyauth="keys">Access key</button></span></span>
          <span data-for="dy-profile" class="cx-sub">${lab("c-dyprof", "Profile")}<span class="cx-full">${csel("c-dyprof", [["shop-prod", "shop-prod (SSO)"], ["default", "default"], ["analytics-ro", "analytics-ro (assume role)"]], "shop-prod")}</span>
          <span class="help cx-full cx-under">The profiles in ~/.aws/config and credentials. SSO and assume-role profiles work too, and ypacapy keeps no AWS secret for them: it reads the profile each time it connects.</span></span>
          <span data-for="dy-keys" class="cx-sub" hidden>${lab("c-dyakid", "Access key ID")}<input class="field mono cx-full" id="c-dyakid" placeholder="AKIA…" autocomplete="off" spellcheck="false">
          ${lab("c-dysecret", "Secret access key")}<span class="cx-full cx-pw"><input class="field" id="c-dysecret" type="password" autocomplete="off"></span>
          ${lab("c-dytoken", "Session token")}<input class="field mono cx-full" id="c-dytoken" type="password" placeholder="Only for temporary keys" autocomplete="off" aria-describedby="c-dytoken-h">
          <span class="help cx-full cx-under" id="c-dytoken-h">Temporary keys (ASIA…) stop working when their session ends. A profile renews itself.</span></span>
          ${lab("c-dyregion", "Region")}<span class="cx-full">${csel("c-dyregion", [["profile", "The profile's own: ap-southeast-1"], ["ap-southeast-1", "ap-southeast-1, Singapore"], ["ap-southeast-3", "ap-southeast-3, Jakarta"], ["ap-southeast-2", "ap-southeast-2, Sydney"], ["ap-northeast-1", "ap-northeast-1, Tokyo"], ["us-east-1", "us-east-1, N. Virginia"], ["us-west-2", "us-west-2, Oregon"], ["eu-west-1", "eu-west-1, Ireland"], ["eu-central-1", "eu-central-1, Frankfurt"]], "profile")}</span>
          <span class="help cx-full cx-under">A connection shows one region's tables. For another region, add another connection.</span>
          ${lab("c-dyend", "Endpoint")}<input class="field mono cx-full" id="c-dyend" placeholder="AWS's own, for the region" autocomplete="off" spellcheck="false" aria-describedby="c-dyend-h">
          <span class="help cx-full cx-under" id="c-dyend-h">Only for DynamoDB Local or LocalStack, like http://localhost:8000. Empty talks to AWS.</span></span>
          <span data-for="fields" class="cx-sub">${lab("c-host", "Host")}<input class="field mono" id="c-host" name="host" value="localhost" autocomplete="off" spellcheck="false">${lab("c-port", "Port")}<input class="field mono cx-port" id="c-port" name="port" value="5432" inputmode="numeric" autocomplete="off">
          <span data-for="ca-fields" class="cx-sub" hidden><span class="help cx-full cx-under">One node is enough. ypacapy finds the rest of the cluster from it.</span></span>
          <span data-for="sb" class="cx-sub" hidden><span class="help cx-full cx-under" id="c-sb-host-h"></span></span>
          <span data-for="ms-fields" class="cx-sub" hidden>${lab("c-inst", "Instance")}<input class="field mono cx-full" id="c-inst" name="instance" placeholder="Default instance" autocomplete="off" spellcheck="false" aria-describedby="c-inst-h">
          <span class="help cx-full cx-under" id="c-inst-h">A named instance, like SQLEXPRESS. Leave Port empty and ypacapy asks SQL Server Browser on UDP 1434 for it.</span></span>
          ${lab("c-user", "User")}<input class="field mono cx-full" id="c-user" name="user" value="ops" autocomplete="username" spellcheck="false"></span>
          <span data-for="sb-fields" class="cx-sub" hidden><span class="help cx-full cx-under">On a pooler host the user is postgres.&lt;project ref&gt;. The direct host takes plain postgres. Password is the database password, not your Supabase sign-in.</span></span>
          <span data-for="server" class="cx-sub" id="c-pass-row">${lab("c-pass", "Password")}<span class="cx-full cx-pw"><input class="field" id="c-pass" name="password" type="password" autocomplete="current-password" aria-describedby="c-pass-h"><button type="button" class="cx-eye" id="c-pass-eye" aria-label="Show password" aria-pressed="false" aria-controls="c-pass" hidden>${ic("eye")}</button></span></span>
          <span data-for="ca-fields" class="cx-sub" hidden><span class="help cx-full cx-under">User and Password are a Cassandra role. Leave both empty when the cluster has no sign-in.</span></span>
          <span data-for="ms-fields" class="cx-sub" hidden><span class="help cx-full cx-under">User and Password are a SQL Server login. Windows and Microsoft Entra sign-in aren't in yet.</span></span>
          <span data-for="or-fields" class="cx-sub" hidden><span class="help cx-full cx-under">User and Password are an Oracle user. The tree opens on that user's own schema.</span>
          <span class="cx-label" id="c-orby-l">Connect by</span><span class="cx-full"><span class="seg seg--lg" role="group" aria-labelledby="c-orby-l"><button type="button" aria-pressed="true" data-orby="service">Service name</button><button type="button" aria-pressed="false" data-orby="sid">SID</button></span></span></span>
          <span data-for="db-fields" class="cx-sub">${lab("c-db", "Database")}<input class="field mono cx-full" id="c-db" name="database" value="shop" autocomplete="off" spellcheck="false"></span>
          <span data-for="ms-fields" class="cx-sub" hidden><span class="help cx-full cx-under">Empty opens the login's default database, usually master. Switch databases from the query line.</span></span>
          <span data-for="or-fields" class="cx-sub" hidden><span class="help cx-full cx-under" id="c-or-db-h"></span></span>
          <span data-for="ch-fields" class="cx-sub" hidden><span class="help cx-full cx-under">Empty uses default. Switch databases from the query line.</span></span>
          <span data-for="ca-fields" class="cx-sub" hidden><span class="help cx-full cx-under">Where the query line starts. Empty starts with none: name tables as keyspace.table, or pick one there.</span>
          ${lab("c-dc", "Datacenter")}<input class="field mono cx-full" id="c-dc" name="datacenter" autocomplete="off" spellcheck="false" aria-describedby="c-dc-h">
          <span class="help cx-full cx-under" id="c-dc-h">Reads and writes go to this datacenter's nodes. Empty uses the one Host is in.</span></span>
          <span data-for="redis-fields" class="cx-sub" hidden><span class="help cx-full cx-under">A number, 0 to 15. Empty uses 0. ypacapy shows this database only.</span></span>
          <span data-for="mongo-fields" class="cx-sub" hidden>${lab("c-authdb", "Auth database")}<input class="field mono cx-full" id="c-authdb" name="authSource" placeholder="admin" autocomplete="off" spellcheck="false" aria-describedby="c-authdb-h">
          <span class="help cx-full cx-under" id="c-authdb-h">The database the user is defined in. Empty uses admin.</span>
          <span class="cx-label">SRV record</span><label class="check cx-full"><input id="c-srv" type="checkbox">Host is a DNS seed list name (mongodb+srv), so there is no port</label></span>
          <span data-for="sqlite" class="cx-sub" hidden>${lab("c-file", "File")}<span class="with-btn cx-full"><input class="field mono" id="c-file" name="file" placeholder="~/data/analytics.sqlite" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span></span>
          <span data-for="dk" class="cx-sub" hidden><span class="help cx-full cx-under">A file that isn't there yet is made when you connect.</span>
          <span class="cx-label">Read only</span><label class="check cx-full"><input id="c-dkro" type="checkbox" aria-describedby="c-dkro-h">Open the file read only</label>
          <span class="help cx-full cx-under" id="c-dkro-h">DuckDB lets one program at a time open a file to write, and no one else in while it does. Read only shares the file with other programs that only read it.</span></span>
          <span class="help cx-full cx-under cxn-keychain" id="c-pass-h" data-for="server">${ic("key-round")}Passwords stay in the macOS login keychain on this Mac</span>
        </div>
        <div class="cx-grid cxn-url">
          ${lab("c-url", "URL")}<input class="field mono cx-full" id="c-url" name="url" autocomplete="off" spellcheck="false" aria-describedby="c-url-h">
          <span class="help cx-full cx-under" id="c-url-h">Editing the URL fills in the settings above.</span>
        </div>
      </div>

      <div class="cx-panel" role="tabpanel" id="p-options" aria-labelledby="t-options" hidden>
        <h3 class="cx-h">Security</h3>
        <div class="set-list">${setItem("Security level", LEVEL_DESC.none, levelPick("c-level", "none"), "c-level-btn").replace('<span class="desc">', '<span class="desc" data-level-desc>')}${setItem("Allow Touch ID", "", '<input id="c-touch" class="switch" type="checkbox" role="switch">', "c-touch").replace("class=\"set-item\"", "class=\"set-item set-item--sub\" data-when-strict hidden")}${setItem("Stay unlocked for", "After the passphrase, for this connection only", choice("c-window", [["0", "Ask every time"], ["60", "1 minute"], ["300", "5 minutes"], ["900", "15 minutes"]], "0"), "c-window").replace("class=\"set-item\"", "class=\"set-item set-item--sub\" data-when-strict hidden")}
        </div>
        <div data-when-guarded hidden>
        <div class="protect-head cx-protect-head">
          <h3 class="cx-h"><span data-for="sql">Statements to ask about</span><span data-for="mongo" hidden>Writes to ask about</span><span data-for="redis" hidden>Commands to ask about</span><span data-for="el" hidden>Requests to ask about</span><span data-for="qd" hidden>Requests to ask about</span> <span class="cx-h-note">For this connection</span></h3>
          <button type="button" class="btn btn--quiet" id="protect-toggle" data-when-strict hidden>${ic("lock")}<span>Unlock</span></button>
        </div>
        <div class="set-list stmts" id="protect">${STMTS.map(([k, w], i) => setItem(`<code class="stmt">${k}</code>`, "", `<input id="prot-${i}" class="switch" type="checkbox" role="switch" checked>`, `prot-${i}`).replace('class="set-item"', `class="set-item" data-for="sql"${stmtWhere(w)}`)).join("")}${MONGO_OPS.map(([ks, tag], i) => setItem(`${ks.map((k) => `<code class="stmt">${k}</code>`).join(" ")}${tag ? ` <span class="tag">${tag}</span>` : ""}`, "", `<input id="prot-m${i}" class="switch" type="checkbox" role="switch" checked>`, `prot-m${i}`).replace('class="set-item"', 'class="set-item" data-for="mongo" hidden')).join("")}${REDIS_OPS.map(([ks, tag], i) => setItem(`${ks.map((k) => `<code class="stmt">${k}</code>`).join(" ")}${tag ? ` <span class="tag">${tag}</span>` : ""}`, "", `<input id="prot-r${i}" class="switch" type="checkbox" role="switch" checked>`, `prot-r${i}`).replace('class="set-item"', 'class="set-item" data-for="redis" hidden')).join("")}${EL_OPS.map(([ks, tag], i) => setItem(`${ks.map((k) => `<code class="stmt">${k}</code>`).join(" ")}${tag ? ` <span class="tag">${tag}</span>` : ""}`, "", `<input id="prot-e${i}" class="switch" type="checkbox" role="switch" checked>`, `prot-e${i}`).replace('class="set-item"', 'class="set-item" data-for="el" hidden')).join("")}${QD_OPS.map(([ks, tag], i) => setItem(`${ks.map((k) => `<code class="stmt">${k}</code>`).join(" ")}${tag ? ` <span class="tag">${tag}</span>` : ""}`, "", `<input id="prot-q${i}" class="switch" type="checkbox" role="switch" checked>`, `prot-q${i}`).replace('class="set-item"', 'class="set-item" data-for="qd" hidden')).join("")}
        </div>
        </div>
        ${warnRows("c", "Settings", "h3", ' data-for="sql"')}
        <h3 class="cx-h">Queries <span class="cx-h-note">Empty uses Global</span></h3>
        <div class="set-list">${setItem('<span data-for="no-redis">Row limit</span><span data-for="redis" hidden>Page size</span><span data-for="el" hidden>Hits per page</span><span data-for="qd" hidden>Points per page</span>', '<span data-for="el" hidden>The size an index tab asks for. A request you type goes as you wrote it</span><span data-for="qd" hidden>The limit a collection tab asks for. A request you type goes as you wrote it</span><span data-for="sql">Added to a select that has no limit of its own</span><span data-for="or" hidden>. On Oracle it goes in as fetch first n rows only</span><span data-for="ca" hidden>. On Cassandra it\'s the page size: Next page sends the paging state</span><span data-for="dy" hidden>. On DynamoDB it counts the items read, not the ones found, so a filtered page can come back short</span><span data-for="mongo" hidden>Added to a find or aggregate that has no limit of its own</span><span data-for="redis" hidden>How many fields, items or members a key tab reads at a time</span>', '<span class="unit-field"><input id="c-limit" class="field" inputmode="numeric" placeholder="100"><span class="unit">rows</span></span>', "c-limit")}${setItem('<span data-for="no-redis">Statement timeout</span><span data-for="redis" hidden>Command timeout</span><span data-for="el" hidden>Request timeout</span><span data-for="qd" hidden>Request timeout</span>', '<span data-for="no-redis">0 lets a statement run as long as it takes</span><span data-for="or" hidden>. Then ypacapy cancels it the way Cancel does</span><span data-for="ch" hidden>. ClickHouse gets it as max_execution_time and stops the query itself</span><span data-for="ca" hidden>. ypacapy stops waiting then. Cassandra\'s own read and write timeouts apply first</span><span data-for="el" hidden>Closing the request stops a search. _update_by_query and _delete_by_query go on as tasks</span><span data-for="qd" hidden>ypacapy stops waiting. A write Qdrant already took goes on</span><span data-for="redis" hidden>ypacapy stops waiting; Redis has no way to stop a command it started</span>', '<span class="unit-field"><input id="c-timeout" class="field" inputmode="numeric" placeholder="30"><span class="unit">s</span></span>', "c-timeout")}${setItem("Connection heartbeat", '<span data-for="sql-only">Keeps idle connections open with select 1</span><span data-for="or" hidden>Keeps idle connections open with select 1 from dual</span><span data-for="ch" hidden>Keeps idle connections open with GET /ping</span><span data-for="ca" hidden>Keeps idle connections open with select release_version from system.local</span><span data-for="mongo" hidden>Keeps idle connections open with a ping command</span><span data-for="redis" hidden>Keeps idle connections open with PING</span><span data-for="el" hidden>Keeps idle connections open with HEAD /</span><span data-for="qd" hidden>Keeps idle connections open with GET /healthz</span>', choice("c-beat", [["app", "Use Global (on)"], ["on", "On"], ["off", "Off"]], "app"), "c-beat")}${setItem("Consistency", "For every read and write on this connection. Local quorum waits for most replicas in the datacenter", choice("c-cl", [["LOCAL_ONE", "Local one"], ["LOCAL_QUORUM", "Local quorum"], ["ONE", "One"], ["QUORUM", "Quorum"], ["ALL", "All"]], "LOCAL_ONE"), "c-cl").replace('class="set-item"', 'class="set-item" data-for="ca" hidden')}${setItem("Reads", "Where a query tab starts. Strongly consistent costs twice the read units, and a global index can't do it", choice("c-dyread", [["eventual", "Eventually consistent"], ["strong", "Strongly consistent"]], "eventual"), "c-dyread").replace('class="set-item"', 'class="set-item" data-for="dy" hidden')}${setItem("Keep query history", "Off keeps this connection's runs out of History, e.g. for production", choice("c-hist", [["app", "Use Global (on)"], ["on", "On"], ["off", "Off"]], "app"), "c-hist")}
        </div>
      </div>

      <div class="cx-panel" role="tabpanel" id="p-ssl" aria-labelledby="t-ssl" hidden>
        <div class="cx-grid" data-for="sql-server">
          ${lab("c-sslmode", "Mode")}<span class="cx-full">${csel("c-sslmode", [["disable", "Disable"], ["prefer", "Prefer"], ["require", "Require"], ["verify-ca", "Verify CA"], ["verify-full", "Verify full"]], "prefer")}</span>
          <span class="help cx-full cx-under">Verify CA and Verify full check the server's certificate.</span>
          ${lab("c-ca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-ca" placeholder="~/certs/ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          <span data-for="sb" class="cx-sub" hidden><span class="help cx-full cx-under">Supabase: Require is enough. For Verify full, download the CA certificate from the project's Database settings and choose it here.</span></span>
          <span data-for="cr" class="cx-sub" hidden><span class="help cx-full cx-under" id="c-ca-crh">CockroachDB Cloud: Verify full, and the CA file can stay empty. A local cluster started with --insecure: Disable.</span>
          ${lab("c-crcert", "Client certificate")}<span class="with-btn cx-full"><input class="field mono" id="c-crcert" placeholder="~/.cockroach-certs/client.ops.crt" autocomplete="off" spellcheck="false" aria-describedby="c-crcert-h"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          ${lab("c-crkey", "Client key")}<span class="with-btn cx-full"><input class="field mono" id="c-crkey" placeholder="~/.cockroach-certs/client.ops.key" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          <span class="help cx-full cx-under" id="c-crcert-h">For a self-hosted cluster that signs users in with certificates. With both set, Password can stay empty.</span></span>
        </div>
        <div class="cx-grid" data-for="mongo" hidden>
          ${lab("c-tls", "TLS")}<span class="cx-full">${csel("c-tls", [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]], "on")}</span>
          <span class="help cx-full cx-under">An SRV record turns TLS on. Atlas requires it.</span>
          ${lab("c-tlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-tlsca" placeholder="~/certs/ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          ${lab("c-tlscert", "Client certificate")}<span class="with-btn cx-full"><input class="field mono" id="c-tlscert" placeholder="~/certs/client.pem" autocomplete="off" spellcheck="false" aria-describedby="c-tlscert-h"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          <span class="help cx-full cx-under" id="c-tlscert-h">For X.509 sign-in: one file with the certificate and its key. Leave the password empty.</span>
        </div>
        <div class="cx-grid" data-for="redis" hidden>
          ${lab("c-rtls", "TLS")}<span class="cx-full">${csel("c-rtls", [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]], "on")}</span>
          <span class="help cx-full cx-under">On uses rediss://. ElastiCache with encryption in transit requires it.</span>
          ${lab("c-rtlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-rtlsca" placeholder="~/certs/ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          ${lab("c-rtlscert", "Client certificate")}<span class="with-btn cx-full"><input class="field mono" id="c-rtlscert" placeholder="~/certs/client.pem" autocomplete="off" spellcheck="false" aria-describedby="c-rtlscert-h"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          <span class="help cx-full cx-under" id="c-rtlscert-h">A file with the certificate and its key. Needed only when the server asks for one.</span>
        </div>
        <div class="cx-grid" data-for="el" hidden>
          ${lab("c-etls", "TLS")}<span class="cx-full">${csel("c-etls", [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]], "on")}</span>
          <span class="help cx-full cx-under">On uses https. Elastic Cloud requires it, and so does a cluster with security on.</span>
          ${lab("c-etlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-etlsca" placeholder="~/certs/http_ca.crt" autocomplete="off" spellcheck="false" aria-describedby="c-etlsca-h"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          <span class="help cx-full cx-under" id="c-etlsca-h">A self-managed Elasticsearch 8 makes its own CA: config/certs/http_ca.crt.</span>
          ${lab("c-etlscert", "Client certificate")}<span class="with-btn cx-full"><input class="field mono" id="c-etlscert" placeholder="~/certs/client.pem" autocomplete="off" spellcheck="false" aria-describedby="c-etlscert-h"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          <span class="help cx-full cx-under" id="c-etlscert-h">For PKI sign-in: one file with the certificate and its key. Needed only when the cluster asks for one.</span>
        </div>
        <div class="cx-grid" data-for="qd" hidden>
          ${lab("c-qtls", "TLS")}<span class="cx-full">${csel("c-qtls", [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]], "on")}</span>
          <span class="help cx-full cx-under">On uses https. Qdrant Cloud needs it, and so does any server with an API key set.</span>
          ${lab("c-qtlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-qtlsca" placeholder="~/certs/qdrant-ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
        </div>
        <div class="cx-grid" data-for="ms" hidden>
          ${lab("c-mtls", "Encrypt")}<span class="cx-full">${csel("c-mtls", [["off", "Off, only the sign-in is encrypted"], ["on", "On"], ["insecure", "On, without checking the certificate"]], "on")}</span>
          <span class="help cx-full cx-under">Azure SQL needs On. A server with its own self-signed certificate needs its CA file, or the last choice.</span>
          ${lab("c-mtlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-mtlsca" placeholder="~/certs/sqlserver-ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
        </div>
        <div class="cx-grid" data-for="or" hidden>
          ${lab("c-otls", "TLS")}<span class="cx-full">${csel("c-otls", [["off", "Off"], ["on", "On (TCPS)"]], "off")}</span>
          <span class="help cx-full cx-under">On talks TCPS, usually on port 2484. The certificate is always checked: for a private CA, give its file. Autonomous Database takes it without a wallet when its TLS setting allows. Wallet files aren't in yet.</span>
          ${lab("c-otlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-otlsca" placeholder="~/certs/oracle-ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
        </div>
        <div class="cx-grid" data-for="ch" hidden>
          ${lab("c-ctls", "TLS")}<span class="cx-full">${csel("c-ctls", [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]], "on")}</span>
          <span class="help cx-full cx-under">On uses https, on port 8443. ClickHouse Cloud needs it.</span>
          ${lab("c-ctlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-ctlsca" placeholder="~/certs/clickhouse-ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
        </div>
        <div class="cx-grid" data-for="ca" hidden>
          ${lab("c-atls", "TLS")}<span class="cx-full">${csel("c-atls", [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]], "off")}</span>
          <span class="help cx-full cx-under">On when the cluster has client_encryption_options enabled. Same port, 9042. Astra DB's secure connect bundle isn't in yet.</span>
          ${lab("c-atlsca", "CA file")}<span class="with-btn cx-full"><input class="field mono" id="c-atlsca" placeholder="~/certs/cassandra-ca.pem" autocomplete="off" spellcheck="false"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          ${lab("c-atlscert", "Client certificate")}<span class="with-btn cx-full"><input class="field mono" id="c-atlscert" placeholder="~/certs/client.pem" autocomplete="off" spellcheck="false" aria-describedby="c-atlscert-h"><button type="button" class="btn">${ic("folder-open")}Choose</button></span>
          <span class="help cx-full cx-under" id="c-atlscert-h">A file with the certificate and its key. Needed only when the cluster asks for one.</span>
        </div>
        <p class="cx-none" data-for="dy" hidden>DynamoDB on AWS is always HTTPS, checked against the system's certificates. An http:// Endpoint, like DynamoDB Local's, has no TLS.</p>
        <p class="cx-none" data-for="sqlite" hidden id="c-none-ssl">SQLite opens a file on this Mac. There is no network to secure.</p>
      </div>

      <div class="cx-panel" role="tabpanel" id="p-advanced" aria-labelledby="t-advanced" hidden>
        <div class="cx-grid">
          <span data-for="server" class="cx-sub">${lab("c-app", "Application name")}<input class="field mono cx-full" id="c-app" value="ypacapy" autocomplete="off" spellcheck="false">
          ${lab("c-ctimeout", "Connect timeout")}<span class="unit-field cx-full"><input class="field" id="c-ctimeout" inputmode="numeric" placeholder="15"><span class="unit">s</span></span></span>
          <span data-for="mongo" class="cx-sub" hidden>${lab("c-rs", "Replica set")}<input class="field mono cx-full" id="c-rs" placeholder="Read from the server" autocomplete="off" spellcheck="false">
          ${lab("c-readpref", "Read from")}<span class="cx-full">${csel("c-readpref", [["primary", "Primary"], ["primaryPreferred", "Primary, or a secondary if it is down"], ["secondary", "Secondary"], ["secondaryPreferred", "Secondary, or the primary if none is up"], ["nearest", "Nearest"]], "primary")}</span>
          <span class="help cx-full cx-under">A secondary keeps your reads off the primary. Writes always go to the primary.</span>
          <span class="cx-label">Direct connection</span><label class="check cx-full"><input id="c-direct" type="checkbox">Talk to this host only, not the rest of its replica set</label>
          ${lab("c-hb", "Server check")}<span class="unit-field cx-full"><input class="field" id="c-hb" inputmode="numeric" placeholder="60" aria-describedby="c-hb-h"><span class="unit">s</span></span>
          <span class="help cx-full cx-under" id="c-hb-h">While connected, the driver sends hello to each host at this interval to find the primary. It cannot be turned off.</span></span>
          <span data-for="redis" class="cx-sub" hidden>${lab("c-sep", "Key separator")}<input class="field mono cx-full" id="c-sep" value=":" autocomplete="off" spellcheck="false" aria-describedby="c-sep-h">
          <span class="help cx-full cx-under" id="c-sep-h">The tree groups keys into folders on it: user:3107 goes in user. Empty shows every key flat.</span>
          ${lab("c-scan", "Keys per scan")}<span class="unit-field cx-full"><input class="field" id="c-scan" inputmode="numeric" placeholder="1000" aria-describedby="c-scan-h"><span class="unit">keys</span></span>
          <span class="help cx-full cx-under" id="c-scan-h">The tree reads keys with SCAN, about this many per call, and only when you ask for more. It never sends KEYS.</span></span>
        </div>
        <div class="cx-grid" data-for="ms" hidden>
          <span class="cx-label">Read-only intent</span><label class="check cx-full"><input id="c-ro" type="checkbox" aria-describedby="c-ro-h">Ask for a readable secondary (ApplicationIntent=ReadOnly)</label>
          <span class="help cx-full cx-under" id="c-ro-h">An Always On listener sends you to a readable secondary. On any other server it changes nothing.</span>
        </div>
        <div class="cx-grid" data-for="or" hidden>
          ${lab("c-orpriv", "Sign in as")}<span class="cx-full">${csel("c-orpriv", [["normal", "Normal user"], ["sysdba", "SYSDBA"], ["sysoper", "SYSOPER"]], "normal")}</span>
          <span class="help cx-full cx-under" id="c-orpriv-h">SYSDBA and SYSOPER work only for a user granted them. They can change anything in the database, so give the connection a Security level on Options.</span>
        </div>
        <div class="cx-grid" data-for="el" hidden>
          ${lab("c-prefix", "Path prefix")}<input class="field mono cx-full" id="c-prefix" placeholder="/" autocomplete="off" spellcheck="false" aria-describedby="c-prefix-h">
          <span class="help cx-full cx-under" id="c-prefix-h">For a cluster behind a proxy on a sub-path, such as /es. Every request goes under it.</span>
        </div>
        <div class="cx-grid" data-for="dk" hidden>
          <span class="cx-label">Extensions</span><label class="check cx-full"><input id="c-dkext" type="checkbox" aria-describedby="c-dkext-h">Install the ones a query needs, from extensions.duckdb.org</label>
          <span class="help cx-full cx-under" id="c-dkext-h">Off, ypacapy never downloads one on its own: a query that needs httpfs or spatial says so. Parquet and JSON are built in. A typed INSTALL still works, and the guard asks about it.</span>
        </div>
        <p class="cx-none" data-for="lite-only" hidden>Nothing to set for an SQLite file.</p>
      </div>

      <p class="test-line" role="status" id="test-line" hidden></p>
      <footer class="cx-foot">
        <button type="submit" class="btn" value="test" id="c-test">Test connection</button>
        <button type="button" class="btn" data-href="./home.html">Cancel</button>
        <button type="submit" class="btn" value="save">Save</button>
        <button type="submit" class="btn btn--primary" value="connect">${ic("plug-zap")}Save &amp; Connect</button>
      </footer>
    </form>
  </div>
</div>${passDialogs()}`,
  script: js("page-connect.js"),
});

// Import from the clipboard (proposal). Home's Import button (or ⌘V on Home) reads the clipboard once and looks for
// connections: .env lines, YAML, key and value rows as Infisical copies them, JSON, and URLs inside any of them.
// Keys are grouped by what comes before the part that names a field (DB_HOST, SOURCE_DB_PASSWORD, database.host).
// One connection found opens the New connection form filled (connect.html?show=clip-env); two or more open this list.
// A secret value (in the text or in a row) shows as dots until its eye is pressed; the text is never kept.
const IMP_SEC = "••••••••";
// one line of the clipboard text: [text, which connection it went to (-1: not used), secret value or ""]
// {s} in the text is where the secret sits
const IMP_SRC = {
  // a stock Laravel .env: the database (DB_CONNECTION names the engine) and Redis, where REDIS_PASSWORD=null means none
  env: { fmt: "Laravel .env", lines: [
    ["APP_NAME=Shop", -1], ["APP_ENV=production", -1], ["APP_KEY=base64:{s}", -1, "kP3mZ9vQx2Lw8RtY4nBc"], ["APP_URL=https://shop.id", -1], ["", -1],
    ["DB_CONNECTION=mysql", 0], ["DB_HOST=mysql-prod.internal.shop.id", 0], ["DB_PORT=3306", 0], ["DB_DATABASE=shop", 0], ["DB_USERNAME=shop_app", 0], ['DB_PASSWORD="{s}"', 0, "Tq9!vmR2#kw"], ["", -1],
    ["CACHE_STORE=redis", -1], ["MEMCACHED_HOST=127.0.0.1", -1], ["", -1],
    ["REDIS_CLIENT=phpredis", -1], ["REDIS_HOST=cache-prod.internal.shop.id", 1], ["REDIS_PASSWORD=null", 1], ["REDIS_PORT=6379", 1], ["", -1],
    ["MAIL_MAILER=smtp", -1], ["MAIL_HOST=smtp.mailgun.org", -1], ["MAIL_PORT=587", -1]] },
  yaml: { fmt: "YAML", lines: [
    ["database:", 0], ["  driver: postgres", 0], ["  host: pg-staging.internal", 0], ["  port: 5432", 0], ["  name: billing", 0], ["  user: billing_app", 0], ['  password: "{s}"', 0, "q7#Lm2!vR9"], ["  pool: 10", -1],
    ["analytics:", 1], ["  url: clickhouse://reader:{s}@ch.internal:8123/events", 1, "Ck-44zp"], ["log_level: info", -1]] },
  tsv: { fmt: "key and value rows", lines: [
    ["SOURCE_DB_HOST\t10.20.1.15", 0], ["SOURCE_DB_PORT\t5432", 0], ["SOURCE_DB_NAME\tloans", 0], ["SOURCE_DB_USER\tloan_reader", 0], ["SOURCE_DB_PASSWORD\t{s}", 0, "Lr-7781!xq"],
    ["TARGET_DB_HOST\tdwh.internal.shop.id", 1], ["TARGET_DB_PORT\t26257", 1], ["TARGET_DB_NAME\tloans_dwh", 1], ["TARGET_DB_USER\tdwh_loader", 1], ["TARGET_DB_PASSWORD\t{s}", 1, "Dw#55kpz"]] },
  noeng: { fmt: ".env", lines: [
    ["POSTGRES_HOST=localhost", 0], ["POSTGRES_PORT=5433", 0], ["POSTGRES_DB=shop_dev", 0], ["POSTGRES_USER=postgres", 0], ["POSTGRES_PASSWORD={s}", 0, "postgres"], ["", -1],
    ["WAREHOUSE_HOST=wh.internal", 1], ["WAREHOUSE_USER=analyst", 1], ["WAREHOUSE_PASSWORD={s}", 1, "An-9921"], ["WAREHOUSE_NAME=warehouse", 1]] },
};
// [name, engine, colour, user@host:port/db, why the engine, keys used, password, flag]
// flag: "dupe:<name>" is already on Home (left unticked), "noeng" can't be saved before Review picks an engine
const IMP_FOUND = {
  env: [["shop", "mysql", 3, "shop_app@mysql-prod.internal.shop.id:3306/shop", "DB_CONNECTION is mysql", 6, "Tq9!vmR2#kw"],
    ["redis", "redis", 6, "cache-prod.internal.shop.id:6379", "REDIS_ in the keys. REDIS_PASSWORD=null means none", 3, ""]],
  yaml: [["billing", "postgres", 1, "billing_app@pg-staging.internal:5432/billing", "driver is postgres", 6, "q7#Lm2!vR9"],
    ["analytics", "clickhouse", 7, "reader@ch.internal:8123/events", "clickhouse:// in analytics.url", 1, "Ck-44zp"]],
  tsv: [["source", "postgres", 1, "loan_reader@10.20.1.15:5432/loans", "port 5432", 5, "Lr-7781!xq"],
    ["target", "cockroach", 5, "dwh_loader@dwh.internal.shop.id:26257/loans_dwh", "port 26257", 5, "Dw#55kpz"]],
  noeng: [["shop_dev", "postgres", 1, "postgres@localhost:5433/shop_dev", "POSTGRES_ in the keys", 5, "postgres"],
    ["warehouse", "", 8, "analyst@wh.internal/warehouse", "", 4, "An-9921", "noeng"]],
};
const impKey = (t) => esc(t).replace(/^(\s*(?:export\s+)?)([A-Za-z_][\w.]*)(\s*(?:=|:|\t))/, (m, a, k, sep) => `${a}<span class="imp-k">${k}</span>${sep === "\t" ? '<span class="imp-tab">\t</span>' : sep}`);
const impLine = ([t, c, sec = ""], found) => `<span class="imp-l"${c < 0 ? ' data-unused=""' : ""}><span class="imp-t">${impKey(t).replace("{s}", `<span class="imp-sec" data-secret="${esc(sec)}">${IMP_SEC}</span>`) || " "}</span>${c >= 0 && t.trim() ? `<span class="imp-to">${found[c][0]}</span>` : ""}</span>`;
const impEye = (label) => `<button type="button" class="imp-eye" aria-label="${label}" aria-pressed="false" data-imp-eye>${ic("eye")}</button>`;
const impRow = ([name, engine, n, where, why, keys, pass, flag = ""], i, st) => {
  const dupe = flag.startsWith("dupe:"), noeng = flag === "noeng", on = !dupe && !noeng;
  const tag = dupe ? `<span class="imp-flag">${ic("copy")}Already on Home as ${flag.slice(5)}</span>` : noeng ? `<span class="imp-flag imp-flag--warn">${ic("circle-alert")}Couldn't tell the engine. Review it to pick one.</span>` : "";
  return `
        <li class="imp-row"${flag ? ` data-flag="${noeng ? "noeng" : "dupe"}"` : ""}>
          <input type="checkbox" class="imp-check" id="imp-${st}-${i}"${on ? " checked" : ""}${noeng ? " disabled" : ""} aria-describedby="imp-${st}-${i}-w">
          <span class="proj-tile imp-tile" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engine ? engIco(engine, 18) : ic("database")}</span>
          <div class="imp-main">
            <label class="imp-name" for="imp-${st}-${i}">${name}<span class="imp-eng">${engine ? ENGINE_NAME[engine] : "Engine unknown"}</span></label>
            <code class="imp-where" id="imp-${st}-${i}-w">${esc(where)}</code>
            <p class="imp-meta">${pass ? `<span class="imp-pass">Password <span class="imp-sec" data-secret="${esc(pass)}">${IMP_SEC}</span>${impEye(`Show the password for ${name}`)}</span>` : '<span class="imp-pass imp-pass--none">No password</span>'}<span class="imp-why">${keys} key${keys > 1 ? "s" : ""}${why ? `, ${why}` : ""}</span></p>${tag ? `
            ${tag}` : ""}
          </div>
          <button type="button" class="btn btn--quiet imp-review" data-href="./connect.html?show=clip-env">Review</button>
        </li>`;
};
// the states: which clipboard, which found list, a duplicate flag, the text open
const IMP_ST = [
  ["env", "env", "Laravel .env: database and Redis"], ["dupe", "env", "One already on Home"], ["pass", "env", "Password shown"], ["raw", "env", "Clipboard text open"],
  ["yaml", "yaml", "YAML"], ["tsv", "tsv", "Key and value rows (Infisical)"], ["noeng", "noeng", "Engine unknown"], ["nothing", "", "Nothing found"],
];
const impBlock = ([st, src]) => {
  if (!src) return `
    <div class="imp-st" data-imp-st="${st}" hidden>
      <div class="auth-head imp-head"><span class="auth-badge">${ic("clipboard-paste")}</span><div class="auth-head-text"><h2 id="imp-t-${st}">Import from the clipboard</h2><p>Read just now. ypacapy doesn't keep the text.</p></div></div>
      ${es({ size: "sm", icon: "clipboard-x", title: "Nothing in the clipboard looks like a connection", line: "Copy the lines that hold it, then hit Read again. ypacapy picks up:", keys: [["<code>DB_HOST=…</code>", "a .env, or <code>export</code> lines"], ["<code>host: …</code>", "YAML, nested or flat"], ["<code>DB_HOST&#9;…</code>", "key and value rows, as Infisical copies them"], ["<code>postgres://…</code>", "a URL, alone or inside any of these"]] })}
      <footer class="imp-foot"><button type="button" class="btn btn--quiet imp-again">${ic("refresh-cw")}Read again</button><span class="imp-gap"></span><button type="button" class="btn" data-href="./home.html">Cancel</button></footer>
    </div>`;
  const s = IMP_SRC[src], found = IMP_FOUND[src].map((r, i) => (st === "dupe" && i === 1 ? [...r.slice(0, 7), "dupe:cache_prod"] : r));
  const used = s.lines.filter(([t, c]) => c >= 0 && t.trim()).length, total = s.lines.filter(([t]) => t.trim()).length;
  const on = found.filter(([, , , , , , , f]) => !f).length;
  return `
    <div class="imp-st" data-imp-st="${st}" hidden>
      <div class="auth-head imp-head"><span class="auth-badge">${ic("clipboard-paste")}</span><div class="auth-head-text"><h2 id="imp-t-${st}">${found.length === 2 ? "Two" : "Three"} connections in the clipboard</h2><p>From ${s.fmt === "key and value rows" ? "" : "a "}${s.fmt}, ${used} of ${total} lines used. Tick the ones to save.</p></div></div>
      <ul class="imp-list" aria-labelledby="imp-t-${st}">${found.map((r, i) => impRow(r, i, st)).join("")}
      </ul>
      <button type="button" class="imp-raw-btn" aria-expanded="false" aria-controls="imp-raw-${st}">${ic("chevron-right", "imp-caret")}Clipboard text<span class="imp-raw-n">${used} of ${total} lines used</span></button>
      <div class="imp-raw" id="imp-raw-${st}" hidden>
        <pre class="imp-pre" aria-label="The clipboard text">${s.lines.map((l) => impLine(l, found)).join("")}</pre>
        ${impEye("Show the secrets in the text")}
      </div>
      <p class="imp-note">${ic("key-round")}Read just now and not kept. Passwords go to the macOS login keychain when you save.</p>
      <footer class="imp-foot"><button type="button" class="btn btn--quiet imp-again">${ic("refresh-cw")}Read again</button><span class="imp-gap"></span><button type="button" class="btn" data-href="./home.html">Cancel</button><button type="button" class="btn btn--primary imp-save" data-href="./home.html"${on ? "" : " disabled"}>${ic("plus")}<span class="imp-save-l">Save ${on}</span></button></footer>
    </div>`;
};
pages["import.html"] = page({
  title: "ypacapy preview, import from clipboard",
  desc: "Design preview of importing connections from the clipboard in ypacapy: .env, YAML and key and value rows copied from Infisical, with each password filled in and shown only on request.",
  barHtml: bar("import", IMP_ST.map(([k, , l]) => [k, l])),
  body: `
<div class="app">${strip("home")}
  <div class="home"><div class="home-inner"><div class="home-head"><div><h1>Connections</h1><p class="muted">Everything stays on this Mac, in ~/.config/ypacapy.</p></div><div class="home-actions"><button type="button" class="btn home-import" aria-pressed="true">${ic("clipboard-paste")}Import from clipboard</button><button type="button" class="btn btn--primary">${ic("plus")}New connection</button></div></div></div></div>
</div>
<div class="backdrop" data-close="./home.html">
  <div class="dialog imp" role="dialog" aria-modal="true" aria-label="Import from the clipboard">${IMP_ST.map(impBlock).join("")}
  </div>
</div>`,
  script: js("page-import.js"),
});

// In-app updates, ported from voidHTTP's UpdateChip: a chip in the title strip beside the gear, shown only while there is
// an update to act on (available, downloading, ready, failed install), with a popover under it for each step.
// The preview renders one anchor per step; the bar picks which one shows, and the chip toggles its popover.
const UPD_NOTES = ["Connection groups on Home", "Coloured connection tabs", "Fix: History no longer jumps after a run"];
const updAnchor = (st, chipCls, chipBody, pop) => `
      <div class="upd-anchor" data-upd="${st}" hidden>
        <button type="button" class="upd-chip${chipCls}" aria-haspopup="dialog" aria-expanded="false">${chipBody}</button>${pop ? `
        <div class="upd-pop" role="dialog" hidden>${pop}
        </div>` : ""}
      </div>`;
const updActions = (left, right) => `
          <div class="upd-actions">${left}${right}</div>`;
const UPD_CHIP = [
  updAnchor("available", "", `${ic("circle-arrow-down")}Update 0.0.2`, `
          <div class="upd-head"><p class="upd-title">ypacapy 0.0.2 is available</p><span class="upd-sub">You have 0.0.1 · released 20 Nov 2026</span></div>
          <ul class="upd-notes">${UPD_NOTES.map((l) => `<li>${l}</li>`).join("")}</ul>${updActions('<button type="button" class="btn btn--quiet" data-upd-close>Later</button>', '<button type="button" class="btn btn--primary" data-upd-go="downloading">Install update</button>')}`),
  updAnchor("downloading", "", `${ic("loader-circle", "upd-spin")}Downloading 42%`, `
          <div class="upd-head"><p class="upd-title">Downloading 0.0.2</p><span class="upd-sub">You can keep working while it downloads.</span></div>
          <div class="upd-bar" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="42"><i style="width:42%"></i></div>
          <div class="upd-row"><span>4.1 of 9.8 MB</span><span>42%</span></div>`),
  updAnchor("installing", "", `${ic("loader-circle", "upd-spin")}Installing`, `
          <div class="upd-head"><p class="upd-title">Installing 0.0.2</p><span class="upd-sub">You can keep working while it installs.</span></div>
          <div class="upd-bar" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><i style="width:100%"></i></div>`),
  updAnchor("ready", " upd-chip--ready", `${ic("refresh-cw")}Restart to update`, `
          <div class="upd-head"><p class="upd-title">${ic("circle-check", "ok")}0.0.2 is installed</p><span class="upd-sub">Restart ypacapy to start using it.</span></div>${updActions('<button type="button" class="btn btn--quiet" data-upd-close>Later</button>', '<button type="button" class="btn btn--primary">Restart now</button>')}`),
  updAnchor("failed", " upd-chip--error", `${ic("triangle-alert")}Update failed`, `
          <div class="upd-head"><p class="upd-title">${ic("triangle-alert", "bad")}Couldn't install 0.0.2</p><span class="upd-sub">ypacapy 0.0.1 is unchanged.</span></div>
          <p class="upd-err">the signature of the downloaded update does not match the public key</p>${updActions(`<button type="button" class="upd-link" title="${REL}/latest">Download from GitHub${ic("external-link")}</button>`, '<button type="button" class="btn" data-upd-go="downloading">Try again</button>')}`),
].join("");
pages["updates.html"] = page({
  title: "ypacapy preview, updates",
  desc: "Design preview of ypacapy's in-app updates: the title-strip chip and its popover for each step, from voidHTTP.",
  barHtml: bar("updates", [["available-open", "Available"], ["available", "Available, closed"], ["downloading", "Downloading"], ["installing", "Installing"], ["ready", "Ready to restart"], ["failed", "Install failed"], ["none", "Up to date (no chip)"]]),
  body: app({ current: "shop_prod", side: schemaSide("") + historySide + savedSide, work: queryWork, chip: UPD_CHIP }),
  script: js("page-updates.js"),
});

// About ypacapy, ported from voidHTTP's AboutModal (replaces the native macOS About panel, opened from the app menu).
// voidHTTP draws its update card as a request; ypacapy draws it as a query, since that is what ypacapy shows all day.
// Brand touches: the icon soaks in an onsen (water rings under it, steam above), "capy" picked out in the name, the palindrome in the foot.
// Support us: no donation link. The owner asks people to give to a charity near them in ypacapy's or the OSS community's name, any amount.
const K = (t) => `<span class="q-k">${t}</span>`, TB = (t) => `<span class="q-tb">${t}</span>`, S = (t) => `<span class="q-s">'${t}'</span>`;
const SQL_CHECK = `${K("select")} * ${K("from")} ${TB("releases")} ${K("where")} version &gt; ${S("0.0.1")}`;
const SQL_INSTALL = `${K("insert into")} ${TB("app")} ${K("values")} (${S("0.0.2")})`;
const qline = (sql, status, prog) => `
            <div class="about-res-line"><code class="about-sql">${sql}</code>${status}${prog !== undefined ? `<i class="about-prog" style="--p:${prog}%"></i>` : ""}</div>`;
const qst = (cls, t) => `<span class="status${cls ? " " + cls : ""}">${t}</span>`;
const qwait = (t) => `<span class="status wait">${ic("loader-circle", "upd-spin")}${t}</span>`;
const updRowA = (text, ctl = "") => `
              <div class="about-upd-row"><p class="about-upd-text">${text}</p>${ctl}</div>`;
const checkAgain = (dis) => `<button type="button" class="btn"${dis ? " disabled" : ""}>${ic("refresh-cw")}Check again</button>`;
const ABOUT_NOTES = [...UPD_NOTES, "Settings &gt; Updates", "Fix: Row count estimate on views", "Fix: Touch ID prompt shown twice"];
const aboutCard = (st, line, body) => `
          <div class="about-res about-upd" data-about="${st}" aria-label="Updates" aria-live="polite" hidden>${line}
            <div class="about-upd-body">${body}
            </div>
          </div>`;
const ABOUT_CARDS = [
  aboutCard("checking", qline(SQL_CHECK, qwait("running")), updRowA('Asking GitHub what\'s new…<span class="sub">github.com/jimmyfish/ypacapy</span>', checkAgain(true))),
  aboutCard("current", qline(SQL_CHECK, qst("redir", "0 rows")), updRowA('You\'re on the latest. Back to soaking.<span class="sub">Checked just now</span>', checkAgain())),
  aboutCard("available", qline(SQL_CHECK, qst("", "1 row")), updRowA('<strong>ypacapy 0.0.2 is out</strong><span class="sub">You\'re on 0.0.1 · released 20 Nov 2026</span>') + `
              <div class="about-notes"><ul class="upd-notes">${ABOUT_NOTES.slice(0, 3).map((l) => `<li>${l}</li>`).join("")}</ul><ul class="upd-notes" data-more hidden>${ABOUT_NOTES.slice(3).map((l) => `<li>${l}</li>`).join("")}</ul><button type="button" class="upd-link about-notes-more" aria-expanded="false" data-more-btn>Show all ${ABOUT_NOTES.length} changes${ic("chevron-down")}</button></div>` +
    updRowA("", `<button type="button" class="upd-link" title="${REL}/tag/v0.0.2">Release notes${ic("external-link")}</button><button type="button" class="btn btn--primary" data-about-go="downloading">${ic("circle-arrow-down")}Install update</button>`).replace('<p class="about-upd-text"></p>', "")),
  aboutCard("downloading", qline(SQL_INSTALL, qst("busy", "42%"), 42), updRowA('Downloading 0.0.2 · 42%<span class="sub">4.1 of 9.8 MB · go on, keep working</span>')),
  aboutCard("installing", qline(SQL_INSTALL, qwait("verifying"), 100), updRowA('Installing 0.0.2…<span class="sub">Downloaded, signature checks out</span>')),
  aboutCard("ready", qline(SQL_INSTALL, qst("busy", "awaiting commit")), updRowA('<strong>0.0.2 is in</strong><span class="sub">Restart ypacapy to commit it.</span>', `<button type="button" class="btn btn--primary">${ic("refresh-cw")}Restart now</button>`)),
  aboutCard("failed", qline(SQL_INSTALL, qst("fail", "rolled back")), `
              <p class="upd-err">the signature of the downloaded update does not match the public key</p>` +
    updRowA('Nothing changed. You\'re still on 0.0.1.', `<button type="button" class="upd-link" title="${REL}/latest">Download from GitHub${ic("external-link")}</button><button type="button" class="btn" data-about-go="downloading">Try again</button>`)),
  // a dev build: where it comes from, as a one-row result, in place of the update card
  `
          <div class="about-res" data-about="dev" aria-label="Build" hidden>${qline(`${K("select")} * ${K("from")} ${TB("build")}`, qst("", "1 row"))}
            <dl><dt>channel</dt><dd>dev</dd><dt>version</dt><dd>v0.0.1-4-g1a19d06+<span class="muted"> · 4 commits after v0.0.1</span></dd><dt>branch</dt><dd>v0.0.1</dd><dt>commit</dt><dd>1a19d06<span class="muted"> + uncommitted changes</span></dd><dt>started</dt><dd>17 Nov 2026, 19:40</dd><dt>updates</dt><dd class="warn">off in dev builds</dd></dl>
          </div>`,
].join("");
pages["about.html"] = page({
  title: "ypacapy preview, about",
  desc: "Design preview of About ypacapy: the capybara icon in its onsen, the copyable version, and updates drawn as a query.",
  barHtml: bar("about", [["current", "Up to date"], ["checking", "Checking"], ["available", "Update available"], ["downloading", "Downloading"], ["installing", "Installing"], ["ready", "Ready to restart"], ["failed", "Install failed"], ["dev", "Dev build"]]),
  body: app({ current: "shop_prod", side: schemaSide("") + historySide + savedSide, work: queryWork, overlay: `
<div class="backdrop" data-close="./index.html">
  <div class="about" role="dialog" aria-modal="true" aria-labelledby="about-name">
    <button type="button" class="icon-btn about-close" aria-label="Close" data-href="./index.html">${ic("x")}</button>
    <header class="about-hero">
      <div class="about-onsen ping" aria-hidden="true">
        <span class="steam"><b></b><b></b><b></b></span>
        <i></i><i></i><i></i>
        <img src="../../public/app-icon.png" alt="">
      </div>
      <h2 class="about-name" id="about-name" title="Try reading it backwards">ypa<span>capy</span></h2>
      <p class="about-tag">A hot spring for your databases.</p>
      <div class="about-verline"><span class="build-tag" data-about-dev hidden>dev</span><button type="button" class="about-ver" title="Copy version"><span data-ver>v0.0.1</span>${ic("copy")}</button></div>
    </header>
    <div class="about-body">${ABOUT_CARDS}
      <nav class="about-links" aria-label="Links">
        <button type="button" class="btn btn--quiet" title="https://github.com/jimmyfish/ypacapy">${ic("github")}GitHub</button>
        <button type="button" class="btn btn--quiet" title="https://github.com/jimmyfish/ypacapy/issues/new">${ic("circle-dot")}Report an issue</button>
      </nav>
      <section class="about-support" aria-labelledby="about-support-h">
        <h3 class="about-support-h" id="about-support-h">${ic("hand-heart")}Support us</h3>
        <p>ypacapy is free, no tip jar. If it's been good to you, give to a charity near you in ypacapy's name or the open-source community's. How much? Whatever your soul asks. Capys share the spring with everyone, so pass the warm water on.</p>
      </section>
      <p class="about-foot">ypacapy is a capy and its reflection in the onsen. Same both ways, calm both ways.</p>
    </div>
  </div>
</div>` }),
  script: js("page-about.js"),
});

// ---------- MongoDB: the query console and a collection tab ----------
// A MongoDB connection uses the same shell: title strip, rail, schema tree, tabs, editor over results. What changes:
// the tree is databases > collections and views; the editor takes mongosh syntax (db.<collection>.<method>(...));
// results are documents, shown as a table of their top-level fields or as the documents themselves (JSON).
// Nothing heavy runs on its own: counts are estimatedDocumentCount (collection metadata, no scan), a collection opens
// with find(filter).limit(20) and no sort, Fields come from the documents on screen (no $sample), Indexes and
// Validation are catalog reads (listIndexes, listCollections).
const MCONN = "events_prod";
const MCONNS = [CONNS[0], [MCONN, "server", 2, "mongo"]];
// BSON values in the sample: { $oid }, { $date }, { $dec } wrap their types; undefined is a missing field
const OID = (i) => ({ $oid: (0x6553a1f2 + i * 977).toString(16) + "c9e77b0012ab" + (0x0f1e + i * 37).toString(16).padStart(4, "0") });
const DATE = (s) => ({ $date: s });
const DEC = (n) => ({ $dec: n });
const bsonType = (v) => (v === null ? "null" : v?.$oid ? "objectId" : v?.$date ? "date" : v?.$dec !== undefined ? "decimal128" : Array.isArray(v) ? "array" : typeof v === "object" ? "object"
  : typeof v === "number" ? (Number.isInteger(v) ? "int32" : "double") : typeof v === "boolean" ? "bool" : "string");
const isoOf = (d) => d.replace(" ", "T").replace(/Z$/, ".000Z");
// mongosh's way of printing a value, coloured with the JSON tokens; inline (one line) for cells, pretty for the JSON view
const shellVal = (v, pad = "", pretty = false) => {
  if (v === null) return '<span class="j-null">null</span>';
  if (v.$oid) return `<span class="q-f">ObjectId</span><span class="j-p">(</span><span class="j-str">'${v.$oid}'</span><span class="j-p">)</span>`;
  if (v.$date) return `<span class="q-f">ISODate</span><span class="j-p">(</span><span class="j-str">'${isoOf(v.$date)}'</span><span class="j-p">)</span>`;
  if (v.$dec !== undefined) return `<span class="q-f">Decimal128</span><span class="j-p">(</span><span class="j-str">'${v.$dec}'</span><span class="j-p">)</span>`;
  if (typeof v === "string") return `<span class="j-str">'${esc(v)}'</span>`;
  if (typeof v === "number") return `<span class="j-num">${v}</span>`;
  if (typeof v === "boolean") return `<span class="j-bool">${v}</span>`;
  const inner = pad + "  ";
  if (Array.isArray(v)) {
    if (!v.length) return '<span class="j-p">[]</span>';
    return pretty && v.some((x) => x && typeof x === "object" && !x.$oid && !x.$date && x.$dec === undefined)
      ? `<span class="j-p">[</span>\n${v.map((x) => inner + shellVal(x, inner, true)).join('<span class="j-p">,</span>\n')}\n${pad}<span class="j-p">]</span>`
      : `<span class="j-p">[ </span>${v.map((x) => shellVal(x, pad)).join('<span class="j-p">, </span>')}<span class="j-p"> ]</span>`;
  }
  const ents = Object.entries(v).filter(([, x]) => x !== undefined);
  return pretty
    ? `<span class="j-p">{</span>\n${ents.map(([k, x]) => `${inner}<span class="j-key">${k}</span><span class="j-p">: </span>${shellVal(x, inner, true)}`).join('<span class="j-p">,</span>\n')}\n${pad}<span class="j-p">}</span>`
    : `<span class="j-p">{ </span>${ents.map(([k, x]) => `<span class="j-key">${k}</span><span class="j-p">: </span>${shellVal(x, pad)}`).join('<span class="j-p">, </span>')}<span class="j-p"> }</span>`;
};
const plain = (h) => h.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
// a cell by BSON type. A missing field is not null: the cell is hatched and the inspector says the field is absent.
const mcell = (v) => {
  if (v === undefined) return '<td class="missing"><span class="visually-hidden">missing</span></td>';
  const t = bsonType(v);
  if (t === "null") return NULLC();
  if (t === "objectId") return `<td class="oid" data-full="ObjectId('${v.$oid}')">${v.$oid}</td>`;
  if (t === "date") return c.ts(v.$date);
  if (t === "decimal128") return c.num(v.$dec, true);
  if (t === "int32" || t === "double") return c.num(v);
  if (t === "bool") return c.bool(v);
  if (t === "string") return c.text(v);
  const n = t === "array" ? `<span class="arr-n">${v.length}</span>` : "";
  return `<td class="json${t === "array" ? " arr" : ""}" data-full="${esc(plain(shellVal(v, "", true)))}">${n}${shellVal(v)}</td>`;
};
// columns: the top-level fields of the documents returned, in first-seen order. The type line says what was seen,
// and how many documents have the field when not all do. Nothing is read to find them.
const mcols = (docs) => {
  const keys = []; docs.forEach((d) => Object.keys(d).forEach((k) => { if (d[k] !== undefined && !keys.includes(k)) keys.push(k); }));
  return keys.map((k) => {
    const seen = docs.filter((d) => d[k] !== undefined), types = [...new Set(seen.map((d) => bsonType(d[k])).filter((t) => t !== "null"))];
    const nulls = seen.some((d) => d[k] === null);
    return { k, type: `${types.join(" · ") || "null"}${nulls && types.length ? " · null" : ""}${seen.length < docs.length ? ` · ${seen.length} of ${docs.length}` : ""}`, num: types.every((t) => /^(int32|double|decimal128)$/.test(t)) };
  });
};
const mgrid = (id, label, docs, sel = 0) => {
  const cols = mcols(docs);
  return `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid"><thead><tr>${ROWHEAD}${cols.map((x) => th(x.k, x.type, { num: x.num, key: x.k === "_id" ? "Primary key" : "" })).join("")}</tr></thead><tbody>
${docs.map((d, i) => tr(i + 1, cols.map((x) => mcell(d[x.k])), i === sel)).join("\n")}
              </tbody></table>
            </div>${inspector(cols[0].k, cols[0].type, sel + 1, plain(shellVal(docs[sel][cols[0].k])))}`;
};
// the JSON view: each document as mongosh prints it, one after another
const mdocs = (label, docs) => `
            <pre class="code docs" tabindex="0" aria-label="${label}">${docs.map((d, i) => shellVal(d, "", true).split("\n").map((l, j) => `<span class="l${j === 0 && i ? " doc-start" : ""}">${l}</span>`).join("")).join("")}</pre>`;
// The JSON view, as Compass shows it: a card per document, a line per field. Objects and arrays fold (closed at first);
// a closed one says what it is and how big, with a faint peek at what is inside. On a collection tab a card is
// editable: the pencil or a double-click on a value opens it, values and names are edited in place, a field can be
// added or removed, and Update sends one updateOne on its _id with only what changed. Delete flags the card and sends
// deleteOne. Duplicate puts an editable copy under the card, without its _id (the server makes a new one), and Insert
// sends it as one insertOne. Both go through the write guard, as any write does. _id never changes. Query results are read-only.
const BTYPE = { objectId: "ObjectId", date: "Date", decimal128: "Decimal128", int32: "Int32", double: "Double", bool: "Boolean", string: "String", null: "Null", object: "Object", array: "Array" };
const jvLeaf = (v, t) => {
  const ed = (x, cls = "") => `<span class="jv-ed${cls}">${esc(x)}</span>`;
  const fn = (name, x) => `<span class="q-f">${name}</span><span class="j-p">(</span><span class="j-str">'${ed(x)}'</span><span class="j-p">)</span>`;
  if (t === "null") return '<span class="j-null jv-ed">null</span>';
  if (t === "objectId") return fn("ObjectId", v.$oid);
  if (t === "date") return fn("ISODate", isoOf(v.$date));
  if (t === "decimal128") return fn("Decimal128", String(v.$dec));
  if (t === "int32" || t === "double") return ed(v, " j-num");
  if (t === "bool") return ed(v, " j-bool");
  if (t === "string") return `<span class="j-str">'${ed(v)}'</span>`;
  return `<span class="j-p">${t === "array" ? "[]" : "{}"}</span>`;
};
// a closed object: Object, its field names; a closed array: Array (n), its first values
const jvPeek = (v, t) => t === "array"
  ? `<span class="jv-kind">Array (${v.length})</span><span class="jv-peek">${v.map((x) => (x && typeof x === "object" && !x.$oid && !x.$date && x.$dec === undefined ? `{ ${Object.keys(x).join(", ")} }` : plain(shellVal(x)))).map(esc).join(", ")}</span>`
  : `<span class="jv-kind">Object</span><span class="jv-peek">${esc(Object.keys(v).filter((k) => v[k] !== undefined).join(", "))}</span>`;
const jvTypes = (t) => `<select class="jv-type" aria-label="Type">${Object.values(BTYPE).map((x) => `<option${x === BTYPE[t] ? " selected" : ""}>${x}</option>`).join("")}</select>`;
const jvNode = (k, v, depth, idx, ro) => {
  const t = bsonType(v), fold = (t === "object" && Object.values(v).some((x) => x !== undefined)) || (t === "array" && v.length > 0);
  const kids = !fold ? "" : t === "array" ? v.map((x, i) => jvNode(i, x, depth + 1, true, ro)).join("") : Object.entries(v).filter(([, x]) => x !== undefined).map(([kk, x]) => jvNode(kk, x, depth + 1, false, ro)).join("");
  const lock = ro || k === "_id";
  const tools = ro ? "" : `<span class="jv-tools">${lock ? `<span class="jv-lock" title="_id can't change">${ic("lock")}_id is fixed</span>` : `${jvTypes(t)}<button type="button" class="icon-btn jv-undo" title="Undo this change" aria-label="Undo this change">${ic("undo-2")}</button><button type="button" class="icon-btn jv-rm" title="Remove this field" aria-label="Remove ${esc(k)}">${ic("shredder")}</button>`}</span>`;
  return `<div class="jv-node"><div class="jv-row${lock ? " jv-ro" : ""}" style="--d:${depth}" data-t="${t}">${fold ? `<button type="button" class="jv-caret" aria-expanded="false" aria-label="Show ${esc(k)}">${ic("chevron-right")}</button>` : '<span class="jv-caret-sp"></span>'}<span class="jv-k${idx ? " jv-idx" : ""}">${esc(k)}</span><span class="j-p">:</span><span class="jv-v">${fold ? jvPeek(v, t) : jvLeaf(v, t)}</span>${tools}</div>${fold ? `<div class="jv-kids"><div class="jv-kids-in">${kids}</div></div>` : ""}</div>`;
};
const jvDoc = (d, i, edit) => `
              <article class="jv-doc" aria-label="Document ${i + 1}" data-id="${d._id?.$oid ?? esc(d._id)}" data-copy="${esc(plain(shellVal(d, "", true)))}">
                <div class="jv-acts" role="toolbar" aria-label="Document ${i + 1}">
                  <button type="button" class="icon-btn" data-jv="fold" title="Expand all" aria-label="Expand all">${ic("chevrons-up-down")}</button>${edit ? `
                  <button type="button" class="icon-btn" data-jv="edit" title="Edit document" aria-label="Edit document">${ic("pencil")}</button>
                  <button type="button" class="icon-btn" data-jv="dup" title="Duplicate document" aria-label="Duplicate document">${ic("copy-plus")}</button>` : ""}
                  <button type="button" class="icon-btn" data-jv="copy" title="Copy document" aria-label="Copy document">${ic("copy")}</button>${edit ? `
                  <button type="button" class="icon-btn jv-danger" data-jv="del" title="Delete document" aria-label="Delete document">${ic("shredder")}</button>` : ""}
                </div>
                <div class="jv-body">${Object.entries(d).filter(([, v]) => v !== undefined).map(([k, v]) => jvNode(k, v, 0, false, !edit)).join("")}</div>${edit ? `
                <button type="button" class="btn btn--quiet jv-add">${ic("circle-plus")}Add field</button>
                <div class="jv-foot">
                  <span class="jv-msg" aria-live="polite"></span>
                  <button type="button" class="btn btn--quiet jv-example" data-jv="example" data-mode-only="new" title="Fill in the fields this page shows (its Fields tab), each with an empty value of its type. Nothing is read.">${ic("wand-sparkles")}Example from fields</button>
                  <button type="button" class="btn" data-jv="cancel">Cancel</button>
                  <button type="button" class="btn btn--primary" data-jv="update" data-mode-only="edit">Update</button>
                  <button type="button" class="btn btn--danger" data-jv="delete" data-mode-only="del">${ic("shredder")}Delete</button>
                  <button type="button" class="btn btn--primary" data-jv="insert" data-mode-only="new">Insert</button>
                </div>` : ""}
              </article>`;
const jdocs = (label, docs, edit = false) => `
            <div class="jv-list" tabindex="0" aria-label="${label}"${edit ? ` data-edit data-fields="${esc(JSON.stringify(MFIELDS))}"` : ""}>${docs.map((d, i) => jvDoc(d, i, edit)).join("")}
            </div>`;

// sample: orders, as a collection holds them. Old orders carry a legacy_id from the SQL days (an int, a few a string);
// shipped_at is missing until an order ships and null on a refund that was shipped first; meta is null or missing too.
const MDOCS = Array.from({ length: 20 }, (_, i) => {
  const st = ST[i % 10], [email, name] = PEOPLE[i % 12], day = 1 + Math.floor(i * 0.7), h = (2 + i * 7) % 24, m = (11 + i * 13) % 60;
  const total = [4820, 129.9, 642.75, 88, 1499, 35.5, 210, 979, 64.2, 312.4][i % 10];
  return {
    _id: OID(i),
    legacy_id: i >= 16 ? undefined : i % 7 === 3 ? `L-${10463 + i}` : 10463 + i,
    customer: { email, name },
    status: st,
    total: DEC(total),
    currency: i % 4 === 3 ? "SGD" : "USD",
    items: [{ sku: ["TEE-M-BLK", "MUG-12", "CAP-OS", "SOCK-3P"][i % 4], qty: 1 + (i % 3) }, ...(i % 3 === 0 ? [{ sku: "GIFT-WRAP", qty: 1 }] : [])],
    tags: i % 3 === 0 ? ["gift"] : i % 3 === 1 ? [] : ["fall10", "app"],
    created_at: DATE(`2026-11-${p2(day)} ${p2(h)}:${p2(m)}:${p2((7 + i * 29) % 60)}Z`),
    shipped_at: st === "shipped" ? DATE(`2026-11-${p2(Math.min(day + 1, 16))} ${p2((h + 5) % 24)}:${p2((m + 17) % 60)}:00Z`) : i === 7 ? null : undefined,
    meta: i % 5 === 2 ? null : i % 5 === 4 ? undefined : META[i % 5],
  };
});
// Query 3 (find, no limit, no sort): 28 paid or shipped orders, read in pages of the row limit (20 in the preview)
const PAIDDOCS = Array.from({ length: 28 }, (_, i) => ({ ...MDOCS[i % 20], _id: OID(40 + i), status: i % 3 ? "paid" : "shipped" }));
// Query 2's find: paid or shipped, 100 or more, items left out by the projection
const Q2DOCS = MDOCS.filter((d) => /paid|shipped/.test(d.status) && d.total.$dec >= 100).map(({ items, ...d }) => d);
// Query 1's aggregate: one document per customer
const QADOCS = Q1_DATA.slice(0, 9).map(([email, , n, sum, ts]) => ({ _id: email, refunds: n, refunded: DEC(sum), last_refund: DATE(ts.replace(/\+07$/, "Z")) }));

// mongosh in the editor, coloured: comments, strings, $operators, db.<collection>.<method>(, numbers
const hlMongo = (line) => {
  const ind = line.match(/^ */)[0], body = line.slice(ind.length);
  const re = /(\/\/.*$)|("(?:[^"\\]|\\.)*")|(\$[A-Za-z]+)|\b(db)\.(\w+)\.(\w+)(?=\()|\.(\w+)(?=\()|\b(ISODate|ObjectId|NumberDecimal|Decimal128)\b|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g;
  let out = "", at = 0;
  for (const m of body.matchAll(re)) {
    out += esc(body.slice(at, m.index)); at = m.index + m[0].length;
    out += m[1] ? `<span class="q-c">${esc(m[1])}</span>` : m[2] ? `<span class="q-s">${esc(m[2])}</span>` : m[3] ? `<span class="q-k">${m[3]}</span>`
      : m[4] ? `<span class="q-t">db</span>.<span class="q-tb">${m[5]}</span>.<span class="q-f">${m[6]}</span>` : m[7] ? `.<span class="q-f">${m[7]}</span>`
      : m[8] ? `<span class="q-f">${m[8]}</span>` : m[9] ? `<span class="q-k">${m[9]}</span>` : `<span class="q-n">${m[10]}</span>`;
  }
  return (ind ? `<span class="ind">${ind}</span>` : "") + out + esc(body.slice(at));
};
const mq = (id, n, src, cur = -1, hidden = true) => {
  const lines = src.split("\n");
  return `<pre class="code" id="code-${id}" tabindex="0" aria-label="Query editor, Query ${n}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === (cur < 0 ? lines.length - 1 : cur) ? " cur" : ""}">${hlMongo(l)}</span>`).join("")}</pre>`;
};
const MQ1 = `// Refunds in the last 30 days, by customer
db.orders.aggregate([
  { $match: { status: "refunded", created_at: { $gt: ISODate("2026-10-19") } } },
  { $group: {
      _id: "$customer.email",
      refunds: { $sum: 1 },
      refunded: { $sum: "$total" },
      last_refund: { $max: "$created_at" } } },
  { $sort: { refunded: -1 } }
])`;
const MQ2 = `db.orders.find(
  { status: { $in: ["paid", "shipped"] }, total: { $gte: 100 } },
  { items: 0 }
).limit(50)`;
const MQ3 = `db.orders.find({ status: { $inn: ["paid", "shipped"] } })`;
const MQ4 = `// Abandoned carts older than August
db.carts.deleteMany({ updated_at: { $lt: ISODate("2026-08-01") } })`;
const MQ5 = `// Rebuild daily revenue into its own collection
db.orders.aggregate([
  { $match: { status: { $in: ["paid", "shipped"] } } },
  { $group: { _id: { $dateTrunc: { date: "$created_at", unit: "day" } }, revenue: { $sum: "$total" } } },
  { $merge: { into: "daily_revenue", whenMatched: "replace" } }
])`;

// the tree: databases load on expand; events is open, analytics not loaded yet, the system databases folded away
const MCOLLS = [["orders", "48k"], ["customers", "3.2k"], ["carts", "910"], ["sessions", "1.2M"], ["audit_log", "6.4M"], ["products", "640"]];
const mongoSide = (current) => `
    <aside class="sidebar" data-side="schema">
      <div class="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide"></div>
      <div class="side-head"><h2>Databases</h2></div>
      <div class="side-tools">
        <div class="search">${ic("search")}<input class="field" id="tree-filter" placeholder="Filter collections" aria-label="Filter collections and views" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--outline" title="Refresh databases" aria-label="Refresh databases">${ic("refresh-cw")}</button>
      </div>
      <div class="tree" id="tree">
${group("events", "events", 7, 0, true, false)}
${group("events/collections", "Collections", MCOLLS.length, 16, true)}
${MCOLLS.map(([n, e]) => item(`events/collections/${n}`, "braces", n, e, current === n, n === "orders" ? "./collection.html" : "")).join("\n")}
${group("events/views", "Views", 1, 16, true)}
${item("events/views/paid_orders", "eye", "paid_orders")}
${group("analytics", "analytics", "…", 0, false, false)}
${group("system", "System databases", 3, 0, false)}
${["admin", "config", "local"].map((n) => item(`system/${n}`, "database", n).replace('class="row"', 'class="row" hidden').replace("--indent:40px", "--indent:24px")).join("\n")}
        ${esTree("Searches collection and view names in the databases loaded so far.")}
        <div class="menu row-menu" id="row-menu" role="menu" aria-label="Collection actions" hidden>
          <button type="button" role="menuitem">${ic("braces")}Open documents</button>
          <button type="button" role="menuitem">${ic("square-code")}New query on this collection</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <button type="button" role="menuitem" data-info>${ic("info")}Info</button>
          <hr>
          <button type="button" role="menuitem" class="danger">Drop collection</button>
        </div>
      </div>
    </aside>`.replace(/Estimate from table statistics/g, "Estimated from collection metadata");
const mhrow = (src, time, status, cls) => `        <div class="row"><button type="button" class="row-main" title="${MCONN} / events&#10;${esc(src)}"><span class="name hq">${esc(src)}</span><span class="htime">${time}</span><span class="hstatus ${cls}">${status}</span></button></div>`;
const mongoHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${MCONN} history" aria-label="Search ${MCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${mhrow('db.orders.aggregate([{ $match: { status: "refunded" } }, { $group: { _id: "$customer.email" } }])', "09:58", "9", "rows")}
${mhrow('db.orders.find({ status: { $inn: ["paid", "shipped"] } })', "09:51", "error", "fail")}
${mhrow('db.orders.find({ "customer.email": "mei.tanaka@example.org" })', "09:40", "4", "rows")}
        <div class="day">Yesterday</div>
${mhrow('db.sessions.deleteMany({ expires_at: { $lt: ISODate("2026-11-01") } })', "17:20", "1,204", "rows")}
${mhrow("db.currentOp({ active: true })", "16:02", "1", "rows")}
      </div>
    </aside>`;

// Info, from a collection's "…" menu: one $collStats read (storage stats are metadata, nothing is scanned) when the
// dialog opens, and again on Refresh. Never read before that, never on a timer.
const INFO_IDX = [["_id_", "1.6 MB"], ["customer.email_1", "1.4 MB"], ["status_1_created_at_-1", "1.2 MB"], ["shipped_at_1", "412 KB"], ["legacy_id_1", "296 KB"]];
const infoRow = (k, v, note = "") => `<dt>${k}</dt><dd>${v}${note ? `<span class="info-note">${note}</span>` : ""}</dd>`;
const mb = (v) => parseFloat(v) * (/KB/.test(v) ? 1 / 1024 : 1);
const IDX_MAX = Math.max(...INFO_IDX.map(([, v]) => mb(v)));
const mInfoDlg = `
${infoDlg({ badge: sTileBadge("mongo", 2), name: "orders", sub: "A collection in <strong>events</strong>",
  ready: `
      <div class="inf-stats">${sStat("Documents", "~48,213", "Kept by the server, not counted")}${sStat("Average size", "712 B")}</div>
      <div class="inf-card inf-store">
        <div class="inf-store-head"><span class="inf-k">On disk</span><strong>12.4 MB</strong><span class="inf-of">of 33.1 MB data</span></div>
        <div class="inf-bar" role="img" aria-label="12.4 MB on disk, 33.1 MB uncompressed"><span style="--w: ${((12.4 / 33.1) * 100).toFixed(1)}%"></span></div>
        <small>Compressed, zstd. Data size is uncompressed.</small>
      </div>
      <div class="inf-card">
        <div class="inf-card-head"><span>Indexes</span><small>${INFO_IDX.length}, 4.9 MB in all</small></div>
        <ul class="inf-idx">${INFO_IDX.map(([n, v]) => `<li><code>${n}</code><span class="inf-idx-bar" aria-hidden="true"><span style="--w: ${((mb(v) / IDX_MAX) * 100).toFixed(1)}%"></span></span><span class="inf-idx-v">${v}</span></li>`).join("")}</ul>
      </div>
      <ul class="auth-scope inf-facts"><li>${ic("layers")}<span><strong>Standard</strong> collection</span></li><li>${ic("shield-check")}<span><strong>$jsonSchema</strong> validator <span class="inf-muted">moderate, warn</span></span></li></ul>`,
  skel: `${sSkel(2)}${sSkelCard('<span class="sk sk-k"></span><span class="sk sk-bar"></span>')}${sSkelCard('<span class="sk sk-row"></span>'.repeat(5), " inf-skel-tall")}${sSkelCard('<span class="sk sk-row"></span>'.repeat(2))}`,
  readWhen: "Read with $collStats at 10:02", readingWhen: "Reading stats for <span data-info-name>orders</span>" })}`;
const MTABS = [["orders", "braces", "orders", "./collection.html"], ["q1", "square-code", "Query 1", "./mongo.html"], ["q2", "square-code", "Query 2", "./mongo.html?show=find"], ["q3", "square-code", "Query 3", "./mongo.html?show=error"], ["q4", "square-code", "Query 4", "./mongo.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./mongo.html?show=guard-merge"]];
const mtabs = (active, local) => tabsbar(active, local, { tabs: MTABS, pinned: ["orders"], conn: MCONN });
const MFORMATS = ["mongosh", "Extended JSON", "CSV", "Markdown table"];
// Table or JSON: the same documents, as a grid of top-level fields or as mongosh prints them
// JSON first and pressed: a MongoDB result is documents. The switch leads the toolbar, on the left.
const asSeg = `<span class="seg seg--lead" role="group" aria-label="Show documents as"><button type="button" aria-pressed="true" data-as="json">${ic("braces")}JSON</button><button type="button" aria-pressed="false" data-as="table">${ic("table-2")}Table</button></span>`;
const mresActions = (id) => resActions(id).replace(/<p class="menu-note">(Copy|Export) as<\/p>.*?<\/div>/g, (m, k) => `<p class="menu-note">${k} as</p>${MFORMATS.map((x) => `<button type="button" role="menuitem">${x}</button>`).join("")}</div>`);
const mguardDialogs = guardDialogs.replace(/shop_prod/g, MCONN).replace(/<div class="guard-kinds"><code class="stmt">DELETE<\/code><\/div>/g, '<div class="guard-kinds" data-kinds><code class="stmt">deleteMany</code></div>')
  .replace('<div class="guard-kinds"><code class="stmt" id="guard-pass-kind">DELETE</code></div>', '<div class="guard-kinds" data-kinds><code class="stmt" id="guard-pass-kind">deleteMany</code></div>');
// the collection's guard: the kind, then the exact command ypacapy will send
// the passphrase ask names its kind by id; it gets the same slot, so Low and Strict show the same command
const cguardDialogs = mguardDialogs
  .replace('<div class="guard-kinds" data-kinds><code class="stmt" id="guard-pass-kind">deleteMany</code></div>', '<div class="guard-kinds" data-kinds><code class="stmt" id="guard-pass-kind">deleteOne</code></div>')
  .replace(/(<div class="guard-kinds" data-kinds>.*?<\/div>)/g, '$1<pre class="db-says guard-cmd" data-cmd></pre>');
const mongoWork = `${mtabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-mongo">MDB</span><strong>${MCONN}</strong><span class="sep">/</span>${sel("Database", ["events", "analytics"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Refunds by customer</button><span class="path" id="q-path">Saved queries / Reports</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${mq("q1", 1, MQ1, -1, false)}
${mq("q2", 2, MQ2)}
${mq("q3", 3, MQ3, 0)}
${mq("q4", 4, MQ4)}
${mq("q5", 5, MQ5)}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">9</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"></span>
            <div class="res-tools sub-tools">${asSeg}${qPager}${mresActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-as="table" hidden>${mgrid("q1", "Results of Query 1", QADOCS, 2)}
          </div>
          <div class="state" data-when="full" data-for="q1" data-as="json">${jdocs("Documents of Query 1", QADOCS)}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="table" hidden>${mgrid("q2", "Results of Query 2", Q2DOCS, 0)}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="json" hidden>${jdocs("Documents of Query 2", Q2DOCS)}
          </div>
          <div class="state" data-when="full" data-for="q3" data-page="0" data-as="table" hidden>${mgrid("q3", "Results of Query 3", PAIDDOCS.slice(0, 20), 0)}
          </div>
          <div class="state" data-when="full" data-for="q3" data-page="0" data-as="json" hidden>${jdocs("Documents of Query 3", PAIDDOCS.slice(0, 20))}
          </div>
          <div class="state" data-when="full" data-for="q3" data-page="20" data-as="table" hidden>${mgrid("q3p2", "Results of Query 3, documents 21 to 28", PAIDDOCS.slice(20), 0)}
          </div>
          <div class="state" data-when="full" data-for="q3" data-page="20" data-as="json" hidden>${jdocs("Documents of Query 3, 21 to 28", PAIDDOCS.slice(20))}
          </div>
          <div class="state" data-when="idle" data-for="q4" hidden>${esRun("mongo")}</div>
          <div class="state" data-when="idle" data-for="q5" hidden>${esRun("mongo")}</div>
          <div class="state" data-when="written" hidden>${es({ tone: "done", icon: "circle-check", title: "Deleted 312 documents from carts", titleId: "w-title", extra: "<pre class=\"db-says es-says\" id=\"w-raw\">{ acknowledged: true, deletedCount: 312 }</pre>" })}</div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${MCONN}</strong><span>Started 0.4&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "empty", icon: "inbox", title: "The query returned no documents" })}</div>
          <div class="state" data-when="nomore" data-as="table" hidden>
            <div class="grid-wrap" tabindex="0" aria-label="Results of Query 3, page 3: no documents">
              <table class="grid"><thead><tr>${ROWHEAD}${mcols(PAIDDOCS.slice(20)).map((x) => th(x.k, x.type, { num: x.num, key: x.k === "_id" ? "Primary key" : "" })).join("")}</tr></thead><tbody></tbody></table>
            </div>
          </div>
          <div class="state" data-when="nomore" data-as="json" hidden>${jdocs("Documents, page 3: none", [])}
          </div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>MongoDB does not know the operator $inn</strong>
            <span class="hint-line">The server rejected the filter before reading anything. $in matches any value in a list.</span>
<pre class="db-says"><span class="bad">MongoServerError[BadValue]: unknown operator: $inn</span>
code: 2, codeName: 'BadValue'</pre>
            <div class="actions"><button type="button" class="btn" id="q3-fix">Use $in and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>No primary answered for ${MCONN}</strong>
            <span class="msg">Server selection timed out after 30000 ms</span>
            <span class="hint-line">None of the 3 hosts in atlas-x1y2z-shard-0 answered as primary. The replica set may be electing one. Nothing was changed.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" aria-label="Messages"><span class="l">9 documents in 41 ms, from ${MCONN} (MongoDB 7.0.14, primary atlas-x1y2z-shard-00-01)</span><span class="l">The pipeline had no $limit, so ypacapy added { $limit: 20 } at its end.</span></pre></div>
        </section>
      </div>`;
pages["mongo.html"] = page({
  title: "ypacapy preview, MongoDB",
  desc: "Design preview of a MongoDB connection in ypacapy: mongosh queries, documents as a table or as JSON, and the write guard on MongoDB's write methods.",
  barHtml: bar("mongo", [["results", "Aggregate"], ["find", "Find, nested fields"], ["table", "Table view"], ["paged", "Paged: page 1"], ["paged-last", "Paged: page 2"], ["paged-none", "Paged: empty page"], ["messages", "Messages"], ["running", "Running"], ["empty", "No documents"], ["error", "Server error"], ["lost", "No primary"], ["guard-confirm", "Low: deleteMany"], ["guard-merge", "Low: $merge"], ["guard-pass", "Strict: passphrase"], ["written", "Write result"], ["row-menu", "Sidebar menu"], ["info", "Info"], ["info-loading", "Info, reading"], ["history", "History"]]),
  body: app({ current: MCONN, conns: MCONNS, side: mongoSide("") + mongoHistory + savedSide, work: mongoWork, overlay: mguardDialogs + mInfoDlg }),
  script: js("page-mongo.js") + js("page-jv.js") + js("page-mongo-info.js"),
});

// Collection tab: documents under the query bar, the fields seen on this page, indexes. Sizes and the validator are in Info.
const MFIELDS = (() => {
  // dotted paths of the documents on this page, nested objects and arrays of objects opened up
  const rows = new Map(), walk = (v, path, docI) => {
    const t = bsonType(v), r = rows.get(path) || { types: new Set(), docs: new Set() };
    r.types.add(t === "array" && v.length && typeof v[0] === "object" ? "array of object" : t); r.docs.add(docI); rows.set(path, r);
    if (t === "object") Object.entries(v).forEach(([k, x]) => x !== undefined && walk(x, `${path}.${k}`, docI));
    if (t === "array") v.forEach((x) => { if (x && typeof x === "object" && !x.$oid) Object.entries(x).forEach(([k, y]) => walk(y, `${path}.${k}`, docI)); });
  };
  MDOCS.forEach((d, i) => Object.entries(d).forEach(([k, v]) => v !== undefined && walk(v, k, i)));
  return [...rows].map(([p, r]) => [p, [...r.types].join(", "), r.docs.size]);
})();
const IDX = { _id: "_id_", "customer.email": "customer.email_1", status: "status_1_created_at_-1", created_at: "status_1_created_at_-1", shipped_at: "shipped_at_1", legacy_id: "legacy_id_1" };
const fieldPath = (p) => p.split(".").map((s, i, a) => (i < a.length - 1 ? `<span class="fp-parent">${s}.</span>` : s)).join("");
const mstructure = `
          <div class="structure" data-view-of="fields" hidden>
            <h3>Fields</h3>
            <p class="fields-note">From the 20 documents on this page. ypacapy does not sample the collection, so a field only on other documents is not here.</p>
            <div class="grid-wrap"><table class="grid"><thead><tr><th scope="col">Field</th><th scope="col">Types seen</th><th scope="col">In documents</th><th scope="col">Index</th></tr></thead><tbody>
${MFIELDS.map(([p, t, n]) => `              <tr><td class="fpath">${fieldPath(p)}</td><td>${t}</td><td class="num">${n === 20 ? "all 20" : `${n} of 20`}</td><td>${IDX[p] ? `<span class="key">${ic(p === "_id" ? "key" : "link")}${IDX[p]}</span>` : ""}</td></tr>`).join("\n")}
            </tbody></table></div>
          </div>
          <div class="structure" data-view-of="indexes" hidden>
            <h3>Indexes</h3>
            <div class="grid-wrap"><table class="grid"><thead><tr><th scope="col">Name</th><th scope="col">Keys</th><th scope="col">Unique</th><th scope="col">Options</th></tr></thead><tbody>
              <tr><td>_id_</td><td class="mono">{ _id: 1 }</td><td>yes</td><td></td></tr>
              <tr><td>customer.email_1</td><td class="mono">{ "customer.email": 1 }</td><td>no</td><td></td></tr>
              <tr><td>status_1_created_at_-1</td><td class="mono">{ status: 1, created_at: -1 }</td><td>no</td><td></td></tr>
              <tr><td>shipped_at_1</td><td class="mono">{ shipped_at: 1 }</td><td>no</td><td class="mono">partial: { status: "shipped" }</td></tr>
              <tr><td>legacy_id_1</td><td class="mono">{ legacy_id: 1 }</td><td>yes</td><td class="mono">sparse</td></tr>
            </tbody></table></div>
          </div>`;
const DEFAULT_FILTER = '{ status: { $in: ["paid", "shipped", "refunded"] } }';
// Compass-style query bar, in ypacapy's controls. Only the filter shows at first; Options opens Project, Sort, Skip
// and Limit, and while it is closed a count says how many of them are set (Limit counts when it is not 20).
// The controls: a labelled text box per part of find(). Filter, Project and Sort are
// textareas: Enter adds a line, ⌘↵ runs, and the box grows with its text up to 8 lines, then scrolls.
const mqField = (id, label, ph, value, cls = "", extra = "") => `<label class="mq-field${cls ? " " + cls : ""}"><span class="mq-k">${label}</span><textarea class="mq-in" id="${id}" rows="1" placeholder="${esc(ph)}" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"${extra}>${esc(value)}</textarea></label>`;
pages["collection.html"] = page({
  title: "ypacapy preview, collection",
  desc: "Design preview of a MongoDB collection in ypacapy: its documents under a query bar, the fields seen on the page, its indexes, and its Info.",
  barHtml: bar("collection", [["docs", "Documents"], ["counted", "Filter, counted"], ["no-filter", "No filter: estimate"], ["add", "Add a document"], ["add-example", "New document, example from fields"], ["open", "Nested fields open"], ["edit", "Editing a document"], ["guard-update", "Low: updateOne"], ["guard-update-pass", "Strict: updateOne"], ["duplicate", "Duplicate a document"], ["guard-insert", "Low: insertOne"], ["delete", "Delete a document"], ["guard-delete", "Low: deleteOne"], ["guard-delete-pass", "Strict: deleteOne"], ["table", "Table view"], ["multiline", "Multi-line filter and sort"], ["fields", "Fields"], ["indexes", "Indexes"], ["no-match", "Filter matches nothing"], ["bad-filter", "Filter not valid"], ["loading", "Loading"], ["info", "Info"], ["info-loading", "Info, reading"]]),
  body: app({ current: MCONN, conns: MCONNS, side: mongoSide("orders") + mongoHistory + savedSide, overlay: mInfoDlg + cguardDialogs, work: `${mtabs("orders", ["orders"])}
      <div class="work-body">
        <div class="mq-bar" role="group" aria-label="Query for orders">
          <div class="mq-row">
            ${mqField("where", "filter", "{ field: value }", DEFAULT_FILTER, "mq-filter", ' aria-describedby="where-err"').replace('<span class="mq-k">filter</span>', `<span class="mq-k" title="Filter">${ic("funnel", "mq-k-ico")}<span class="mq-k-t">filter</span></span>`)}
          </div>
          <div class="mq-actions"><button type="button" class="btn btn--quiet mq-more mq-ico-btn" id="mq-more" aria-expanded="false" aria-controls="mq-opts mq-paging" title="Project, sort, skip and limit" aria-label="Options">${ic("chevron-right", "mq-more-ico")}${ic("sliders-horizontal", "mq-narrow-ico")}<span class="btn-label">Options</span><span class="mq-set" id="mq-set" title="Options set" hidden></span></button><button type="button" class="btn btn--quiet mq-ico-btn" id="mq-reset" title="Back to the empty filter" aria-label="Reset">${ic("rotate-ccw", "mq-narrow-ico")}<span class="btn-label">Reset</span></button><button type="button" class="btn btn--quiet mq-ico-btn" data-href="./mongo.html?show=find" title="Open this query as db.orders.find(…) in a new query tab" aria-label="Open as a query">${ic("square-code")}<span class="btn-label">Open as a query</span></button>${refreshBtn("t-refresh", "Read this page again")}${runGroup}</div>
          <div class="mq-row mq-opts" id="mq-opts" hidden>
            ${mqField("proj", "project", "{ field: 0 }", "")}
            ${mqField("sort", "sort", "{ field: -1 }", "")}
          </div>
          <div class="mq-paging" id="mq-paging" hidden>
            <label class="mq-field mq-num"><span class="mq-k">skip</span><input class="mq-in" id="skip" inputmode="numeric" placeholder="0" spellcheck="false" autocomplete="off"></label>
            <label class="mq-field mq-num"><span class="mq-k">limit</span><input class="mq-in" id="limit" inputmode="numeric" value="20" spellcheck="false" autocomplete="off"></label>
          </div>
        </div>
        <div class="req-title"><span class="name name--static">orders</span><span class="path">${MCONN} / events</span></div>
        <section class="response" aria-label="orders">
          <nav class="subtabs" aria-label="Collection">
            <button type="button" class="subtab" data-view="docs" aria-pressed="true">Documents<span class="n" id="t-n" title="Estimated from collection metadata">~48k</span></button>
            <button type="button" class="subtab" data-view="fields" aria-pressed="false">Fields<span class="n" title="Seen on this page">${MFIELDS.length}</span></button>
            <button type="button" class="subtab" data-view="indexes" aria-pressed="false">Indexes<span class="n">5</span></button>
            <span class="push meta"><span class="dim" id="t-ms">7&nbsp;ms</span></span>
          </nav>
          <div class="state" data-when="full" data-view-of="docs">
            <div class="res-tools">${asSeg}<button type="button" class="btn btn--quiet res-add" id="t-add" title="Add a document" aria-label="Add a document">${ic("plus")}<span class="btn-label">Add document</span></button>${mresActions("t")}<div class="pager" role="group" aria-label="Pages">${rowPick(20, "Documents")}<span class="pager-n" id="t-pager" aria-live="polite"></span><button type="button" class="icon-btn" aria-label="Previous page" title="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page" title="Next page">${ic("chevron-right")}</button></div></div>
            <div class="as-pane" data-as="json">${jdocs("Documents of orders", MDOCS, true)}</div>
            <div class="as-pane" data-as="table" hidden>${mgrid("t", "Documents of orders", MDOCS, 0)}</div>
          </div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Reading orders</strong><span>${MCONN}, events.orders</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "match", icon: "search-x", title: `No document in ${ob("orders")} matches this filter`, actions: qcLive("t-empty-q", "t-clear", "Clear the filter", '{ status: "lost" }') })}</div>
          <div class="state" data-when="bad" hidden><div class="error-box" id="where-err">
            <strong>The filter is not valid</strong>
            <span class="hint-line">ypacapy reads it before sending, so nothing was sent to ${MCONN}.</span>
<pre class="db-says"><span class="bad">Expected , or ] after "paid" at line 1, column 30</span>
{ status: { $in: ["paid" "shipped"] } }
                             ^</pre>
          </div></div>${mstructure}
        </section>
      </div>` }),
  script: js("page-collection.js") + js("page-jv.js") + js("page-mongo-info.js"),
});

// ---------- Redis: the command console and a key tab ----------
// A Redis connection uses the same shell: title strip, rail, tree, tabs, editor over results. What changes: the tree is
// databases > keys, put into folders on the key separator (":"); the editor takes redis-cli commands, one per line;
// replies show as a table or as redis-cli prints them. The tree shows the connection's database only (0 unless
// the connection says otherwise), never the others. Nothing heavy runs on its own: its size comes from DBSIZE, the tree reads keys with SCAN (about 1,000 per call, more only on Scan more, never KEYS) and one
// pipelined TYPE for the keys it got; a key opens with its O(1) length (HLEN, LLEN, SCARD, ZCARD, XLEN, STRLEN) and
// one page of its value (HSCAN, LRANGE 0 19, SSCAN, ZRANGE 0 19 REV, XREVRANGE COUNT 20, GET).
const RCONN = "cache_prod";
const RCONNS = [CONNS[0], [RCONN, "server", 3, "redis"]];
// a key's type as a badge, coloured from the connection palette (River, Amethyst, Emerald, Carrot, Sunflower, Turquoise)
const RTYPE = { string: ["STR", 1], hash: ["HASH", 4], list: ["LIST", 2], set: ["SET", 3], zset: ["ZSET", 7], stream: ["STREAM", 5] };
const rtype = (t) => `<span class="rtype" style="--fg: var(--proj-${RTYPE[t][1]}-fg); --bg: var(--proj-${RTYPE[t][1]}-bg)" title="${t}">${RTYPE[t][0]}</span>`;
// a key with its folder part muted: user:3107 reads as user: + 3107
const rkey = (k) => { const i = k.lastIndexOf(":"); return i < 0 ? esc(k) : `<span class="fp-parent">${esc(k.slice(0, i + 1))}</span>${esc(k.slice(i + 1))}`; };

// the first SCAN of db0 returned these 26 keys; [key, type, the preview state that shows it]
const RFOLDERS = [
  ["cart", false, [["cart:9921", "hash"], ["cart:9930", "hash"], ["cart:9934", "hash"]]],
  ["events", false, [["events:orders", "stream", "stream"]]],
  ["leaderboard", true, [["leaderboard:daily", "zset"], ["leaderboard:weekly", "zset", "zset"]]],
  ["queue", false, [["queue:emails", "list", "list"], ["queue:webhooks", "list"]]],
  ["rate", false, [["rate:ip:10.0.4.12", "string"], ["rate:ip:10.0.9.31", "string"], ["rate:ip:172.16.2.40", "string"]]],
  ["session", true, [["session:7f3a91c2", "string", "string"], ["session:8b04de17", "string"], ["session:c1e6f09a", "string"]]],
  ["tags", false, [["tags:new", "set"], ["tags:sale", "set", "set"]]],
  ["user", true, [["user:3100", "hash"], ["user:3107", "hash", "hash"], ["user:3114", "hash"], ["user:3121", "hash"]]],
];
const RLOOSE = [["feature_flags", "hash"], ["maintenance", "string"]];
// TTLs the tree read in the same pipeline as TYPE, one O(1) TTL per key; as of the last scan, not counted down
const RTTL = { "leaderboard:daily": "14 h", "leaderboard:weekly": "3 days", "rate:ip:10.0.4.12": "48 s", "rate:ip:10.0.9.31": "12 s", "rate:ip:172.16.2.40": "55 s",
  "session:7f3a91c2": "23 min", "session:8b04de17": "41 min", "session:c1e6f09a": "1 h 52 min" };
const rttl = (key) => (RTTL[key] ? `<span class="rttl" title="Expires in ${RTTL[key]}, as of the last scan at 10:02"><span class="visually-hidden">Expires in ${RTTL[key]}</span>${ic("timer")}</span>` : "");
const RSCANNED = RFOLDERS.reduce((n, [, , ks]) => n + ks.length, RLOOSE.length);
// inside a folder a key shows the part after the folder's path; the full key is on hover
const ritem = (path, key, type, show, current, indent = 40, folder = "") => `        <div class="row" style="--indent:${indent}px" data-path="${path}" data-key="${esc(key)}"${RTTL[key] ? " data-ttl" : ""}${show ? ` data-state="${show}"` : ""}${current ? ' aria-current="page"' : ""}><button type="button" class="row-main"${show ? ` data-href="./key.html?show=${show}"` : ""} title="${esc(key)}">${rtype(type)}<span class="name">${esc(folder && key.startsWith(folder) ? key.slice(folder.length) : key)}</span>${rttl(key)}</button>${more(key)}</div>`;
const redisSide = (current) => `
    <aside class="sidebar" data-side="schema">
      <div class="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide"></div>
      <div class="side-head"><h2>Keys</h2></div>
      <div class="side-tools">
        <div class="search">${ic("search")}<input class="field" id="tree-filter" placeholder="Filter keys" aria-label="Filter keys" aria-describedby="tree-filter-h" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--outline ttl-only" id="ttl-only" aria-pressed="false" title="Show only keys that expire" aria-label="Expiring keys only">${ic("timer")}</button>
        <button type="button" class="icon-btn icon-btn--outline" title="Scan again from the start" aria-label="Scan keys again">${ic("refresh-cw")}</button>
      </div>
      <p class="sr-only" id="tree-filter-h">Narrows the keys read so far. Enter scans the database for keys that match.</p>
      <div class="tree" id="tree">
${group("db0", "db0", "1,204,331", 0, true, false)}
${RFOLDERS.map(([f, open, ks]) => `${group(`db0/${f}`, `${f}:`, ks.length, 16, open)}
${ks.map(([k, t, show]) => ritem(`db0/${f}/${k}`, k, t, show, current === k, 40, `${f}:`).replace(open ? /^$/ : 'class="row"', 'class="row" hidden')).join("\n")}`).join("\n")}
${RLOOSE.map(([k, t]) => ritem(`db0/${k}`, k, t, "", current === k, 24)).join("\n")}
        ${esTree(`Searches the keys read so far. ${kb("↵")} scans ${ob("db0")} for keys that match.`)}
        <div class="menu row-menu" id="row-menu" role="menu" aria-label="Key actions" hidden>
          <button type="button" role="menuitem">${ic("key")}Open key</button>
          <button type="button" role="menuitem">${ic("square-code")}New command on this key</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <button type="button" role="menuitem" data-info>${ic("info")}Info</button>
          <hr>
          <button type="button" role="menuitem" class="danger">${ic("shredder")}Delete key</button>
        </div>
      </div>
      <!-- what the scan has read, pinned at the sidebar's foot whatever the tree's length -->
      <div class="side-foot"><div class="scan-more"><span id="scan-n" data-all="${RSCANNED} of 1,204,331 keys read" data-ttl="${Object.keys(RTTL).length} of the ${RSCANNED} keys read expire">${RSCANNED} of 1,204,331 keys read</span><button type="button" class="link" title="SCAN from where the last call stopped">Scan more</button></div></div>
    </aside>`;
const rhrow = (src, time, status, cls) => `        <div class="row"><button type="button" class="row-main" title="${RCONN} / db0&#10;${esc(src)}"><span class="name hq">${esc(src)}</span><span class="htime">${time}</span><span class="hstatus ${cls}">${status}</span></button></div>`;
const redisHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${RCONN} history" aria-label="Search ${RCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${rhrow("ZRANGE leaderboard:weekly 0 9 REV WITHSCORES", "10:02", "20", "rows")}
${rhrow("LRANGE user:3107 0 -1", "09:58", "error", "fail")}
${rhrow("HGETALL user:3107", "09:57", "24", "rows")}
${rhrow("TTL session:7f3a91c2", "09:50", "1", "rows")}
        <div class="day">Yesterday</div>
${rhrow("DEL cart:9811 cart:9812", "17:20", "2", "rows")}
${rhrow("INFO memory", "16:02", "1", "rows")}
      </div>
    </aside>`;

// replies. RESP2 strings come back as strings, so a score or a count in a hash is text; the table says so.
const LB = [["mei.tanaka", 4820], ["a.lindqvist", 4415], ["r.okonkwo", 3980], ["k.nowak", 3622], ["s.ferreira", 3507], ["d.mensah", 3110], ["l.bianchi", 2984], ["t.nguyen", 2870], ["n.kapoor", 2641], ["j.moreau", 2533]];
const USER = [["email", "mei.tanaka@example.org"], ["full_name", "Mei Tanaka"], ["phone", "+81 90 2231 7754"], ["country", "JP"], ["city", "Osaka"], ["is_vip", "1"], ["lifetime_value", "4820.00"], ["orders_count", "17"],
  ["prefs", '{"lang":"ja","newsletter":true,"currency":"JPY"}'], ["last_order_id", "10482"], ["created_at", "2024-03-11T08:21:00Z"], ["last_seen_at", "2026-11-18T09:52:14Z"]];
const SESSIONS = ["session:7f3a91c2", "session:8b04de17", "session:c1e6f09a", "session:0d5b72e4", "session:e93a1f60", "session:41c08b9d", "session:b7720ae5", "session:5fe3d014", "session:9a61c7b2", "session:2c84f5ee", "session:f019d6a3", "session:6e2b90c1"];
// a string cell: JSON text is drawn as JSON (it is still a string to Redis)
const rcell = (v) => { if (/^[{[]/.test(v)) { try { const o = JSON.parse(v); return `<td class="json" data-full="${esc(JSON.stringify(o, null, 2))}">${jsonHtml(o)}</td>`; } catch {} } return c.text(v); };
const rgrid = (label, cols, rows, sel = 0) => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid"><thead><tr>${ROWHEAD}${cols.map(([n, t, num]) => th(n, t, { num })).join("")}</tr></thead><tbody>
${rows.map((r, i) => tr(i + 1, r, i === sel)).join("\n")}
              </tbody></table>
            </div>${inspector(cols[0][0], cols[0][1], sel + 1, plain(rows[sel][0]))}`;
// as redis-cli prints a reply: numbered lines, strings in quotes
const rawReply = (label, items) => {
  const w = String(items.length).length;
  return `
            <pre class="code docs raw" tabindex="0" aria-label="${label}">${items.map((x, i) => `<span class="l"><span class="idx">${String(i + 1).padStart(w)})</span> ${typeof x === "number" ? `<span class="j-num">(integer) ${x}</span>` : `<span class="j-str">"${esc(x)}"</span>`}</span>`).join("")}</pre>`;
};

// redis-cli in the editor, coloured: # comments, the command, its key, options, numbers, quoted strings
const ROPT = /^(WITHSCORES|REV|MATCH|COUNT|TYPE|LIMIT|BYSCORE|BYLEX|EX|PX|NX|XX|KEEPTTL|GET)$/i;
const hlRedis = (line) => {
  if (/^\s*#/.test(line)) return `<span class="q-c">${esc(line)}</span>`;
  let n = 0;
  return (line.match(/"(?:[^"\\]|\\.)*"|'[^']*'|\S+|\s+/g) || []).map((t) => {
    if (/^\s+$/.test(t)) return t;
    const i = n++;
    return i === 0 ? `<span class="q-k">${esc(t)}</span>` : /^["']/.test(t) ? `<span class="q-s">${esc(t)}</span>` : ROPT.test(t) ? `<span class="q-f">${esc(t)}</span>`
      : /^-?\d+(\.\d+)?$/.test(t) ? `<span class="q-n">${t}</span>` : `<span class="q-tb">${esc(t)}</span>`;
  }).join("");
};
const rqLines = (src, cur = -1) => { const lines = src.split("\n"); return lines.map((l, i) => `<span class="l${i === (cur < 0 ? lines.length - 1 : cur) ? " cur" : ""}">${hlRedis(l)}</span>`).join(""); };
const rq = (id, n, src, hidden = true, extra = "") => `<pre class="code" id="code-${id}" tabindex="0" aria-label="Command editor, Query ${n}"${hidden ? " hidden" : ""}${extra}>${rqLines(src)}</pre>`;
const RQ1 = `# This week's top ten\nZRANGE leaderboard:weekly 0 9 REV WITHSCORES`;
const RQ2 = `HGETALL user:3107`;
const RQ3 = `LRANGE user:3107 0 -1`;
const RQ4 = `# Carts nobody came back to\nDEL cart:9921 cart:9930 cart:9934`;
const RQ5 = `KEYS session:*`;

const RTABS = [["key", "key", "user:3107", "./key.html"], ["q1", "square-code", "Query 1", "./redis.html"], ["q2", "square-code", "Query 2", "./redis.html?show=hgetall"], ["q3", "square-code", "Query 3", "./redis.html?show=error"], ["q4", "square-code", "Query 4", "./redis.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./redis.html?show=keys"]];
const rtabs = (active, local) => tabsbar(active, local, { tabs: RTABS, pinned: ["key"], conn: RCONN }).replace(/Every statement runs/g, "Every command runs").replace(/the picked statements/g, "the picked commands");
const RFORMATS = ["redis-cli", "JSON", "CSV", "Markdown table"];
const rasSeg = `<span class="seg" role="group" aria-label="Show the reply as"><button type="button" aria-pressed="true" data-as="table">Table</button><button type="button" aria-pressed="false" data-as="raw">Raw</button></span>`;
const rresActions = (id) => resActions(id).replace(/<p class="menu-note">(Copy|Export) as<\/p>.*?<\/div>/g, (m, k) => `<p class="menu-note">${k} as</p>${RFORMATS.map((x) => `<button type="button" role="menuitem">${x}</button>`).join("")}</div>`);
// the guard's ask; for KEYS it offers SCAN, which reads the same keys in small steps and never holds the server
const rguardDialogs = guardDialogs.replace(/shop_prod/g, RCONN)
  .replace(/<div class="guard-kinds"><code class="stmt">DELETE<\/code><\/div>/g, '<div class="guard-kinds" data-kinds><code class="stmt">DEL</code></div>')
  .replace('<div class="guard-kinds"><code class="stmt" id="guard-pass-kind">DELETE</code></div>', '<div class="guard-kinds" data-kinds><code class="stmt" id="guard-pass-kind">DEL</code></div>')
  .replace(/<button type="button" class="btn" data-guard-close>Cancel<\/button>/g, '<button type="button" class="btn" data-guard-close>Cancel</button><button type="button" class="btn" data-use-scan hidden>Use SCAN instead</button>');
const Q1ROWS = LB.map(([m, s]) => [c.text(m), c.num(s)]);
const Q1RAW = LB.flatMap(([m, s]) => [m, String(s)]);
const Q2ROWS = USER.map(([f, v]) => [c.text(f), rcell(v)]);
const Q2RAW = USER.flat();
const redisWork = `${rtabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-redis">REDIS</span><strong>${RCONN}</strong><span class="sep">/</span><span class="ctx-db" title="The connection's database. Change it in Edit connection.">db0</span></div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Weekly top ten</button><span class="path" id="q-path">Saved queries / Growth</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
${rq("q1", 1, RQ1, false)}
${rq("q2", 2, RQ2)}
${rq("q3", 3, RQ3, true, ` data-fixed="${esc(rqLines("HGETALL user:3107"))}" data-orig="${esc(rqLines(RQ3))}"`)}
${rq("q4", 4, RQ4)}
${rq("q5", 5, RQ5, true, ` data-fixed="${esc(rqLines("SCAN 0 MATCH session:* COUNT 1000"))}" data-orig="${esc(rqLines(RQ5))}"`)}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">10</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"></span>
            <div class="res-tools sub-tools">${rasSeg}${rresActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-as="table" hidden>${rgrid("Reply to Query 1", [["member", "string"], ["score", "double", true]], Q1ROWS, 0)}
          </div>
          <div class="state" data-when="full" data-for="q1" data-as="raw" hidden>${rawReply("Reply to Query 1", Q1RAW)}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="table" hidden>${rgrid("Reply to Query 2", [["field", "string"], ["value", "string"]], Q2ROWS, 0)}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="raw" hidden>${rawReply("Reply to Query 2", Q2RAW)}
          </div>
          <div class="state" data-when="full" data-for="q3" data-as="table" hidden>${rgrid("Reply to Query 3", [["field", "string"], ["value", "string"]], Q2ROWS, 0)}
          </div>
          <div class="state" data-when="full" data-for="q3" data-as="raw" hidden>${rawReply("Reply to Query 3", Q2RAW)}
          </div>
          <div class="state" data-when="full" data-for="q5" data-as="table" hidden>${rgrid("Reply to Query 5", [["key", "string"]], SESSIONS.map((k) => [c.text(k)]), 0)}
          </div>
          <div class="state" data-when="full" data-for="q5" data-as="raw" hidden>${rawReply("Reply to Query 5", SESSIONS)}
          </div>
          <div class="state" data-when="idle" data-for="q4" hidden>${esRun("redis")}</div>
          <div class="state" data-when="idle" data-for="q5" hidden>${esRun("redis")}</div>
          <div class="state" data-when="written" hidden>${es({ tone: "done", icon: "circle-check", title: "Deleted 3 keys", titleId: "w-title", extra: "<pre class=\"db-says es-says\" id=\"w-raw\">(integer) 3</pre>" })}</div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${RCONN}</strong><span>Started 0.4&nbsp;s ago</span><button type="button" class="btn" id="cancel">Stop waiting</button><span class="muted">Redis cannot stop a command it started. ypacapy stops waiting and opens a new connection.</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "empty", icon: "circle-slash", title: ob("(nil)"), line: "No value: the key does not exist, or it expired." })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>user:3107 is a hash, and LRANGE reads lists</strong>
            <span class="hint-line">Redis checked the key's type and read nothing. HGETALL reads a whole hash.</span>
<pre class="db-says"><span class="bad">WRONGTYPE Operation against a key holding the wrong kind of value</span></pre>
            <div class="actions"><button type="button" class="btn" id="q3-fix">Use HGETALL and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>${RCONN} closed the connection</strong>
            <span class="msg">Connection reset by peer (os error 54)</span>
            <span class="hint-line">ElastiCache may be moving the primary to the replica. A read is safe to send again; ypacapy does not resend a write on its own.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" aria-label="Messages"><span class="l">ZRANGE replied with 20 elements, 10 members and their scores, in 2 ms</span><span class="l">From ${RCONN}, db0 (Redis 7.1.0, primary cache-prod-0001-001)</span></pre></div>
        </section>
      </div>`;
// Info, from a key's "…" menu or the key tab: TYPE, OBJECT ENCODING, the O(1) length, TTL and a sampled MEMORY USAGE,
// read when the dialog opens and on Refresh. Never on a timer.
const rInfoDlg = `
${infoDlg({ badge: sTileBadge("redis", 6), name: "user:3107", sub: "A key in <strong>db0</strong>", dflt: "user:3107",
  ready: `
      <h3 class="inf-h">Key</h3>
      <div class="inf-stats">${sStat("Type", rtype("hash"))}${sStat("Length", "12 fields")}${sStat("Encoding", "listpack", "Small hashes are packed")}${sStat("Expires", "Never", "No TTL set")}</div>
      <h3 class="inf-h">Memory</h3>
      <div class="inf-stats">${sStat("Size", "~1.1 KB", "MEMORY USAGE, 5 samples")}${sStat("Idle", "4 min", "Since the last read or write")}</div>`,
  skel: `<h3 class="inf-h">Key</h3>${sSkel(4)}<h3 class="inf-h">Memory</h3>${sSkel(2)}`,
  readWhen: "Read with TYPE, OBJECT and MEMORY USAGE at 10:02", readingWhen: "Reading <span data-info-name>user:3107</span>" })}`;
pages["redis.html"] = page({
  title: "ypacapy preview, Redis",
  desc: "Design preview of a Redis connection in ypacapy: redis-cli commands, replies as a table or as redis-cli prints them, keys read with SCAN, and the write guard on Redis commands.",
  barHtml: bar("redis", [["results", "Sorted set reply"], ["hgetall", "Hash reply"], ["raw", "Raw view"], ["messages", "Messages"], ["running", "Running"], ["nil", "(nil)"], ["error", "WRONGTYPE"], ["lost", "Connection lost"], ["guard-confirm", "Low: DEL"], ["guard-pass", "Strict: passphrase"], ["written", "Write result"], ["keys", "KEYS, not run"], ["guard-keys", "Low: KEYS"], ["row-menu", "Key menu"], ["info", "Info"], ["info-loading", "Info, reading"], ["tree-empty", "Filter, no match"], ["expiring", "Expiring only"], ["history", "History"]]),
  body: app({ current: RCONN, conns: RCONNS, side: redisSide("") + redisHistory + savedSide, work: redisWork, overlay: rguardDialogs + rInfoDlg }),
  script: js("page-redis-tree.js") + js("page-redis.js") + js("page-mongo-info.js"),
});

// Key tab: one key, read a page at a time. The head says its type, length and TTL; the body is its value, drawn for
// its type. Each type is a separate key in the preview; the bar picks one.
const LIST = Array.from({ length: 20 }, (_, i) => JSON.stringify({ job: ["receipt", "refund_notice", "welcome", "cart_reminder"][i % 4], to: PEOPLE[i % 12][0], order: 10482 - i * 3, attempt: 1 + (i % 7 === 3) }));
const SALE = ["TEE-M-BLK", "MUG-12", "CAP-OS", "SOCK-3P", "TEE-L-WHT", "HOOD-M-GRY", "BAG-TOTE", "TEE-S-BLK", "MUG-16", "PIN-SET", "TEE-XL-BLK", "SOCK-6P", "CAP-KIDS", "HOOD-L-BLK", "BOTTLE-500", "STICKER-PK", "TEE-M-NVY", "BEANIE", "SCARF-WOOL", "GLOVES-M"];
const ZSET = [...LB, ["h.adeyemi", 2490], ["p.haddad", 2312], ["sofia.f", 2280], ["k.ito", 2194], ["m.santos", 2101], ["o.berg", 1987], ["y.park", 1950], ["c.dubois", 1876], ["e.kowalski", 1810], ["f.rossi", 1777]];
const STREAM = Array.from({ length: 20 }, (_, i) => { const ms = 1763459534512 - i * 41117, st = ST[i % 10]; return [`${ms}-${i % 3}`, `order_id ${10482 - i} · status ${st} · total ${money([4820, 129.9, 642.75, 88, 1499][i % 5])}`]; });
const SESSION = { user_id: 3107, email: "mei.tanaka@example.org", roles: ["customer", "vip"], cart: { id: 9921, items: 3 }, csrf: "q4X9v2LkTzR8mW1c", ip: "203.0.113.77", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_1) AppleWebKit/605.1.15", created_at: "2026-11-18T09:31:02Z" };
const jsonPretty = (o) => JSON.stringify(o, null, 2).split("\n").map((l) => `<span class="l">${esc(l).replace(/^(\s*)"([^"]+)":/, '$1<span class="j-key">"$2"</span><span class="j-p">:</span>').replace(/: "([^"]*)"/, ': <span class="j-str">"$1"</span>').replace(/: (-?\d[\d.]*|true|false|null)(,?)$/, ': <span class="j-num">$1</span>$2')}</span>`).join("");
// [state, key, type, length line, TTL, encoding, what the value pane is called, its body]
const KEYS = {
  hash: ["user:3107", "hash", "12 fields", "", "listpack", "Fields", `
            <div class="res-tools"><span class="muted">Fields in HSCAN order. Double-click a value to change it.</span>${rresActions("k")}</div>
            <div class="as-pane">${rgrid("Fields of user:3107", [["field", "string"], ["value", "string"]], Q2ROWS, 0)}</div>
            <div class="grid-foot"><button type="button" class="btn btn--quiet grid-add" data-edit>${ic("plus")}Add field</button><span>1 to 12 of 12</span><button type="button" class="icon-btn" aria-label="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page" disabled>${ic("chevron-right")}</button></div>`],
  string: ["session:7f3a91c2", "string", "412 bytes", "Expires in 23 min", "embstr", "Value", `
            <div class="res-tools"><span class="muted">Valid JSON, 412 bytes</span><span class="seg" role="group" aria-label="Show the value as"><button type="button" aria-pressed="false" data-as="text">Text</button><button type="button" aria-pressed="true" data-as="json">JSON</button></span><button type="button" class="btn btn--quiet" data-edit title="Change the value  ↵">${ic("pencil")}Edit</button>${rresActions("k")}</div>
            <div class="as-pane" data-as="text" hidden><pre class="code docs str-val" tabindex="0" aria-label="Value of session:7f3a91c2"><span class="l">${esc(JSON.stringify(SESSION))}</span></pre></div>
            <div class="as-pane" data-as="json"><pre class="code docs" tabindex="0" aria-label="Value of session:7f3a91c2, as JSON">${jsonPretty(SESSION)}</pre></div>`],
  list: ["queue:emails", "list", "1,284 items", "", "quicklist", "Items", `
            <div class="res-tools"><span class="muted">Items 0 to 19, from the head</span>${rresActions("k")}</div>
            <div class="as-pane">${rgrid("Items of queue:emails", [["index", "int", true], ["value", "string"]], LIST.map((v, i) => [c.id(i), rcell(v)]), 0)}</div>
            <div class="grid-foot"><span>0 to 19 of 1,284</span><button type="button" class="icon-btn" aria-label="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page">${ic("chevron-right")}</button></div>`],
  set: ["tags:sale", "set", "86 members", "", "listpack", "Members", `
            <div class="res-tools"><span class="muted">Members in SSCAN order. A set has no order of its own.</span>${rresActions("k")}</div>
            <div class="as-pane">${rgrid("Members of tags:sale", [["member", "string"]], SALE.map((m) => [c.text(m)]), 0)}</div>
            <div class="grid-foot"><span>1 to 20 of 86</span><button type="button" class="icon-btn" aria-label="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page">${ic("chevron-right")}</button></div>`],
  zset: ["leaderboard:weekly", "zset", "12,408 members", "Expires in 3 days", "skiplist", "Members", `
            <div class="res-tools"><span class="seg" role="group" aria-label="Order"><button type="button" aria-pressed="true">Score high to low</button><button type="button" aria-pressed="false">Low to high</button></span>${rresActions("k")}</div>
            <div class="as-pane">${rgrid("Members of leaderboard:weekly", [["rank", "int", true], ["member", "string"], ["score", "double", true]], ZSET.map(([m, s], i) => [c.id(i + 1), c.text(m), c.num(s)]), 0)}</div>
            <div class="grid-foot"><span>1 to 20 of 12,408</span><button type="button" class="icon-btn" aria-label="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page">${ic("chevron-right")}</button></div>`],
  stream: ["events:orders", "stream", "2,113,940 entries", "", "stream", "Entries", `
            <div class="res-tools"><span class="muted">Newest first, read with XREVRANGE</span>${rresActions("k")}</div>
            <div class="as-pane">${rgrid("Entries of events:orders", [["id", "stream id"], ["fields", "field value …"]], STREAM.map(([id, f]) => [c.text(id), c.text(f)]), 0)}</div>
            <div class="grid-foot"><span>Newest 20 of 2,113,940</span><button type="button" class="icon-btn" aria-label="Newer" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Older">${ic("chevron-right")}</button></div>`],
};
const KTITLES = { hash: "Fields", string: "Value", list: "Items", set: "Members", zset: "Members", stream: "Entries" };
// The expiry: the TTL in the head is a button; its popover sets it with EXPIRE, or takes it off with PERSIST.
// Both go through the write guard (Expire in Commands to ask about). The time left is not counted down on screen.
const ttlPop = `<span class="menu-anchor rk-ttl-anchor"><button type="button" class="rk-ttl-btn" id="rk-ttl" aria-haspopup="dialog" aria-expanded="false" aria-controls="ttl-pop" title="Change the expiry">${ic("timer")}<span>No expiry</span>${ic("pencil", "rk-ttl-pen")}</button>
            <div class="upd-pop ttl-pop" id="ttl-pop" role="dialog" aria-label="Expiry" hidden>
              <p class="upd-title">Expiry of&nbsp;<code class="ttl-key" data-rk-name>user:3107</code></p>
              <label class="check"><input type="radio" name="ttl" value="none" id="ttl-none">No expiry</label>
              <div class="ttl-in"><label class="check"><input type="radio" name="ttl" value="in" id="ttl-on" checked>Expires in</label><input class="field" id="ttl-n" inputmode="numeric" value="30" aria-label="How long"><span class="select-wrap"><select class="field" id="ttl-u" aria-label="Unit"><option value="1">seconds</option><option value="60">minutes</option><option value="3600">hours</option><option value="86400" selected>days</option></select>${ic("chevron-down", "select-chev")}</span></div>
              <p class="upd-sub mono" id="ttl-cmd">EXPIRE user:3107 2592000</p>
              <div class="ttl-actions"><button type="button" class="btn" id="ttl-cancel">Cancel</button><button type="button" class="btn btn--primary" id="ttl-set">Set expiry</button></div>
            </div></span>`;
// Editing a hash: the grid's own editing, as on a table. Double-click (or ↵) a value to change it; ⌘⌫ marks a field
// to delete; Add field adds a row. Changed cells are green, a deleted field red and struck through, until Save
// writes them all at once (HSET, HDEL in one MULTI) or Revert drops them.
const editCell = (td) => td.replace(/^<td( class="([^"]*)")?/, (m, a, cls) => `<td class="${cls ? cls + " " : ""}cell-edit"`);
const HASH_EDIT_ROWS = USER.map(([f, v], i) => {
  const del = f === "phone", changed = f === "city";
  const cells = [c.text(f), changed ? editCell(c.text("Kyoto")) : rcell(v)];
  return tr(i + 1, cells, changed).replace("<tr", `<tr${del ? ' class="row-del"' : ""}`);
}).concat(`<tr class="row-edit row-new">${editCell(c.text("tier"))}${editCell(c.text("gold"))}</tr>`).join("\n");
const hashEdit = `
            <div class="res-tools"><span class="muted">Fields in HSCAN order</span><div class="edit-bar" role="group" aria-label="Unsaved changes"><span class="edit-n">3 changes</span><button type="button" class="btn btn--primary" id="hash-save" title="Write the changes at once  ⌘S">Save</button><button type="button" class="btn" data-revert title="Discard the changes">Discard</button></div>${rresActions("ke")}</div>
            <div class="as-pane"><div class="grid-wrap" tabindex="0" aria-label="Fields of user:3107, edited"><table class="grid"><thead><tr>${ROWHEAD}${th("field", "string")}${th("value", "string")}</tr></thead><tbody>
${HASH_EDIT_ROWS}
            </tbody></table></div>${inspector("value", "string", 5, "Kyoto")}</div>
            <div class="grid-foot"><button type="button" class="btn btn--quiet grid-add">${ic("plus")}Add field</button><span class="edit-what">city changed · phone deleted · tier added</span><span>1 to 12 of 12</span><button type="button" class="icon-btn" aria-label="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" aria-label="Next page" disabled>${ic("chevron-right")}</button></div>`;
// Editing a string: the value in a text box, JSON pretty when it was JSON. Save writes SET … KEEPTTL, so the
// expiry stays. Text that stopped being JSON is said, and can still be saved.
const SESSION_EDIT = JSON.stringify({ ...SESSION, roles: ["customer", "vip", "beta"] }, null, 2);
const stringEdit = `
            <div class="res-tools"><span class="muted str-check">Valid JSON, 421 bytes</span><div class="edit-bar" role="group" aria-label="Unsaved changes"><span class="edit-n">Changed</span><button type="button" class="btn btn--primary" id="str-save" title="Write it with SET  ⌘S">Save</button><button type="button" class="btn" data-revert title="Drop the change">Discard</button></div></div>
            <textarea class="str-edit" spellcheck="false" aria-label="Value of session:7f3a91c2">${esc(SESSION_EDIT)}</textarea>
            <p class="help str-note">Save writes it with SET … KEEPTTL, so its expiry stays. Format keeps JSON two spaces deep.</p>`;

pages["key.html"] = page({
  title: "ypacapy preview, key",
  desc: "Design preview of a Redis key in ypacapy: its type, length and TTL, and one page of its value drawn for its type.",
  barHtml: bar("key", [["hash", "Hash"], ["string", "String, JSON"], ["list", "List"], ["set", "Set"], ["zset", "Sorted set"], ["stream", "Stream"], ["match", "Field pattern"], ["no-match", "Pattern matches nothing"], ["gone", "Key gone"], ["loading", "Loading"], ["info", "Info"], ["info-loading", "Info, reading"], ["edit-hash", "Editing fields"], ["save-hash", "Save: Low asks"], ["edit-string", "Editing a string"], ["save-string", "Save string: Low asks"], ["ttl", "Change expiry"], ["ttl-set", "Set expiry: Low asks"], ["delete-key", "Delete key"], ["long-key", "Long key name"]]),
  body: app({ current: RCONN, conns: RCONNS, side: redisSide("user:3107") + redisHistory + savedSide, overlay: rInfoDlg + rguardDialogs, work: `${rtabs("key", ["key"])}
      <div class="work-body">
        <div class="rk-bar" role="group" aria-label="Key">
          <div class="rk-id"><span id="rk-type">${rtype("hash")}</span><h2 class="rk-name" id="rk-name" title="user:3107"><span class="rk-head">user:3107</span><span class="rk-tail"></span></h2><button type="button" class="icon-btn" title="Copy the key name" aria-label="Copy the key name">${ic("copy")}</button></div>
          <div class="mq-actions"><button type="button" class="btn btn--quiet" data-info-open title="Info" aria-label="Info">${ic("info")}<span class="btn-label">Info</span></button><button type="button" class="btn btn--quiet" id="rk-console" data-href="./redis.html?show=hgetall" title="Open a query tab with the command that reads this key" aria-label="Open as a query">${ic("square-code")}<span class="btn-label">Open as a query</span></button><button type="button" class="btn" id="rk-refresh" title="Read this page again  ⌘R" aria-label="Refresh">${ic("refresh-cw")}<span class="btn-label">Refresh</span></button><button type="button" class="icon-btn icon-btn--outline rk-del" id="rk-del" title="Delete key…" aria-label="Delete key">${ic("shredder")}</button></div>
          <div class="rk-meta"><span id="rk-len">12 fields</span>${ttlPop}<span id="rk-enc" title="OBJECT ENCODING">listpack</span><span class="rk-db">db0</span></div>
          <div class="mq-row" id="rk-match-row">
            <label class="mq-field"><span class="mq-k">match</span><input class="mq-in" id="rk-match" placeholder="*" spellcheck="false" autocomplete="off" aria-describedby="rk-match-h"></label>
          </div>
          <p class="help rk-match-h" id="rk-match-h">A pattern for HSCAN: * any text, ? one character. Enter reads again.</p>
        </div>
        <section class="response" aria-label="Value">
          <nav class="subtabs" aria-label="Key">
            <button type="button" class="subtab" aria-pressed="true"><span id="rk-what">Fields</span><span class="n" id="rk-n">12</span></button>
            <span class="push meta"><span class="dim" id="rk-ms">2&nbsp;ms</span></span>
          </nav>
${Object.entries(KEYS).map(([k, [, , , , , , body]]) => `          <div class="state" data-when="full" data-key-state="${k}"${k === "hash" ? "" : " hidden"}>${body}
          </div>`).join("\n")}
          <div class="state" data-when="full" data-key-state="hash-edit" hidden>${hashEdit}
          </div>
          <div class="state" data-when="full" data-key-state="string-edit" hidden>${stringEdit}
          </div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Reading <span data-rk-name>user:3107</span></strong><span>${RCONN}, db0</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "match", icon: "search-x", title: `No field in ${ob("user:3107")} matches ${qcLive("rk-empty-q", "rk-clear", "Clear the pattern", "addr*")}` })}</div>
          <div class="state" data-when="gone" hidden><div class="error-box">
            <strong>user:3107 is gone</strong>
            <span class="hint-line">It expired or was deleted after the sidebar read it.</span>
<pre class="db-says"><span class="bad">TYPE user:3107 → none</span></pre>
            <div class="actions"><button type="button" class="btn" id="rk-close">Close this tab</button></div>
          </div></div>
        </section>
      </div>` }),
  script: `window.RKEYS = ${JSON.stringify(Object.fromEntries(Object.entries(KEYS).map(([k, [key, type, len, ttl, enc]]) => [k, { key, type, len, ttl, enc, what: KTITLES[k], badge: rtype(type) }])))};\n` + js("page-redis-tree.js") + js("page-key.js") + js("page-mongo-info.js"),
});

// ---------- Modals: every dialog the app opens, on one page ----------
// A gallery, not a screen: each dialog sits open on its own dimmed stage, grouped by where it lives in src/.
// Dialogs the other pages already draw are taken from their markup (one source); the Shell asks (confirm, prompt,
// Save query, the write guard) are drawn here from src/components/Modals.tsx, with the app's own words.
const grabDiv = (html, marker) => {
  const at = html.indexOf(marker);
  if (at < 0) throw new Error(`modals: no ${marker}`);
  const start = html.lastIndexOf("<div", at), re = /<div\b|<\/div>/g;
  re.lastIndex = start;
  for (let depth = 0, m; (m = re.exec(html)); ) if (!(depth += m[0] === "</div>" ? -1 : 1)) return html.slice(start, re.lastIndex);
  throw new Error(`modals: ${marker} never closes`);
};
// open on its stage: the root loses hidden, its id and its close-to-page link
const opened = (b) => b.replace(/^<div class="(backdrop[^"]*)"[^>]*>/, '<div class="$1">');
const grab = (html, marker) => opened(grabDiv(html, marker));
const mShell = (title, inner, cls = "") => `<div class="backdrop"><div class="dialog${cls}" role="dialog" aria-modal="true" aria-label="${title}"><h2>${title}</h2>${inner}</div></div>`;
const mFinal = (t) => `<p class="guard-final">${ic("shredder")}<span>${t}</span></p>`;
const mBtn = (label, cls = "", icon = "") => `<button type="button" class="btn${cls ? " " + cls : ""}">${icon ? ic(icon) : ""}${label}</button>`;
// Modals.tsx "confirm": the message, the shredder line when final, Cancel, the alt, the red action
const mConfirm = ({ title, message, label = "Delete", final, alt }) => mShell(title, `
      <p>${message}</p>${final ? mFinal("It cannot be undone.") : ""}
      <footer>${mBtn("Cancel")}${alt ? mBtn(alt) : ""}${mBtn(label, "btn--danger", final ? "shredder" : "")}</footer>`);
// Modals.tsx "prompt": one field, OK
const mPrompt = ({ title, label, value = "", ph = "" }) => mShell(title, `
      <form><label>${label}<input class="field" value="${esc(value)}"${ph ? ` placeholder="${ph}"` : ""} autocomplete="off" spellcheck="false"></label>
      <footer>${mBtn("Cancel")}<button type="submit" class="btn btn--primary">OK</button></footer></form>`);
const mSave = mShell("Save query", `
      <form><label>Name<input class="field" value="Refunds by customer" autocomplete="off" spellcheck="false"></label>
      <label>Folder<input class="field" placeholder="None" value="Reports" autocomplete="off" spellcheck="false"></label>
      <p class="help">Kept in ~/.config/ypacapy/ypacapy.db</p>
      <footer>${mBtn("Cancel")}<button type="submit" class="btn btn--primary">Save</button></footer></form>`);
// Modals.tsx GuardModal, field for field: what it changes, the kinds, the exact command (a write Capy built), warnings,
// the passphrase (Strict), the shredder line, the error, then Touch ID, Cancel, the alt and Run
const WARN = {
  limit: "It can return up to <strong>5,000</strong> rows, more than 100.",
  added: "It can return up to <strong>1,000</strong> rows, the row limit Capy tacks on, more than 100.",
  nolimit: "Nothing limits how many rows it returns, so more than 100 can come back.",
  updateAll: 'This <code class="stmt">UPDATE</code> has no <code class="stmt">WHERE</code>, so it changes every row of its table.',
};
const mGuard = ({ conn = "shop_prod", verify, help, kinds = [], cmd, warns = [], final, error, touch, alt, label = "Run", safe }) => mShell(verify ? "Enter the passphrase to run this" : `Run this on ${conn}?`, `
      <form>${help ? `<p class="help">${help}</p>` : ""}${kinds.length ? `<div class="guard-kinds">${kinds.map((k) => `<code class="stmt">${k}</code>`).join("")}</div>` : ""}${cmd ? `<pre class="db-says guard-cmd">${esc(cmd)}</pre>` : ""}${warns.map((w) => `
      <p class="guard-warn">${ic("triangle-alert")}<span>${WARN[w]}</span></p>`).join("")}${verify ? `
      <label>Passphrase<input class="field" type="password" value="${error ? "hunter22" : ""}" autocomplete="off"${error ? ' aria-invalid="true"' : ""}></label>` : ""}${final ? mFinal("It can't be undone. Capy keeps no copy of what it shreds or overwrites. Gone is gone.") : ""}${error ? `
      <p class="help err" role="alert">${error}</p>` : ""}${warns.length ? `<p class="help guard-warn-off">Turn ${warns.length > 1 ? "these warnings" : "this warning"} off in Settings › Connection › Security.</p>` : ""}
      <footer>${verify && touch ? mBtn("Use Touch ID", "", "fingerprint") : ""}${mBtn("Cancel")}${alt ? mBtn(alt) : ""}<button type="submit" class="btn ${safe && !final ? "btn--primary" : "btn--danger"}">${final ? ic("shredder") : ""}${label}</button></footer></form>`);
const CHANGES = (conn = "shop_prod") => `It changes data or structure on ${conn}:`;
const MONGO_ID = 'ObjectId("6735a1c2e4b0f81d2c9a4417")';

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
const aIco = (icon) => `<span class="ask-subject-ico">${ic(icon)}</span>`;
const aTile = (engine, n) => `<span class="proj-tile ask-tile" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engIco(engine, 18)}</span>`;
const aSubject = (lead, name, meta, mono) => `
    <div class="ask-subject">${lead}<span class="ask-subject-text"><strong>${name}</strong>${meta ? `<small${mono ? ' class="mono"' : ""}>${meta}</small>` : ""}</span></div>`;
const aEffects = (rows) => `
    <ul class="auth-scope auth-effects">${rows.map(([k, icon, strong, rest]) => `<li class="auth-effect--${k}">${ic(icon)}<span><strong>${strong}</strong> ${rest}</span></li>`).join("")}</ul>`;
const aAlt = (icon, label) => `
      <div class="auth-or" aria-hidden="true"><span>or</span></div><button type="button" class="btn auth-btn ask-alt">${ic(icon)}${label}</button>`;
const aWell = (label, icon, value = "", ph = "") => `
      <label class="auth-field">${label}<span class="auth-input ask-input">${ic(icon)}<input class="field" value="${esc(value)}"${ph ? ` placeholder="${ph}"` : ""} autocomplete="off" spellcheck="false"></span></label>`;
// a confirm: the head, what it acts on, the effects, the shredder line, an alt under "or", Cancel and the action
const aConfirm = ({ tone, icon, title, sub, subject = "", effects, final, alt, label, btnIcon }) => aShell(title, `${aHead(tone, icon, title, sub)}${subject}${effects ? aEffects(effects) : ""}
    <form>${final ? aFinal(final === true ? undefined : final) : ""}${alt ? aAlt(...alt) : ""}${aActions(aBtn("danger", final ? "shredder" : btnIcon, label))}
    </form>`);
const aPrompt = ({ icon, title, sub, wells, label, btnIcon }) => aShell(title, `${aHead("", icon, title, sub)}
    <form>${wells.join("")}${aActions(aBtn("primary", btnIcon, label))}
    </form>`);
// the write guard: why, the statements and the exact command in one card, warnings as amber rows, the passphrase well
const aGuard = ({ conn = "shop_prod", tone = "warn", icon = "shield", sub, kinds = [], cmd, warns = [], final, verify, error, touch, alt, label = "Run", safe }) => {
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
const SHOP = aTile("postgres", 6), CHANGED = (conn = "shop_prod") => `It changes data or structure on ${conn}.`;
const NEXT = {
  "remove-conn": aConfirm({ tone: "danger", icon: "unplug", title: "Remove shop_prod?", sub: "Capy wipes it from this Mac.", subject: aSubject(SHOP, "shop_prod", "localhost:5432 / shop"), label: "Remove", final: "It can't be undone. To get it back, add it again with its password.",
    effects: [["off", "unplug", "The connection and its keychain password", "go"], ["off", "history", "Its query history", "goes"], ["keep", "bookmark", "Saved queries", "stay"], ["keep", "database", "The database", "isn't touched"]] }),
  "remove-sqlite": aConfirm({ tone: "danger", icon: "unplug", title: "Remove analytics.sqlite?", sub: "Capy wipes it from this Mac.", subject: aSubject(aTile("sqlite", 2), "analytics.sqlite", "~/data/analytics.sqlite", true), label: "Remove", final: true,
    effects: [["off", "unplug", "The connection", "goes"], ["off", "history", "Its query history", "goes"], ["keep", "bookmark", "Saved queries", "stay"], ["keep", "hard-drive", "The database file", "stays put"]] }),
  "clear-history": aConfirm({ tone: "danger", icon: "history", title: "Clear shop_prod history?", sub: "Capy deletes every query run on shop_prod from ypacapy.db.", label: "Clear", final: true,
    effects: [["keep", "history", "Other connections' history", "stays"], ["keep", "bookmark", "Saved queries", "stay"]] }),
  "delete-saved": aConfirm({ tone: "danger", icon: "bookmark", title: "Delete Refunds by customer?", sub: "Capy deletes it from ypacapy.db.", subject: aSubject(aIco("square-code"), "Refunds by customer", "Saved queries / Reports"), final: true, label: "Delete" }),
  "close-query": aConfirm({ tone: "warn", icon: "square-code", title: "Close Query 3?", sub: "Its text isn't saved anywhere. Close it and it's gone.", subject: aSubject(aIco("square-code"), "Query 3", "select c.email, count(*) as refunds from customers c …", true), label: "Close", btnIcon: "x" }),
  "close-saved": aConfirm({ tone: "warn", icon: "square-code", title: "Close Refunds by customer?", sub: "You lose its changes since the last save.", subject: aSubject(aIco("square-code"), "Refunds by customer", "Saved queries / Reports"), label: "Close", btnIcon: "x" }),
  "close-diagram": aConfirm({ tone: "warn", icon: "network", title: "Close public?", sub: "You lose its changes since the last save. Show diagram brings back the saved one.", subject: aSubject(aIco("network"), "public", "shop_prod · 3 tables drawn"), alt: ["save", "Save and close"], label: "Close", btnIcon: "x" }),
  "close-edits": aConfirm({ tone: "warn", icon: "table-2", title: "Close orders?", sub: "You lose 3 unsaved changes to its rows.", subject: aSubject(aIco("table-2"), "public.orders", "3 unsaved changes"), label: "Close", btnIcon: "x" }),
  "discard-edits": aConfirm({ tone: "warn", icon: "undo-2", title: "Discard 3 unsaved changes?", sub: "Running again reloads the rows from shop_prod. Save first to keep your changes.", subject: aSubject(aIco("table-2"), "public.orders", "3 unsaved changes"), label: "Discard", btnIcon: "undo-2" }),
  "save-query": aPrompt({ icon: "save", title: "Save query", sub: "Capy keeps it in ypacapy.db, on this Mac.", wells: [aWell("Name", "square-code", "Refunds by customer"), aWell("Folder", "folder", "Reports", "None")], label: "Save", btnIcon: "save" }),
  "rename-query": aPrompt({ icon: "pencil", title: "Rename query", sub: "The name shows on its tab.", wells: [aWell("Name", "square-code", "Query 3")], label: "Rename" }),
  "rename-saved": aPrompt({ icon: "pencil", title: "Rename saved query", sub: "Only the name changes. The SQL stays as it is.", wells: [aWell("Name", "bookmark", "Refunds by customer")], label: "Rename" }),
  "new-group": aPrompt({ icon: "folder-plus", title: "Move shop_prod to a new group", sub: "Capy makes the group and moves shop_prod into it.", wells: [aWell("Group name", "folder", "", "Production")], label: "Move", btnIcon: "folder-input" }),
  "g-delete": aGuard({ tone: "danger", icon: "shredder", sub: CHANGED(), kinds: ["DELETE"], final: true }),
  "g-alter": aGuard({ sub: CHANGED(), kinds: ["ALTER"] }),
  "g-several": aGuard({ tone: "danger", icon: "shredder", sub: CHANGED(), kinds: ["INSERT", "UPDATE", "DROP"], final: true }),
  "g-unreadable": aGuard({ icon: "circle-alert", sub: "Capy couldn't tell what this SQL does, so it asks first." }),
  "g-limit": aGuard({ icon: "triangle-alert", sub: "It's a read, but it can bring back a lot of rows.", warns: ["limit"] }),
  "g-added": aGuard({ icon: "triangle-alert", sub: "It's a read, but it can bring back a lot of rows.", warns: ["added"] }),
  "g-nolimit": aGuard({ icon: "triangle-alert", sub: "It's a read, but it can bring back a lot of rows.", warns: ["nolimit"] }),
  "g-update-all": aGuard({ tone: "danger", icon: "shredder", sub: CHANGED(), kinds: ["UPDATE"], warns: ["updateAll"], final: true }),
  "g-strict": aGuard({ verify: true, sub: CHANGED(), kinds: ["DROP"], final: true, touch: true }),
  "g-strict-wrong": aGuard({ verify: true, sub: CHANGED(), kinds: ["DELETE"], final: true, error: "That passphrase is not right." }),
  "g-mongo-delete": aGuard({ conn: MCONN, tone: "danger", icon: "shredder", sub: "It deletes 1 document from orders.", kinds: ["deleteOne"], cmd: `db.orders.deleteOne(\n  { _id: ${MONGO_ID} }\n)`, label: "Delete", final: true }),
  "g-mongo-update": aGuard({ conn: MCONN, icon: "pencil", sub: "It changes 1 document in orders.", kinds: ["updateOne"], cmd: `db.orders.updateOne(\n  { _id: ${MONGO_ID} },\n  { $set: { status: "shipped" } }\n)`, label: "Update" }),
  "g-mongo-insert": aGuard({ conn: MCONN, tone: "", icon: "circle-plus", sub: "It adds 1 document to orders.", kinds: ["insertOne"], cmd: `db.orders.insertOne({\n  customer_id: 3107,\n  status: "paid",\n  total: 129.9\n})`, label: "Insert", safe: true }),
  "g-redis-del": aGuard({ conn: RCONN, tone: "danger", icon: "shredder", sub: CHANGED(RCONN), kinds: ["DEL"], final: true }),
  "g-redis-keys": aGuard({ conn: RCONN, icon: "timer", sub: `It reads every key in the database, and ${RCONN} answers no one else until it's done.`, kinds: ["KEYS"], alt: ["search", "Use SCAN instead"], label: "Run KEYS" }),
};

// ---------- Elasticsearch and OpenSearch: the Dev Tools console and an index tab ----------
// One engine family over plain HTTP: Elasticsearch 7 to 9 and OpenSearch 1 to 3. The shell is the same; what changes:
// the tree is indices, data streams and aliases (hidden and system indices behind a toggle); the editor takes Kibana
// Dev Tools requests (a method line, then a JSON body); a search's hits are documents, shown as JSON or a table, and
// any response can be read whole. Nothing heavy runs on its own: each tree section is one catalog call when it opens
// (_cat/indices, _data_stream, _cat/aliases), counts are _cat's docs.count, marked "~" (it counts nested documents
// and trails writes until a refresh), an index opens with size 20, no sort and track_total_hits off, and Mapping and
// Settings are GET _mapping and GET _settings.
const ELCONN = "logs_prod";
const ELCONNS = [CONNS[0], [ELCONN, "server", 7, "elasticsearch"]];
const EL_EST = "docs.count from _cat/indices. It counts nested documents too, and trails writes until a refresh";

// orders, as the index holds them: _id is the order's own key, dates are strings, items are nested
const ELDOCS = Array.from({ length: 20 }, (_, i) => {
  const [email, name, , country] = PEOPLE[i % 12], day = 1 + Math.floor(i * 0.7), h = (2 + i * 7) % 24, m = (11 + i * 13) % 60;
  return {
    _id: `ord-${10482 - i}`,
    order_id: 10482 - i,
    status: ST[i % 10],
    total: [4820, 129.9, 642.75, 88, 1499, 35.5, 210, 979, 64.2, 312.4][i % 10],
    currency: i % 4 === 3 ? "SGD" : "USD",
    customer: { email, name, country },
    items: [{ sku: ["TEE-M-BLK", "MUG-12", "CAP-OS", "SOCK-3P"][i % 4], qty: 1 + (i % 3) }, ...(i % 3 === 0 ? [{ sku: "GIFT-WRAP", qty: 1 }] : [])],
    tags: i % 3 === 0 ? ["gift"] : i % 3 === 1 ? [] : ["fall10", "app"],
    created_at: `2026-11-${p2(day)}T${p2(h)}:${p2(m)}:00Z`,
  };
});
// Query 1: orders of 500 or more, biggest first
const ELBIG = ELDOCS.filter((d) => d.total >= 500).sort((a, b) => b.total - a.total);
// Query 2: revenue per day, a date_histogram with a sum in each bucket
const ELBUCKETS = Array.from({ length: 10 }, (_, i) => ({ key_as_string: `2026-11-${p2(7 + i)}`, doc_count: [412, 388, 455, 501, 362, 298, 610, 574, 433, 397][i], revenue: [48210.5, 44102.25, 52990, 61204.75, 40388.1, 33120.4, 75402, 69871.35, 50110.8, 46002.6][i] }));
// the JSON cards and the table read source as-is; strings print as JSON prints them, in double quotes
const eljdocs = (label, docs) => jdocs(label, docs).replace(/(<span class="j-str">)'(<span class="jv-ed">[^<]*<\/span>)'(<\/span>)/g, '$1"$2"$3')
  .replace(/<span class="jv-peek">[^<]*<\/span>/g, (m) => m.replace(/'([^']*)'/g, '"$1"'));

// Dev Tools in the editor, coloured: # and // comments, the method in its HTTP colour, the path, its query string,
// then the JSON body: keys, strings, numbers, true, false, null
const EL_METHOD = /^(GET|POST|PUT|DELETE|HEAD)(\s+)(\S*)(.*)$/;
const hlEl = (line) => {
  if (/^\s*(#|\/\/)/.test(line)) return `<span class="q-c">${esc(line)}</span>`;
  const mm = line.match(EL_METHOD);
  if (mm) {
    const [path, qs = ""] = mm[3].split(/(?=\?)/);
    return `<span class="el-m el-m-${mm[1].toLowerCase()}">${mm[1]}</span>${mm[2]}<span class="q-tb">${esc(path)}</span>${qs ? `<span class="q-f">${esc(qs)}</span>` : ""}${esc(mm[4])}`;
  }
  const ind = line.match(/^ */)[0], body = line.slice(ind.length);
  let out = "", at = 0;
  for (const m of body.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g)) {
    out += esc(body.slice(at, m.index)); at = m.index + m[0].length;
    out += m[1] ? (m[2] ? `<span class="j-key">${esc(m[1])}</span>${m[2]}` : `<span class="q-s">${esc(m[1])}</span>`) : m[3] ? `<span class="q-k">${m[3]}</span>` : `<span class="q-n">${m[4]}</span>`;
  }
  return (ind ? `<span class="ind">${ind}</span>` : "") + out + esc(body.slice(at));
};
const elLines = (src, cur = -1) => { const lines = src.split("\n"); return lines.map((l, i) => `<span class="l${i === (cur < 0 ? lines.length - 1 : cur) ? " cur" : ""}">${hlEl(l)}</span>`).join(""); };
const elq = (id, n, src, cur = -1, hidden = true, extra = "") => `<pre class="code" id="code-${id}" tabindex="0" aria-label="Request editor, Query ${n}"${hidden ? " hidden" : ""}${extra}>${elLines(src, cur)}</pre>`;
const ELQ1 = `# Orders of 500 or more, biggest first
GET orders/_search
{
  "query": { "range": { "total": { "gte": 500 } } },
  "sort": [{ "total": "desc" }],
  "size": 20
}`;
const ELQ2 = `# Revenue per day, last ten days
GET orders/_search
{
  "size": 0,
  "query": { "range": { "created_at": { "gte": "now-10d/d" } } },
  "aggs": {
    "by_day": {
      "date_histogram": { "field": "created_at", "calendar_interval": "day" },
      "aggs": { "revenue": { "sum": { "field": "total" } } }
    }
  }
}`;
const ELQ3 = `GET customers/_search
{
  "query": {
    "match_phrse": { "customer.name": "mei tanaka" }
  }
}`;
const ELQ4 = `# Orders from before 2025 moved to cold storage
POST orders/_delete_by_query
{
  "query": { "range": { "created_at": { "lt": "2025-01-01" } } }
}`;
const ELQ5 = `GET _cat/indices?v&h=health,index,pri,rep,docs.count,store.size&s=store.size:desc`;

// the tree: Indices, Data streams and Aliases, each read when it opens. logs-2026.12.* folds daily indices into one row.
// Hidden and system indices (a leading dot) stay out until Show hidden; health shows only when it isn't green.
const ELIDX = [["orders", "48k", "48,213", "34.2mb", "green"], ["customers", "3.2k", "3,207", "2.1mb", "yellow"], ["products", "640", "640", "412kb", "green"]];
const ELLOGS = [["logs-2026.12.01", "1.9M", "1,904,118", "1.1gb"], ["logs-2026.12.02", "2.0M", "1,987,402", "1.2gb"], ["logs-2026.12.03", "1.1M", "1,120,377", "688mb"]];
const ELHIDDEN = [[".kibana_8.15.1", "1.3k"], [".security-7", "212"], [".tasks", "18"], [".ds-logs-app-default-2026.12.03-000014", "406k"]];
const elHealth = (h) => (h === "green" ? "" : `<span class="el-health" data-h="${h}" title="${h === "yellow" ? "1 replica shard isn't assigned. Every primary is, so reads and writes work" : "A primary shard isn't assigned"}">${h}</span>`);
const elItem = (key, icon, name, est, current, href, indent, extra = "") => `        <div class="row" style="--indent:${indent}px" data-path="${key}"${current ? ' aria-current="page"' : ""}><button type="button" class="row-main"${href ? ` data-href="${href}"` : ""}>${ic(icon, "kind")}<span class="name">${name}</span>${extra}${est ? `<span class="count est" title="${EL_EST}">~${est}</span>` : ""}</button>${more(name)}</div>`;
const elSide = (current) => `
    <aside class="sidebar" data-side="schema">
      <div class="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide"></div>
      <div class="side-head"><h2>Indices</h2></div>
      <div class="side-tools">
        <div class="search">${ic("search")}<input class="field" id="tree-filter" placeholder="Filter indices" aria-label="Filter indices, data streams and aliases" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--outline el-hidden" id="el-hidden" aria-pressed="false" title="Show hidden and system indices" aria-label="Show hidden and system indices">${ic("eye-off")}</button>
        <button type="button" class="icon-btn icon-btn--outline" title="Read the tree again" aria-label="Refresh indices">${ic("refresh-cw")}</button>
      </div>
      <div class="tree" id="tree">
${group("idx", "Indices", ELIDX.length + 1, 0, true, false)}
${ELIDX.map(([n, e, , , h]) => elItem(`idx/${n}`, "braces", n, e, current === n, n === "orders" ? "./esindex.html" : "", 24, elHealth(h))).join("\n")}
${group("idx/logs", "logs-2026.12.*", ELLOGS.length, 16, false)}
${ELLOGS.map(([n, e]) => elItem(`idx/logs/${n}`, "braces", n, e, false, "", 40).replace('class="row"', 'class="row" hidden')).join("\n")}
${ELHIDDEN.map(([n, e]) => elItem(`idx/${n}`, "braces", n, e, false, "", 24).replace('class="row"', 'class="row" data-hidden-index hidden')).join("\n")}
${group("ds", "Data streams", 2, 0, true, false)}
${elItem("ds/logs-app-default", "activity", "logs-app-default", "5.0M", false, "", 24)}
${elItem("ds/metrics-system-default", "activity", "metrics-system-default", "812k", false, "", 24)}
${group("alias", "Aliases", 2, 0, true, false)}
${elItem("alias/orders_current", "link", "orders_current", "", false, "./esindex.html", 24, '<span class="el-alias-to" title="orders_current points to orders">orders</span>')}
${elItem("alias/logs_recent", "link", "logs_recent", "", false, "", 24, '<span class="el-alias-to" title="logs_recent points to 3 indices">3 indices</span>')}
        ${esTree("Searches the indices, data streams and aliases read so far. Hidden ones too, once Show hidden is on.")}
        <div class="menu row-menu" id="row-menu" role="menu" aria-label="Index actions" hidden>
          <button type="button" role="menuitem">${ic("braces")}Open documents</button>
          <button type="button" role="menuitem">${ic("square-code")}New request on this index</button>
          <button type="button" role="menuitem" data-href="./esindex.html?show=mapping">${ic("list-tree")}Mapping</button>
          <button type="button" role="menuitem" data-href="./esindex.html?show=settings">${ic("settings-2")}Settings</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <hr>
          <button type="button" role="menuitem" class="danger">${ic("shredder")}Delete index…</button>
        </div>
      </div>
      <div class="side-foot"><div class="scan-more el-cluster" title="From _cluster/health, read when ypacapy connected at 10:02"><span>Cluster logs-prod is green, 3 nodes</span></div></div>
    </aside>`;
const elhrow = (src, time, status, cls) => `        <div class="row"><button type="button" class="row-main" title="${ELCONN}&#10;${esc(src)}"><span class="name hq">${esc(src)}</span><span class="htime">${time}</span><span class="hstatus ${cls}">${status}</span></button></div>`;
const elHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${ELCONN} history" aria-label="Search ${ELCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${elhrow('GET orders/_search { "query": { "range": { "total": { "gte": 500 } } } }', "10:04", "8", "rows")}
${elhrow('GET customers/_search { "query": { "match_phrse": … } }', "09:59", "400", "fail")}
${elhrow("GET _cat/indices?v&s=store.size:desc", "09:41", "200", "rows")}
        <div class="day">Yesterday</div>
${elhrow('POST orders/_update_by_query { "script": … }', "17:20", "1,204", "rows")}
${elhrow("GET _cluster/health", "16:02", "200", "rows")}
      </div>
    </aside>`;

const ELTABS = [["orders", "braces", "orders", "./esindex.html"], ["q1", "square-code", "Query 1", "./elastic.html"], ["q2", "square-code", "Query 2", "./elastic.html?show=aggs"], ["q3", "square-code", "Query 3", "./elastic.html?show=error"], ["q4", "square-code", "Query 4", "./elastic.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./elastic.html?show=cat"]];
const eltabs = (active, local) => tabsbar(active, local, { tabs: ELTABS, pinned: ["orders"], conn: ELCONN }).replace(/Every statement runs/g, "Every request runs").replace(/the picked statements/g, "the picked requests");
const ELFORMATS = ["JSON", "NDJSON for _bulk", "CSV", "Markdown table"];
const elresActions = (id) => resActions(id).replace(/<p class="menu-note">(Copy|Export) as<\/p>.*?<\/div>/g, (m, k) => `<p class="menu-note">${k} as</p>${ELFORMATS.map((x) => `<button type="button" role="menuitem">${x}</button>`).join("")}</div>`);
// JSON (the hits as documents) first, then Table; Response is the whole body as the server sent it
const elasSeg = `<span class="seg seg--lead" role="group" aria-label="Show the response as"><button type="button" aria-pressed="true" data-as="json">${ic("braces")}JSON</button><button type="button" aria-pressed="false" data-as="table">${ic("table-2")}Table</button><button type="button" aria-pressed="false" data-as="raw">${ic("file-code")}Response</button></span>`;
// the write guard in Ask.tsx's shape (GuardAsk), as the Modals page draws it: the kind and the exact request in one
// card, the shredder line, the passphrase well and Touch ID at Strict. Here with ids, so the page can open and close them.
const EL_DBQ = `POST orders/_delete_by_query\n{\n  "query": {\n    "range": {\n      "created_at": { "lt": "2025-01-01" }\n    }\n  }\n}`;
const elAsk = (id, o) => aGuard({ conn: ELCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const EL_ASK = { sub: "It deletes documents in orders.", kinds: ["_delete_by_query"], cmd: EL_DBQ, label: "Delete", final: true };
const elguardDialogs = elAsk("guard-confirm-dlg", { tone: "danger", icon: "shredder", ...EL_ASK }) + elAsk("guard-pass-dlg", { verify: true, touch: true, ...EL_ASK });
// on the Modals page with the other engines' asks: Ask.tsx's shape in NEXT, the plain record in MODAL_GROUPS
Object.assign(NEXT, {
  "g-es-delete": aGuard({ conn: ELCONN, tone: "danger", icon: "shredder", ...EL_ASK }),
  "g-es-drop": aGuard({ conn: ELCONN, tone: "danger", icon: "shredder", sub: "It deletes the index customers and every document in it.", kinds: ["DELETE &lt;index&gt;"], cmd: "DELETE customers", label: "Delete index", final: true }),
  "g-es-other": aGuard({ conn: ELCONN, icon: "circle-alert", sub: "Capy doesn't know this endpoint, so it asks before a POST, PUT or DELETE it can't read.", kinds: ["Any other POST, PUT or DELETE"], cmd: "POST _transform/orders_daily/_reset" }),
});
const elHit = (d, sort) => { const { _id, ...src } = d; return { _index: "orders", _id, _score: null, _source: src, sort: [sort] }; };
const ELRAW1 = { took: 12, timed_out: false, _shards: { total: 3, successful: 3, skipped: 0, failed: 0 }, hits: { total: { value: ELBIG.length, relation: "eq" }, max_score: null, hits: ELBIG.map((d) => elHit(d, d.total)) } };
const ELRAW2 = { took: 31, timed_out: false, _shards: { total: 3, successful: 3, skipped: 0, failed: 0 }, hits: { total: { value: 4430, relation: "eq" }, max_score: null, hits: [] }, aggregations: { by_day: { buckets: ELBUCKETS.map((b) => ({ key_as_string: `${b.key_as_string}T00:00:00.000Z`, key: Date.parse(b.key_as_string), doc_count: b.doc_count, revenue: { value: b.revenue } })) } } };
const ELCAT = [["green", "logs-2026.12.02", "1", "1", "1987402", "1.2gb"], ["green", "logs-2026.12.01", "1", "1", "1904118", "1.1gb"], ["green", "logs-2026.12.03", "1", "1", "1120377", "688mb"], ["green", "orders", "3", "1", "48213", "34.2mb"], ["yellow", "customers", "1", "1", "3207", "2.1mb"], ["green", "products", "1", "1", "640", "412kb"]];
const ELCATH = ["health", "index", "pri", "rep", "docs.count", "store.size"];
const elCatText = () => { const rows = [ELCATH, ...ELCAT], w = ELCATH.map((_, j) => Math.max(...rows.map((r) => r[j].length))); return rows.map((r) => r.map((x, j) => x.padEnd(w[j])).join(" ").trimEnd()); };
const elRawPre = (label, o) => `<pre class="code docs" tabindex="0" aria-label="${label}">${jsonPretty(o)}</pre>`;
const BUCKET_COLS = [["key_as_string", "date"], ["doc_count", "long", true], ["revenue", "sum of total", true]];
const elWork = `${eltabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-elasticsearch">ES</span><strong>${ELCONN}</strong><span class="sep">/</span><span class="ctx-db" title="The cluster's name, from GET /">logs-prod</span></div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Big orders</button><span class="path" id="q-path">Saved queries / Reports</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${elq("q1", 1, ELQ1, 1, false)}
${elq("q2", 2, ELQ2, 1)}
${elq("q3", 3, ELQ3, 3, true, ` data-fixed="${esc(elLines(ELQ3.replace("match_phrse", "match_phrase"), 3))}" data-orig="${esc(elLines(ELQ3, 3))}"`)}
${elq("q4", 4, ELQ4, 1)}
${elq("q5", 5, ELQ5, 0)}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">${ELBIG.length}</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"></span>
            <div class="res-tools sub-tools">${elasSeg}${elresActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-as="json">${eljdocs("Hits of Query 1", ELBIG)}
          </div>
          <div class="state" data-when="full" data-for="q1" data-as="table" hidden>${mgrid("q1", "Hits of Query 1", ELBIG, 0)}
          </div>
          <div class="state" data-when="full" data-for="q1" data-as="raw" hidden>${elRawPre("Response to Query 1", ELRAW1)}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="json" hidden><p class="el-from">Buckets of aggregations.by_day. The search asked for no hits (size 0).</p>${eljdocs("Buckets of Query 2", ELBUCKETS)}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="table" hidden><p class="el-from">Buckets of aggregations.by_day. The search asked for no hits (size 0).</p>${rgrid("Buckets of Query 2", BUCKET_COLS, ELBUCKETS.map((b) => [c.text(b.key_as_string), c.num(b.doc_count), c.num(b.revenue, true)]), 0)}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="raw" hidden>${elRawPre("Response to Query 2", ELRAW2)}
          </div>
          <div class="state" data-when="full" data-for="q5" data-as="table" hidden>${rgrid("Reply to Query 5", ELCATH.map((h) => [h, h === "docs.count" || h === "pri" || h === "rep" ? "number" : "text", h === "docs.count" || h === "pri" || h === "rep"]), ELCAT.map((r) => r.map((x, j) => ([2, 3, 4].includes(j) ? c.num(Number(x)) : c.text(x)))), 0)}
          </div>
          <div class="state" data-when="full" data-for="q5" data-as="raw" hidden><pre class="code docs raw" tabindex="0" aria-label="Response to Query 5, as text">${elCatText().map((l) => `<span class="l">${esc(l)}</span>`).join("")}</pre>
          </div>
          <div class="state" data-when="idle" data-for="q4" hidden>${esRun("rest")}</div>
          <div class="state" data-when="written" hidden>${es({ tone: "done", icon: "circle-check", title: "Deleted 3,120 documents from orders", titleId: "w-title", extra: "<pre class=\"db-says es-says\" id=\"w-raw\">{ \"took\": 842, \"deleted\": 3120, \"batches\": 4, \"version_conflicts\": 0, \"failures\": [] }</pre>" })}</div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${ELCONN}</strong><span>Started 0.4&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button><span class="muted">Cancel closes the request, and a search stops with it. _delete_by_query and _update_by_query go on as a task.</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "empty", icon: "inbox", title: "No hits", line: "The search ran and matched no document." })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>Elasticsearch doesn't know the query match_phrse</strong>
            <span class="hint-line">It turned the request down before reading anything, and suggests match_phrase.</span>
<pre class="db-says"><span class="bad">400 parsing_exception: unknown query [match_phrse] did you mean [match_phrase]?</span>
line 4, col 20</pre>
            <div class="actions"><button type="button" class="btn" id="q3-fix">Use match_phrase and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>${ELCONN} didn't answer</strong>
            <span class="msg">error sending request for url (https://logs-prod.es.ap-southeast-1.aws.found.io:9243/orders/_search): operation timed out</span>
            <span class="hint-line">Elastic Cloud may be restarting a node. A read is safe to send again; ypacapy doesn't resend a write on its own.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" aria-label="Messages"><span class="l" id="msg-1">200 OK, ${ELBIG.length} hits in 12 ms, from ${ELCONN} (Elasticsearch 8.15.1, cluster logs-prod)</span><span class="l" id="msg-2">The request set its own size, so ypacapy sent it as written.</span></pre></div>
        </section>
      </div>`;
pages["elastic.html"] = page({
  title: "ypacapy preview, Elasticsearch",
  desc: "Design preview of an Elasticsearch or OpenSearch connection in ypacapy: Dev Tools requests, hits as documents or a table, the whole response, the index tree, and the write guard on requests that change data.",
  barHtml: bar("elastic", [["results", "Search hits"], ["table", "Hits as a table"], ["raw", "Whole response"], ["aggs", "Aggregation"], ["cat", "_cat as a table"], ["cat-raw", "_cat as text"], ["messages", "Messages"], ["running", "Running"], ["empty", "No hits"], ["error", "400 from the server"], ["lost", "No answer"], ["guard-confirm", "Low: _delete_by_query"], ["guard-pass", "Strict: passphrase"], ["written", "Write result"], ["hidden", "Hidden indices shown"], ["logs-open", "Daily indices opened"], ["row-menu", "Index menu"], ["tree-empty", "Filter, no match"], ["history", "History"]]),
  body: app({ current: ELCONN, conns: ELCONNS, side: elSide("") + elHistory + savedSide, work: elWork, overlay: elguardDialogs }),
  script: js("page-elastic-tree.js") + js("page-elastic.js"),
});

// Index tab: the documents under a query bar, the mapping, the settings. The query box takes the Query DSL's query
// object; empty is match_all. Sort, _source and size sit under Options. Paging is from and size, as far as
// index.max_result_window (10,000) allows; past it the tab says a sort is needed.
const ELMAP = [
  ["order_id", "long", ""], ["status", "keyword", ""], ["total", "scaled_float", "scaling_factor 100"], ["currency", "keyword", ""],
  ["customer", "object", ""], ["customer.email", "keyword", ""], ["customer.name", "text", "standard analyzer, plus customer.name.keyword"], ["customer.country", "keyword", ""],
  ["items", "nested", "each item is a hidden document, counted in docs.count"], ["items.sku", "keyword", ""], ["items.qty", "integer", ""],
  ["tags", "keyword", ""], ["created_at", "date", "strict_date_optional_time||epoch_millis"],
];
const elmqField = (id, label, ph, value, cls = "", extra = "") => mqField(id, label, ph, value, cls, extra);
const elSet = (rows) => `<div class="grid-wrap"><table class="grid"><tbody>${rows.map(([k, v, note]) => `<tr><th scope="row">${k}</th><td${/^[\d.,~]+|^[a-z_.]+$/.test(v) ? ' class="mono"' : ""}>${v}${note ? ` <span class="muted">${note}</span>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
const elStructure = `
          <div class="structure" data-view-of="mapping" hidden>
            <h3>Mapping</h3>
            <p class="fields-note">From GET orders/_mapping: every field the index has, whether or not this page shows it.</p>
            <div class="grid-wrap"><table class="grid"><thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">Details</th></tr></thead><tbody>
${ELMAP.map(([p, t, d]) => `              <tr><td class="fpath">${fieldPath(p)}</td><td class="mono">${t}</td><td>${d}</td></tr>`).join("\n")}
            </tbody></table></div>
          </div>
          <div class="structure" data-view-of="settings" hidden>
            <h3>Index</h3>
            ${elSet([["Health", "green"], ["Status", "open"], ["Documents", "~48,213", "with nested items, from _cat/indices"], ["Deleted", "1,204", "until a merge clears them"], ["Size", "34.2 MB", "17.1 MB of it on the primaries"], ["Created", "2025-03-11 08:21"]])}
            <h3>Shards</h3>
            ${elSet([["Primaries", "3"], ["Replicas", "1", "per primary"]])}
            <h3>Aliases</h3>
            ${elSet([["orders_current", "the alias the app writes to"]])}
            <h3>Settings</h3>
            ${elSet([["refresh_interval", "1s"], ["max_result_window", "10000", "how far from and size can page"], ["codec", "best_compression"], ["uuid", "Q2v7cK1tTge3mPz0aW4n8w"], ["version.created", "8.15.1"]])}
            <p class="fields-note">Read with GET orders/_settings and _cat/indices at 10:02. <button type="button" class="link" id="set-refresh">Read again</button></p>
          </div>`;
pages["esindex.html"] = page({
  title: "ypacapy preview, Elasticsearch index",
  desc: "Design preview of an Elasticsearch index in ypacapy: its documents under a Query DSL box, its mapping and its settings.",
  barHtml: bar("esindex", [["docs", "Documents"], ["table", "Table view"], ["query", "Query, counted"], ["options", "Options open"], ["no-match", "Query matches nothing"], ["bad-query", "Query not valid JSON"], ["server-error", "400 from the server"], ["deep", "Past 10,000"], ["loading", "Loading"], ["mapping", "Mapping"], ["settings", "Settings"]]),
  body: app({ current: ELCONN, conns: ELCONNS, side: elSide("orders") + elHistory + savedSide, work: `${eltabs("orders", ["orders"])}
      <div class="work-body">
        <div class="mq-bar" role="group" aria-label="Query for orders">
          <div class="mq-row">
            ${elmqField("where", "query", '{ "match_all": {} }', "", "mq-filter", ' aria-describedby="where-err"').replace('<span class="mq-k">query</span>', `<span class="mq-k" title="Query">${ic("funnel", "mq-k-ico")}<span class="mq-k-t">query</span></span>`)}
          </div>
          <div class="mq-actions"><button type="button" class="btn btn--quiet mq-more mq-ico-btn" id="mq-more" aria-expanded="false" aria-controls="mq-opts mq-paging" title="Sort, _source and size" aria-label="Options">${ic("chevron-right", "mq-more-ico")}${ic("sliders-horizontal", "mq-narrow-ico")}<span class="btn-label">Options</span><span class="mq-set" id="mq-set" title="Options set" hidden></span></button><button type="button" class="btn btn--quiet mq-ico-btn" id="mq-reset" title="Back to match_all" aria-label="Reset">${ic("rotate-ccw", "mq-narrow-ico")}<span class="btn-label">Reset</span></button><button type="button" class="btn btn--quiet mq-ico-btn" data-href="./elastic.html" title="Open this search as GET orders/_search in a new query tab" aria-label="Open as a query">${ic("square-code")}<span class="btn-label">Open as a query</span></button>${refreshBtn("t-refresh", "Read this page again")}${runGroup}</div>
          <div class="mq-row mq-opts" id="mq-opts" hidden>
            ${elmqField("sort", "sort", '[{ "created_at": "desc" }]', "")}
            ${elmqField("proj", "_source", '["status", "total"]', "")}
          </div>
          <div class="mq-paging" id="mq-paging" hidden>
            <label class="mq-field mq-num"><span class="mq-k">size</span><input class="mq-in" id="limit" inputmode="numeric" value="20" spellcheck="false" autocomplete="off"></label>
          </div>
        </div>
        <div class="req-title"><span class="name name--static">orders</span><span class="path">${ELCONN} / orders</span></div>
        <section class="response" aria-label="orders">
          <nav class="subtabs" aria-label="Index">
            <button type="button" class="subtab" data-view="docs" aria-pressed="true">Documents<span class="n" id="t-n" title="${EL_EST}">~48k</span></button>
            <button type="button" class="subtab" data-view="mapping" aria-pressed="false">Mapping<span class="n">${ELMAP.length}</span></button>
            <button type="button" class="subtab" data-view="settings" aria-pressed="false">Settings</button>
            <span class="push meta"><span class="dim" id="t-ms">9&nbsp;ms</span></span>
          </nav>
          <div class="state" data-when="full" data-view-of="docs">
            <div class="res-tools">${asSeg}<div class="pager q-pager" role="group" aria-label="Pages">${rowPick(20, "Documents")}<span class="pager-n" id="t-pager" aria-live="polite"></span><button type="button" class="icon-btn" id="t-prev" aria-label="Previous page" title="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" id="t-next" aria-label="Next page" title="Next page">${ic("chevron-right")}</button></div>${elresActions("t")}</div>
            <div class="as-pane" data-as="json">${eljdocs("Documents of orders", ELDOCS)}</div>
            <div class="as-pane" data-as="table" hidden>${mgrid("t", "Documents of orders", ELDOCS, 0)}</div>
          </div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Reading orders</strong><span>${ELCONN}, GET orders/_search, size 20</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "match", icon: "search-x", title: `No document in ${ob("orders")} matches this query`, line: "The search ran and found nothing. A term on a keyword field has to match it exactly, case too.", actions: `<button type="button" class="link" id="t-clear">Clear the query</button>` })}</div>
          <div class="state" data-when="bad" hidden><div class="error-box" id="where-err">
            <strong>The query is not valid JSON</strong>
            <span class="hint-line">ypacapy reads it before sending, so nothing was sent to ${ELCONN}.</span>
<pre class="db-says"><span class="bad">Expected , or } after "status" at line 1, column 21</span>
{ "term": { "status" "paid" } }
                    ^</pre>
          </div></div>
          <div class="state" data-when="server" hidden><div class="error-box">
            <strong>Elasticsearch can't read "lots" as a number</strong>
            <span class="hint-line">total is a scaled_float in the mapping, so a range on it takes numbers.</span>
<pre class="db-says"><span class="bad">400 search_phase_execution_exception: all shards failed</span>
caused by: query_shard_exception: failed to create query: For input string: "lots"</pre>
          </div></div>
          <div class="state" data-when="deep" hidden>${es({ tone: "stop", icon: "arrow-down-to-line", title: "Elasticsearch pages with from and size up to 10,000 documents", line: `That's ${ob("index.max_result_window")} for ${ob("orders")}. Add a sort and ypacapy pages on past it with search_after.`, actions: `<button type="button" class="btn" id="t-add-sort">${ic("arrow-up-down")}Add a sort</button>` })}</div>${elStructure}
        </section>
      </div>` }),
  script: js("page-esindex.js") + js("page-jv.js"),
});

// ---------- Qdrant (proposed): the request console and a collection tab ----------
// Qdrant over its REST API (port 6333), with the same reqwest the Elasticsearch driver uses: no gRPC, no new crate.
// The shell is Elasticsearch's; what changes: the tree is collections and aliases; the editor takes requests in the
// same METHOD path + JSON body form (Qdrant's own web console uses it too); a search's results are points, shown as
// cards or a table, and any response can be read whole. Nothing heavy runs on its own: the tree is GET collections and
// GET aliases, then one GET collections/<name> per row as it comes into view (for the count and the status). Counts
// are that call's points_count, marked "~": Qdrant calls it approximate. A collection opens with a scroll of 20,
// payload on and vectors off; a point's vectors are read when asked, with one GET points/<id>.
// ypacapy can't turn words into a vector, so search here is by a point (its stored vector) or by a pasted vector.
const QCONNS = [CONNS[0], [QCONN, "server", 5, "qdrant"]];
const QD_EST = "points_count from GET collections/<name>. Qdrant calls it approximate";

// A point as a card: id, score when it's a search, the payload's fields, then one row per vector. A vector row says its
// size and type until it's read; Read fetches the point's vectors (all of them, one call), then the row shows the first
// values, Copy and Find similar. Cards are read-only for now: Delete point goes through the write guard; changing a
// payload in place comes later (set_payload is already on the guard's list).
const qvRow = (p, [name, dim, metric]) => {
  const sparse = dim === "sparse", vals = qvals(p.id, name);
  const unread = sparse ? "sparse" : `${dim} × f32`;
  const read = sparse ? "sparse, 41 values" : `${dim} × f32`;
  const peek = sparse ? `{ ${[102, 2210, 4471, 9035].map((k, j) => `${k}: ${Math.abs(vals[j]).toFixed(2)}`).join(", ")}, … }` : `[${vals.join(", ")}, …]`;
  return `<div class="jv-node"><div class="jv-row jv-ro qd-vrow" style="--d:0" data-t="vector" title="${name}: ${sparse ? "sparse vector" : `${dim} numbers`}, ${metric}"><span class="jv-caret-sp"></span><span class="jv-k qd-vk">${ic("move-up-right")}${name}</span><span class="j-p">:</span><span class="jv-v"><span class="qd-unread"><span class="jv-kind">${unread}</span><span class="jv-peek">not read</span></span><span class="qd-busy"><span class="spinner spinner--sm" aria-hidden="true"></span>reading</span><span class="qd-read"><span class="jv-kind">${read}</span><span class="jv-peek qd-peek">${peek}</span></span></span><span class="qd-vacts"><button type="button" class="btn btn--quiet qd-vbtn qd-unread" data-qd="read" title="Read this point's vectors, all three: one GET points/${p.id}">Read vectors</button><button type="button" class="btn btn--quiet qd-vbtn qd-read" data-qd="copy-vec" title="Copy the whole vector as JSON">Copy</button><button type="button" class="btn btn--quiet qd-vbtn qd-read" data-qd="similar" data-using="${name}" title="Find points near this one by ${name}">Find similar</button></span></div></div>`;
};
const qPoint = (p, i, { vec = false, edit = false, read = false } = {}) => {
  const fields = { id: p.id, ...(p.score !== undefined ? { score: p.score } : {}), ...p.payload };
  return `
              <article class="jv-doc qd-point" aria-label="Point ${i + 1}" data-id="${p.id}"${read ? ' data-vread="done"' : ""} data-copy="${esc(JSON.stringify({ id: p.id, payload: p.payload }))}">
                <div class="jv-acts" role="toolbar" aria-label="Point ${i + 1}">
                  <button type="button" class="icon-btn" data-jv="fold" title="Expand all" aria-label="Expand all">${ic("chevrons-up-down")}</button>${edit ? `
                  <button type="button" class="icon-btn" data-qd="similar" data-using="text" title="Find points like this one, by text" aria-label="Find similar">${ic("scan-search")}</button>` : ""}
                  <button type="button" class="icon-btn" data-jv="copy" title="Copy point" aria-label="Copy point">${ic("copy")}</button>${edit ? `
                  <button type="button" class="icon-btn jv-danger" data-qd="delete" title="Delete point" aria-label="Delete point">${ic("shredder")}</button>` : ""}
                </div>
                <div class="jv-body">${Object.entries(fields).map(([k, v]) => jvNode(k, v, 0, false, true)).join("")}${vec ? QVEC.map((v) => qvRow(p, v)).join("") : ""}</div>
              </article>`;
};
const qpoints = (label, pts, o = {}) => `
            <div class="jv-list" tabindex="0" aria-label="${label}">${pts.map((p, i) => qPoint(p, i, { ...o, read: o.read && i === 0 })).join("")}
            </div>`.replace(/(<span class="j-str">)'(<span class="jv-ed">[^<]*<\/span>)'(<\/span>)/g, '$1"$2"$3').replace(/<span class="jv-peek">[^<]*<\/span>/g, (m) => m.replace(/'([^']*)'/g, '"$1"'));
// Table: id, score on a search, the payload's top-level fields in first-seen order, then a column per vector (unread)
const qgrid = (label, pts, { vec = false } = {}) => {
  const keys = []; pts.forEach((p) => Object.keys(p.payload).forEach((k) => { if (!keys.includes(k)) keys.push(k); }));
  const scored = pts[0]?.score !== undefined;
  const typeOf = (k) => { const t = [...new Set(pts.map((p) => bsonType(p.payload[k])))]; return t.map((x) => ({ int32: "integer", double: "float", bool: "bool", string: "string", array: "array" }[x] || x)).join(" · "); };
  const cols = [th("id", "uuid", { key: "Point id" }).replace("#i-link", "#i-key-round"), ...(scored ? [th("score", "float", { num: true })] : []), ...keys.map((k) => th(k, typeOf(k), { num: ["price"].includes(k) })),
    ...(vec ? QVEC.map(([n, d, m]) => th(n, d === "sparse" ? `sparse · ${m}` : `vector ${d} · ${m}`).replace(/#i-[a-z-]+"\/><\/svg><span class="col-name">/, `#i-move-up-right"/></svg><span class="col-name">`)) : [])];
  const rows = pts.map((p, i) => tr(i + 1, [`<td class="mono">${p.id}</td>`, ...(scored ? [c.num(p.score, false).replace(/>[\d.,]+</, `>${p.score.toFixed(4)}<`)] : []), ...keys.map((k) => (k === "price" ? c.num(p.payload[k], true) : mcell(p.payload[k]))),
    ...(vec ? QVEC.map(([, d]) => `<td class="qd-vcell" title="Not read. Open the point's card and Read, or turn on vectors under Options"><span class="qd-dim">${d === "sparse" ? "sparse" : `${d} × f32`}</span></td>`) : [])], i === 0)).join("\n");
  return `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid"><thead><tr>${ROWHEAD}${cols.join("")}</tr></thead><tbody>
${rows}
              </tbody></table>
            </div>${inspector("id", "uuid", 1, pts[0].id)}`;
};


// the tree: Collections and Aliases. Status shows only when it isn't green: yellow is optimizing (reads and writes
// work, searches can be slower), grey is optimizations pending after a restart, red is an error.
const QSTATUS = { yellow: "Optimizing. Reads and writes work; searches can be slower until it's done", grey: "Optimizations pending: Qdrant restarted and waits for the next write to start them", red: "Something failed in this collection. Info says what" };
const qdStatus = (h) => (h === "green" ? "" : `<span class="el-health" data-h="${h}" title="${QSTATUS[h]}">${h === "yellow" ? "optimizing" : h === "grey" ? "pending" : "error"}</span>`);
const qdItem = (key, icon, name, est, current, href, extra = "") => `        <div class="row" style="--indent:24px" data-path="${key}"${current ? ' aria-current="page"' : ""}><button type="button" class="row-main"${href ? ` data-href="${href}"` : ""}>${ic(icon, "kind")}<span class="name">${name}</span>${extra}${est ? `<span class="count est" title="${QD_EST}">~${est}</span>` : ""}</button>${more(name)}</div>`;
const qdSide = (current) => `
    <aside class="sidebar" data-side="schema">
      <div class="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide"></div>
      <div class="side-head"><h2>Collections</h2></div>
      <div class="side-tools">
        <div class="search">${ic("search")}<input class="field" id="tree-filter" placeholder="Filter collections" aria-label="Filter collections and aliases" autocomplete="off" spellcheck="false"></div>
        <button type="button" class="icon-btn icon-btn--outline" title="Read the tree again" aria-label="Refresh collections">${ic("refresh-cw")}</button>
      </div>
      <div class="tree" id="tree">
${group("coll", "Collections", QCOLLS.length, 0, true, false)}
${QCOLLS.map(([n, e, h]) => qdItem(`coll/${n}`, "layers", n, e, current === n, n === "products" ? "./qcollection.html" : "", qdStatus(h))).join("\n")}
${group("alias", "Aliases", 2, 0, true, false)}
${qdItem("alias/products_live", "link", "products_live", "", false, "./qcollection.html", '<span class="el-alias-to" title="products_live points to products">products</span>')}
${qdItem("alias/kb_current", "link", "kb_current", "", false, "", '<span class="el-alias-to" title="kb_current points to support_kb">support_kb</span>')}
        ${esTree("Searches the collections and aliases read so far.")}
        <div class="menu row-menu" id="row-menu" role="menu" aria-label="Collection actions" hidden>
          <button type="button" role="menuitem" data-href="./qcollection.html">${ic("layers")}Open points</button>
          <button type="button" role="menuitem">${ic("square-code")}New request on this collection</button>
          <button type="button" role="menuitem" data-href="./qcollection.html?show=info">${ic("info")}Info</button>
          <button type="button" role="menuitem" data-href="./qcollection.html?show=payload-index">${ic("list-tree")}Payload index</button>
          <button type="button" role="menuitem">${ic("copy")}Copy name</button>
          <hr>
          <button type="button" role="menuitem">${ic("camera")}Create snapshot…</button>
          <button type="button" role="menuitem" class="danger">${ic("shredder")}Delete collection…</button>
        </div>
      </div>
      <div class="side-foot"><div class="scan-more el-cluster" title="From GET / and GET cluster, read when ypacapy connected at 10:12"><span>Qdrant 1.16.2 on 3 peers</span></div></div>
    </aside>`;
const qdhrow = (src, time, status, cls) => `        <div class="row"><button type="button" class="row-main" title="${QCONN}&#10;${esc(src)}"><span class="name hq">${esc(src)}</span><span class="htime">${time}</span><span class="hstatus ${cls}">${status}</span></button></div>`;
const qdHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${QCONN} history" aria-label="Search ${QCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${qdhrow(`POST collections/products/points/query { "query": "${QSEED.id.slice(0, 8)}…", "using": "text" }`, "10:14", "10", "rows")}
${qdhrow('POST collections/products/points/query { "query": [0.0213, …] }', "10:13", "400", "fail")}
${qdhrow("GET collections/products", "10:12", "200", "rows")}
        <div class="day">Yesterday</div>
${qdhrow('POST collections/support_kb/points/payload { "payload": { "reviewed": true }, … }', "17:40", "200", "rows")}
${qdhrow("POST collections/songs/points/count", "16:05", "200", "rows")}
      </div>
    </aside>`;

const QDTABS = [["products", "layers", "products", "./qcollection.html"], ["q1", "square-code", "Query 1", "./qdrant.html"], ["q2", "square-code", "Query 2", "./qdrant.html?show=scroll"], ["q3", "square-code", "Query 3", "./qdrant.html?show=error"], ["q4", "square-code", "Query 4", "./qdrant.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./qdrant.html?show=info"]];
const qdtabs = (active, local) => tabsbar(active, local, { tabs: QDTABS, pinned: ["products"], conn: QCONN }).replace(/Every statement runs/g, "Every request runs").replace(/the picked statements/g, "the picked requests");
const QDFORMATS = ["JSON", "JSONL", "CSV", "Markdown table"];
const qdresActions = (id) => resActions(id).replace(/<p class="menu-note">(Copy|Export) as<\/p>.*?<\/div>/g, (m, k) => `<p class="menu-note">${k} as</p>${QDFORMATS.map((x) => `<button type="button" role="menuitem">${x}</button>`).join("")}</div>`);
const qdasSeg = `<span class="seg seg--lead" role="group" aria-label="Show the response as"><button type="button" aria-pressed="true" data-as="json">${ic("braces")}Points</button><button type="button" aria-pressed="false" data-as="table">${ic("table-2")}Table</button><button type="button" aria-pressed="false" data-as="raw">${ic("file-code")}Response</button></span>`;
const qdptSeg = `<span class="seg seg--lead" role="group" aria-label="Show points as"><button type="button" aria-pressed="true" data-as="json">${ic("braces")}Points</button><button type="button" aria-pressed="false" data-as="table">${ic("table-2")}Table</button></span>`;
// the write guard, in Ask.tsx's shape, as Elasticsearch's
const QD_DEL = QQ4.split("\n").slice(1).join("\n");
const QD_ASK = { sub: "It deletes points in products. Qdrant doesn't say how many.", kinds: ["points/delete"], cmd: QD_DEL, label: "Delete", final: true };
const qdAsk = (id, o) => aGuard({ conn: QCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const qdguardDialogs = qdAsk("guard-confirm-dlg", { tone: "danger", icon: "shredder", ...QD_ASK }) + qdAsk("guard-pass-dlg", { verify: true, touch: true, ...QD_ASK });
Object.assign(NEXT, {
  "g-qd-delete": aGuard({ conn: QCONN, tone: "danger", icon: "shredder", ...QD_ASK }),
  "g-qd-point": aGuard({ conn: QCONN, tone: "danger", icon: "shredder", sub: "It deletes 1 point from products.", kinds: ["points/delete"], cmd: `POST collections/products/points/delete?wait=true\n{\n  "points": ["${QSCROLL[0].id}"]\n}`, label: "Delete", final: true }),
  "g-qd-drop": aGuard({ conn: QCONN, tone: "danger", icon: "shredder", sub: "It deletes the collection support_kb, every point in it and its payload indexes. Snapshots stay.", kinds: ["DELETE collections/&lt;name&gt;"], cmd: "DELETE collections/support_kb", label: "Delete collection", final: true }),
  "g-qd-index": aGuard({ conn: QCONN, sub: "It adds a payload index to products. Qdrant builds it in the background.", kinds: ["PUT …/index"], cmd: QD_INDEX, label: "Create index", safe: true }),
  "g-qd-other": aGuard({ conn: QCONN, icon: "circle-alert", sub: "Capy doesn't know this endpoint, so it asks before a POST, PUT, PATCH or DELETE it can't read.", kinds: ["Any other POST, PUT, PATCH or DELETE"], cmd: "POST collections/songs/points/migrate" }),
});

const qdWork = `${qdtabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-qdrant">QD</span><strong>${QCONN}</strong><span class="sep">/</span><span class="ctx-db" title="The version, from GET /">Qdrant 1.16.2</span></div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Like the black tee</button><span class="path" id="q-path">Saved queries / Catalogue</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${elq("q1", 1, QQ1, 3, false)}
${elq("q2", 2, QQ2, 1)}
${elq("q3", 3, QQ3, 2)}
${elq("q4", 4, QQ4, 1)}
${elq("q5", 5, QQ5, 0)}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">${QSIM_STOCK.length}</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"></span>
            <div class="res-tools sub-tools">${qdasSeg}${qdresActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-as="json">${qpoints("Points of Query 1", QSIM_STOCK)}
          </div>
          <div class="state" data-when="full" data-for="q1" data-as="table" hidden>${qgrid("Points of Query 1", QSIM_STOCK)}
          </div>
          <div class="state" data-when="full" data-for="q1" data-as="raw" hidden>${elRawPre("Response to Query 1", qRaw(QSIM_STOCK))}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="json" hidden><p class="el-from">next_page_offset is null: that's every tee. With more, Next page would send the same scroll from that id.</p>${qpoints("Points of Query 2", QTEES.map((p) => ({ id: p.id, payload: { name: p.payload.name, price: p.payload.price, in_stock: p.payload.in_stock } })))}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="table" hidden><p class="el-from">next_page_offset is null: that's every tee. With more, Next page would send the same scroll from that id.</p>${qgrid("Points of Query 2", QTEES.map((p) => ({ id: p.id, payload: { name: p.payload.name, price: p.payload.price, in_stock: p.payload.in_stock } })))}
          </div>
          <div class="state" data-when="full" data-for="q2" data-as="raw" hidden>${elRawPre("Response to Query 2", qRaw(QTEES.map((p) => ({ id: p.id, payload: { name: p.payload.name, price: p.payload.price, in_stock: p.payload.in_stock } })), { next_page_offset: null }))}
          </div>
          <div class="state" data-when="full" data-for="q5" data-as="raw" hidden>${elRawPre("Response to Query 5", QINFO)}
          </div>
          <div class="state" data-when="idle" data-for="q4" hidden>${esRun("rest")}</div>
          <div class="state" data-when="written" hidden>${es({ tone: "done", icon: "circle-check", title: "Qdrant took the delete on products", titleId: "w-title", line: "It doesn't say how many points went. Count with the same filter to check.", extra: "<pre class=\"db-says es-says\" id=\"w-raw\">{ \"result\": { \"operation_id\": 48213, \"status\": \"completed\" }, \"status\": \"ok\", \"time\": 0.031 }</pre>" })}</div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${QCONN}</strong><span>Started 0.4&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button><span class="muted">Cancel closes the request. A search stops with it; a write Qdrant already took goes on.</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "empty", icon: "inbox", title: "No points", line: "The request ran and nothing passed the filter." })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>The vector has 4 numbers. products' text vectors have 768</strong>
            <span class="hint-line">ypacapy can't turn words into a vector. Paste a whole one, or search by a point's id: Qdrant then uses that point's own vector.</span>
<pre class="db-says"><span class="bad">400 Bad Request: Wrong input: Vector dimension error: expected dim: 768, got 4</span></pre>
            <div class="actions"><button type="button" class="btn" data-href="./qcollection.html?show=info">See products' vectors</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>${QCONN} didn't answer</strong>
            <span class="msg">error sending request for url (https://${QHOST}:6333/collections/products/points/query): operation timed out</span>
            <span class="hint-line">A read is safe to send again; ypacapy doesn't resend a write on its own.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" aria-label="Messages"><span class="l" id="msg-1"></span><span class="l" id="msg-2"></span></pre></div>
        </section>
      </div>`;
pages["qdrant.html"] = page({
  title: "ypacapy preview, Qdrant",
  desc: "Design preview of a Qdrant connection in ypacapy: requests in the console, points as cards or a table, the whole response, the collection tree, and the write guard on requests that change data.",
  barHtml: bar("qdrant", [["results", "Similar points"], ["table", "Points as a table"], ["raw", "Whole response"], ["scroll", "Scroll"], ["info", "Collection info"], ["messages", "Messages"], ["running", "Running"], ["error", "Vector the wrong size"], ["lost", "No answer"], ["guard-confirm", "Low: points/delete"], ["guard-pass", "Strict: passphrase"], ["written", "Write result"], ["row-menu", "Collection menu"], ["tree-empty", "Filter, no match"], ["history", "History"]]),
  body: app({ current: QCONN, conns: QCONNS, side: qdSide("") + qdHistory + savedSide, work: qdWork, overlay: qdguardDialogs }),
  script: js("page-qdrant.js") + js("page-jv.js"),
});

// Collection tab: points under a find bar, the collection's info, its payload indexes. The bar finds points three ways:
// Browse (a scroll, in id order, with a filter), Similar to (a point's own vector, by id) and Vector (one pasted in).
// The filter is Qdrant's filter object and applies to all three. Paging: Browse follows next_page_offset, a cursor,
// so Previous steps back through the ids it already saw; Similar to and Vector page by offset, best first.
const QSET = (rows) => elSet(rows);
const qdInfo = `
          <div class="structure" data-view-of="info" hidden>
            <h3>Collection</h3>
            ${QSET([["Status", "green"], ["Points", "~24,812", "Qdrant calls it approximate"], ["Indexed vectors", "74,350", "text, image and keywords together"], ["Segments", "6"], ["Shards", "2", "each on 2 peers"], ["Payload", "on disk"]])}
            <h3>Vectors</h3>
            <div class="grid-wrap"><table class="grid"><thead><tr><th scope="col">Name</th><th scope="col">Size</th><th scope="col">Distance</th><th scope="col">Details</th></tr></thead><tbody>
              <tr><td class="mono">text</td><td class="num">768</td><td>Cosine</td><td>in memory, scalar int8 quantization</td></tr>
              <tr><td class="mono">image</td><td class="num">512</td><td>Cosine</td><td>on disk</td></tr>
              <tr><td class="mono">keywords</td><td>sparse</td><td>Dot</td><td>IDF modifier</td></tr>
            </tbody></table></div>
            <h3>Index</h3>
            ${QSET([["hnsw m", "16"], ["hnsw ef_construct", "100"], ["full_scan_threshold", "10000", "below this many points, a search reads them all"], ["indexing_threshold", "20000", "the optimizer indexes a segment past this size"]])}
            <h3>Aliases</h3>
            ${QSET([["products_live", "the alias the shop reads"]])}
            <p class="fields-note">Read with GET collections/products and GET collections/products/aliases at 10:12. <button type="button" class="link" id="set-refresh">Read again</button></p>
          </div>
          <div class="structure" data-view-of="payload-index" hidden>
            <h3>Payload index</h3>
            <p class="fields-note">From payload_schema in GET collections/products. A filter on any field works; an index makes it fast, and order_by needs a range index (integer, float or datetime).</p>
            <div class="grid-wrap"><table class="grid"><thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col" class="num">Points</th></tr></thead><tbody>
${[["category", "keyword", 24812], ["in_stock", "bool", 24812], ["tags", "keyword", 19204], ["name", "text", 24812]].map(([f, t, n]) => `              <tr><td class="fpath">${f}</td><td class="mono">${t}</td><td class="num">${n.toLocaleString("en-US")}</td></tr>`).join("\n")}
            </tbody></table></div>
            <p class="fields-note">price and sku have none.</p>
          </div>`;
const usingSel = `<label class="mq-field mq-using"><span class="mq-k">using</span><select class="mq-sel" id="using" aria-label="Vector to search by">${QVEC.map(([n, d, m]) => `<option value="${n}">${n} (${d === "sparse" ? "sparse" : d}, ${m})</option>`).join("")}</select>${ic("chevron-down", "mq-sel-chev")}</label>`;
pages["qcollection.html"] = page({
  title: "ypacapy preview, Qdrant collection",
  desc: "Design preview of a Qdrant collection in ypacapy: its points under a find bar (browse with a filter, similar to a point, or a pasted vector), each point's vectors read on demand, the collection's info and its payload indexes.",
  barHtml: bar("qcollection", [["points", "Points"], ["table", "Table view"], ["vec-read", "A point's vectors read"], ["filter", "Filter"], ["similar", "Similar to a point"], ["vector", "Pasted vector"], ["options", "Options open"], ["no-match", "Filter matches nothing"], ["bad-filter", "Filter not valid JSON"], ["bad-dim", "Vector the wrong size"], ["server-error", "order_by needs an index"], ["guard-index", "Create the index"], ["guard-point", "Delete a point"], ["loading", "Loading"], ["info", "Info"], ["payload-index", "Payload index"]]),
  body: app({ current: QCONN, conns: QCONNS, side: qdSide("products") + qdHistory + savedSide, overlay: qdAsk("guard-index-dlg", { sub: "It adds a payload index to products. Qdrant builds it in the background.", kinds: ["PUT …/index"], cmd: QD_INDEX, label: "Create index", safe: true }) + qdAsk("guard-point-dlg", { tone: "danger", icon: "shredder", sub: "It deletes 1 point from products.", kinds: ["points/delete"], cmd: `POST collections/products/points/delete?wait=true\n{\n  "points": ["${QSCROLL[0].id}"]\n}`, label: "Delete", final: true }), work: `${qdtabs("products", ["products"])}
      <div class="work-body">
        <div class="mq-bar qd-bar" role="group" aria-label="Find points in products">
          <div class="mq-row">
            <span class="seg qd-mode" role="group" aria-label="Find points by"><button type="button" aria-pressed="true" data-mode="browse" title="Read the points in id order: a scroll">Browse</button><button type="button" aria-pressed="false" data-mode="similar" title="Points near a point, by its own stored vector">Similar to</button><button type="button" aria-pressed="false" data-mode="vector" title="Points near a vector you paste">Vector</button></span>
            ${mqField("where", "filter", '{ "must": [ … ] }', "", "mq-filter", ' aria-describedby="where-err"').replace('<span class="mq-k">filter</span>', `<span class="mq-k" title="Filter">${ic("funnel", "mq-k-ico")}<span class="mq-k-t">filter</span></span>`)}
          </div>
          <div class="mq-actions"><button type="button" class="btn btn--quiet mq-more mq-ico-btn" id="mq-more" aria-expanded="false" aria-controls="mq-opts mq-paging" title="Payload, vectors, order and limit" aria-label="Options">${ic("chevron-right", "mq-more-ico")}${ic("sliders-horizontal", "mq-narrow-ico")}<span class="btn-label">Options</span><span class="mq-set" id="mq-set" title="Options set" hidden></span></button><button type="button" class="btn btn--quiet mq-ico-btn" id="mq-reset" title="Back to Browse with no filter" aria-label="Reset">${ic("rotate-ccw", "mq-narrow-ico")}<span class="btn-label">Reset</span></button><button type="button" class="btn btn--quiet mq-ico-btn" data-href="./qdrant.html" title="Open this as a request in a new query tab" aria-label="Open as a request">${ic("square-code")}<span class="btn-label">Open as a request</span></button>${refreshBtn("t-refresh", "Read this page again")}${runGroup}</div>
          <div class="mq-row qd-target" id="qd-target" hidden>
            <label class="mq-field qd-point-f" data-for-mode="similar"><span class="mq-k">point</span><input class="mq-in" id="qd-point" spellcheck="false" autocomplete="off" placeholder="a point's id, a number or a UUID" aria-describedby="where-err"></label>
            ${mqField("qd-vec", "vector", "[0.0213, -0.0871, …]", "", "qd-vec-f", ' aria-describedby="where-err"').replace('class="mq-field qd-vec-f"', 'class="mq-field qd-vec-f" data-for-mode="vector"')}
            ${usingSel}
          </div>
          <div class="mq-row mq-opts" id="mq-opts" hidden>
            ${mqField("proj", "payload", '["name", "price"]', "")}
            ${mqField("order", "order", '{ "key": "price", "direction": "asc" }', "", "qd-order")}
            <label class="mq-field mq-num qd-thr" hidden><span class="mq-k">score ≥</span><input class="mq-in" id="thr" inputmode="decimal" placeholder="any" spellcheck="false" autocomplete="off"></label>
          </div>
          <div class="mq-paging" id="mq-paging" hidden>
            <label class="mq-field mq-num qd-vswitch" title="Off: each point's vectors are read when you open them. On: every page carries them, about 5 KB a point here"><span class="mq-k">vectors</span><input type="checkbox" class="switch" id="with-vec"></label>
            <label class="mq-field mq-num"><span class="mq-k">limit</span><input class="mq-in" id="limit" inputmode="numeric" value="20" spellcheck="false" autocomplete="off"></label>
          </div>
        </div>
        <div class="req-title"><span class="name name--static">products</span><span class="path">${QCONN} / products</span></div>
        <section class="response" aria-label="products">
          <nav class="subtabs" aria-label="Collection">
            <button type="button" class="subtab" data-view="points" aria-pressed="true">Points<span class="n" id="t-n" title="${QD_EST}">~24.8k</span></button>
            <button type="button" class="subtab" data-view="info" aria-pressed="false">Info</button>
            <button type="button" class="subtab" data-view="payload-index" aria-pressed="false">Payload index<span class="n">4</span></button>
            <span class="push meta"><span class="dim" id="t-ms">11&nbsp;ms</span></span>
          </nav>
          <div class="state" data-when="full" data-view-of="points">
            <div class="res-tools">${qdptSeg}<div class="pager q-pager" role="group" aria-label="Pages">${rowPick(20, "Points")}<span class="pager-n" id="t-pager" aria-live="polite"></span><button type="button" class="icon-btn" id="t-prev" aria-label="Previous page" title="Previous page" disabled>${ic("chevron-left")}</button><button type="button" class="icon-btn" id="t-next" aria-label="Next page" title="Next page: the scroll from next_page_offset">${ic("chevron-right")}</button></div>${qdresActions("t")}</div>
            <div class="as-pane" data-as="json" data-set="browse">${qpoints("Points of products", QSCROLL, { vec: true, edit: true })}</div>
            <div class="as-pane" data-as="table" data-set="browse" hidden>${qgrid("Points of products", QSCROLL, { vec: true })}</div>
            <div class="as-pane" data-as="json" data-set="filter" hidden>${qpoints("Points of products that match the filter", QOUT, { vec: true, edit: true })}</div>
            <div class="as-pane" data-as="table" data-set="filter" hidden>${qgrid("Points of products that match the filter", QOUT, { vec: true })}</div>
            <div class="as-pane" data-as="json" data-set="similar" hidden>${qpoints("Points near the one asked for", QSIM, { vec: true, edit: true })}</div>
            <div class="as-pane" data-as="table" data-set="similar" hidden>${qgrid("Points near the one asked for", QSIM, { vec: true })}</div>
          </div>
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Reading products</strong><span id="t-reading">${QCONN}, POST collections/products/points/scroll, limit 20</span></div></div>
          <div class="state" data-when="empty" hidden>${es({ tone: "match", icon: "search-x", title: `No point in ${ob("products")} matches this filter`, line: "The scroll ran and found nothing. A match on a keyword has to be exact, case too.", actions: `<button type="button" class="link" id="t-clear">Clear the filter</button>` })}</div>
          <div class="state" data-when="bad" hidden><div class="error-box" id="where-err">
            <strong>The filter is not valid JSON</strong>
            <span class="hint-line">ypacapy reads it before sending, so nothing was sent to ${QCONN}.</span>
<pre class="db-says"><span class="bad">Expected , or } after "key" at line 1, column 18</span>
{ "must": [{ "key" "category", "match": { "value": "tees" } }] }
                 ^</pre>
          </div></div>
          <div class="state" data-when="dim" hidden><div class="error-box">
            <strong>The vector has 4 numbers. text takes 768</strong>
            <span class="hint-line">ypacapy counts before sending, so nothing was sent to ${QCONN}. Paste the whole vector, or pick another under using.</span>
          </div></div>
          <div class="state" data-when="server" hidden><div class="error-box">
            <strong>Qdrant orders only by a field with a range index</strong>
            <span class="hint-line">price has no payload index on products. Making one is a write, so ypacapy asks first.</span>
<pre class="db-says"><span class="bad">400 Bad Request: No range index for \`order_by\` key: \`price\`. Please create one to use \`order_by\`.</span></pre>
            <div class="actions"><button type="button" class="btn" id="t-make-index">Create a float index on price…</button></div>
          </div></div>${qdInfo}
        </section>
      </div>` }),
  script: `window.QPASTE = "${QPASTE}"; window.QSEED = "${QSEED.id}";
` + js("page-qcollection.js") + js("page-jv.js"),
});

// AuthDialog.tsx, from the Settings page's markup; Lower to Low with Touch ID and the wrong passphrase are the same dialog
const authAll = authDialogs(), passAll = passDialogs();
const lower = grab(authAll, 'data-auth="lower"');
const lowerLow = lower.replace(/<span data-auth-to="none">/g, '<span data-auth-to="none" hidden>').replace(/data-auth-to="low" hidden/g, 'data-auth-to="low"').replace("data-auth-touch hidden", "data-auth-touch");
const lowerWrong = lower.replace("data-auth-err hidden", "data-auth-err");
const sub = (k) => grab(passAll, `data-sub="${k}"`);
// DiagramPane.tsx: the picker with three tables ticked; the code dialog with what it holds
let picked = 0;
const erdPick = grab(erdPicker, 'id="erd-pick-dlg"').replace(/<input type="checkbox" value="/g, (m) => (picked++ < 3 ? '<input type="checkbox" checked value="' : m)).replace('<span class="ep-n" id="ep-n" aria-live="polite"></span>', '<span class="ep-n">3 of 8 picked</span>').replace('</svg>Show diagram</button>', '</svg>Show diagram (3)</button>');
const MERMAID = `erDiagram
  customers ||--o{ orders : "customer_id"
  orders ||--o{ order_items : "order_id"
  customers {
    int8 id PK
    text email
    text full_name
  }
  orders {
    int8 id PK
    int8 customer_id FK
    text status
    numeric total
  }`;
const erdCode = grab(erdExport, 'id="erd-code-dlg"').replace('<p id="ec-help"></p>', '<p id="ec-help">Paste it where Mermaid renders: a Markdown file on GitHub or GitLab, Notion, or the Mermaid live editor. It lists every column of the tables drawn.</p>').replace('aria-label="Code"></pre>', `aria-label="Code">${MERMAID.split("\n").map((l) => `<span class="l">${mmLine(l)}</span>`).join("")}</pre>`);
// the info dialogs, ready and still reading
const reading = (b) => b.replace('data-info-state="ready"', 'data-info-state="ready" hidden').replace('data-info-state="loading" hidden', 'data-info-state="loading"');
const collInfo = grab(mInfoDlg, 'id="info-dlg"'), keyInfo = grab(rInfoDlg, 'id="info-dlg"');


// [id, title, where it opens, what src calls it, dialog, wide]
const MODAL_GROUPS = [
  ["asks", "Confirm and prompt", "Ask.tsx · ConfirmAsk, PromptAsk, SaveQueryAsk. The passphrase asks' shape: a tinted badge, what it acts on, go/stay rows, 40px wells and a named action.", [
    ["remove-conn", "Remove connection", "Home › card ⋯ › Remove connection", "confirm · final", mConfirm({ title: "Remove shop_prod?", message: "Capy wipes the connection, its keychain password and its query history from this Mac. Saved queries stay. The database isn't touched.", label: "Remove", final: true })],
    ["remove-sqlite", "Remove SQLite connection", "Home › card ⋯ › Remove connection", "confirm · final", mConfirm({ title: "Remove analytics.sqlite?", message: "Capy wipes the connection and its query history from this Mac. Saved queries stay. The database file stays put.", label: "Remove", final: true })],
    ["clear-history", "Clear history", "Sidebar › History › Clear", "confirm · final", mConfirm({ title: "Clear shop_prod history?", message: "Every query run on shop_prod is removed from ypacapy.db. Other connections' history and saved queries are not touched.", label: "Clear", final: true })],
    ["delete-saved", "Delete saved query", "Sidebar › Saved › ⋯ › Delete", "confirm · final", mConfirm({ title: "Delete Refunds by customer?", message: "The saved query is removed from ypacapy.db.", final: true })],
    ["close-query", "Close an unsaved query", "Tabs bar › × on a changed query", "confirm", mConfirm({ title: "Close Query 3?", message: "Its text is not saved anywhere.", label: "Close" })],
    ["close-saved", "Close a changed saved query", "Tabs bar › × on a saved query with edits", "confirm", mConfirm({ title: "Close Refunds by customer?", message: "Its changes since the last save are lost.", label: "Close" })],
    ["close-diagram", "Close a changed diagram", "Tabs bar › × on a diagram", "confirm · alt", mConfirm({ title: "Close public?", message: "Its changes since the last save are lost. Show diagram brings back the saved one.", label: "Close", alt: "Save and close" })],
    ["close-edits", "Close with row edits", "Tabs bar › × on a table with pending edits", "confirm", mConfirm({ title: "Close orders?", message: "3 unsaved changes to its rows are lost.", label: "Close" })],
    ["discard-edits", "Discard row edits", "Table › Run again with pending edits", "confirm", mConfirm({ title: "Discard 3 unsaved changes?", message: "Running again reloads the rows. Save first to keep the changes.", label: "Discard" })],
    ["save-query", "Save query", "Query › Save  ⌘S, first save", "saveQuery", mSave],
    ["rename-query", "Rename query", "Query › title", "prompt", mPrompt({ title: "Rename query", label: "Name", value: "Query 3" })],
    ["rename-saved", "Rename saved query", "Sidebar › Saved › ⋯ › Rename", "prompt", mPrompt({ title: "Rename saved query", label: "Name", value: "Refunds by customer" })],
    ["new-group", "Move to a new group", "Home › card ⋯ › New group…", "prompt", mPrompt({ title: "Move shop_prod to a new group", label: "Group name" })],
  ]],
  ["guard", "Write guard", "Ask.tsx · GuardAsk, asked before a run that writes: the statements and the exact command in one card, warnings as amber rows, the passphrase well and Touch ID as in Lower from Strict.", [
    ["g-delete", "Low · a DELETE", "Query › Run", "guard · final", mGuard({ help: CHANGES(), kinds: ["DELETE"], final: true })],
    ["g-alter", "Low · an ALTER", "Query › Run", "guard", mGuard({ help: CHANGES(), kinds: ["ALTER"] })],
    ["g-several", "Low · a script with several", "Query › Run all", "guard · final", mGuard({ help: CHANGES(), kinds: ["INSERT", "UPDATE", "DROP"], final: true })],
    ["g-unreadable", "Couldn't tell", "Query › Run, SQL the guard can't parse", "guard · unreadable", mGuard({ help: "Capy couldn't tell what this SQL does, so it asks first." })],
    ["g-limit", "Warning · big limit", "Query › Run, any level", "guard · warning", mGuard({ warns: ["limit"] })],
    ["g-added", "Warning · the added limit", "Query › Run, Settings row limit over 100", "guard · warning", mGuard({ warns: ["added"] })],
    ["g-nolimit", "Warning · no limit", "Query › Run, Add limit off", "guard · warning", mGuard({ warns: ["nolimit"] })],
    ["g-update-all", "Warning · UPDATE without WHERE", "Query › Run, Low", "guard · warning · final", mGuard({ help: CHANGES(), kinds: ["UPDATE"], warns: ["updateAll"], final: true })],
    ["g-strict", "Strict · passphrase and Touch ID", "Query › Run, Strict", "guard · passphrase", mGuard({ verify: true, help: CHANGES(), kinds: ["DROP"], final: true, touch: true })],
    ["g-strict-wrong", "Strict · wrong passphrase", "Query › Run, Strict", "guard · passphrase · error", mGuard({ verify: true, help: CHANGES(), kinds: ["DELETE"], final: true, error: "That passphrase is not right." })],
    ["g-mongo-delete", "MongoDB · delete a document", "Collection › document ⋯ › Delete", "guard · write", mGuard({ conn: MCONN, help: "It deletes 1 document from orders:", kinds: ["deleteOne"], cmd: `db.orders.deleteOne(\n  { _id: ${MONGO_ID} }\n)`, label: "Delete", final: true })],
    ["g-mongo-update", "MongoDB · update a document", "Collection › document › Save", "guard · write", mGuard({ conn: MCONN, help: "It changes 1 document in orders:", kinds: ["updateOne"], cmd: `db.orders.updateOne(\n  { _id: ${MONGO_ID} },\n  { $set: { status: "shipped" } }\n)`, label: "Update" })],
    ["g-mongo-insert", "MongoDB · insert a document", "Collection › Duplicate › Insert", "guard · write · safe", mGuard({ conn: MCONN, help: "It adds 1 document to orders:", kinds: ["insertOne"], cmd: `db.orders.insertOne({\n  customer_id: 3107,\n  status: "paid",\n  total: 129.9\n})`, label: "Insert", safe: true })],
    ["g-redis-del", "Redis · DEL", "Redis › Run", "guard · final", mGuard({ conn: RCONN, help: CHANGES(RCONN), kinds: ["DEL"], final: true })],
    ["g-redis-keys", "Redis · KEYS", "Redis › Run KEYS", "guard · alt", mGuard({ conn: RCONN, help: `It reads every key in the database, and ${RCONN} answers no one else until it is done:`, kinds: ["KEYS"], alt: "Use SCAN instead", label: "Run KEYS" })],
    ["g-es-delete", "Elasticsearch · _delete_by_query", "Elasticsearch › Run", "guard · final", mGuard({ conn: ELCONN, help: "It deletes documents in orders:", kinds: ["_delete_by_query"], cmd: EL_DBQ, label: "Delete", final: true })],
    ["g-es-drop", "Elasticsearch · delete an index", "Sidebar › index ⋯ › Delete index", "guard · final", mGuard({ conn: ELCONN, help: "It deletes the index customers and every document in it:", kinds: ["DELETE &lt;index&gt;"], cmd: "DELETE customers", label: "Delete index", final: true })],
    ["g-es-other", "Elasticsearch · an endpoint it doesn't know", "Elasticsearch › Run", "guard · unreadable", mGuard({ conn: ELCONN, help: "Capy doesn't know this endpoint, so it asks before a POST, PUT or DELETE it can't read:", kinds: ["Any other POST, PUT or DELETE"], cmd: "POST _transform/orders_daily/_reset" })],
    ["g-qd-delete", "Qdrant · points/delete by filter", "Qdrant › Run", "guard · final", mGuard({ conn: QCONN, help: "It deletes points in products. Qdrant doesn't say how many:", kinds: ["points/delete"], cmd: QD_DEL, label: "Delete", final: true })],
    ["g-qd-point", "Qdrant · delete a point", "Collection › point ⋯ › Delete", "guard · final", mGuard({ conn: QCONN, help: "It deletes 1 point from products:", kinds: ["points/delete"], cmd: `POST collections/products/points/delete?wait=true\n{\n  "points": ["${QSCROLL[0].id}"]\n}`, label: "Delete", final: true })],
    ["g-qd-drop", "Qdrant · delete a collection", "Sidebar › collection ⋯ › Delete collection", "guard · final", mGuard({ conn: QCONN, help: "It deletes the collection support_kb, every point in it and its payload indexes. Snapshots stay:", kinds: ["DELETE collections/&lt;name&gt;"], cmd: "DELETE collections/support_kb", label: "Delete collection", final: true })],
    ["g-qd-index", "Qdrant · create a payload index", "Collection › order_by error › Create index", "guard · write · safe", mGuard({ conn: QCONN, help: "It adds a payload index to products. Qdrant builds it in the background:", kinds: ["PUT …/index"], cmd: QD_INDEX, label: "Create index", safe: true })],
    ["g-qd-other", "Qdrant · an endpoint it doesn't know", "Qdrant › Run", "guard · unreadable", mGuard({ conn: QCONN, help: "Capy doesn't know this endpoint, so it asks before a POST, PUT, PATCH or DELETE it can't read:", kinds: ["Any other POST, PUT, PATCH or DELETE"], cmd: "POST collections/songs/points/migrate" })],
  ]],
  ["pass", "Passphrase", "AuthDialog.tsx: a badge, what changes, the passphrase well, Abort and the action in equal halves.", [
    ["lower-none", "Lower from Strict to None", "Connection › Security level", "lower", lower],
    ["lower-low", "Lower to Low, Touch ID", "Connection › Security level", "lower · touch", lowerLow],
    ["lower-wrong", "Lower, wrong passphrase", "Connection › Security level", "lower · error", lowerWrong],
    ["unlock", "Unlock Strict settings", "Settings › Connection › Security", "unlock", grab(authAll, 'data-auth="unlock"')],
    ["pass-new", "Set passphrase", "Settings › Security", "PassphraseDialog new", sub("new")],
    ["pass-change", "Change passphrase", "Settings › Security", "PassphraseDialog change", sub("change")],
    ["pass-reset", "Reset passphrase", "Settings › Security › Forgot", "PassphraseDialog reset", sub("reset")],
    ["pass-disable", "Disable passphrase", "Settings › Security", "PassphraseDialog disable", sub("disable")],
  ]],
  ["info", "Info", "Modals.tsx · CollInfoModal, KeyInfoModal: read when the dialog opens and on Refresh, never on a timer. Proposed in the asks' shape: the engine tile as the badge, figures in tiles, bars for sizes, Refresh and Close in halves.", [
    ["coll-info", "MongoDB collection", "Sidebar › collection ⋯ › Info", "collInfo", collInfo],
    ["coll-info-reading", "MongoDB collection, reading", "Sidebar › collection ⋯ › Info", "collInfo · loading", reading(collInfo)],
    ["key-info", "Redis key", "Sidebar › key ⋯ › Info, or the key tab", "keyInfo", keyInfo],
    ["key-info-reading", "Redis key, reading", "Sidebar › key ⋯ › Info", "keyInfo · loading", reading(keyInfo)],
  ]],
  ["diagram", "Diagram", "DiagramPane.tsx: picking tables, and the two exports. Proposed in the asks' shape: the filter well, picked rows tinted, format and background as picture cards, a numbered listing.", [
    ["erd-pick", "Tables to draw", "Schema › Show diagram", "erd-pick", erdPick],
    ["erd-img", "Export image", "Diagram › Export › Image", "erd-img", grab(erdExport, 'id="erd-img-dlg"')],
    ["erd-code", "Mermaid code", "Diagram › Export › Mermaid", "erd-code", erdCode, true],
  ]],
  ["big", "Settings, connection, About", "The big ones. Each has its own page with every state; here they sit at rest.", [
    ["settings", "Settings", "Title strip › ⚙  ⌘,", "SettingsModal", grab(pages["settings.html"], '<div class="backdrop" data-close="./index.html">'), true, "settings"],
    ["connect", "New connection", "Home › New connection", "ConnectModal", grab(pages["connect.html"], '<div class="backdrop" data-close="./home.html">'), true, "connect"],
    ["about", "About ypacapy", "App menu › About ypacapy", "AboutModal", grab(pages["about.html"], '<div class="backdrop" data-close="./index.html">').replace('data-about="current" aria-label="Updates" aria-live="polite" hidden', 'data-about="current" aria-label="Updates" aria-live="polite"'), false, "about"],
  ]],
];
// an ask Ask.tsx draws comes from NEXT; the rest from the other pages' markup
const mItem = ([id, title, where, kind, dlg, wide, page]) => `
      <article class="mg-item${wide ? " mg-item--wide" : ""}" id="m-${id}">
        <header class="mg-cap"><h3><a href="#m-${id}">${title}</a></h3><span class="mg-kind">${kind}</span>${page ? `<a class="mg-more" href="./${page}.html">Every state${ic("arrow-right")}</a>` : ""}<p class="mg-where">${where}</p></header>
        <div class="mg-stage">${NEXT[id] ?? dlg}</div>
      </article>`;
const MODAL_COUNT = MODAL_GROUPS.reduce((n, g) => n + g[3].length, 0);
pages["modals.html"] = page({
  title: "ypacapy preview, modals",
  desc: "Design preview of every modal in ypacapy on one page: confirm and prompt, the write guard, the passphrase asks, Info, the diagram dialogs, Settings, New connection and About.",
  barHtml: bar("modals", [["all", `All ${MODAL_COUNT}`], ...MODAL_GROUPS.map(([g, name, , items]) => [g, `${name} ${items.length}`])]),
  body: `
<div class="mg">
  <nav class="mg-toc" aria-label="Modals">${MODAL_GROUPS.map(([g, name, , items]) => `
    <p class="mg-toc-h" data-toc="${g}">${name}</p>
    <ul data-toc="${g}">${items.map(([id, title]) => `<li><a href="#m-${id}">${title}</a></li>`).join("")}</ul>`).join("")}
  </nav>
  <main class="mg-main">${MODAL_GROUPS.map(([g, name, note, items]) => `
    <section class="mg-group" data-group="${g}" aria-labelledby="mg-${g}">
      <header class="mg-group-head"><h2 id="mg-${g}">${name}</h2><span class="mg-n">${items.length}</span><p>${note}</p></header>
      <div class="mg-grid">${items.map(mItem).join("")}
      </div>
    </section>`).join("")}
  </main>
</div>`,
  script: js("page-modals.js"),
});

// ---------- Empty states: every one in src/, drawn at rest in the box it fills in the app ----------
// The copy is the app's (src/components), with the preview's sample names filled in. Variants that differ in copy
// (engine, a filter or not, more to scan or not) are separate cards. A run's outcome with nothing to list (Done, a
// write, Stopped) is here too. Not here: loading (the spinner), the error box, an unsupported type.
const eE = (strong, span = "", extra = "") => `<div class="empty">${strong ? `<strong>${strong}</strong>` : ""}${span ? `<span>${span}</span>` : ""}${extra}</div>`;
const eLink = (t) => `<button type="button" class="link">${t}</button>`;
const eBtn = (t, cls = "", icon = "") => `<button type="button" class="btn${cls}">${icon ? ic(icon) : ""}${t}</button>`;
// the box each one fills: the work area under a tab, a sidebar, a dialog, Home
const sPane = (html) => `<div class="eg-pane"><div class="state">${html}</div></div>`;
const sSide = (title, q, tree, ph = "Filter") => `<aside class="sidebar eg-side"><div class="side-head"><h2>${title}</h2></div><div class="side-tools"><div class="search">${ic("search")}<input class="field" value="${esc(q)}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" spellcheck="false"></div></div><div class="tree">${tree}</div></aside>`;
const sDlg = (title, body, foot = "") => `<div class="backdrop"><div class="dialog eg-dlg" role="dialog" aria-label="${esc(title)}"><h2>${title}</h2>${body}${foot ? `<footer>${foot}</footer>` : ""}</div></div>`;
const sPick = (q, line) => sDlg("Tables to draw", `<p class="help">Tables of <strong>public</strong> on shop_prod. Only the tables you pick are read from the catalog and drawn.</p><div class="search">${ic("search")}<input class="field" type="search" value="${esc(q)}" placeholder="Filter tables" aria-label="Filter tables"></div><div class="ep-list eg-ep">${line}</div>`, `<span class="ep-n">0 picked</span><button type="button" class="btn">Cancel</button><button type="button" class="btn btn--primary" disabled>Show diagram</button>`).replace('class="dialog eg-dlg"', 'class="dialog eg-dlg erd-pick"');
const sInfo = (title, empty) => sDlg(title, `<div class="info-body">${empty}</div>`, `<button type="button" class="btn" disabled>${ic("refresh-cw")}Refresh</button><button type="button" class="btn btn--primary">Close</button>`).replace('class="dialog eg-dlg"', 'class="dialog eg-dlg info-dlg"');
const sHome = (q, inner) => `<div class="home eg-home"><div class="home-inner"><div class="eg-home-bar"><div class="search">${ic("search")}<input class="field" value="${esc(q)}" placeholder="Search connections" aria-label="Search connections"></div><button type="button" class="btn btn--primary">${ic("plus")}New connection</button></div>${inner}</div></div>`;
const sStruct = (html) => `<div class="eg-pane"><div class="structure">${html}</div></div>`;
const RUN_HINT = { sql: "⌘↵ runs the selection or the statement at the cursor, ⇧⌘↵ the whole editor.", mongo: "⌘↵ runs the selection or the statement at the cursor.", redis: "⌘↵ runs the command on the cursor's line, ⇧⌘↵ every line in order." };
// [id, title, component, when it shows, stage]
const EMPTY_GROUPS = [
  ["first", "Nothing yet", "Before there is anything to show: no tab, no run, nothing typed, nothing kept.", [
    ["no-tab", "No tab open", "App.tsx", "A connection is open and every tab is closed. SQL engines.", sPane(eE("No tab open", "Open a table from the schema, or start a query.", eBtn("New query")))],
    ["no-tab-mongo", "No tab open, MongoDB", "App.tsx", "The same, on a MongoDB connection.", sPane(eE("No tab open", "Open a collection from the databases, or start a query.", eBtn("New query")))],
    ["run-sql", "Run a query", "QueryPane.tsx", "A query tab that hasn't run yet. SQL engines.", sPane(eE("Run a query to see its rows here", RUN_HINT.sql))],
    ["run-mongo", "Run a query, MongoDB", "QueryPane.tsx", "The same on MongoDB: no ⇧⌘↵.", sPane(eE("Run a query to see its rows here", RUN_HINT.mongo))],
    ["run-redis", "Run a query, Redis", "QueryPane.tsx", "The same on Redis: lines, not statements.", sPane(eE("Run a query to see its rows here", RUN_HINT.redis))],
    ["messages", "No messages yet", "QueryPane.tsx", "The Messages sub-tab before the first run.", `<div class="eg-pane"><div class="state"><pre class="code messages" aria-label="Messages"><span class="l">No messages yet</span></pre></div></div>`],
    ["history-none", "No history", "Sidebar.tsx", "History rail, nothing run on this connection yet.", sSide("History", "", eE("No queries on shop_prod yet", "Each query you run is kept here, on this Mac."), "Search shop_prod history")],
    ["saved-none", "No saved queries", "Sidebar.tsx", "Saved rail, nothing saved yet.", sSide("Saved queries", "", eE("No saved queries", "Save a query from its tab (⌘S) to keep it here."), "Search saved queries")],
    ["schemas-none", "No schemas", "Sidebar.tsx", "Schema sidebar, SQL engines: the server has no schema the login can see. Today the tree is blank.", sSide("Schema", "", "", "Filter tables")],
    ["dbs-none-mongo", "No databases, MongoDB", "Sidebar.tsx", "MongoDB: only admin, config and local. Today only the System databases folder shows. Cassandra the same, with keyspaces.", sSide("Databases", "", group("system", "System databases", 3, 0, false), "Filter collections")],
    ["erd-none", "No tables picked", "DiagramPane.tsx", "A diagram tab before its first Show. The button hides while the picker is open.", sPane(eE("No tables picked", "Pick the tables of public to draw. Only those are read from the catalog.", eBtn("Pick tables", " btn--primary", "list-checks")))],
    ["fields-none", "No fields", "CollectionPane.tsx", "The Fields tab of a collection before a page of documents is read.", sStruct(`<h3>Fields</h3><p class="muted">Read some documents first: Fields come from the page.</p>`)],
    ["home-zero", "No connections", "Home.tsx", "Home on a fresh install: the one list, holding only the New connection card. No search box until there's a connection.", `<div class="home eg-home"><div class="home-inner"><section class="conn-group" aria-label="On this Mac"><div class="group-head"><h2>On this Mac</h2></div><div class="projects">${newCard()}</div></section></div></div>`],
  ]],
  ["data", "Nothing in it", "The read worked and came back empty.", [
    ["table-none", "Table has no rows", "TablePane.tsx", "A table tab, no where filter, zero rows.", sPane(eE("orders has no rows"))],
    ["coll-none", "Collection has no documents", "CollectionPane.tsx", "A collection tab, empty filter, zero documents.", sPane(eE("carts has no documents", "", eLink("Add a document")))],
    ["query-rows", "Query returned no rows", "QueryPane.tsx", "A select that ran and returned nothing. SQL and Redis.", sPane(eE("The query returned no rows"))],
    ["query-docs", "Query returned no documents", "QueryPane.tsx", "A find or aggregate that returned nothing.", sPane(eE("The query returned no documents"))],
    ["nil", "(nil)", "QueryPane.tsx", "Redis: a read whose reply is nil.", sPane(eE("(nil)", "No value: the key does not exist, or it expired."))],
    ["key-empty", "Key is empty", "KeyPane.tsx", "A key tab of a hash, list, set, zset or stream with nothing in it.", sPane(eE("cart:3107 is empty"))],
    ["key-more", "Nothing more", "KeyPane.tsx", "A key tab paged past its last item.", sPane(eE("Nothing more", "", eLink("Back to the first page")))],
    ["tree-nokeys", "Database has no keys", "Sidebar.tsx", "Redis sidebar: the scan finished and the database is empty. A one-line note, not an .empty block.", sSide("Keys", "", `<div class="tree-note">db3 has no keys</div>`, "Filter keys")],
    ["schema-none", "Schema is empty", "Sidebar.tsx", "Schema sidebar, SQL engines: a schema with no tables, views or functions. Today it opens to folders that each hold (0). Mongo's databases and Cassandra's keyspaces show the same.", sSide("Schema", "", `${schemaRow("public", "public", 13, 0, false, false)}\n${schemaRow("staging", "staging", 0, 0, true, false)}\n${group("staging/tables", "Tables", 0, 16, false)}\n${group("staging/views", "Views", 0, 16, false)}\n${group("staging/functions", "Functions", 0, 16, false)}\n${schemaRow("audit", "audit", 2, 0, false, false)}`, "Filter tables")],
    ["key-type", "Type Capy can't draw", "KeyPane.tsx", "A key tab of a module's type (ReJSON-RL, a Bloom filter): nothing to draw it with.", sPane(eE("Capy can't draw a ReJSON-RL yet", "Read it in a query tab with the module's own commands."))],
    ["info-gone", "Key is gone", "Modals.tsx", "Info on a Redis key that expired or was deleted after the tree read it.", sInfo("session:9a61c7b2", eE("session:9a61c7b2 is gone", "It expired or was deleted."))],
    ["struct-none", "No indexes, no foreign keys", "TablePane.tsx", "The table's Indexes view when it has neither.", sStruct(`<h3>Indexes</h3><p class="muted">No indexes.</p><h3>Foreign keys</h3><p class="muted">No foreign keys.</p>`)],
    ["coll-noidx", "No indexes, view", "CollectionPane.tsx", "The Indexes view of a MongoDB view.", sStruct(`<h3>Indexes</h3><p class="muted">No indexes. A view has none of its own.</p>`)],
    ["erd-gone", "Picked tables gone", "DiagramPane.tsx", "A saved diagram whose tables were dropped or renamed since.", sPane(eE("The picked tables are not in public any more", "They were dropped or renamed. Pick the tables to draw again.", eBtn("Pick tables", " btn--primary", "list-checks")))],
    ["erd-schema", "Schema has no tables", "DiagramPane.tsx", "The table picker on a schema with no tables.", sPick("", `<p class="ep-empty">audit has no tables</p>`).replace("<strong>public</strong>", "<strong>audit</strong>")],
  ]],
  ["outcome", "Outcome", "A run ended with nothing to list: it says what the statement did, or what happened to it.", [
    ["done-sql", "Done", "QueryPane.tsx", "A statement that changed rows and returned none. SQL engines.", sPane(eE("Done", "3 rows affected."))],
    ["written", "Write result", "QueryPane.tsx", "MongoDB, Redis, Elasticsearch, Qdrant: a write, with the server's own reply under it.", sPane(`<div class="empty write-res">${ic("circle-check", "ok-ico")}<strong>Deleted 312 documents from carts</strong><pre class="db-says">{ acknowledged: true, deletedCount: 312 }</pre></div>`)],
    ["stopped", "Cancelled", "QueryPane.tsx", "Cancel while it ran. The line is the engine's own: how it stopped.", sPane(eE("Cancelled", "Capy asked the database to stop the statement."))],
    ["timeout", "Stopped by the timeout", "QueryPane.tsx", "The statement timeout ran out.", sPane(eE("Stopped by the statement timeout", "Settings › Queries sets how long a statement may run."))],
  ]],
  ["match", "No match", "A filter or a search found nothing. Most offer a way back.", [
    ["home-q", "Home search", "Home.tsx", "Home's search over every connection.", sHome("stagng", `<div class="empty home-empty"><strong>No connection matches "stagng"</strong><span>Searches names, hosts, users, databases, files, engines and groups.</span>${eLink("Clear the search")}</div>`)],
    ["tree-sql", "Schema filter", "Sidebar.tsx", "Schema sidebar filter. SQL engines.", sSide("Schema", "invoce", eE(`Nothing matches "invoce"`, "Searches table, view and function names in the schemas loaded so far.", eLink("Clear the filter")), "Filter tables")],
    ["tree-mongo", "Databases filter", "Sidebar.tsx", "The same filter on MongoDB.", sSide("Databases", "invoce", eE(`Nothing matches "invoce"`, "Searches collection and view names in the databases loaded so far.", eLink("Clear the filter")), "Filter collections")],
    ["tree-redis", "Keys filter", "Sidebar.tsx", "Redis keys filter: matches the keys read so far; Enter scans the database.", sSide("Keys", "sesion:*", eE(`Nothing matches "sesion:*"`, "Searches the keys read so far. Press Enter to scan db0 for keys that match.", eLink("Clear the filter")), "Filter keys")],
    ["tree-ttl-more", "TTL only, more to scan", "Sidebar.tsx", "Redis: Expiring only is on, none read so far has a TTL, the scan isn't done.", sSide("Keys", "", eE("No key read so far expires", "Scan more to read more keys."), "Filter keys")],
    ["tree-ttl-all", "TTL only, all scanned", "Sidebar.tsx", "The same, once every key has been read.", sSide("Keys", "", eE("No key read so far expires", "None of the keys has a TTL."), "Filter keys")],
    ["history-q", "History search", "Sidebar.tsx", "History rail search.", sSide("History", "pg_locks", eE("Nothing matches", "Searches the SQL text."), "Search shop_prod history")],
    ["saved-q", "Saved search", "Sidebar.tsx", "Saved rail search.", sSide("Saved queries", "churn", eE("Nothing matches", "Searches names and SQL."), "Search saved queries")],
    ["table-q", "Table where filter", "TablePane.tsx", "A table tab with a where clause that matches no row.", sPane(eE("No row of orders matches this filter", "The where clause is sent as you typed it.", eLink("Clear the filter")))],
    ["coll-q", "Collection filter", "CollectionPane.tsx", "A collection tab with a filter that matches no document.", sPane(eE("No document in orders matches this filter", "", eLink("Clear the filter")))],
    ["key-q-more", "Hash pattern, more to scan", "KeyPane.tsx", "A hash key tab with a pattern; HSCAN hasn't finished.", sPane(eE("No field in user:3107 matches addr*", "HSCAN has more to read: the next page may hold some.", eLink("Clear the pattern")))],
    ["key-q-set", "Set pattern", "KeyPane.tsx", "A set key tab with a pattern; SSCAN read it all.", sPane(eE("No member in tags:7 matches vip*", "", eLink("Clear the pattern")))],
    ["erd-q", "Table picker filter", "DiagramPane.tsx", "The diagram's table picker, filter typed.", sPick("invoce", `<p class="ep-empty">No table matches invoce</p>`)],
  ]],
];
// ---------- the redesign: what each one becomes (shown by default; the bar's Current shows the app as it is) ----------
// One family, three sizes. A tinted mark in water rings (the onsen of the icon), the title with the thing's name in
// mono, one line, then the way out as a real button. Colour says why it is empty: Turquoise nothing yet, River
// nothing in it, Carrot no match. A filter that found nothing shows what was typed as a chip; its × clears it.
// Keys are drawn as keys. The capybara itself only greets: no connections, no tab open.
const capy = `<span class="es-capy about-onsen ping" aria-hidden="true"><span class="steam"><b></b><b></b><b></b></span><i></i><i></i><i></i><img src="../../public/app-icon.png" alt=""></span>`;
const nBtn = (t, icon = "", cls = "") => eBtn(t, cls, icon);
const ENGINES_ROW = `<ul class="es-engines" aria-label="Engines">${["postgres", "mysql", "mariadb", "sqlite", "mssql", "oracle", "cockroach", "supabase", "clickhouse", "duckdb", "cassandra", "dynamodb", "mongo", "redis", "elasticsearch", "opensearch", "qdrant"].map((e) => `<li>${engIco(e, 16)}${ENGINE_NAME[e]}</li>`).join("")}</ul>`;
const EMPTY_NEXT = {
  // nothing yet
  "no-tab": sPane(es({ art: capy, title: "No tab open", line: "Open a table from the schema, or start a query.", actions: `${nBtn("New query", "square-code", " btn--primary")}<span class="es-hint">${kb("⌘")}${kb("T")}</span>` })),
  "no-tab-mongo": sPane(es({ art: capy, title: "No tab open", line: "Open a collection from the databases, or start a query.", actions: `${nBtn("New query", "square-code", " btn--primary")}<span class="es-hint">${kb("⌘")}${kb("T")}</span>` })),
  "run-sql": sPane(es({ icon: "play", title: "Run a query to see its rows here", keys: NKEYS.sql })),
  "run-mongo": sPane(es({ icon: "play", title: "Run a query to see its rows here", keys: NKEYS.mongo })),
  "run-redis": sPane(es({ icon: "play", title: "Run a query to see its rows here", keys: NKEYS.redis })),
  messages: sPane(es({ icon: "message-square-text", title: "No messages yet", line: "Notices and timings land here after a run." })),
  "history-none": sSide("History", "", es({ size: "sm", icon: "history", title: `No queries on ${ob("shop_prod")} yet`, line: "Each query you run is kept here, on this Mac." }), "Search shop_prod history"),
  "saved-none": sSide("Saved queries", "", es({ size: "sm", icon: "bookmark", title: "No saved queries", line: `Save a query from its tab with ${kb("⌘")}${kb("S")} to keep it here.` }), "Search saved queries"),
  "erd-none": sPane(es({ icon: "network", title: "No tables picked", line: `Pick the tables of ${ob("public")} to draw. Only those are read from the catalog.`, actions: nBtn("Pick tables", "list-checks", " btn--primary") })),
  "fields-none": sStruct(`<h3>Fields</h3>${esRow("braces", "Read some documents first.", "Fields come from the page.")}`),
  "home-zero": `<div class="home eg-home"><div class="home-inner">${es({ size: "xl", art: capy, title: "No connections yet", line: "Add a database and Capy keeps it here. Passwords stay in the macOS keychain.", actions: newCard().replace('class="project-card project-card--new conn-card"', 'class="btn btn--primary"') + ENGINES_ROW })}</div></div>`,
  // nothing in it
  "table-none": sPane(es({ tone: "empty", icon: "rows-3", title: `${ob("orders")} has no rows` })),
  "coll-none": sPane(es({ tone: "empty", icon: "braces", title: `${ob("carts")} has no documents`, actions: nBtn("Add a document", "plus") })),
  "query-rows": sPane(es({ tone: "empty", icon: "inbox", title: "The query returned no rows" })),
  "query-docs": sPane(es({ tone: "empty", icon: "inbox", title: "The query returned no documents" })),
  nil: sPane(es({ tone: "empty", icon: "circle-slash", title: ob("(nil)"), line: "No value: the key does not exist, or it expired." })),
  "key-empty": sPane(es({ tone: "empty", icon: "key-round", title: `${ob("cart:3107")} is empty` })),
  "key-more": sPane(es({ tone: "empty", icon: "inbox", title: "Nothing more", actions: nBtn("Back to the first page", "chevrons-left") })),
  "tree-nokeys": sSide("Keys", "", es({ size: "sm", tone: "empty", icon: "key-round", title: `${ob("db3")} has no keys` }), "Filter keys"),
  // the schema tree: a schema (database, keyspace) with nothing in it shows this in place of its (0) folders
  "schema-none": sSide("Schema", "", `${schemaRow("public", "public", 13, 0, false, false)}\n${schemaRow("staging", "staging", 0, 0, true, false)}\n${es({ size: "sm", tone: "empty", icon: "table-2", title: `${ob("staging")} is empty`, line: "No tables, views or functions." })}\n${schemaRow("audit", "audit", 2, 0, false, false)}`, "Filter tables"),
  "schemas-none": sSide("Schema", "", es({ size: "sm", icon: "database", title: "No schemas yet", line: "Create one in a query tab, then refresh." }), "Filter tables"),
  "dbs-none-mongo": sSide("Databases", "", `${es({ size: "sm", icon: "database", title: "No databases yet", line: "A database shows here once something writes to it." })}\n${group("system", "System databases", 3, 0, false)}`, "Filter collections"),
  "key-type": sPane(es({ tone: "stop", icon: "square-code", title: `Capy can't draw a ${ob("ReJSON-RL")} yet`, line: "Read it in a query tab with the module's own commands." })),
  "info-gone": sInfo("session:9a61c7b2", es({ tone: "empty", icon: "timer-off", title: `${ob("session:9a61c7b2")} is gone`, line: "It expired or was deleted." })),
  "struct-none": sStruct(`<h3>Indexes</h3>${esRow("key-round", "No indexes.")}<h3>Foreign keys</h3>${esRow("link", "No foreign keys.")}`),
  "coll-noidx": sStruct(`<h3>Indexes</h3>${esRow("key-round", "No indexes.", "A view has none of its own.")}`),
  "erd-gone": sPane(es({ tone: "empty", icon: "unlink", title: `The picked tables are not in ${ob("public")} any more`, line: "They were dropped or renamed. Pick the tables to draw again.", actions: nBtn("Pick tables", "list-checks", " btn--primary") })),
  "erd-schema": sPick("", es({ size: "sm", tone: "empty", icon: "table-2", title: `${ob("audit")} has no tables` })).replace("<strong>public</strong>", "<strong>audit</strong>"),
  // outcome: Emerald says what it did, Asphalt what happened to it; Run again keeps the statement and its ⌘↵
  "done-sql": sPane(es({ tone: "done", icon: "circle-check", title: "Done", line: "3 rows affected." })),
  written: sPane(es({ tone: "done", icon: "circle-check", title: `Deleted 312 documents from ${ob("carts")}`, extra: `<pre class="db-says es-says">{ acknowledged: true, deletedCount: 312 }</pre>` })),
  stopped: sPane(es({ tone: "stop", icon: "circle-stop", title: "Cancelled", line: "Capy asked the database to stop the statement.", actions: `${nBtn("Run again", "rotate-ccw")}<span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })),
  timeout: sPane(es({ tone: "stop", icon: "timer-off", title: "Stopped by the statement timeout", line: "Settings › Queries sets how long a statement may run.", actions: `${nBtn("Run again", "rotate-ccw")}<span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })),
  // no match
  "home-q": sHome("stagng", es({ size: "xl", tone: "match", icon: "search-x", title: `No connection matches ${qc("stagng", "Clear the search")}`, line: "Searches names, hosts, users, databases, files, engines and groups." })),
  "tree-sql": sSide("Schema", "invoce", es({ size: "sm", tone: "match", icon: "search-x", title: `Nothing matches ${qc("invoce")}`, line: "Searches table, view and function names in the schemas loaded so far." }), "Filter tables"),
  "tree-mongo": sSide("Databases", "invoce", es({ size: "sm", tone: "match", icon: "search-x", title: `Nothing matches ${qc("invoce")}`, line: "Searches collection and view names in the databases loaded so far." }), "Filter collections"),
  "tree-redis": sSide("Keys", "sesion:*", es({ size: "sm", tone: "match", icon: "search-x", title: `Nothing matches ${qc("sesion:*")}`, line: `Searches the keys read so far. ${kb("↵")} scans ${ob("db0")} for keys that match.` }), "Filter keys"),
  "tree-ttl-more": sSide("Keys", "", es({ size: "sm", tone: "match", icon: "timer-off", title: "No key read so far expires", line: "Scan more to read more keys." }), "Filter keys"),
  "tree-ttl-all": sSide("Keys", "", es({ size: "sm", tone: "match", icon: "timer-off", title: "No key read so far expires", line: "None of the keys has a TTL." }), "Filter keys"),
  "history-q": sSide("History", "pg_locks", es({ size: "sm", tone: "match", icon: "search-x", title: `Nothing matches ${qc("pg_locks", "Clear the search")}`, line: "Searches the SQL text." }), "Search shop_prod history"),
  "saved-q": sSide("Saved queries", "churn", es({ size: "sm", tone: "match", icon: "search-x", title: `Nothing matches ${qc("churn", "Clear the search")}`, line: "Searches names and SQL." }), "Search saved queries"),
  "table-q": sPane(es({ tone: "match", icon: "search-x", title: `No row of ${ob("orders")} matches this filter`, line: "The where clause is sent as you typed it.", actions: qc("status = 'lost'") })),
  "coll-q": sPane(es({ tone: "match", icon: "search-x", title: `No document in ${ob("orders")} matches this filter`, actions: qc('{ status: "lost" }') })),
  "key-q-more": sPane(es({ tone: "match", icon: "search-x", title: `No field in ${ob("user:3107")} matches ${qc("addr*", "Clear the pattern")}`, line: "HSCAN has more to read: the next page may hold some." })),
  "key-q-set": sPane(es({ tone: "match", icon: "search-x", title: `No member in ${ob("tags:7")} matches ${qc("vip*", "Clear the pattern")}` })),
  "erd-q": sPick("invoce", es({ size: "sm", tone: "match", icon: "search-x", title: `No table matches ${qc("invoce")}` })),
};
for (const [, , , items] of EMPTY_GROUPS) for (const [id] of items) if (!EMPTY_NEXT[id]) throw new Error(`empty states: no redesign for ${id}`);

// The page groups them by kind: where on screen the state sits. The groups above (why it's empty) ride on each card
// as a tag. The kind is read from the box helper that drew the stage.
const EMPTY_KINDS = [
  ["page", "Page", "The work area under a tab: table, collection, key, query results, diagram, and their Columns, Indexes and Fields views."],
  ["sidebar", "Sidebar", "The panel left of the work area: Schema or Databases or Keys, History, Saved queries."],
  ["modal", "Modal", "Inside a dialog: Info, and the diagram's table picker."],
  ["home", "Home", "Home, the connections screen."],
];
const kindOf = (stage) => stage.startsWith("<aside") ? "sidebar" : stage.startsWith('<div class="backdrop"') ? "modal" : stage.startsWith('<div class="home') ? "home" : "page";
const EMPTY_BY_KIND = EMPTY_KINDS.map(([k, name, note]) => [k, name, note, EMPTY_GROUPS.flatMap(([, cat, , items]) => items.filter((it) => kindOf(it[4]) === k).map((it) => [...it, cat]))]);
const EMPTY_COUNT = EMPTY_GROUPS.reduce((n, g) => n + g[3].length, 0);
if (EMPTY_BY_KIND.reduce((n, g) => n + g[3].length, 0) !== EMPTY_COUNT) throw new Error("empty states: a card has no kind");
const eItem = ([id, title, file, when, stage, cat]) => `
      <article class="mg-item eg-item" id="e-${id}">
        <header class="mg-cap"><h3><a href="#e-${id}">${title}</a></h3><span class="eg-cat">${cat}</span><span class="mg-kind">${file}</span><p class="mg-where">${when}</p></header>
        <div class="mg-stage eg-stage"><div class="eg-v" data-v="new">${EMPTY_NEXT[id]}</div><div class="eg-v" data-v="cur" hidden>${stage}</div></div>
      </article>`;
pages["empty.html"] = page({
  title: "ypacapy preview, empty states",
  desc: "Design preview of every empty state in ypacapy on one page, by where it sits: the page under a tab, the sidebar, a modal and Home.",
  barHtml: bar("empty", [["all", `All ${EMPTY_COUNT}`], ...EMPTY_BY_KIND.map(([g, name, , items]) => [g, `${name} ${items.length}`])]),
  body: `
<div class="mg">
  <nav class="mg-toc" aria-label="Empty states">${EMPTY_BY_KIND.map(([g, name, , items]) => `
    <p class="mg-toc-h" data-toc="${g}">${name}</p>
    <ul data-toc="${g}">${items.map(([id, title]) => `<li><a href="#e-${id}">${title}</a></li>`).join("")}</ul>`).join("")}
  </nav>
  <main class="mg-main">
    <div class="eg-ver"><div class="seg" role="group" aria-label="Design"><button type="button" data-ver="new" aria-pressed="true">Redesign</button><button type="button" data-ver="cur" aria-pressed="false">Current</button></div><p>Redesign: one family in three sizes. Turquoise is nothing yet, River nothing in it, Carrot no match, Emerald done, Asphalt stopped.</p></div>${EMPTY_BY_KIND.map(([g, name, note, items]) => `
    <section class="mg-group" data-group="${g}" aria-labelledby="eg-${g}">
      <header class="mg-group-head"><h2 id="eg-${g}">${name}</h2><span class="mg-n">${items.length}</span><p>${note}</p></header>
      <div class="mg-grid eg-grid">${items.map(eItem).join("")}
      </div>
    </section>`).join("")}
  </main>
</div>`,
  script: js("page-empty.js"),
});

// ---------- Task manager: what's running, and stopping it ----------
// While any query runs on any connection, a chip shows in the title strip: how many, and how long the oldest has been
// going. Nothing runs: an Activity button in its place. The chip opens a popover of ypacapy's own runs, each with Stop
// (the same cancel as the result pane's: pg_cancel_backend, KILL QUERY, killOp). The popover's Task manager button, the
// Activity button and ⌥⌘A (with nothing running) open the Task manager: the same runs as a table. Only ypacapy's runs:
// it reads nothing from the server.
// Beside the update chip it sits on the left, so the update chip keeps its place by the gear as runs come and go.
const TM_CONN = { shop_prod: ["postgres", 6], legacy_cms: ["mysql", 3], "analytics.sqlite": ["sqlite", 2] };
const tmTile = (conn, size = 13) => { const [engine, n] = TM_CONN[conn]; return `<span class="proj-tile proj-tile--sm tm-tile" style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)">${engIco(engine, size)}</span>`; };
const mmss = (s) => `${Math.floor(s / 60)}:${p2(s % 60)}`;
// [id, connection, tab, sql, seconds, kind, note]
const TM_RUNS = [
  ["r1", "shop_prod", "Query 1", "select c.email, c.is_vip, count(*) as refunds, sum(o.total) as refunded from orders o join customers c on c.id = o.customer_id where o.status = 'refunded' group by 1, 2", 102, "read", ""],
  ["r2", "legacy_cms", "Query 2", "update posts set slug = lower(slug) where slug <> lower(slug)", 19, "write", "Stopping rolls this statement back. Nothing else is touched."],
  ["r3", "analytics.sqlite", "Query 1", "select date(ts) as day, count(*) from events group by 1 order by 1", 7, "read", "SQLite stops at the next row it reads."],
];
const tmStopVia = { shop_prod: "pg_cancel_backend(48211)", legacy_cms: "KILL QUERY 9113", "analytics.sqlite": "an interrupt" };
const tmRun = ([id, conn, tab, sql, s, kind, note]) => `
            <li class="tm-run" data-run="${id}"${kind === "write" ? ' data-kind="write"' : ""}>
              ${tmTile(conn)}
              <div class="tm-run-main">
                <button type="button" class="tm-where" title="Go to ${tab} on ${conn}"><strong>${conn}</strong><span class="tm-tab">${tab}</span>${kind === "write" ? '<span class="tm-tag">write</span>' : ""}</button>
                <code class="tm-sql" title="${esc(sql)}">${esc(sql)}</code>${note ? `
                <span class="tm-note" data-note>${note}</span>` : ""}
                <span class="tm-note tm-note--stop" data-stopping hidden>${ic("loader-circle", "upd-spin")}Asked ${conn} to stop it, with ${tmStopVia[conn]}</span>
              </div>
              <span class="tm-time" data-since="${s}">${mmss(s)}</span>
              <button type="button" class="icon-btn tm-stop" aria-label="Stop ${tab} on ${conn}" title="Stop">${ic("circle-stop")}</button>
            </li>`;
const TM_ANCHOR = `
      <div class="tm-anchor" data-tm-anchor>
        <button type="button" class="icon-btn tm-idle" data-tm-idle title="Task manager  ⌥⌘A" aria-label="Task manager: nothing running">${ic("activity")}</button>
        <button type="button" class="tm-chip" data-tm-chip aria-haspopup="dialog" aria-expanded="false" title="Running queries  ⌥⌘A"><span class="tm-pulse" aria-hidden="true"><i></i></span><span data-tm-count>3 running</span><span class="tm-chip-time" data-tm-oldest>1:42</span></button>
        <div class="tm-pop" role="dialog" aria-label="Running queries" hidden>
          <div class="tm-pop-head"><p class="upd-title" data-tm-title>3 queries running</p><span class="upd-sub" data-tm-sub>On 3 connections, from this Mac</span></div>
          <ol class="tm-runs">${TM_RUNS.map(tmRun).join("")}
          </ol>
          <p class="tm-done" data-tm-done hidden>${ic("circle-check")}Nothing running now.</p>
          <div class="tm-pop-foot">
            <button type="button" class="btn btn--quiet" data-tm-open>${ic("activity")}Task manager</button>
            <button type="button" class="btn" data-tm-stopall>${ic("circle-stop")}Stop all</button>
          </div>
        </div>
      </div>`;
// the Task manager: ypacapy's runs as a table, the same Stop
const tmAppRow = ([id, conn, tab, sql, s, kind]) => `
              <tr data-run="${id}">
                <td><span class="tm-conn">${tmTile(conn)}${conn}</span></td>
                <td><button type="button" class="tm-link">${tab}</button>${kind === "write" ? '<span class="tm-tag">write</span>' : ""}</td>
                <td class="tm-q"><code title="${esc(sql)}">${esc(sql)}</code></td>
                <td class="num"><span class="tm-time" data-since="${s}">${mmss(s)}</span></td>
                <td class="tm-act"><button type="button" class="btn tm-row-stop">${ic("circle-stop")}Stop</button></td>
              </tr>`;
const TM_DLG = `
<div class="backdrop" id="tm-dlg" hidden>
  <div class="dialog wide tm" role="dialog" aria-modal="true" aria-labelledby="tm-h">
    <header class="tm-head">
      <h2 id="tm-h">Task manager</h2><span class="tm-n" data-tm-n>3</span>
      <button type="button" class="icon-btn tm-x" data-tm-close aria-label="Close" title="Close  Esc">${ic("x")}</button>
    </header>
    <section class="tm-pane">
      <p class="tm-lede">Queries ypacapy is running right now, on every open connection. Stop asks the server to cancel the statement. Its tab says Cancelled.</p>
      <div class="tm-table-wrap">
        <table class="tm-table">
          <colgroup><col style="width:170px"><col style="width:128px"><col><col style="width:100px"><col style="width:96px"></colgroup>
          <thead><tr><th scope="col">Connection</th><th scope="col">Tab</th><th scope="col">Query</th><th scope="col" class="num">Running</th><th scope="col"><span class="visually-hidden">Stop</span></th></tr></thead>
          <tbody>${TM_RUNS.map(tmAppRow).join("")}
          </tbody>
        </table>
      </div>
      <div class="tm-none" data-tm-none hidden>${es({ size: "sm", icon: "circle-check", title: "Nothing running", line: "Queries show up here while they run." })}</div>
    </section>
    <footer class="tm-foot">
      <button type="button" class="btn" data-tm-stopall2>${ic("circle-stop")}Stop all</button>
    </footer>
  </div>
</div>`;
pages["tasks.html"] = page({
  title: "ypacapy preview, task manager",
  desc: "Design preview of ypacapy's task manager: the running-queries chip in the title strip, its popover with Stop, the Task manager, and all of it beside the update chip.",
  barHtml: bar("tasks", [["chip", "Running: chip"], ["pop", "Popover"], ["pop-stopping", "Popover: stopping"], ["pop-one", "Popover: one run"], ["idle", "Nothing running"], ["tm", "Task manager"], ["tm-stopping", "Task manager: stopping"], ["tm-none", "Task manager: nothing running"], ["upd", "With update"], ["upd-pop", "With update: running popover"], ["upd-open", "With update: update popover"], ["upd-dl", "With update: downloading"], ["upd-ready", "With update: restart"], ["upd-idle", "Update only, nothing running"]]),
  body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work: queryWork, chip: TM_ANCHOR + UPD_CHIP, overlay: TM_DLG }),
  script: js("page-updates.js") + js("page-tasks.js"),
});

// Console history: a bar at the foot of the work area, over every tab, logging each statement ypacapy sent to the
// connection in front: what you typed in a console and what ypacapy wrote itself (table reads, saves, schema tree,
// columns, autocomplete, heartbeat pings). Kept in memory for this run only, the last 1,000 per connection; ⌘J opens it.
const CH_KW = /\b(select|from|where|join|on|group|by|order|limit|offset|update|set|insert|into|values|delete|and|or|not|in|as|case|when|then|else|end|null|desc|asc|using|count|sum|coalesce|cast|is|db|find|aggregate|SCAN|MATCH|COUNT|TYPE|TTL|HSCAN|GET|PING|AUTH|SELECT|INFO|MEMORY|USAGE)\b/g;
const chHl = (sqlText) => esc(sqlText).replace(/'[^']*'/g, (m) => `\u0001${m}\u0002`).split(/(\u0001[^\u0002]*\u0002)/).map((part) =>
  part.startsWith("\u0001") ? `<span class="q-s">${part.slice(1, -1)}</span>` : part.replace(CH_KW, '<span class="q-k">$1</span>').replace(/\b(\d+)\b/g, '<span class="q-n">$1</span>')).join("");
// [time, who: you | app, what, statement, result, duration, flags (err | write | ping | cancel), error message]
const CH_PG = [
  ["09:30:02.104", "app", "Connect", "select current_database()::text, coalesce(current_schema()::text, 'public')", "1 row", "3 ms"],
  ["09:30:02.109", "app", "Connect", "set search_path to \"public\"; select pg_backend_pid()::text", "1 row", "1 ms"],
  ["09:30:02.131", "app", "Schema tree", "select nspname::text from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema' order by nspname", "2 rows", "2 ms"],
  ["09:30:02.140", "app", "Schema tree · public", "select c.relname::text, c.relkind::text, case when c.reltuples < 0 then null else c.reltuples::bigint::text end from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind in ('r', 'v', 'm', 'p') order by c.relname", "11 rows", "4 ms"],
  ["09:30:32.140", "app", "Heartbeat", "select 1", "ok", "1 ms", "ping"],
  ["09:31:15.802", "app", "orders · Rows", "select * from \"public\".\"orders\"\nwhere status in ('paid', 'shipped', 'refunded')\nlimit 20", "20 rows", "6 ms"],
  ["09:31:15.806", "app", "orders · Columns", "select a.attname::text, format_type(a.atttypid, a.atttypmod), (not a.attnotnull)::text, pg_get_expr(d.adbin, d.adrelid) from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum", "9 rows", "3 ms"],
  ["09:31:44.290", "app", "orders · Rows", "select * from \"public\".\"orders\"\nwhere status in ('paid', 'shipped', 'refunded')\norder by \"total\" desc\nlimit 20", "20 rows", "11 ms"],
  ["09:33:02.140", "app", "Heartbeat", "select 1", "ok", "1 ms", "ping"],
  ["09:38:10.551", "you", "Query 1", "select id, totl from orders", "error", "2 ms", "err", "column \"totl\" does not exist"],
  ["09:38:59.020", "app", "Autocomplete · customers", "select a.attname::text, format_type(a.atttypid, a.atttypmod) from pg_attribute a where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum", "7 rows", "2 ms"],
  ["09:41:07.412", "you", "Query 1", "select c.email, count(*) as refunds from customers c join refunds r on r.customer_id = c.id group by c.email", "14 rows", "18 ms"],
  ["09:42:30.007", "app", "orders · Save", "update \"public\".\"orders\" set \"status\" = 'shipped' where \"id\" = 10463", "1 row", "4 ms", "write"],
  ["09:43:05.661", "you", "Query 2", "select * from events e join sessions s using (session_id)", "cancelled", "32.1 s", "cancel"],
];
const CH_MONGO = [
  ["10:02:11.020", "app", "Connect", "db.adminCommand({ listDatabases: 1, nameOnly: true })", "3 dbs", "8 ms"],
  ["10:02:11.044", "app", "Schema tree", "db.getSiblingDB(\"shop\").runCommand({ listCollections: 1, nameOnly: true })", "6 colls", "5 ms"],
  ["10:02:11.051", "app", "Schema tree", "db.orders.estimatedDocumentCount()", "~48k", "2 ms"],
  ["10:02:41.051", "app", "Heartbeat", "db.runCommand({ ping: 1 })", "ok", "1 ms", "ping"],
  ["10:03:20.310", "app", "orders · Documents", "db.orders.find({ status: 'paid' }).limit(20)", "20 docs", "9 ms"],
  ["10:03:20.318", "app", "orders · Indexes", "db.orders.getIndexes()", "3", "2 ms"],
  ["10:05:47.902", "you", "Console 1", "db.orders.aggregate([{ $match: { status: 'refunded' } }, { $group: { _id: '$customer_id', n: { $sum: 1 } } }])", "41 docs", "27 ms"],
  ["10:06:12.004", "app", "orders · Save", "db.orders.updateOne({ _id: ObjectId('6747c1e2a9f0b31d2c55e104') }, { $set: { status: 'shipped' } })", "1 doc", "6 ms", "write"],
];
const CH_REDIS = [
  ["10:12:01.300", "app", "Connect", "AUTH ••••••••", "ok", "1 ms"],
  ["10:12:01.302", "app", "Connect", "SELECT 0", "ok", "0 ms"],
  ["10:12:01.310", "app", "Key tree", "SCAN 0 MATCH * COUNT 500", "500 keys", "4 ms"],
  ["10:12:01.322", "app", "Key tree", "TYPE session:9f2c  ×500", "500", "6 ms"],
  ["10:12:31.322", "app", "Heartbeat", "PING", "PONG", "0 ms", "ping"],
  ["10:13:09.115", "app", "user:1042 · Fields", "HSCAN user:1042 0 COUNT 100", "12 fields", "1 ms"],
  ["10:13:09.117", "app", "user:1042 · Info", "TTL user:1042", "-1", "0 ms"],
  ["10:14:40.552", "you", "Console 1", "GET cart:9f2c", "nil", "0 ms"],
];
const CH_ES = [
  ["10:20:04.118", "app", "Connect", "GET /", "8.15.1", "64 ms"],
  ["10:20:04.183", "app", "Connect", "GET _cluster/health", "green", "5 ms"],
  ["10:20:04.190", "app", "Index tree", "GET _cat/indices?format=json&h=index,health,status,docs.count,store.size&expand_wildcards=open", "6 indices", "7 ms"],
  ["10:20:04.198", "app", "Index tree", "GET _data_stream", "2 streams", "3 ms"],
  ["10:20:04.201", "app", "Index tree", "GET _alias", "2 aliases", "3 ms"],
  ["10:20:34.201", "app", "Heartbeat", "HEAD /", "200", "2 ms", "ping"],
  ["10:20:51.507", "app", "orders · Documents", "POST orders/_search\n{ \"size\": 20, \"track_total_hits\": false, \"query\": { \"match_all\": {} } }", "20 hits", "9 ms"],
  ["10:20:51.512", "app", "orders · Mapping", "GET orders/_mapping", "13 fields", "3 ms"],
  ["10:21:30.044", "you", "Query 1", ELQ1.split("\n").slice(1).join("\n"), "8 hits", "12 ms"],
  ["10:22:12.380", "you", "Query 2", ELQ2.split("\n").slice(1).join("\n"), "10 buckets", "31 ms"],
  ["10:22:34.201", "app", "Heartbeat", "HEAD /", "200", "2 ms", "ping"],
  ["10:23:05.617", "you", "Query 3", ELQ3, "400", "2 ms", "err", "parsing_exception: unknown query [match_phrse] did you mean [match_phrase]?"],
  ["10:24:40.902", "you", "Query 4", ELQ4.split("\n").slice(1).join("\n"), "3,120 deleted", "842 ms", "write"],
  ["10:25:02.330", "you", "Query 5", ELQ5, "6 indices", "4 ms"],
];
// Elasticsearch requests read as Dev Tools: the method line, then the body. Collapsed, the body follows on the same line.
const chHlEl = (t) => t.split("\n").map((line) => {
  const mm = line.match(EL_METHOD);
  return mm && mm[4] ? hlEl(mm[1] + mm[2] + mm[3]) + hlEl(mm[4]) : hlEl(line);
}).join("\n");
// the bad name in an error ("column "totl"", "[match_phrse]") gets the editor's wavy underline where the statement uses it
const chMark = (html, msg) => {
  const tok = (msg.match(/"([^"]+)"|\[([^\]]+)\]/) || []).slice(1).find(Boolean);
  if (!tok) return html;
  const re = new RegExp(`((?:^|>)[^<]*?)\\b(${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`);
  return html.replace(re, '$1<span class="q-err">$2</span>');
};
// the outcome, as the card's left side leads with it
const chOutcome = (flag, res) => flag === "err" ? ["err", "circle-x", "Failed", /^\d{3}$/.test(res) ? `HTTP ${res}` : ""]
  : flag === "cancel" ? ["cancel", "circle-stop", "Cancelled", ""]
  : flag === "write" ? ["write", "pencil", res, "written"]
  : ["ok", "circle-check", res, ""];
const chRow = ([t, who, what, sqlText, res, ms, flag = "", msg = ""], i, { hl = chHl, lang = "SQL", says = "Postgres" } = {}) => {
  const lines = sqlText.split("\n");
  const [tone, icon, head, sub] = chOutcome(flag, res);
  return `
            <li class="ch-row" data-who="${who}"${flag ? ` data-flag="${flag}"` : ""}>
              <button type="button" class="ch-line" aria-expanded="false" aria-controls="ch-x-${i}">
                <span class="ch-time">${t}</span>
                <span class="ch-who" title="${who === "you" ? "You typed it" : "ypacapy wrote it"}">${who === "you" ? "you" : "app"}</span>
                <span class="ch-what">${what}</span>
                <code class="ch-sql">${hl(sqlText.replace(/\s*\n\s*/g, " "))}</code>
                ${flag === "write" ? '<span class="ch-tag">write</span>' : ""}<span class="ch-res">${res}</span>
                <span class="ch-ms">${ms}</span>
              </button>
              <div class="ch-x" id="ch-x-${i}" inert><div class="ch-x-in">
                <div class="ch-card">
                  <aside class="ch-out" data-tone="${tone}">
                    <p class="ch-out-head">${ic(icon)}<span>${esc(head)}</span>${sub ? `<small>${sub}</small>` : ""}</p>
                    <dl class="ch-facts">
                      <div><dt>Took</dt><dd class="num">${ms}</dd></div>
                      <div><dt>Sent</dt><dd class="num">${t}</dd></div>
                      <div><dt>${who === "you" ? "Typed in" : "Sent for"}</dt><dd>${what}</dd></div>
                      <div><dt>By</dt><dd>${who === "you" ? "You" : "ypacapy"}</dd></div>
                    </dl>
                  </aside>
                  <div class="ch-src">
                    <div class="ch-src-bar">
                      <span class="ch-lang">${lang}</span><span class="ch-count">${lines.length === 1 ? "1 line" : `${lines.length} lines`}</span>
                      <span class="ch-x-acts"><button type="button" class="icon-btn" aria-label="Copy the statement" title="Copy the statement">${ic("copy")}</button><button type="button" class="btn btn--quiet">${ic("square-code")}Open in a console</button></span>
                    </div>
                    <pre class="ch-full">${lines.map((l) => `<span class="ch-l">${msg ? chMark(hl(l), msg) : hl(l)}</span>`).join("")}</pre>${msg ? `
                    <div class="ch-err" role="note">${ic("circle-alert")}<div><p class="ch-err-who">${says} says</p><p class="ch-err-msg">${esc(msg)}</p></div></div>` : ""}
                  </div>
                </div>
              </div></div>
            </li>`;
};
const chList = (id, rows, hidden = false, opts = {}) => `
          <ol class="ch-list" id="${id}"${hidden ? " hidden" : ""}>${rows.map((r, i) => chRow(r, `${id}-${i}`, opts)).join("")}
          </ol>`;
const CH_LAST = CH_PG[CH_PG.length - 1];
const CONSOLE_BAR = `
      <section class="ch" id="ch" aria-label="Console history" data-open="false">
        <div class="ch-grip" role="separator" aria-orientation="horizontal" aria-label="Resize console history" title="Drag to resize"></div>
        <header class="ch-bar">
          <button type="button" class="ch-toggle" id="ch-toggle" aria-expanded="false" aria-controls="ch-body" title="Console history  ⌘J">
            ${ic("square-terminal", "ch-ico")}<span class="ch-title">Console history</span><span class="ch-n" id="ch-n">${CH_PG.filter((e) => e[6] !== "ping").length}</span>
          </button>
          <span class="ch-peek" id="ch-peek" aria-hidden="true"><span class="ch-time">${CH_LAST[0].slice(0, 8)}</span><span class="ch-who">you</span><code class="ch-sql">${chHl(CH_LAST[3])}</code><span class="ch-res" data-flag="cancel">${CH_LAST[4]}</span></span>
          <div class="ch-tools" id="ch-tools" hidden>
            <span class="ch-conn" id="ch-conn">on <strong>shop_prod</strong></span>
            <div class="seg ch-seg" role="group" aria-label="Show">
              <button type="button" aria-pressed="true" data-ch-who="all">All</button>
              <button type="button" aria-pressed="false" data-ch-who="you" title="Statements you typed in a console">You</button>
              <button type="button" aria-pressed="false" data-ch-who="app" title="Statements ypacapy wrote: table reads, saves, schema tree, columns, autocomplete">ypacapy</button>
            </div>
            <button type="button" class="ch-chip" id="ch-pings" aria-pressed="false" title="Heartbeat pings, every 30 s">${ic("radio")}Pings</button>
            <button type="button" class="ch-chip" id="ch-errs" aria-pressed="false">${ic("circle-alert")}Errors</button>
            <div class="search ch-search">${ic("search")}<input class="field" id="ch-q" placeholder="Filter" aria-label="Filter console history" autocomplete="off" spellcheck="false"></div>
            <button type="button" class="icon-btn" id="ch-fold" aria-label="Collapse all" title="Collapse all" disabled>${ic("chevrons-down-up")}</button>
            <button type="button" class="icon-btn" id="ch-clear" aria-label="Clear console history" title="Clear. It's only kept until ypacapy quits.">${ic("shredder")}</button>
          </div>
          <button type="button" class="icon-btn ch-chev" id="ch-chev" aria-label="Open console history" title="⌘J">${ic("chevron-up")}</button>
        </header>
        <div class="ch-body" id="ch-body" hidden>
          <p class="ch-cap" id="ch-cap" hidden>${ic("info")}<span>Keeping the last 1,000 on shop_prod. Older ones drop off the top.</span><button type="button" class="link" data-href="./settings.html?show=console">Change</button></p>${chList("ch-pg", CH_PG)}${chList("ch-mongo", CH_MONGO, true, { lang: "mongosh", says: "MongoDB" })}${chList("ch-redis", CH_REDIS, true, { lang: "Redis", says: "Redis" })}${chList("ch-es", CH_ES, true, { hl: chHlEl, lang: "Query DSL", says: "Elasticsearch" })}
          <div class="ch-none" id="ch-none" hidden>${es({ size: "sm", icon: "square-terminal", title: "Nothing sent to shop_prod yet", line: "Every statement ypacapy sends shows here: yours and its own. Kept until ypacapy quits." })}</div>
          <div class="ch-none" id="ch-off" hidden>${es({ size: "sm", icon: "square-terminal", title: "Console history is off", line: "Settings keeps 0 statements, so nothing is logged.", actions: '<button type="button" class="btn" data-href="./settings.html?show=console">Open Settings</button>' })}</div>
          <div class="ch-none" id="ch-nomatch" hidden><p class="muted">Nothing matches this filter.</p></div>
        </div>
      </section>`;
pages["console.html"] = page({
  title: "ypacapy preview, console history",
  desc: "Design preview of ypacapy's console history: a bar under every tab that logs each statement sent to the connection, typed by you or written by ypacapy.",
  barHtml: bar("console", [["closed", "Closed"], ["open", "Open"], ["you", "Only you"], ["app", "Only ypacapy"], ["pings", "With pings"], ["expand-ok", "Row opened"], ["expand", "Row opened: error"], ["filter", "Filtered"], ["nomatch", "No match"], ["none", "Nothing yet"], ["tall", "Dragged taller"], ["fold", "Two rows open"], ["one", "Setting: one at a time"], ["capped", "At the limit"], ["keep-none", "Setting: keep none"], ["mongo", "MongoDB"], ["redis", "Redis"], ["elastic", "Elasticsearch"]]),
  body: app({ current: "shop_prod", conns: CONNS, side: schemaSide("") + historySide + savedSide, work: queryWork + CONSOLE_BAR }),
  script: js("page-console.js"),
});

// ---------- SQL Server (proposed) ----------
// A SQL engine like PostgreSQL and MySQL: the same query tab, grid, guard and history. What is SQL Server's own: T-SQL in
// the editor, the row limit as top (n) with later pages as offset … fetch (which needs an order by), more than one result
// set from one run, PRINT lines and GO batches in Messages, and Cancel as an attention signal on the query's own connection.
const MSCONN = "erp_prod";
const MSCONNS = [CONNS[0], [MSCONN, "server", 4, "mssql"]];
const MSVER = "SQL Server 2022, 16.0.4135.4";
const MSTABS = [["q1", "square-code", "Query 1", "./mssql.html"], ["q2", "square-code", "Query 2", "./mssql.html?show=sets"], ["q3", "square-code", "Query 3", "./mssql.html?show=messages"], ["q4", "square-code", "Query 4", "./mssql.html?show=error"], ["q5", "square-code", "Query 5", "./mssql.html?show=paged-noorder"]];
const mstabs = (active, local) => tabsbar(active, local, { tabs: MSTABS, pinned: [], conn: MSCONN });
const MF = (t) => `<span class="q-f">${t}</span>`, MN = (t) => `<span class="q-n">${t}</span>`, MC = (t) => `<span class="q-c">${t}</span>`, MV = (t) => `<span class="q-tb">${t}</span>`;
const MSN = (t) => `<span class="q-s">N'${t}'</span>`, IND = (n) => `<span class="ind">${" ".repeat(n)}</span>`;
const msCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${MSTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const MSQ = {
  q1: [MC("-- Open invoices, newest first"), `${K("select")} i.id, i.number, v.name ${K("as")} vendor, i.amount, i.currency,`, `${IND(7)}i.issued_on, i.due_on, i.is_disputed, i.updated_at`, `${K("from")} ${TB("dbo.invoices")} i`, `${K("join")} ${TB("dbo.vendors")} v ${K("on")} v.id = i.vendor_id`, `${K("where")} i.status = ${MSN("open")}`, `${K("order by")} i.issued_on ${K("desc")};`],
  q2: [MC("-- One invoice: header, lines, payments"), `${K("exec")} ${TB("dbo.usp_invoice_summary")} ${MV("@invoice_id")} = ${MN("48213")};`],
  q3: [`${K("declare")} ${MV("@from")} ${K("date")} = ${S("2026-11-01")};`, `${K("print")} ${MF("concat")}(${S("Open invoices since ")}, ${MV("@from")});`, `${K("select")} ${MF("count")}(*) ${K("as")} open_invoices, ${MF("sum")}(amount) ${K("as")} open_amount`, `${K("from")} ${TB("dbo.invoices")} ${K("where")} status = ${MSN("open")} ${K("and")} issued_on &gt;= ${MV("@from")};`, K("go"), `${K("print")} ${S("Vendors without payment terms")};`, `${K("select")} id, name ${K("from")} ${TB("dbo.vendors")} ${K("where")} payment_terms ${K("is null")};`],
  q4: [`${K("select top")} (${MN("50")}) id, number, amount`, `${K("from")} <span class="q-err" id="q4-tb">dbo.invoice</span>`, `${K("where")} status = ${MSN("overdue")};`],
  q5: [`${K("select")} * ${K("from")} ${TB("dbo.vendors")};`],
};
const MSVEND = ["PT Sinar Baja Logistik", "CV Maju Kemas", "Lindqvist Freight AB", "Okonkwo Packaging Ltd", "Tanaka Paper Co.", "Haddad Office Supply", "Ferreira Cold Chain", "Nowak Print sp. z o.o.", "Mensah Cargo", "Bianchi Ricambi"];
const MSAMT = [12840, 2310.5, 48200, 760, 15999.9, 3420, 870.25, 22150, 5400, 1260, 9800, 640.8, 31275, 4120, 2890, 18400, 1199, 7350.6, 2045, 66000];
const msDate = (dd) => { const d = new Date(Date.UTC(2026, 11, 2)); d.setUTCDate(d.getUTCDate() - dd); return d.toISOString().slice(0, 10); };
const MSINV = Array.from({ length: 34 }, (_, i) => [48213 - i * 7, `INV-2026-${String(4821 - i).padStart(5, "0")}`, MSVEND[(i * 3) % 10], MSAMT[i % 20] * (i % 4 === 2 ? 15800 : 1), i % 4 === 2 ? "IDR" : "USD", msDate(i * 2), msDate(i * 2 - 30), i % 9 === 4, `${msDate(Math.floor(i / 3))} ${String(9 + (i % 8)).padStart(2, "0")}:${String((i * 17) % 60).padStart(2, "0")}:${String((i * 31) % 60).padStart(2, "0")}+07:00`]);
const MSINV_COLS = [["id", "int"], ["number", "nvarchar(20)"], ["vendor", "nvarchar(120)"], ["amount", "decimal(14,2)"], ["currency", "char(3)"], ["issued_on", "date"], ["due_on", "date"], ["is_disputed", "bit"], ["updated_at", "datetimeoffset(7)"]];
const msNum = (t) => /^(int|bigint|smallint|tinyint|decimal|numeric|money|float|real)/.test(t);
const msHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: msNum(t) })).join("")}</tr></thead>`;
const msInvRow = (r, i) => tr(i, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), c.text(r[4]), c.text(r[5]), c.text(r[6]), c.bool(r[7]), c.ts(r[8])], i === 2);
const msGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 7 ? " pin" : ""}">${msHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const MS_HEAD = [["id", "int"], ["number", "nvarchar(20)"], ["vendor", "nvarchar(120)"], ["amount", "decimal(14,2)"], ["currency", "char(3)"], ["status", "nvarchar(12)"]];
const MS_LINES = [["line_no", "int"], ["sku", "nvarchar(32)"], ["description", "nvarchar(200)"], ["qty", "int"], ["unit_price", "decimal(14,2)"], ["line_total", "decimal(14,2)"]];
const MS_PAYS = [["paid_on", "date"], ["method", "nvarchar(20)"], ["reference", "nvarchar(40)"], ["amount", "decimal(14,2)"], ["row_guid", "uniqueidentifier"]];
const MS_SETS = {
  q2: [
    msGrid("Result 1 of Query 2", MS_HEAD, tr(1, [c.id(48213), c.text("INV-2026-04821"), c.text("PT Sinar Baja Logistik"), c.num(12840, true), c.text("USD"), c.text("open")])),
    msGrid("Result 2 of Query 2", MS_LINES, [[1, "PAL-EUR-120", "Euro pallet, heat treated", 120, 18.5], [2, "WRAP-500", "Stretch wrap, 500 mm", 40, 42], [3, "STRAP-PP", "PP strapping, 12 mm", 60, 27.4], [4, "SVC-FREIGHT", "Freight, Cikarang to Tanjung Priok", 1, 6575]].map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3]), c.num(r[4], true), c.num(r[3] * r[4], true)])).join("\n")),
    msGrid("Result 3 of Query 2", MS_PAYS, [["2026-11-20", "transfer", "BCA 0021-7781-04", 6000, "3f2a9c1e-8b47-4d0a-9e61-2c5b7f0d4a18"], ["2026-11-29", "transfer", "BCA 0021-7781-11", 2500, "a71d04b6-5c2e-4f93-8d1a-6e0b3c9f2754"]].map((r, i) => tr(i + 1, [c.text(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), `<td class="mono">${r[4]}</td>`])).join("\n")),
  ],
  q3: [
    msGrid("Result 1 of Query 3", [["open_invoices", "int"], ["open_amount", "decimal(38,2)"]], tr(1, [c.num(37), c.num(412880.4, true)])),
    msGrid("Result 2 of Query 3", [["id", "int"], ["name", "nvarchar(120)"]], [[1187, "Mensah Cargo"], [1203, "Bianchi Ricambi"], [1240, "CV Maju Kemas"]].map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1])])).join("\n")),
  ],
};
const MS_VENDORS = MSVEND.concat(["Adeyemi Textiles", "Moreau Emballage", "Kapoor Steel Traders", "Nguyen Ship Chandlers", "Pacific Drum Co.", "Selatan Pallet Works", "Borneo Kraft", "Java Label Print", "Tirta Water Supply", "Merapi Tools"]).map((n, i) => tr(i + 1, [c.id(1100 + i * 7), c.text(n), c.text(["ID", "SE", "NG", "JP", "LB", "PT", "PL", "GH", "IT", "NG"][i % 10]), i % 6 === 5 ? NULLC() : c.text(["net 30", "net 45", "net 14"][i % 3])])).join("\n");
const MS_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const msSetSeg = `<span class="seg seg--lead" id="ms-sets" role="group" aria-label="Result set" hidden></span>`;
const msWork = `${mstabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-mssql">MS</span><strong>${MSCONN}</strong><span class="sep">/</span>${sel("Database", ["erp", "erp_archive", "master"])}<span class="sep">/</span>${sel("Schema", ["dbo", "sales", "audit"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Open invoices</button><span class="path" id="q-path">Saved queries / Finance</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(MSQ).map(([q, l]) => msCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">18&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${msSetSeg}${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-page="0">${msGrid("Results of Query 1, rows 1 to 20", MSINV_COLS, MSINV.slice(0, 20).map((r, i) => msInvRow(r, i + 1)).join("\n"), inspector("vendor", "nvarchar(120)", 3, MSINV[2][2]))}
          </div>
          <div class="state" data-when="full" data-for="q1" data-page="20" hidden>${msGrid("Results of Query 1, rows 21 to 34", MSINV_COLS, MSINV.slice(20).map((r, i) => msInvRow(r, i + 21)).join("\n"))}
          </div>
          <div class="state" data-when="nomore" data-for="q1" hidden>${msGrid("Results of Query 1, page 3: no rows", MSINV_COLS, "")}
          </div>
${MS_SETS.q2.map((g, i) => MS_STATE("full", g, ` data-for="q2" data-set="${i}"`)).join("\n")}
${MS_SETS.q3.map((g, i) => MS_STATE("full", g, ` data-for="q3" data-set="${i}"`)).join("\n")}
${MS_STATE("full", msGrid("Results of Query 4", [["id", "int"], ["number", "nvarchar(20)"], ["amount", "decimal(14,2)"]], MSINV.filter((_, i) => i % 5 === 1).map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.num(r[3], true)])).join("\n")), ' data-for="q4"')}
${MS_STATE("full", msGrid("Results of Query 5", [["id", "int"], ["name", "nvarchar(120)"], ["country", "char(2)"], ["payment_terms", "nvarchar(20)"]], MS_VENDORS), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${MSCONN}</strong><span>Session 57, started 4.2&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent an attention signal on the query's own connection, and SQL Server stopped the statement and rolled it back. No second connection and no KILL permission needed. If SQL Server doesn't answer within 5&nbsp;s, ypacapy closes that connection instead.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>There's no table called dbo.invoice</strong>
            <span class="hint-line">SQL Server stopped at line 2. This schema has dbo.invoices.</span>
<pre class="db-says"><span class="bad">Msg 208, Level 16, State 1, Line 2</span>
Invalid object name 'dbo.invoice'.</pre>
            <div class="actions"><button type="button" class="btn" id="q4-fix">Use dbo.invoices and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${MSCONN}</strong>
            <span class="msg">An existing connection was forcibly closed by the remote host.</span>
            <span class="hint-line">erp-prod:1433 stopped answering while the query ran. A statement that was writing is rolled back by SQL Server.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="ms-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
const MS_TREE = `
${schemaRow("dbo", "dbo", 14, 0, true, false)}
${group("dbo/tables", "Tables", 7, 16, true)}
${[["invoices", "48k"], ["invoice_lines", "212k"], ["payments", "41k"], ["vendors", "860"], ["products", "1.9k"], ["gl_entries", "3.1M"], ["fx_rates", "12k"]].map(([n, e]) => item(`dbo/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("dbo/views", "Views", 2, 16, false)}
${["v_open_invoices", "v_aging"].map((n) => item(`dbo/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("dbo/procs", "Procedures", 3, 16, true)}
${["usp_invoice_summary", "usp_close_month", "usp_rebuild_aging"].map((n) => item(`dbo/procs/${n}`, "square-terminal", n)).join("\n")}
${group("dbo/functions", "Functions", 2, 16, false)}
${["fn_net_amount", "fn_fx"].map((n) => item(`dbo/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("sales", "sales", 9, 0, false, false)}
${schemaRow("audit", "audit", 3, 0, false, false)}
`;
const msSide = schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${MS_TREE}${b.replace(/^\n/, "")}`).replace("Searches table, view and function names", "Searches table, view, procedure and function names").replace('aria-label="Filter tables, views and functions"', 'aria-label="Filter tables, views, procedures and functions"');
const mshrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${MSCONN} / ${db || "erp"}`);
const msHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${MSCONN} history" aria-label="Search ${MSCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${mshrow("select i.id, i.number, v.name as vendor, i.amount from dbo.invoices i join dbo.vendors v on v.id = i.vendor_id where i.status = N'open' order by i.issued_on desc", "10:12", "20", "rows")}
${mshrow("exec dbo.usp_invoice_summary @invoice_id = 48213", "10:04", "3 sets", "rows")}
${mshrow("select top (50) id, number, amount from dbo.invoice", "09:58", "error", "fail")}
${mshrow("select count(*) from dbo.gl_entries where posted_on >= '2026-11-01'", "09:31", "1", "rows", "erp_archive")}
        <div class="day">Yesterday</div>
${mshrow("select session_id, status, command, wait_type from sys.dm_exec_requests", "17:40", "6", "rows", "master")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(MSCONN)}
      </div>
    </aside>`;
const MS_EXEC = { sub: "ypacapy can't see what a procedure does, so it asks before EXEC.", kinds: ["EXEC"], cmd: "exec dbo.usp_invoice_summary @invoice_id = 48213;", icon: "circle-alert" };
const msAsk = (id, o) => aGuard({ conn: MSCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const msGuardDialogs = msAsk("guard-confirm-dlg", MS_EXEC) + msAsk("guard-pass-dlg", { verify: true, touch: true, ...MS_EXEC });
pages["mssql.html"] = page({
  title: "ypacapy preview, SQL Server",
  desc: "Design preview of a SQL Server connection in ypacapy: T-SQL in the query tab, the row limit as top, more than one result set, PRINT and GO in Messages, Cancel as an attention signal, and the guard on EXEC.",
  barHtml: bar("mssql", [["results", "Results, top added"], ["paged", "Paged: page 2 (offset)"], ["paged-none", "Paged: empty page"], ["paged-noorder", "No order by: one page"], ["sets", "Three result sets"], ["sets-2", "Second result set"], ["messages", "PRINT and GO"], ["running", "Running"], ["cancelled", "Cancelled"], ["error", "Msg 208"], ["lost", "Connection lost"], ["guard-confirm", "Low: EXEC"], ["guard-pass", "Strict: EXEC"], ["history", "History"]]),
  body: app({ current: MSCONN, conns: MSCONNS, side: msSide + msHistory + savedSide, work: msWork, overlay: msGuardDialogs }),
  script: js("page-mssql.js"),
});

// ---------- CockroachDB (proposed) ----------
// PostgreSQL's wire protocol, so the same query tab, grid, limit, guard and history as PostgreSQL. What is CockroachDB's
// own: the 40001 retry error (another transaction wrote the same rows first; ypacapy offers Run again, never re-runs a
// write itself), Cancel as CANCEL QUERY from a second connection (CockroachDB has no pg_cancel_backend), SHOW statements
// sent as written, int8 ids from unique_rowid() kept to the digit, row estimates from SHOW TABLES (table statistics; none
// before they're collected),
// UPSERT asked about with INSERT, and SET CLUSTER SETTING as a guard kind of its own.
const CRCONN = "shop_crdb";
const CRCONNS = [CONNS[0], [CRCONN, "server", 4, "cockroach"]];
const CRVER = "CockroachDB v26.4.2";
const CRTABS = [["q1", "square-code", "Query 1", "./cockroach.html"], ["q2", "square-code", "Query 2", "./cockroach.html?show=retry"], ["q3", "square-code", "Query 3", "./cockroach.html?show=show"], ["q4", "square-code", "Query 4", "./cockroach.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./cockroach.html?show=guard-pass"]];
const crtabs = (active, local) => tabsbar(active, local, { tabs: CRTABS, pinned: [], conn: CRCONN });
const crCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${CRTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const CRQ = {
  q1: [MC("-- Orders from the last day, newest first"), `${K("select")} o.id, o.customer_id, o.status, o.total, o.items, o.ship_to, o.created_at`, `${K("from")} ${TB("orders")} o`, `${K("where")} o.created_at &gt; ${MF("now")}() - ${K("interval")} ${S("1 day")}`, `${K("order by")} o.created_at ${K("desc")};`],
  q2: [MC("-- Take two plushies off the shelf for one order"), `${K("begin")};`, `${K("update")} ${TB("products")} ${K("set")} stock = stock - ${MN("2")} ${K("where")} sku = ${S("CAPY-PLUSH-L")};`, `${K("insert into")} ${TB("order_items")} (order_id, sku, qty)`, `${IND(2)}${K("values")} (${S("7c1e9a40-3b2d-4f6e-9a18-5d0c2b7e4f13")}, ${S("CAPY-PLUSH-L")}, ${MN("2")});`, `${K("commit")};`],
  q3: [`${K("show ranges from table")} ${TB("orders")};`],
  q4: [MC("-- Fix a typo'd email; insert it if the customer isn't there"), `${K("upsert into")} ${TB("customers")} (id, email, name)`, `${IND(2)}${K("values")} (${MN("1031925417260302337")}, ${S("rina@capy.id")}, ${S("Rina Hartono")});`],
  q5: [`${K("set cluster setting")} sql.defaults.statement_timeout = ${S("30s")};`],
};
const CRSTAT = ["paid", "shipped", "packed", "paid", "delivered", "refunded", "paid", "shipped"];
const CRCITY = ["Jakarta", "Bandung", "Surabaya", "Yogyakarta", "Medan", "Denpasar", "Makassar", "Semarang"];
const CRUUID = (i) => { const h = (n) => ((n * 2654435761) >>> 0).toString(16).padStart(8, "0"); return `${h(i + 7)}-${h(i + 11).slice(0, 4)}-4${h(i + 13).slice(0, 3)}-${["8", "9", "a", "b"][i % 4]}${h(i + 17).slice(0, 3)}-${h(i + 19)}${h(i + 23).slice(0, 4)}`; };
const crTs = (i) => `2026-12-05 ${String(14 - Math.floor(i / 3)).padStart(2, "0")}:${String((59 - i * 7 + 600) % 60).padStart(2, "0")}:${String((i * 23) % 60).padStart(2, "0")}.${String(100000 + i * 37241).slice(0, 6)}+07:00`;
// unique_rowid() ids pass 2^53: the grid shows what the server sent, every digit
const CRROWID = (i) => (1031925417260302337n + BigInt(i) * 3906250000013n).toString();
const CRORD = Array.from({ length: 20 }, (_, i) => [CRUUID(i), CRROWID(i * 5 % 17), CRSTAT[i % 8], [129000, 349000, 89900, 1249000, 45000, 219500, 680000, 99000][i % 8] * (1 + (i % 3)), 1 + (i % 4), { city: CRCITY[i % 8], zip: String(10110 + i * 431) }, crTs(i)]);
const CRORD_COLS = [["id", "uuid"], ["customer_id", "int8"], ["status", "text"], ["total", "numeric"], ["items", "int8"], ["ship_to", "jsonb"], ["created_at", "timestamptz"]];
const crHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: /^(int|numeric)/.test(t) })).join("")}</tr></thead>`;
const crGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${crHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const crOrdRow = (r, i) => tr(i, [`<td class="mono">${r[0]}</td>`, c.id(r[1]), c.text(r[2]), c.num(r[3], true), c.num(r[4]), c.json(r[5]), c.ts(r[6])], i === 3);
const CR_RANGES = [["&lt;before:/Table/112&gt;", '…/1/"3fd2a1c0-…"', 82, "{1,2,3}", '{"region=ap-southeast-1,az=a","region=ap-southeast-1,az=b","region=ap-southeast-1,az=c"}'], ['…/1/"3fd2a1c0-…"', '…/1/"a8e14b77-…"', 117, "{1,3,4}", '{"region=ap-southeast-1,az=a","region=ap-southeast-1,az=c","region=ap-southeast-1,az=a"}'], ['…/1/"a8e14b77-…"', "&lt;after:/Table/113&gt;", 140, "{2,3,4}", '{"region=ap-southeast-1,az=b","region=ap-southeast-1,az=c","region=ap-southeast-1,az=a"}']];
const CR_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const crWork = `${crtabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-cockroach">CR</span><strong>${CRCONN}</strong><span class="sep">/</span>${sel("Database", ["shop", "defaultdb", "postgres"])}<span class="sep">/</span>${sel("Schema", ["public", "inventory"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Last day's orders</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(CRQ).map(([q, l]) => crCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">12&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${CR_STATE("full", crGrid("Results of Query 1", CRORD_COLS, CRORD.map((r, i) => crOrdRow(r, i + 1)).join("\n"), inspector("customer_id", "int8", 3, CRORD[2][1])), ' data-for="q1"')}
${CR_STATE("full", es({ tone: "done", icon: "git-commit-horizontal", title: "Committed", line: "2 statements in a transaction: 1 row updated, 1 row inserted." }), ' data-for="q2"')}
${CR_STATE("full", crGrid("Results of Query 3", [["start_key", "text"], ["end_key", "text"], ["range_id", "int8"], ["replicas", "int8[]"], ["replica_localities", "text[]"]], CR_RANGES.map((r, i) => tr(i + 1, [`<td class="mono">${r[0]}</td>`, `<td class="mono">${r[1]}</td>`, c.id(r[2]), `<td class="mono">${r[3]}</td>`, `<td class="mono">${esc(r[4])}</td>`])).join("\n")), ' data-for="q3"')}
${CR_STATE("full", es({ tone: "done", icon: "circle-check", title: "1 row written", line: "UPSERT inserted or replaced the row with that id." }), ' data-for="q4"')}
${CR_STATE("full", es({ tone: "done", icon: "settings-2", title: "Cluster setting changed", line: "sql.defaults.statement_timeout is 30s for new sessions on every node." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${CRCONN}</strong><span>Session 187f3a2c91d04e6b, started 4.2&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent CANCEL QUERY for this session's statement from a second connection, and CockroachDB stopped it and rolled it back. Cancelling your own query needs no extra privilege.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="retry" hidden><div class="error-box">
            <strong>Another transaction got to these rows first</strong>
            <span class="hint-line">CockroachDB rolled this one back, so nothing from it was kept. Running it again usually goes through. ypacapy never re-runs a write on its own.</span>
<pre class="db-says"><span class="bad">ERROR: restart transaction: TransactionRetryWithProtoRefreshError: WriteTooOldError</span>
write for key /Table/114/1/"CAPY-PLUSH-L"/0 at timestamp 1764921842.118402000,0 too old;
must write at or above 1764921842.120511000,1
SQLSTATE: 40001</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${CRCONN}</strong>
            <span class="msg">server closed the connection unexpectedly</span>
            <span class="hint-line">shop-prod-8812…cockroachlabs.cloud:26257 stopped answering while the query ran. A transaction that didn't commit is rolled back by CockroachDB.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="cr-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
const CR_TREE = `
${schemaRow("public", "public", 9, 0, true, false)}
${group("public/tables", "Tables", 6, 16, true)}
${[["orders", "1.2M"], ["order_items", "3.4M"], ["customers", "210k"], ["products", "8.4k"], ["carts", "61k"], ["promo_codes", ""]].map(([n, e]) => item(`public/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("public/views", "Views", 2, 16, false)}
${["v_daily_sales", "v_low_stock"].map((n) => item(`public/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("public/functions", "Functions", 1, 16, false)}
${["order_total"].map((n) => item(`public/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("inventory", "inventory", 4, 0, false, false)}
`;
const crSide = schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${CR_TREE}${b.replace(/^\n/, "")}`);
const crhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${CRCONN} / ${db || "shop"}`);
const crHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${CRCONN} history" aria-label="Search ${CRCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${crhrow("select o.id, o.customer_id, o.status, o.total from orders o where o.created_at > now() - interval '1 day' order by o.created_at desc", "14:08", "20", "rows")}
${crhrow("begin; update products set stock = stock - 2 where sku = 'CAPY-PLUSH-L'; …", "14:02", "40001", "fail")}
${crhrow("show ranges from table orders", "13:51", "3", "rows")}
${crhrow("select job_id, job_type, status, fraction_completed from [show jobs] where status = 'running'", "11:20", "2", "rows", "defaultdb")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(CRCONN)}
      </div>
    </aside>`;
const CR_UPSERT = { sub: "UPSERT writes rows, so it's asked about with INSERT.", kinds: ["INSERT"], cmd: "upsert into customers (id, email, name)\n  values (1031925417260302337, 'rina@capy.id', 'Rina Hartono');", icon: "circle-alert" };
const CR_CLUSTER = { sub: "It changes a setting for the whole cluster: every database, every user.", kinds: ["SET CLUSTER SETTING"], cmd: "set cluster setting sql.defaults.statement_timeout = '30s';", icon: "circle-alert" };
const crAsk = (id, o) => aGuard({ conn: CRCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const crGuardDialogs = crAsk("guard-confirm-dlg", CR_UPSERT) + crAsk("guard-pass-dlg", { verify: true, touch: true, ...CR_CLUSTER });
pages["cockroach.html"] = page({
  title: "ypacapy preview, CockroachDB",
  desc: "Design preview of a CockroachDB connection in ypacapy: PostgreSQL's query tab, the 40001 retry error, Cancel as CANCEL QUERY, SHOW statements as written, int8 ids kept to the digit, and the guard on UPSERT and SET CLUSTER SETTING.",
  barHtml: bar("cockroach", [["results", "Results, limit added"], ["messages", "Messages"], ["show", "SHOW RANGES"], ["running", "Running"], ["cancelled", "Cancelled"], ["retry", "40001: run again"], ["retried", "Run again: committed"], ["lost", "Connection lost"], ["guard-confirm", "Low: UPSERT"], ["guard-pass", "Strict: SET CLUSTER SETTING"], ["history", "History"]]),
  body: app({ current: CRCONN, conns: CRCONNS, side: crSide + crHistory + savedSide, work: crWork, overlay: crGuardDialogs }),
  script: js("page-cockroach.js"),
});

// ---------- ClickHouse (proposed) ----------
// Over ClickHouse's HTTP interface (8123, or 8443 with TLS), so ClickHouse Cloud and a local server work the same way. The
// query tab is PostgreSQL's; what is ClickHouse's own: how much it read to answer (rows and bytes, from the response's
// statistics), progress while it runs (read rows of the rows it expects to read), Cancel as KILL QUERY on the query's id
// from a second request, ALTER TABLE … DELETE/UPDATE as a mutation that runs in the background, UInt64 kept to the digit,
// Array and Map cells, databases without schemas, row counts from system.tables, and OPTIMIZE and SYSTEM as guard kinds.
const CHCONNS = [CONNS[0], [CHCONN, "server", 3, "clickhouse"]];
const CHTABS = [["q1", "square-code", "Query 1", "./clickhouse.html"], ["q2", "square-code", "Query 2", "./clickhouse.html?show=types"], ["q3", "square-code", "Query 3", "./clickhouse.html?show=mutation"], ["q4", "square-code", "Query 4", "./clickhouse.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./clickhouse.html?show=guard-pass"]];
const chtabs = (active, local) => tabsbar(active, local, { tabs: CHTABS, pinned: [], conn: CHCONN });
const chCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${CHTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const CHQ = {
  q1: [MC("-- Most viewed pages in the last 7 days"), `${K("select")} path, ${MF("count")}() ${K("as")} views, ${MF("uniq")}(user_id) ${K("as")} visitors,`, `${IND(7)}${MF("quantile")}(${MN("0.95")})(load_ms) ${K("as")} p95_ms`, `${K("from")} ${TB("events")}`, `${K("where")} event_date &gt;= ${MF("today")}() - ${MN("7")} ${K("and")} event = ${S("page_view")}`, `${K("group by")} path`, `${K("order by")} views ${K("desc")};`],
  q2: [MC("-- Today's events, newest first"), `${K("select")} event_time, user_id, session_id, event, path, tags, props`, `${K("from")} ${TB("events")}`, `${K("where")} event_date = ${MF("today")}()`, `${K("order by")} event_time ${K("desc")}`, `${K("limit")} ${MN("20")};`],
  q3: [MC("-- Privacy request: remove one user's events"), `${K("alter table")} ${TB("events")} ${K("delete where")} user_id = ${MN("14613752098331207719")};`],
  q4: [`${K("optimize table")} ${TB("events")} ${K("final")};`],
  q5: [`${K("system stop merges")} ${TB("events")};`],
};
const CHEVROWS = Array.from({ length: 20 }, (_, i) => [chTs(i), CHUID(i), CRUUID(i + 40), CHEV[i % 8], CHPATHS[(i * 3) % 20], CHTAGS[i % 8], CHPROPS[i % 8]]);
const chNum = (t) => /^(U?Int\d|Float|Decimal)/.test(t);
const chHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: chNum(t) })).join("")}</tr></thead>`;
const chGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${chHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const chArr = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">[ ${a.map((v) => `<span class="js">"${esc(v)}"</span>`).join(", ")} ]</td>`;
const chTopRow = (r, i) => tr(i, [c.text(r[0]), c.num(r[1]), c.num(r[2]), `<td class="num">${r[3].toFixed(1)}</td>`], i === 1);
const chEvRow = (r, i) => tr(i, [c.ts(r[0]), c.id(r[1]), `<td class="mono">${r[2]}</td>`, c.text(r[3]), c.text(r[4]), chArr(r[5]), c.json(r[6])], i === 3);
const CH_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const chWork = `${chtabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-clickhouse">CH</span><strong>${CHCONN}</strong><span class="sep">/</span>${sel("Database", ["analytics", "default", "system"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Top pages, last 7 days</button><span class="path" id="q-path">Saved queries / Traffic</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(CHQ).map(([q, l]) => chCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">412&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${CH_STATE("full", chGrid("Results of Query 1", CHTOP_COLS, CHTOP.map((r, i) => chTopRow(r, i + 1)).join("\n"), inspector("views", "UInt64", 2, CHTOP[1][1].toLocaleString("en-US"))), ' data-for="q1"')}
${CH_STATE("full", chGrid("Results of Query 2", CHEV_COLS, CHEVROWS.map((r, i) => chEvRow(r, i + 1)).join("\n"), inspector("user_id", "UInt64", 4, CHEVROWS[3][1])), ' data-for="q2"')}
${CH_STATE("full", es({ tone: "done", icon: "hourglass", title: "Mutation started", line: "ClickHouse took the delete and rewrites the parts that hold those rows in the background. Until it's done, the rows can still show up in a select. system.mutations says when it's finished." }), ' data-for="q3"')}
${CH_STATE("full", es({ tone: "done", icon: "merge", title: "Merged", line: "Every part of events is now one part per partition." }), ' data-for="q4"')}
${CH_STATE("full", es({ tone: "done", icon: "circle-pause", title: `Merges stopped on ${ob("events")}`, line: "On this server only, until system start merges events or a restart." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${CHCONN}</strong><span class="ch-read" id="ch-read">Read 48.2M of 182.3M rows, 612 MB</span><span class="ch-prog" role="progressbar" aria-label="Rows read" aria-valuemin="0" aria-valuemax="100" aria-valuenow="26" id="ch-prog" style="--p: 0.26"><i></i></span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent KILL QUERY for this query's id on a second request, and ClickHouse stopped it after reading 61.0M rows. A select leaves nothing behind. A stopped insert may have written part of its rows: ClickHouse has no transactions.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="memory" hidden><div class="error-box">
            <strong>Not enough memory for this query</strong>
            <span class="hint-line">ClickHouse stopped it at this user's memory cap. Narrow the date range, or let the group by spill to disk: end the query with settings max_bytes_before_external_group_by = '4G'.</span>
<pre class="db-says"><span class="bad">Code: 241. DB::Exception: Memory limit (for query) exceeded: would use 9.32 GiB</span>
(attempt to allocate chunk of 4194304 bytes), maximum: 9.31 GiB.
: While executing AggregatingTransform. (MEMORY_LIMIT_EXCEEDED) (version 25.8.9.20 (official build))</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="timeout" hidden><div class="error-box">
            <strong>Stopped at the 30 s statement timeout</strong>
            <span class="hint-line">ypacapy sends the timeout as max_execution_time, so ClickHouse stops the query itself. Raise it in this connection's Options, or read less.</span>
<pre class="db-says"><span class="bad">Code: 159. DB::Exception: Timeout exceeded: elapsed 30.001 seconds, maximum: 30.</span>
(TIMEOUT_EXCEEDED) (version 25.8.9.20 (official build))</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${CHCONN}</strong>
            <span class="msg">connection closed before the response was complete</span>
            <span class="hint-line">kq8r2m4x1z.ap-southeast-1.aws.clickhouse.cloud:8443 stopped answering while the query ran. It may still finish there. A select leaves nothing behind.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="ch-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// databases at the top, no schemas; row counts come from system.tables (the table's parts), never count()
const chItem = (...a) => item(...a).replace('title="Estimate from table statistics"', 'title="From system.tables: the rows in the table\'s parts"');
const CH_TREE = `
${schemaRow("analytics", "analytics", 8, 0, true, false)}
${group("analytics/tables", "Tables", 5, 16, true)}
${[["events", "4.1B"], ["sessions", "612M"], ["page_views_daily", "18M"], ["users", "9.4M"], ["events_buffer", ""]].map(([n, e]) => chItem(`analytics/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("analytics/mviews", "Materialized views", 2, 16, false)}
${["mv_page_views_daily", "mv_sessions"].map((n) => item(`analytics/mviews/${n}`, "layers", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("analytics/dicts", "Dictionaries", 1, 16, false)}
${["countries"].map((n) => item(`analytics/dicts/${n}`, "book-open", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("default", "default", 0, 0, false, false)}
${schemaRow("system", "system", 104, 0, false, false)}
`;
// no foreign keys in ClickHouse, so no Show diagram in its menus
const chSide = schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${CH_TREE}${b.replace(/^\n/, "")}`)
  .replace(/\s*<button type="button" role="menuitem" data-erd-open="(table|schema)"[^\n]*<\/button>/g, "")
  .replace("Refresh schema</button>", "Refresh database</button>").replace('aria-label="Schema actions"', 'aria-label="Database actions"').replace("<h2>Schema</h2>", "<h2>Databases</h2>").replace('title="Refresh schema" aria-label="Refresh schema"', 'title="Refresh databases" aria-label="Refresh databases"')
  .replace('aria-label="Filter tables, views and functions"', 'aria-label="Filter tables, views and dictionaries"').replace("Searches table, view and function names in the schemas loaded so far.", "Searches table, view and dictionary names in the databases loaded so far.");
const chhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${CHCONN} / ${db || "analytics"}`);
const chHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${CHCONN} history" aria-label="Search ${CHCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${chhrow("select path, count() as views, uniq(user_id) as visitors, quantile(0.95)(load_ms) as p95_ms from events where event_date >= today() - 7 and event = 'page_view' group by path order by views desc", "14:08", "20", "rows")}
${chhrow("select path, uniqExact(session_id) from events group by path", "13:55", "241", "fail")}
${chhrow("alter table events delete where user_id = 14613752098331207719", "13:40", "OK", "rows")}
${chhrow("select table, mutation_id, parts_to_do, is_done from mutations where not is_done", "13:41", "1", "rows", "system")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(CHCONN)}
      </div>
    </aside>`;
const CH_OPTIMIZE = { sub: "OPTIMIZE … FINAL merges every part of the table into one per partition. On a big table that's hours of disk and CPU.", kinds: ["OPTIMIZE"], cmd: "optimize table events final;", icon: "circle-alert" };
const CH_SYSTEM = { sub: "SYSTEM statements run the server itself: merges, caches, replication.", kinds: ["SYSTEM"], cmd: "system stop merges events;", icon: "circle-alert" };
const chAsk = (id, o) => aGuard({ conn: CHCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const chGuardDialogs = chAsk("guard-confirm-dlg", CH_OPTIMIZE) + chAsk("guard-pass-dlg", { verify: true, touch: true, ...CH_SYSTEM });
pages["clickhouse.html"] = page({
  title: "ypacapy preview, ClickHouse",
  desc: "Design preview of a ClickHouse connection in ypacapy: PostgreSQL's query tab over ClickHouse's HTTP interface, rows read per query, read progress while it runs, Cancel as KILL QUERY, mutations, UInt64 kept to the digit, and the guard on OPTIMIZE and SYSTEM.",
  barHtml: bar("clickhouse", [["results", "Results, limit added"], ["messages", "Messages"], ["types", "UInt64, Array, Map"], ["running", "Running, with progress"], ["cancelled", "Cancelled"], ["memory", "Memory limit"], ["timeout", "Statement timeout"], ["lost", "Connection lost"], ["mutation", "ALTER … DELETE: mutation"], ["guard-confirm", "Low: OPTIMIZE"], ["guard-pass", "Strict: SYSTEM"], ["history", "History"]]),
  body: app({ current: CHCONN, conns: CHCONNS, side: chSide + chHistory + savedSide, work: chWork, overlay: chGuardDialogs }),
  script: js("page-clickhouse.js"),
});

// ---------- DuckDB (proposed) ----------
// A .duckdb file on this Mac, opened in-process (the duckdb crate, bundled), like SQLite. The query tab is PostgreSQL's;
// what is DuckDB's own: its types (HUGEINT from sum(), DECIMAL, lists, structs) kept as DuckDB sends them, queries
// straight over Parquet and CSV files, progress while it runs (DuckDB's own estimate, in percent), Cancel as an interrupt,
// the read-only open (the file's write lock is shared with nobody), extensions never downloaded on their own, and the
// guard asking about COPY … TO (it writes a file on this Mac) and INSTALL/LOAD (code from outside, run inside ypacapy).
const DKCONN = "funnels.duckdb";
const DKCONNS = [CONNS[0], [DKCONN, "hard-drive", 5, "duckdb"]];
const DKTABS = [["q1", "square-code", "Query 1", "./duckdb.html"], ["q2", "square-code", "Query 2", "./duckdb.html?show=parquet"], ["q3", "square-code", "Query 3", "./duckdb.html?show=guard-confirm"], ["q4", "square-code", "Query 4", "./duckdb.html?show=guard-pass"], ["q5", "square-code", "Query 5", "./duckdb.html?show=readonly"], ["q6", "square-code", "Query 6", "./duckdb.html?show=extension"]];
const dktabs = (active, local) => tabsbar(active, local, { tabs: DKTABS, pinned: [], conn: DKCONN });
const dkCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${DKTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const DKQ = {
  q1: [MC("-- Last week's traffic, by day and country"), `${K("select")} day, country, sum(sessions) ${K("as")} sessions, sum(revenue) ${K("as")} revenue,`, `${IND(2)}${MF("list")}(path ${K("order by")} views ${K("desc")})[${MN("1")}:${MN("3")}] ${K("as")} top_paths, ${MF("any_value")}(device) ${K("as")} device`, `${K("from")} ${TB("daily_traffic")}`, `${K("where")} day &gt;= ${MF("current_date")} - ${MN("7")}`, `${K("group by")} ${K("all")} ${K("order by")} day ${K("desc")}, sessions ${K("desc")};`],
  q2: [MC("-- Straight from the Parquet files, nothing imported"), `${K("select")} event, ${MF("count")}(*) ${K("as")} events, ${MF("count")}(${K("distinct")} user_id) ${K("as")} users`, `${K("from")} ${MF("read_parquet")}(${S("~/data/events/2026-12-*.parquet")})`, `${K("group by")} event ${K("order by")} events ${K("desc")};`],
  q3: [MC("-- December for the finance sheet"), `${K("copy")} (${K("select")} * ${K("from")} ${TB("daily_traffic")} ${K("where")} day &gt;= ${S("2026-12-01")})`, `${IND(2)}${K("to")} ${S("~/Desktop/dec_traffic.csv")} (${K("header")});`],
  q4: [`${K("install")} httpfs;`, `${K("load")} httpfs;`],
  q5: [`${K("update")} ${TB("users")} ${K("set")} plan = ${S("pro")} ${K("where")} id = ${MN("4182")};`],
  q6: [`${K("select")} * ${K("from")} ${S("https://data.capy.id/exports/signups.parquet")} ${K("limit")} ${MN("100")};`],
};
const DKC = ["ID", "SG", "MY", "TH", "VN", "PH"];
const DKPATHS = ["/", "/pricing", "/docs", "/signup", "/blog/capy-at-home", "/changelog", "/docs/install", "/login"];
const dkDay = (i) => `2026-12-${String(6 - Math.floor(i / 4)).padStart(2, "0")}`;
const DKROWS = Array.from({ length: 20 }, (_, i) => {
  const s = [48211, 12904, 9877, 6420][i % 4] - i * 311;
  return [dkDay(i), DKC[(i * 5) % 6], s, Math.round(s * [3.41, 5.92, 4.07, 2.66][i % 4] * 100) / 100, [DKPATHS[i % 8], DKPATHS[(i + 3) % 8], DKPATHS[(i + 5) % 8]], { mobile: Math.round(s * 0.71), desktop: s - Math.round(s * 0.71) }];
});
const DKCOLS = [["day", "date"], ["country", "varchar"], ["sessions", "hugeint"], ["revenue", "decimal(38,2)"], ["top_paths", "varchar[]"], ["device", "struct(mobile bigint, desktop bigint)"]];
const dkList = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">[ ${a.map((v) => `<span class="js">'${esc(v)}'</span>`).join(", ")} ]</td>`;
const dkRow = (r, i) => tr(i, [`<td class="ts" data-full="${r[0]}"><span class="d">${r[0]}</span></td>`, c.text(r[1]), c.num(r[2]), c.num(r[3], true), dkList(r[4]), c.json(r[5])], i === 2);
const DKEV = [["page_view", 18204511, 412880], ["click", 6120944, 301225], ["session_start", 2410377, 398112], ["search", 911204, 120554], ["add_to_cart", 402118, 88410], ["signup", 61207, 61207], ["checkout", 38411, 30122], ["refund", 1204, 1180]];
const dkHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: /^(hugeint|bigint|decimal|integer|double)/.test(t) })).join("")}</tr></thead>`;
const dkGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid">${dkHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const DK_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const dkWork = `${dktabs("q1", ["q1", "q2", "q3", "q4", "q5", "q6"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-duckdb">DUCK</span><strong>${DKCONN}</strong><span class="tag" id="dk-ro" title="Opened read only: other programs can read the file too, and nothing here writes to it" hidden>Read only</span><span class="sep">/</span>${sel("Schema", ["main", "staging"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Last week by country</button><span class="path" id="q-path">Saved queries / Traffic</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(DKQ).map(([q, l]) => dkCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">38&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${DK_STATE("full", dkGrid("Results of Query 1", DKCOLS, DKROWS.map((r, i) => dkRow(r, i + 1)).join("\n"), inspector("sessions", "hugeint", 2, DKROWS[1][2].toLocaleString("en-US"))), ' data-for="q1"')}
${DK_STATE("full", dkGrid("Results of Query 2", [["event", "varchar"], ["events", "bigint"], ["users", "bigint"]], DKEV.map((r, i) => tr(i + 1, [c.text(r[0]), c.num(r[1]), c.num(r[2])])).join("\n")), ' data-for="q2"')}
${DK_STATE("full", es({ tone: "done", icon: "file-down", title: `Wrote 186 rows to ${ob("~/Desktop/dec_traffic.csv")}`, line: "A CSV with a header line. funnels.duckdb didn't change." }), ' data-for="q3"')}
${DK_STATE("full", es({ tone: "done", icon: "puzzle", title: `${ob("httpfs")} installed and loaded`, line: "Queries on this connection can read https:// and s3:// files now. It stays installed in ~/.duckdb/extensions." }), ' data-for="q4"')}
${DK_STATE("full", es({ tone: "done", icon: "globe", title: "100 rows read over https", line: "httpfs is loaded, so this works now. The preview has no rows to show for it." }), ' data-for="q6"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${DKCONN}</strong><span class="ch-read" id="dk-read">38% done, by DuckDB's own estimate</span><span class="ch-prog" role="progressbar" aria-label="Done, by DuckDB's estimate" aria-valuemin="0" aria-valuemax="100" aria-valuenow="38" id="dk-prog" style="--p: 0.38"><i></i></span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy interrupted the query and DuckDB stopped it right away. Anything it had changed is rolled back.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="readonly" hidden><div class="error-box">
            <strong>This connection opens the file read only</strong>
            <span class="hint-line">So nothing here writes to funnels.duckdb. To change it, turn off Read only in the connection's settings. Other programs can't open the file while ypacapy writes to it.</span>
<pre class="db-says"><span class="bad">Invalid Input Error: Cannot execute statement of type "UPDATE" on database "funnels"</span>
which is attached in read-only mode!</pre>
            <div class="actions"><button type="button" class="btn">${ic("settings")}Edit connection</button></div>
          </div></div>
          <div class="state" data-when="extension" hidden><div class="error-box">
            <strong>This query needs the httpfs extension</strong>
            <span class="hint-line">ypacapy never downloads an extension on its own. Run install httpfs; once (the guard asks first), or let this connection install the ones a query needs, in its Advanced tab.</span>
<pre class="db-says"><span class="bad">Missing Extension Error: File https://data.capy.id/exports/signups.parquet requires the extension httpfs to be loaded</span></pre>
            <div class="actions"><button type="button" class="btn" id="dk-install">Install httpfs</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="dk-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
const DK_TREE = `
${schemaRow("main", "main", 9, 0, true, false)}
${group("main/tables", "Tables", 5, 16, true)}
${[["events", "12.4M"], ["sessions", "3.1M"], ["daily_traffic", "41k"], ["users", "210k"], ["countries", "250"]].map(([n, e]) => item(`main/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("main/views", "Views", 2, 16, false)}
${["v_funnel", "v_weekly"].map((n) => item(`main/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("main/macros", "Macros", 2, 16, false)}
${["revenue_idr", "week_of"].map((n) => item(`main/macros/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("staging", "staging", 3, 0, false, false)}
`;
const dkSide = schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${DK_TREE}${b.replace(/^\n/, "")}`);
const dkhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${DKCONN} / ${db || "main"}`);
const dkHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${DKCONN} history" aria-label="Search ${DKCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${dkhrow("select day, country, sum(sessions) as sessions, sum(revenue) as revenue from daily_traffic where day >= current_date - 7 group by all", "16:12", "20", "rows")}
${dkhrow("select event, count(*) as events from read_parquet('~/data/events/2026-12-*.parquet') group by event", "16:04", "8", "rows")}
${dkhrow("copy (select * from daily_traffic where day >= '2026-12-01') to '~/Desktop/dec_traffic.csv' (header)", "15:40", "186", "rows")}
${dkhrow("summarize users", "11:02", "9", "rows", "staging")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(DKCONN)}
      </div>
    </aside>`;
const DK_COPY = { sub: "It writes a file on this Mac: ~/Desktop/dec_traffic.csv. A file already there is replaced.", kinds: ["COPY … TO"], cmd: "copy (select * from daily_traffic where day >= '2026-12-01')\n  to '~/Desktop/dec_traffic.csv' (header);", icon: "circle-alert" };
const DK_INSTALL = { sub: "It downloads httpfs from extensions.duckdb.org and loads it into ypacapy, where it runs with ypacapy's access to this Mac.", kinds: ["INSTALL", "LOAD"], cmd: "install httpfs;\nload httpfs;", icon: "circle-alert" };
const dkAsk = (id, o) => aGuard({ conn: DKCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const dkGuardDialogs = dkAsk("guard-confirm-dlg", DK_COPY) + dkAsk("guard-pass-dlg", { verify: true, touch: true, ...DK_INSTALL });
pages["duckdb.html"] = page({
  title: "ypacapy preview, DuckDB",
  desc: "Design preview of a DuckDB file in ypacapy: PostgreSQL's query tab on a .duckdb file, DuckDB's types kept as sent, queries straight over Parquet files, progress while it runs, Cancel as an interrupt, the read-only open, extensions never downloaded on their own, and the guard on COPY TO and INSTALL.",
  barHtml: bar("duckdb", [["results", "Results, limit added"], ["messages", "Messages"], ["parquet", "Query over Parquet files"], ["running", "Running, with progress"], ["cancelled", "Cancelled"], ["readonly", "Read only: UPDATE refused"], ["extension", "Needs an extension"], ["guard-confirm", "Low: COPY TO a file"], ["guard-pass", "Strict: INSTALL"], ["history", "History"]]),
  body: app({ current: DKCONN, conns: DKCONNS, side: dkSide + dkHistory + savedSide, work: dkWork, overlay: dkGuardDialogs }),
  script: js("page-duckdb.js"),
});

// ---------- Cassandra (proposed) ----------
// Over CQL's native protocol (9042) with ScyllaDB's Rust driver, which speaks to Cassandra 4 and 5 (and ScyllaDB). The query
// tab is PostgreSQL's; what is Cassandra's own: keyspaces instead of databases and schemas, the partition and clustering
// keys marked in the heads, pages read with Cassandra's paging state (not an offset), the ALLOW FILTERING error with the
// choice left to you, consistency per connection, Unavailable and read timeouts, a lightweight transaction's [applied], the
// server's warnings in Messages, Cancel that only stops waiting (Cassandra can't stop a request), and the guard reading
// inside a BATCH. No row counts in the tree: Cassandra has no cheap count, and size_estimates counts partitions on one node.
const CACONNS = [CONNS[0], [CACONN, "server", 5, "cassandra"]];
const CATABS = [["q1", "square-code", "Query 1", "./cassandra.html"], ["q2", "square-code", "Query 2", "./cassandra.html?show=filtering"], ["q3", "square-code", "Query 3", "./cassandra.html?show=lwt"], ["q4", "square-code", "Query 4", "./cassandra.html?show=guard-confirm"], ["q5", "square-code", "Query 5", "./cassandra.html?show=guard-pass"]];
const catabs = (active, local) => tabsbar(active, local, { tabs: CATABS, pinned: [], conn: CACONN });
const caCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="CQL editor, ${CATABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const CAQ = {
  q1: [MC("-- Every order of one customer, newest first"), `${K("select")} * ${K("from")} ${TB("orders_by_customer")}`, `${K("where")} customer_id = ${MN(CACUST)};`],
  q2: [MC("-- Unpaid orders, any customer"), `${K("select")} customer_id, order_id, total ${K("from")} ${TB("orders_by_customer")}`, `${K("where")} status = ${S("unpaid")}<span id="ca-af" hidden> ${K("allow filtering")}</span>;`],
  q3: [MC("-- Place an order, only if that id is new"), `${K("insert into")} ${TB("orders_by_customer")} (customer_id, order_id, status, total, currency)`, `${K("values")} (${MN(CACUST)}, ${MN(caTimeuuid(0))},`, `${IND(8)}${S("unpaid")}, ${MN("24.90")}, ${S("USD")}) ${K("if not exists")};`],
  q4: [`${K("truncate")} ${TB("cart_items")};`],
  q5: [`${K("begin batch")}`, `${IND(2)}${K("delete from")} ${TB("orders_by_customer")} ${K("where")} customer_id = ${MN(CACUST)} ${K("and")} order_id = ${MN(caTimeuuid(7))};`, `${IND(2)}${K("update")} ${TB("customers")} ${K("set")} order_count = order_count - ${MN("1")} ${K("where")} id = ${MN(CACUST)};`, `${K("apply batch")};`],
};
// CQL types read as the other engines' do: uuids get the id card, collections brackets, maps and user types braces
const caIcon = (t) => (/^(time)?uuid$/.test(t) ? "id-card" : /^(map|frozen|tuple)</.test(t) ? "braces" : /^(set|list)</.test(t) ? "brackets" : /^(timestamp|date|time)$/.test(t) ? "calendar-clock" : /^(tinyint|smallint|int|bigint|varint|decimal|float|double|counter)$/.test(t) ? "hash" : t === "boolean" ? "toggle-left" : "type");
const caNum = (t) => /^(tinyint|smallint|int|bigint|varint|decimal|float|double|counter)$/.test(t);
// the key marks: the partition key (the key glyph) and clustering columns (their order); from system_schema.columns
const caTh = ([n, t, key]) => th(n, t, { num: caNum(t), key }).replace(ic(TYPE_ICON(t), "t-ico"), ic(caIcon(t), "t-ico")).replace(ic("link", "k-ico"), ic(key && key.startsWith("Partition") ? "key-round" : "arrow-down", "k-ico"));
const caHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(caTh).join("")}</tr></thead>`;
const caGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${caHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const caSet = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">${a.length ? `[ ${a.map((v) => `<span class="js">"${esc(v)}"</span>`).join(", ")} ]` : "[ ]"}</td>`;
const caRow = (r, i, sel) => tr(i, [`<td class="mono">${r[0]}</td>`, `<td class="mono">${r[1]}</td>`, c.ts(r[2]), c.text(r[3]), `<td class="num">${r[4]}</td>`, c.text(r[5]), c.json(r[6]), caSet(r[7]), c.json(r[8])], sel);
const CA_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const CA_UNPAID = [[CACUST, caTimeuuid(0), "24.90"], ["0f7e2a91-6c44-4d1b-9e3a-2b8d5c7f1a06", "e3f1a2c0-b2c1-11f1-9b02-024bac120011", "58.00"], ["a41c9d27-58e3-4b6f-8c12-7e9f0d3b2a54", "e3b7d410-b2c1-11f1-a6d7-0242ac120012", "12.40"], ["c8d05e13-2f7a-4e91-b6c4-1a3e9f8d7b20", "e2ff09a8-b2c1-11f1-8f3a-0242ac120010", "31.50"]];
const CA_LWT_COLS = [["[applied]", "boolean"], ["customer_id", "uuid", "Partition key"], ["order_id", "timeuuid", "Clustering key, newest first"], ["placed_at", "timestamp"], ["status", "text"], ["total", "decimal"]];
const caWork = `${catabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-cassandra">CA</span><strong>${CACONN}</strong><span class="sep">/</span>${sel("Keyspace", ["shop", "metrics", "system"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Orders for one customer</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(CAQ).map(([q, l]) => caCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">9&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-page="0">${caGrid("Results of Query 1, rows 1 to 20", CACOLS, CAROWS.slice(0, 20).map((r, i) => caRow(r, i + 1, i === 1)).join("\n"), inspector("ship_to", "frozen&lt;address&gt;", 2, `<span class="mono">${esc(JSON.stringify(CAROWS[1][8]))}</span>`))}
          </div>
          <div class="state" data-when="full" data-for="q1" data-page="20" hidden>${caGrid("Results of Query 1, rows 21 to 29", CACOLS, CAROWS.slice(20).map((r, i) => caRow(r, i + 21)).join("\n"))}
          </div>
${CA_STATE("full", `<p class="el-from">Cassandra read every partition on every node to find these. On a big table that's slow and can time out.</p>${caGrid("Results of Query 2", [["customer_id", "uuid", "Partition key"], ["order_id", "timeuuid", "Clustering key, newest first"], ["total", "decimal"]], CA_UNPAID.map((r, i) => tr(i + 1, [`<td class="mono">${r[0]}</td>`, `<td class="mono">${r[1]}</td>`, `<td class="num">${r[2]}</td>`])).join("\n"))}`, ' data-for="q2"')}
${CA_STATE("full", `<p class="el-from">Not applied: an order with this id is already there. Cassandra sent the row it found, and changed nothing.</p>${caGrid("Results of Query 3", CA_LWT_COLS, tr(1, [c.bool(false), `<td class="mono">${CACUST}</td>`, `<td class="mono">${caTimeuuid(0)}</td>`, c.ts(caTs(0)), c.text("unpaid"), `<td class="num">24.90</td>`]))}`, ' data-for="q3"')}
${CA_STATE("full", es({ tone: "done", icon: "eraser", title: `Truncated ${ob("cart_items")}`, line: "Every node dropped its data for the table. Each one kept a snapshot first, as auto_snapshot is on: nodetool clearsnapshot frees that disk." }), ' data-for="q4"')}
${CA_STATE("full", es({ tone: "done", icon: "circle-check", title: "Batch applied", line: "Both statements went as one logged batch: Cassandra applies all of them or, if a node fails mid-way, replays the rest later. They aren't isolated from other reads." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${CACONN}</strong><span>Coordinator 10.0.4.31, at LOCAL_ONE</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped waiting", line: "Cassandra has no way to stop a request it started, so ypacapy stopped waiting for this one. The coordinator may still finish it. A select leaves nothing behind, but a write you stop can still land.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="filtering" hidden><div class="error-box">
            <strong>Cassandra won't filter on status without asking</strong>
            <span class="hint-line">status isn't in the partition key, so finding these rows means reading every partition on every node. Filter on customer_id instead, or add allow filtering yourself if the table is small. ypacapy never adds it for you.</span>
<pre class="db-says"><span class="bad">InvalidRequest: Error from server: code=2200 [Invalid query]</span>
message="Cannot execute this query as it might involve data filtering and thus may have unpredictable
performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING"</pre>
            <div class="actions"><button type="button" class="btn" id="q2-fix">Add allow filtering and run</button></div>
          </div></div>
          <div class="state" data-when="unavailable" hidden><div class="error-box">
            <strong>Not enough replicas up for LOCAL_QUORUM</strong>
            <span class="hint-line">This read needs 2 of the 3 replicas in ap-southeast-1, and only 1 answered. Nothing was read. Run it at LOCAL_ONE from this connection's Options, or wait for the nodes to come back.</span>
<pre class="db-says"><span class="bad">Unavailable: Error from server: code=1000 [Unavailable exception]</span>
message="Cannot achieve consistency level LOCAL_QUORUM" info={'consistency': 'LOCAL_QUORUM', 'required_replicas': 2, 'alive_replicas': 1}</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="readtimeout" hidden><div class="error-box">
            <strong>Cassandra gave up on the read</strong>
            <span class="hint-line">The replicas didn't answer within the server's read timeout (5 s here), so the coordinator stopped. This is Cassandra's own limit, not ypacapy's. A narrower where, or fewer partitions at once, usually fixes it.</span>
<pre class="db-says"><span class="bad">ReadTimeout: Error from server: code=1200 [Coordinator node timed out waiting for replica nodes' responses]</span>
message="Operation timed out - received only 0 responses." info={'consistency': 'LOCAL_ONE', 'required_responses': 1, 'received_responses': 0}</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${CACONN}</strong>
            <span class="msg">All nodes were tried and none answered</span>
            <span class="hint-line">10.0.4.31, 10.0.4.32 and 10.0.4.33 on 9042 stopped answering. A write sent before that may still have landed.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="ca-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// keyspaces at the top, no schemas; no row counts (Cassandra has no cheap one); system keyspaces folded into one group
const CA_TREE = `
${schemaRow("shop", "shop", 8, 0, true, false)}
${group("shop/tables", "Tables", 5, 16, true)}
${["orders_by_customer", "customers", "orders_by_day", "products", "cart_items"].map((n) => item(`shop/tables/${n}`, "table-2", n, "", false, "")).join("\n")}
${group("shop/mviews", "Materialized views", 1, 16, false)}
${["orders_by_status"].map((n) => item(`shop/mviews/${n}`, "layers", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("shop/types", "User types", 2, 16, false)}
${["address", "line_item"].map((n) => item(`shop/types/${n}`, "braces", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("metrics", "metrics", 3, 0, false, false)}
${group("system-ks", "System keyspaces", 7, 0, false)}
`;
// no foreign keys in Cassandra, so no Show diagram in its menus
const caSide = schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${CA_TREE}${b.replace(/^\n/, "")}`)
  .replace(/\s*<button type="button" role="menuitem" data-erd-open="(table|schema)"[^\n]*<\/button>/g, "")
  .replace("Refresh schema</button>", "Refresh keyspace</button>").replace('aria-label="Schema actions"', 'aria-label="Keyspace actions"').replace("<h2>Schema</h2>", "<h2>Keyspaces</h2>").replace('title="Refresh schema" aria-label="Refresh schema"', 'title="Refresh keyspaces" aria-label="Refresh keyspaces"')
  .replace('aria-label="Filter tables, views and functions"', 'aria-label="Filter tables, views and types"').replace("Searches table, view and function names in the schemas loaded so far.", "Searches table, view and type names in the keyspaces loaded so far.");
const cahrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${CACONN} / ${db || "shop"}`);
const caHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${CACONN} history" aria-label="Search ${CACONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${cahrow(`select * from orders_by_customer where customer_id = ${CACUST}`, "14:08", "20", "rows")}
${cahrow("select customer_id, order_id, total from orders_by_customer where status = 'unpaid'", "14:02", "error", "fail")}
${cahrow(`insert into orders_by_customer (customer_id, order_id, status, total, currency) values (${CACUST}, ${caTimeuuid(0)}, 'unpaid', 24.90, 'USD') if not exists`, "13:47", "not applied", "rows")}
${cahrow("select peer, data_center, rack, release_version from peers", "13:30", "2", "rows", "system")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(CACONN)}
      </div>
    </aside>`;
const CA_TRUNCATE = { sub: "TRUNCATE removes every row of cart_items on every node. Cassandra needs all of them up to do it.", kinds: ["TRUNCATE"], cmd: "truncate cart_items;", tone: "danger", icon: "shredder", final: true };
const CA_BATCH = { sub: "A batch runs its statements as one. ypacapy reads inside it: it holds a DELETE and an UPDATE.", kinds: ["DELETE", "UPDATE"], cmd: `begin batch\n  delete from orders_by_customer where customer_id = ${CACUST} and order_id = ${caTimeuuid(7)};\n  update customers set order_count = order_count - 1 where id = ${CACUST};\napply batch;`, tone: "danger", icon: "shredder", final: true };
const caAsk = (id, o) => aGuard({ conn: CACONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const caGuardDialogs = caAsk("guard-confirm-dlg", CA_TRUNCATE) + caAsk("guard-pass-dlg", { verify: true, touch: true, ...CA_BATCH });
pages["cassandra.html"] = page({
  title: "ypacapy preview, Cassandra",
  desc: "Design preview of an Apache Cassandra connection in ypacapy: CQL in PostgreSQL's query tab, keyspaces, partition and clustering keys in the heads, pages by paging state, the ALLOW FILTERING error, consistency, lightweight transactions, server warnings, and the guard reading inside a BATCH.",
  barHtml: bar("cassandra", [["results", "Results, one partition"], ["paged", "Page 2 (paging state)"], ["messages", "Messages, server warning"], ["filtering", "ALLOW FILTERING error"], ["filtering-run", "Run with allow filtering"], ["lwt", "IF NOT EXISTS, not applied"], ["running", "Running"], ["cancelled", "Cancelled"], ["unavailable", "Unavailable (LOCAL_QUORUM)"], ["readtimeout", "Read timeout"], ["lost", "Connection lost"], ["guard-confirm", "Low: TRUNCATE"], ["guard-pass", "Strict: BATCH"], ["history", "History"]]),
  body: app({ current: CACONN, conns: CACONNS, side: caSide + caHistory + savedSide, work: caWork, overlay: caGuardDialogs }),
  script: js("page-cassandra.js"),
});

// ---------- DynamoDB (proposed) ----------
// Over DynamoDB's HTTPS API in one region (the AWS SDK for Rust), signed by an AWS profile from ~/.aws (SSO and
// assume-role included) or by an access key kept in the keychain; an Endpoint field reaches DynamoDB Local or
// LocalStack. The query tab is PostgreSQL's, in PartiQL; what is DynamoDB's own: one region's tables (no schemas),
// items that don't all carry the same attributes (an attribute an item lacks is drawn apart from NULL), DynamoDB's
// types (S, N, BOOL, M, L, SS) in the heads, the partition and sort keys marked, read units in the meta, pages by
// LastEvaluatedKey where the row limit counts items read, not items found, a scan named as a scan with the index that
// would make it a Query offered (never applied on its own), throttling, an expired SSO sign-in, PartiQL's one-item
// UPDATE and DELETE, and a table tab whose grid edits items: each change an UpdateItem checked against what was read,
// all of a save in one transaction.
const DYCONNS = [CONNS[0], [DYCONN, "server", 4, "dynamodb"]];
const DYTABS = [["q1", "square-code", "Query 1", "./dynamodb.html"], ["q2", "square-code", "Query 2", "./dynamodb.html?show=scan"], ["q3", "square-code", "Query 3", "./dynamodb.html?show=guard-confirm"], ["q4", "square-code", "Query 4", "./dynamodb.html?show=key-needed"], ["q5", "square-code", "Query 5", "./dynamodb.html?show=guard-pass"], ["orders", "table-2", "orders", "./dyntable.html"]];
const dytabs = (active, local) => tabsbar(active, local, { tabs: DYTABS, pinned: [], conn: DYCONN });
const dyCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="PartiQL editor, ${DYTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const DQ = (t) => `<span class="q-tb">"${t}"</span>`;
const DYQ = {
  q1: [MC("-- Every order of one customer"), `${K("select")} * ${K("from")} ${DQ("orders")}`, `${K("where")} customer_id = ${S(DYCUST)};`],
  q2: [MC("-- Unpaid orders, any customer"), `${K("select")} customer_id, order_id, total ${K("from")} ${DQ("orders")}<span id="dy-ix" hidden>.${DQ("by_status")}</span>`, `${K("where")} status = ${S("unpaid")};`],
  q3: [`${K("update")} ${DQ("orders")} ${K("set")} status = ${S("shipped")}`, `${K("where")} customer_id = ${S(DYCUST)} ${K("and")} order_id = ${S(dyOrderId(0))};`],
  q4: [MC("-- Clear out cancelled orders"), `${K("delete from")} ${DQ("orders")} ${K("where")} status = ${S("cancelled")};`],
  q5: [`${K("insert into")} ${DQ("orders")} ${K("value")} {`, `${IND(2)}${S("customer_id")}: ${S(DYCUST)}, ${S("order_id")}: ${S("2026-12-08#10495")},`, `${IND(2)}${S("status")}: ${S("unpaid")}, ${S("total")}: ${MN("24.9")}, ${S("currency")}: ${S("USD")}`, `};`],
};
// DynamoDB's types read as the other engines' do: N a number, M braces, L and the sets brackets, BOOL the toggle
const dyIcon = (t) => (/^N\b/.test(t) ? "hash" : /^M\b/.test(t) ? "braces" : /^(L|SS|NS|BS)\b/.test(t) ? "brackets" : /^BOOL\b/.test(t) ? "toggle-left" : /^NULL\b/.test(t) ? "circle-slash" : "type");
const dyTh = ([n, t, key]) => th(n, t, { num: t === "N", key }).replace(ic(TYPE_ICON(t), "t-ico"), ic(dyIcon(t), "t-ico")).replace(ic("link", "k-ico"), ic(key && key.startsWith("Partition") ? "key-round" : "arrow-down", "k-ico"));
const dyHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(dyTh).join("")}</tr></thead>`;
const dyGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 6 ? " pin" : ""}">${dyHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
// an attribute this item doesn't have: no value at all, which isn't NULL (a NULL is an attribute whose type is NULL)
const DY_ABSENT = `<td class="dy-absent" title="Not on this item"><span class="sr-only">Not on this item</span></td>`;
const dyList = (a) => `<td class="json" data-full="${esc(JSON.stringify(a))}">[ ${a.map((v) => (typeof v === "object" ? jsonHtml(v) : `<span class="js">"${esc(v)}"</span>`)).join(", ")} ]</td>`;
const dyCell = (t, v, cls = "") => {
  if (v === undefined) return cls ? `<td class="dy-absent ${cls}" title="Removed from this item"><span class="sr-only">Removed from this item</span></td>` : DY_ABSENT;
  const td = v === null ? NULLC() : t === "N" ? `<td class="num">${v}</td>` : t === "BOOL" ? c.bool(v) : t === "M" ? c.json(v) : t === "L" || t === "SS" ? dyList(v) : c.text(v);
  return cls ? td.replace(/^<td( class="([^"]*)")?/, (m, a, k) => `<td class="${k ? k + " " : ""}${cls}"`) : td;
};
const DYTYPES = ["S", "S", "S", "N", "S", "L", "M", "SS", "BOOL", "S"];
const dyRow = (r, i, sel, edits = {}) => tr(i, r.map((v, j) => dyCell(DYTYPES[j], v, edits[j] || "")), sel);
const DY_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const DY_KEYCOLS = [["customer_id", "S", "Partition key"], ["order_id", "S", "Sort key"], ["total", "N"]];
const dyKeyRows = (rows) => rows.map((r, i) => tr(i + 1, [c.text(r[0]), c.text(r[1]), `<td class="num">${r[2]}</td>`])).join("\n");
const DY_BYSTATUS = [...DYUNPAID, ...DYUNPAID2].sort((a, b) => (a[1] < b[1] ? -1 : 1));
const dyWork = `${dytabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-dynamodb">DDB</span><strong>${DYCONN}</strong><span class="sep">/</span><span class="dy-region">${DYREGION}</span>${sel("Reads", ["Eventually consistent", "Strongly consistent"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Orders for one customer</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button><span class="dy-hint" id="dy-scan-hint" hidden title="status isn't a key of orders, so DynamoDB reads every item to find these">${ic("scan-search")}A scan: status isn't a key of orders</span></div>
${Object.entries(DYQ).map(([q, l]) => dyCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">12</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">18&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
${DY_STATE("full", dyGrid("Results of Query 1, 12 items", DYCOLS, DYROWS.map((r, i) => dyRow(r, i + 1, i === 3)).join("\n"), inspector("gift", "BOOL", 4, "True")), ' data-for="q1"')}
${DY_STATE("full", `<p class="el-from">A scan: status isn't a key of orders, so DynamoDB read 100 items to find these 7, for 12.5 read units. Next page reads on. by_status has status as its key, so a Query on it reads only the unpaid ones. <button type="button" class="link" id="dy-use-ix">Query by_status instead</button></p>${dyGrid("Results of Query 2, page 1", DY_KEYCOLS, dyKeyRows(DYUNPAID))}`, ' data-for="q2" data-page="0" data-ix="0"')}
${DY_STATE("full", `<p class="el-from">Page 2: DynamoDB read the next 100 items from where page 1 stopped and found 3. That was the last of orders, so there's no Next page.</p>${dyGrid("Results of Query 2, page 2", DY_KEYCOLS, dyKeyRows(DYUNPAID2))}`, ' data-for="q2" data-page="100" data-ix="0"')}
${DY_STATE("full", `<p class="el-from">A Query on the by_status index: DynamoDB read only the 10 unpaid orders, for 1 read unit. Global indexes are always eventually consistent, so a just-paid order can show here for a moment.</p>${dyGrid("Results of Query 2, on by_status", [["customer_id", "S"], ["order_id", "S", "Sort key"], ["total", "N"]], dyKeyRows(DY_BYSTATUS))}`, ' data-for="q2" data-page="0" data-ix="1"')}
${DY_STATE("full", es({ tone: "done", icon: "circle-check", title: `Updated 1 item in ${ob("orders")}`, line: `status is shipped on ${DYCUST}, ${dyOrderId(0)}. A PartiQL update changes the one item its key names, for 1 write unit.` }), ' data-for="q3"')}
${DY_STATE("full", es({ tone: "done", icon: "circle-check", title: `Inserted 1 item into ${ob("orders")}`, line: "A PartiQL insert never overwrites: had an item with this key been there, DynamoDB would have refused it. 1 write unit." }), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${DYCONN}</strong><span id="dy-run-line">${DYREGION}, eventually consistent</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "DynamoDB answers each page in one request, so ypacapy stopped before asking for the next one. A write that was already sent has landed.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="keyneeded" hidden><div class="error-box">
            <strong>A PartiQL delete takes one item, named by its whole key</strong>
            <span class="hint-line">The where has to give customer_id and order_id, each with =. To clear out every cancelled order, select their keys first (Query by_status on status = 'cancelled'), then delete them one by one. Nothing was deleted.</span>
<pre class="db-says"><span class="bad">ValidationException: Where clause does not contain a mandatory equality on all key attributes</span></pre>
          </div></div>
          <div class="state" data-when="duplicate" hidden><div class="error-box">
            <strong>There's already an item with this key</strong>
            <span class="hint-line">${DYCUST}, 2026-12-08#10495 is in orders, and a PartiQL insert never overwrites. Use update to change it. Nothing was written.</span>
<pre class="db-says"><span class="bad">DuplicateItemException: Duplicate primary key exists in table</span></pre>
          </div></div>
          <div class="state" data-when="throttled" hidden><div class="error-box">
            <strong>DynamoDB is throttling reads on orders</strong>
            <span class="hint-line">orders is provisioned at 25 read units a second, and this scan used them up. ypacapy tried again 3 times, waiting longer each time, then stopped. Run it again in a moment, or Query by a key so it reads less.</span>
<pre class="db-says"><span class="bad">ProvisionedThroughputExceededException: The level of configured provisioned throughput for the table was exceeded.</span>
Consider increasing your provisioning level with the UpdateTable API.</pre>
            <div class="actions"><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="expired" hidden><div class="error-box">
            <strong>The SSO sign-in for ${DYPROFILE} has expired</strong>
            <span class="hint-line">Sign in again in a terminal, then run this again. ypacapy reads the profile from ~/.aws each time, so there's nothing to change here.</span>
<pre class="db-says">aws sso login --profile ${DYPROFILE}</pre>
            <div class="actions"><button type="button" class="btn" id="dy-copy-login">${ic("copy")}Copy the command</button><button type="button" class="btn" data-rerun>Run again</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="dy-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// one region, its tables; the item counts are DynamoDB's own (DescribeTable's ItemCount, refreshed about every six hours)
const DY_TABLES = [["audit_log", "6.4M"], ["carts", "910"], ["customers", "3.2k"], ["orders", "48k"], ["products", "640"], ["sessions", "1.2M"]];
const dyTree = (current) => `
${schemaRow(DYREGION, DYREGION, DY_TABLES.length, 0, true, false)}
${group(`${DYREGION}/tables`, "Tables", DY_TABLES.length, 16, true)}
${DY_TABLES.map(([n, e]) => item(`${DYREGION}/tables/${n}`, "table-2", n, e, n === current, n === "orders" ? "./dyntable.html" : "")).join("\n")}
`;
// no foreign keys and no schemas: no Show diagram, and the tree's head says Tables
const dySide = (current = "") => schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${dyTree(current)}${b.replace(/^\n/, "")}`)
  .replace(/\s*<button type="button" role="menuitem" data-erd-open="(table|schema)"[^\n]*<\/button>/g, "")
  .replace("Refresh schema</button>", "Refresh tables</button>").replace('aria-label="Schema actions"', 'aria-label="Region actions"').replace("<h2>Schema</h2>", "<h2>Tables</h2>").replace('title="Refresh schema" aria-label="Refresh schema"', 'title="Refresh tables" aria-label="Refresh tables"')
  .replace('aria-label="Filter tables, views and functions"', 'aria-label="Filter tables"').replace("Searches table, view and function names in the schemas loaded so far.", "Searches the table names in this region.")
  .replace(/title="Estimate from table statistics"/g, 'title="DynamoDB\'s own count, updated about every six hours"');
const dyhrow = (sql, time, status, cls) => hrow(sql, time, status, cls).replace("shop_prod / shop", `${DYCONN} / ${DYREGION}`);
const dyHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${DYCONN} history" aria-label="Search ${DYCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${dyhrow(`select * from "orders" where customer_id = '${DYCUST}'`, "14:08", "12", "rows")}
${dyhrow(`select customer_id, order_id, total from "orders"."by_status" where status = 'unpaid'`, "14:03", "10", "rows")}
${dyhrow(`delete from "orders" where status = 'cancelled'`, "13:51", "error", "fail")}
${dyhrow(`update "orders" set status = 'shipped' where customer_id = '${DYCUST}' and order_id = '${dyOrderId(0)}'`, "13:40", "1", "rows")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(DYCONN)}
      </div>
    </aside>`;
const DY_UPDATE = { sub: "It changes the item it names in orders.", kinds: ["UPDATE"], cmd: `-- sent as one TransactWriteItems, each change checked first\nupdate "orders" set status = 'shipped'\nwhere customer_id = '${DYCUST}' and order_id = '${dyOrderId(0)}';` };
const DY_INSERT = { sub: "It adds an item to orders. A PartiQL insert never overwrites one that's there.", kinds: ["INSERT"], cmd: `insert into "orders" value {\n  'customer_id': '${DYCUST}', 'order_id': '2026-12-08#10495',\n  'status': 'unpaid', 'total': 24.9, 'currency': 'USD'\n};` };
const dyAsk = (id, o) => aGuard({ conn: DYCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const dyGuardDialogs = dyAsk("guard-confirm-dlg", DY_UPDATE) + dyAsk("guard-pass-dlg", { verify: true, touch: true, ...DY_INSERT });
pages["dynamodb.html"] = page({
  title: "ypacapy preview, DynamoDB",
  desc: "Design preview of an Amazon DynamoDB connection in ypacapy: PartiQL in PostgreSQL's query tab, one region's tables, items that don't share attributes, DynamoDB's types and keys in the heads, read units, pages by LastEvaluatedKey, a scan named as one with its index offered, throttling, an expired SSO sign-in, and the guard on PartiQL writes.",
  barHtml: bar("dynamodb", [["results", "Results, a Query by key"], ["messages", "Messages, read units"], ["scan", "A scan, 7 found in 100 read"], ["scan-paged", "A scan, page 2"], ["scan-index", "Query on the index instead"], ["running", "Running"], ["cancelled", "Cancelled"], ["throttled", "Throttled"], ["expired", "SSO sign-in expired"], ["guard-confirm", "Low: UPDATE"], ["updated", "UPDATE done"], ["key-needed", "DELETE without the whole key"], ["guard-pass", "Strict: INSERT"], ["duplicate", "INSERT, key already there"], ["history", "History"]]),
  body: app({ current: DYCONN, conns: DYCONNS, side: dySide() + dyHistory + savedSide, work: dyWork, overlay: dyGuardDialogs }),
  script: js("page-dynamodb.js"),
});

// The orders table tab: a Scan's first page (Limit = the rows per page; Next sends LastEvaluatedKey back), a where
// sent as a PartiQL filter, and the grid's own editing. A changed cell keeps its DynamoDB type; an attribute can be
// added to one item or removed from it; ⌘⌫ marks an item to delete; Add item needs both keys. Keys can't change in
// place. Save sends every change as one transaction (TransactWriteItems): each UpdateItem and DeleteItem carries a
// condition that the attributes it changes still hold what the page read, so an item changed by someone else since
// fails the whole save instead of being overwritten.
const DY_TCOLS = DYCOLS.map((col) => (col[0] === "coupon" ? ["coupon", "S"] : col));
const DY_EDITS = { 2: { 2: "cell-edit" }, 5: { 8: "cell-edit" }, 11: { 9: "cell-edit" } };
const dyTableRows = (mode) => DYTABLE.map((r0, i) => {
  const r = [...r0];
  if (mode !== "items") { if (i === 2) r[2] = "paid"; if (i === 5) r[8] = true; if (i === 11) r[9] = undefined; }
  const edits = mode === "items" ? {} : DY_EDITS[i] || {};
  let row = dyRow(r, i + 1, mode === "items" ? i === 0 : mode === "fail" ? i === 2 : i === 11, edits);
  if (mode !== "items" && i === 8) row = row.replace("<tr", '<tr class="row-del"');
  if (mode === "fail" && i === 2) row = row.replace("<tr", '<tr class="row-fail"');
  return row;
}).concat(mode === "items" ? [] : [`<tr class="row-edit row-new">${dyCell("S", "CUST#3107", "cell-edit")}${dyCell("S", "2026-12-08#10496", "cell-edit")}${dyCell("S", "unpaid", "cell-edit")}${dyCell("N", "12", "cell-edit")}${dyCell("S", "USD", "cell-edit")}${DY_ABSENT}${DY_ABSENT}${DY_ABSENT}${DY_ABSENT}${DY_ABSENT}</tr>`]).join("\n");
const dyEditBar = `<div class="edit-bar" role="group" aria-label="Unsaved changes" id="dt-bar" hidden><span class="edit-n">5 changes</span><button type="button" class="btn btn--primary" id="dt-save" title="Write every change in one transaction  ⌘S">Save</button><button type="button" class="btn" id="dt-discard" title="Discard the changes">Discard</button></div>`;
const dyFailBar = `<div class="edit-bar edit-bar--fail" role="group" aria-label="Unsaved changes" id="dt-fail-bar" hidden><button type="button" class="edit-fail" id="dt-fail-go" title="Go to the item that changed">${ic("circle-alert", "edit-fail-ico")}Save failed</button><button type="button" class="btn btn--primary" title="Write every change in one transaction  ⌘S">Save</button><button type="button" class="btn" id="dt-revert" title="Discard the changes">Revert</button></div>`;
const dyInsFail = `
              <div class="ins-fail">
                <p class="ins-fail-head">${ic("circle-alert", "ins-fail-ico")}<strong>Item 3 changed since this page was read.</strong> <span>Its status is refunded now, not delivered, so DynamoDB refused the change and nothing in this save was written: it all goes as one transaction. Read the page again to see it as it is.</span> <button type="button" class="link ins-fail-more" id="dt-fail-more" aria-expanded="false" aria-controls="dt-fail-says">Details</button></p>
                <pre class="db-says" id="dt-fail-says" hidden><span class="bad">TransactionCanceledException: Transaction cancelled, please refer cancellation reasons for specific reasons [None, ConditionalCheckFailed, None, None, None]</span>
change 2 of 5: set status = 'paid' on customer_id = '${DYTABLE[2][0]}', order_id = '${DYTABLE[2][1]}',
if status is still 'delivered'</pre>
              </div>`;
const dyKeyNote = `
              <p class="dy-key-note">${ic("lock")}<span>customer_id is the partition key. A key can't change in place: DynamoDB would need a new item. Duplicate the item with the new key, then delete this one.</span></p>`;
const dyInspect = (extra = "", col = "status", type = "S", row = 3, value = "paid") => inspector(col, type, row, value).replace(/<\/div>\s*$/, `${extra}\n            </div>`);
const dyTGrid = (mode, ins) => `
            <div class="grid-wrap" tabindex="0" aria-label="Items of orders${mode === "items" ? "" : ", edited"}">
              <table class="grid pin">${dyHead(DY_TCOLS)}<tbody>
${dyTableRows(mode)}
              </tbody></table>
            </div>${ins}${mode === "items" ? "" : `
            <div class="grid-foot"><button type="button" class="btn btn--quiet grid-add">${ic("plus")}Add item</button><span class="edit-what">status changed on item 3, gift added to item 6, coupon removed from item 12, item 9 deleted, 1 item added</span></div>`}`;
const DY_IDX_COLS = [["name", "S"], ["kind", "S"], ["partition key", "S"], ["sort key", "S"], ["attributes", "S"], ["items", "N"], ["status", "S"]];
const dyIndexes = `
          <div class="state" data-view-of="indexes" hidden>
            <p class="el-from">From DescribeTable: the table's own key first, then its indexes. orders is on demand: no read or write units set, it pays per request. TTL deletes an item when its expires_at passes.</p>
            <div class="grid-wrap" tabindex="0" aria-label="Keys and indexes of orders">
              <table class="grid"><thead><tr>${DY_IDX_COLS.map(([n]) => `<th scope="col"><span class="th-btn"><span class="col-name">${n}</span></span></th>`).join("")}</tr></thead><tbody>
${[["orders", "Table", "customer_id (S)", "order_id (S)", "All attributes", "~48k", "Active"], ...DYINDEXES].map((r, i) => tr(i + 1, r.map((v, j) => (j === 5 ? `<td class="num">${v}</td>` : c.text(v))))).join("\n")}
              </tbody></table>
            </div>
          </div>`;
const dtWork = `${dytabs("orders", ["orders"])}
      <div class="work-body">
        <div class="request-line">
          <div class="url-field"><span class="where-k">where</span><input class="where-in" id="where" aria-label="Where clause for orders, sent as a PartiQL filter" placeholder="customer_id = 'CUST#3107'" spellcheck="false" autocomplete="off"></div>${refreshBtn("t-refresh", "Read this page again")}${runGroup}
        </div>
        <div class="req-title"><span class="name name--static">orders</span><span class="path">${DYCONN} / ${DYREGION}</span><span class="dy-hint" id="dt-scan" title="Without a where on customer_id, the tab reads orders with a Scan, one page at a time">${ic("scan-search")}<span id="dt-scan-l">A scan, 20 items a page</span></span></div>
        <section class="response" aria-label="orders">
          <nav class="subtabs" aria-label="Table">
            <button type="button" class="subtab" data-view="items" aria-pressed="true">Items<span class="n" title="DynamoDB's own count, updated about every six hours">~48k</span></button>
            <button type="button" class="subtab" data-view="indexes" aria-pressed="false">Keys and indexes<span class="n">3</span></button>
            <span class="push meta"><span class="dim" id="t-ms">24&nbsp;ms</span><span class="dim" id="t-ru">2.5 RCU</span></span>
            <div class="res-tools sub-tools" id="t-tools">${dyEditBar}${dyFailBar}${tPager(20).replace('<span class="pager-n">1 – 20</span>', '<span class="pager-n" title="No total: a Scan doesn\'t count, it only says whether there\'s more">1 – 20</span>').replace('aria-label="Next page" title="Next page"', 'aria-label="Next page" title="Next page: sends LastEvaluatedKey back"')}${resActions("t")}</div>
          </nav>
          <div class="state" data-when="items" data-view-of="items">${dyTGrid("items", inspector("customer_id", "S", 1, DYTABLE[0][0]))}
          </div>
          <div class="state" data-when="edit" data-view-of="items" hidden>${dyTGrid("edit", dyInspect())}
          </div>
          <div class="state" data-when="key" data-view-of="items" hidden>${dyTGrid("edit", dyInspect(dyKeyNote, "customer_id", "S, partition key", 12, DYTABLE[11][0]))}
          </div>
          <div class="state" data-when="fail" data-view-of="items" hidden>${dyTGrid("fail", dyInspect(dyInsFail))}
          </div>
          <div class="state" data-when="loading" data-view-of="items" hidden><div class="empty"><span class="spinner"></span><strong>Reading orders</strong><span>${DYCONN}, ${DYREGION}</span></div></div>
          <div class="state" data-when="nomatch" data-view-of="items" hidden>${es({ tone: "match", icon: "search-x", title: "Nothing matched in this page", line: "DynamoDB read 20 items and none had status = 'lost'. That isn't the end of orders: Next page reads on.", actions: `<button type="button" class="btn" id="dt-next">${ic("chevron-right")}Read the next 20</button>` })}</div>${dyIndexes}
        </section>
      </div>`;
const DY_SAVE = { sub: "Save writes 5 changes to 5 items in orders, as one transaction: all of them land, or none. Each one first checks the item still holds what this page read.", kinds: ["UPDATE", "DELETE", "INSERT"], cmd: `update "orders" set status = 'paid' where customer_id = '${DYTABLE[2][0]}' and order_id = '${DYTABLE[2][1]}';\nupdate "orders" set gift = true where customer_id = '${DYTABLE[5][0]}' and order_id = '${DYTABLE[5][1]}';\nupdate "orders" remove coupon where customer_id = '${DYTABLE[11][0]}' and order_id = '${DYTABLE[11][1]}';\ndelete from "orders" where customer_id = '${DYTABLE[8][0]}' and order_id = '${DYTABLE[8][1]}';\ninsert into "orders" value { 'customer_id': 'CUST#3107', 'order_id': '2026-12-08#10496', 'status': 'unpaid', 'total': 12, 'currency': 'USD' };`, label: "Save", tone: "danger", icon: "shredder" };
const dtGuard = dyAsk("guard-confirm-dlg", DY_SAVE).replace(/>Run<\/button>/, ">Save</button>") + `<div class="toast" role="status" id="dt-toast" hidden></div>`;

// ---------- Supabase (proposed) ----------
// Supabase is PostgreSQL, so the same query tab, grid, limit, guard, history and ERD as PostgreSQL. What is Supabase's
// own: the connection names its pooler (Session :5432, Transaction :6543, or the direct host), and the schemas Supabase
// makes and manages (auth, storage, realtime, …) sit folded in one Supabase group under the project's own, so public
// stays on top. On the transaction pooler ypacapy sends no prepared statements, and a SET lasts only for the run it's in.
const SBCONN = "shop_supabase";
const SBCONNS = [CONNS[0], [SBCONN, "server", 2, "supabase"]];
const SBVER = "PostgreSQL 17.6 on Supabase";
const SBTABS = [["q1", "square-code", "Query 1", "./supabase.html"], ["q2", "square-code", "Query 2", "./supabase.html?show=auth-users"], ["q3", "square-code", "Query 3", "./supabase.html?show=tx-set"]];
const sbtabs = (active, local) => tabsbar(active, local, { tabs: SBTABS, pinned: [], conn: SBCONN });
const sbCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${SBTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const SBQ = {
  q1: [MC("-- Orders from the last day, with who placed them"), `${K("select")} o.id, p.username, o.status, o.total, o.created_at`, `${K("from")} ${TB("orders")} o ${K("join")} ${TB("profiles")} p ${K("on")} p.id = o.user_id`, `${K("where")} o.created_at &gt; ${MF("now")}() - ${K("interval")} ${S("1 day")}`, `${K("order by")} o.created_at ${K("desc")};`],
  q2: [MC("-- Who signed in lately"), `${K("select")} id, email, last_sign_in_at, email_confirmed_at`, `${K("from")} ${TB("auth.users")}`, `${K("order by")} last_sign_in_at ${K("desc nulls last")};`],
  q3: [MC("-- search_path was set to storage in the run before this one"), `${K("select")} name, bucket_id, created_at ${K("from")} ${TB("objects")};`],
};
const SBSTAT = ["paid", "shipped", "packed", "paid", "delivered", "refunded", "paid", "shipped"];
const SBUSER = ["rina_h", "bayu.s", "dewi", "capyfan", "arief", "sari.p", "tommy_k", "nadia"];
const sbUuid = (i) => { const h = (n) => ((n * 2246822519) >>> 0).toString(16).padStart(8, "0"); return `${h(i + 3)}-${h(i + 5).slice(0, 4)}-4${h(i + 9).slice(0, 3)}-${["8", "9", "a", "b"][i % 4]}${h(i + 13).slice(0, 3)}-${h(i + 21)}${h(i + 29).slice(0, 4)}`; };
const sbTs = (i, day = "08") => `2026-12-${day} ${String(14 - Math.floor(i / 3)).padStart(2, "0")}:${String((53 - i * 7 + 600) % 60).padStart(2, "0")}:${String((i * 19) % 60).padStart(2, "0")}.${String(100000 + i * 41257).slice(0, 6)}+00:00`;
const SBORD = Array.from({ length: 20 }, (_, i) => [4410 + 20 - i, SBUSER[i % 8], SBSTAT[i % 8], [129000, 349000, 89900, 1249000, 45000, 219500, 680000, 99000][i % 8] * (1 + (i % 3)), sbTs(i)]);
const SBORD_COLS = [["id", "int8"], ["username", "text"], ["status", "text"], ["total", "numeric"], ["created_at", "timestamptz"]];
const SBUSERS = Array.from({ length: 8 }, (_, i) => [sbUuid(i), `${SBUSER[i].replace(/[._]/g, "")}@capy.id`, i === 6 ? null : sbTs(i * 2, i < 4 ? "08" : "07"), i === 5 ? null : sbTs(i * 2 + 1, "01")]);
const SBUSER_COLS = [["id", "uuid"], ["email", "varchar"], ["last_sign_in_at", "timestamptz"], ["email_confirmed_at", "timestamptz"]];
const sbHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: /^(int|numeric)/.test(t) })).join("")}</tr></thead>`;
const sbGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid">${sbHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
const SB_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const sbWork = `${sbtabs("q1", ["q1", "q2", "q3"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-supabase">SB</span><strong>${SBCONN}</strong><span class="ctx-chip" id="sb-pool" title="aws-0-ap-southeast-1.pooler.supabase.com:5432">Session pooler</span><span class="sep">/</span>${sel("Database", ["postgres"])}<span class="sep">/</span>${sel("Schema", ["public", "auth", "storage"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Last day's orders</button><span class="path" id="q-path">Saved queries / Orders</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(SBQ).map(([q, l]) => sbCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">38&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${resActions("q")}</div>${foldBtn("results")}
          </nav>
${SB_STATE("full", sbGrid("Results of Query 1", SBORD_COLS, SBORD.map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), c.ts(r[4])], i === 2)).join("\n"), inspector("username", "text", 3, SBORD[2][1])), ' data-for="q1"')}
${SB_STATE("full", sbGrid("Results of Query 2", SBUSER_COLS, SBUSERS.map((r, i) => tr(i + 1, [`<td class="mono">${r[0]}</td>`, c.text(r[1]), c.ts(r[2]), c.ts(r[3])])).join("\n")), ' data-for="q2"')}
${SB_STATE("objects", sbGrid("Results of Query 3", [["name", "text"], ["bucket_id", "text"], ["created_at", "timestamptz"]], [["avatars/rina_h.png", "avatars"], ["avatars/bayu.s.jpg", "avatars"], ["products/CAPY-PLUSH-L.webp", "public-media"], ["products/CAPY-MUG.webp", "public-media"], ["invoices/2026-12/4429.pdf", "invoices"]].map((r, i) => tr(i + 1, [c.text(r[0]), c.text(r[1]), c.ts(sbTs(i * 3, "07"))])).join("\n")), ' data-for="q3"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${SBCONN}</strong><span>Through the Session pooler, started 1.2&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="txset" hidden><div class="error-box">
            <strong>There's no table objects in public</strong>
            <span class="hint-line">The set search_path from the run before didn't carry over. On the Transaction pooler each run can get another server connection, so a SET lasts only for the run it's in. Name the schema (storage.objects), or put the SET in this run.</span>
<pre class="db-says"><span class="bad">ERROR: relation "objects" does not exist</span>
LINE 2: select name, bucket_id, created_at from objects;
                                                ^
SQLSTATE: 42P01</pre>
            <div class="actions"><button type="button" class="btn" id="sb-qualify">Use storage.objects</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="sb-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// The tree: the project's own schemas first (public, then any you made), then one folded Supabase group with the
// schemas Supabase makes. Only the ones the project has are listed; a schema you make yourself is never put in the group.
const SB_INTERNAL = [
  ["auth", ["audit_log_entries", "flow_state", "identities", "instances", "mfa_amr_claims", "mfa_challenges", "mfa_factors", "one_time_tokens", "refresh_tokens", "saml_providers", "sessions", "users"]],
  ["extensions", []], ["graphql", []], ["graphql_public", []], ["pgbouncer", []],
  ["realtime", ["messages", "schema_migrations", "subscription"]],
  ["storage", ["buckets", "migrations", "objects", "s3_multipart_uploads", "s3_multipart_uploads_parts"]],
  ["vault", ["secrets"]],
];
const sbSchema = ([s, tables]) => [
  group(`supabase/${s}`, s, tables.length, 16, false, false).replace('<div class="row"', '<div class="row" data-row-menu="schema-menu" hidden'),
  ...(tables.length ? [group(`supabase/${s}/tables`, "Tables", tables.length, 32, true).replace('<div class="row"', '<div class="row" hidden'),
    ...tables.map((t) => item(`supabase/${s}/tables/${t}`, "table-2", t, "", false, "").replace('--indent:40px"', '--indent:56px" hidden'))] : []),
].join("\n");
const SB_TREE = `
${schemaRow("public", "public", 7, 0, true, false)}
${group("public/tables", "Tables", 6, 16, true)}
${[["orders", "4.4k"], ["order_items", "12k"], ["profiles", "1.9k"], ["products", "310"], ["carts", "820"], ["promo_codes", ""]].map(([n, e]) => item(`public/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("public/functions", "Functions", 1, 16, false)}
${["handle_new_user"].map((n) => item(`public/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("supabase", "Supabase", SB_INTERNAL.length, 0, false, false).replace(`${ic("chevron-right", "caret")}`, `${ic("chevron-right", "caret")}${engIco("supabase", 14)}`).replace('<div class="row collection"', '<div class="row collection tree-owngroup" title="Schemas Supabase makes and manages: auth, storage, realtime and the rest"')}
${SB_INTERNAL.map(sbSchema).join("\n")}
`;
const sbSide = schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${SB_TREE}${b.replace(/^\n/, "")}`);
const sbhrow = (sql, time, status, cls) => hrow(sql, time, status, cls).replace("shop_prod / shop", `${SBCONN} / postgres`);
const sbHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${SBCONN} history" aria-label="Search ${SBCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${sbhrow("select o.id, p.username, o.status, o.total, o.created_at from orders o join profiles p on p.id = o.user_id where o.created_at > now() - interval '1 day' order by o.created_at desc", "14:12", "20", "rows")}
${sbhrow("select id, email, last_sign_in_at, email_confirmed_at from auth.users order by last_sign_in_at desc nulls last", "14:05", "8", "rows")}
${sbhrow("select name, bucket_id, created_at from objects", "13:58", "error", "fail")}
${sbhrow("set search_path to storage", "13:57", "SET", "rows")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(SBCONN)}
      </div>
    </aside>`;
pages["supabase.html"] = page({
  title: "ypacapy preview, Supabase",
  desc: "Design preview of a Supabase connection in ypacapy: PostgreSQL's query tab through the Session or Transaction pooler, and Supabase's own schemas (auth, storage, realtime and the rest) folded in one group under public.",
  barHtml: bar("supabase", [["results", "Results, Session pooler"], ["messages", "Messages"], ["internal", "Supabase schemas, open"], ["filter", "Filter finds auth.users"], ["auth-users", "auth.users"], ["tx-set", "Transaction pooler: SET didn't carry"], ["tx-fixed", "Transaction pooler: storage.objects"], ["tx-messages", "Transaction pooler: Messages"], ["running", "Running"], ["history", "History"]]),
  body: app({ current: SBCONN, conns: SBCONNS, side: sbSide + sbHistory + savedSide, work: sbWork }),
  script: js("page-supabase.js"),
});

// ---------- Oracle (proposed) ----------
// A SQL engine like PostgreSQL and SQL Server: the same query tab, grid, guard and history. What is Oracle's own: the
// connection goes to one service (a pluggable database), so the query line picks a schema, and a schema is a user. The
// row limit goes in as fetch first n rows only, later pages as offset … fetch next after the query's own order by. A
// script splits at a / on its own line, so a ; inside begin … end doesn't cut a PL/SQL block, and DBMS_OUTPUT shows in
// Messages. Quoted names keep their case. Cancel is alter system cancel sql from a second session; a user without that
// privilege gets the query's connection closed instead. The schemas Oracle makes and maintains (ORACLE_MAINTAINED = 'Y':
// SYS, SYSTEM, XDB and the rest) sit folded in one Oracle group under the user's own.
const ORCONN = "erp_oracle";
const ORCONNS = [CONNS[0], [ORCONN, "server", 6, "oracle"]];
const ORVER = "Oracle Database 19c, 19.27";
const ORTABS = [["q1", "square-code", "Query 1", "./oracle.html"], ["q2", "square-code", "Query 2", "./oracle.html?show=script"], ["q3", "square-code", "Query 3", "./oracle.html?show=error"], ["q4", "square-code", "Query 4", "./oracle.html?show=running"], ["q5", "square-code", "Query 5", "./oracle.html?show=types"]];
const ortabs = (active, local) => tabsbar(active, local, { tabs: ORTABS, pinned: [], conn: ORCONN });
const orCode = (q, lines, hidden = true) => `<pre class="code" id="code-${q}" tabindex="0" aria-label="SQL editor, ${ORTABS.find((t) => t[0] === q)[2]}"${hidden ? " hidden" : ""}>${lines.map((l, i) => `<span class="l${i === lines.length - 1 ? " cur" : ""}">${l}</span>`).join("")}</pre>`;
const ORQ = {
  q1: [MC("-- Open invoices, newest first"), `${K("select")} i.id, i.invoice_no, v.name ${K("as")} vendor, i.amount, i.currency,`, `${IND(7)}i.issued_on, i.due_on, i.is_disputed, i.updated_at`, `${K("from")} ${TB("invoices")} i`, `${K("join")} ${TB("vendors")} v ${K("on")} v.id = i.vendor_id`, `${K("where")} i.status = ${S("OPEN")}`, `${K("order by")} i.issued_on ${K("desc")};`],
  q2: [MC("-- Month-end preview: what close_period would post"), K("begin"), `${IND(2)}${TB("dbms_output")}.put_line(${S("Period 2026-11, as of ")} || ${MF("to_char")}(${K("sysdate")}, ${S("YYYY-MM-DD HH24:MI")}));`, `${IND(2)}${TB("pkg_month_end")}.preview_close(p_period =&gt; ${S("2026-11")});`, `${K("end")};`, K("/"), `${K("select")} account, debit, credit ${K("from")} ${TB("month_end_preview")} ${K("order by")} account;`],
  q3: [`${K("select")} id, invoice_no, amount`, `${K("from")} <span class="q-err" id="q3-tb">"invoices"</span>`, `${K("where")} status = ${S("OVERDUE")};`],
  q4: [MC("-- Balance per account since 2020"), `${K("select")} account, ${MF("sum")}(debit) - ${MF("sum")}(credit) ${K("as")} balance`, `${K("from")} ${TB("gl_entries")}`, `${K("where")} posted_on &gt;= ${K("date")} ${S("2020-01-01")}`, `${K("group by")} account;`],
  q5: [`${K("select")} id, vendor_id, note, attachment_id, credit_limit, created_at`, `${K("from")} ${TB("vendor_notes")}`, `${K("order by")} id ${K("fetch first")} ${MN("5")} ${K("rows only")};`],
};
const orNum = (t) => /^(NUMBER|FLOAT|BINARY)/.test(t);
const orHead = (cols) => `<thead><tr>${ROWHEAD}${cols.map(([n, t]) => th(n, t, { num: orNum(t) })).join("")}</tr></thead>`;
const orGrid = (label, cols, rows, extra = "") => `
            <div class="grid-wrap" tabindex="0" aria-label="${label}">
              <table class="grid${cols.length > 7 ? " pin" : ""}">${orHead(cols)}<tbody>
${rows}
              </tbody></table>
            </div>${extra}`;
// Oracle names come back in capitals unless quoted; DATE holds a time too, so it shows one
const ORINV_COLS = [["ID", "NUMBER(10)"], ["INVOICE_NO", "VARCHAR2(20)"], ["VENDOR", "VARCHAR2(120)"], ["AMOUNT", "NUMBER(14,2)"], ["CURRENCY", "CHAR(3)"], ["ISSUED_ON", "DATE"], ["DUE_ON", "DATE"], ["IS_DISPUTED", "NUMBER(1)"], ["UPDATED_AT", "TIMESTAMP(6) WITH TIME ZONE"]];
const orInvRow = (r, i) => tr(i, [c.id(r[0]), c.text(r[1]), c.text(r[2]), c.num(r[3], true), c.text(r[4]), c.ts(`${r[5]} 00:00:00`), c.ts(`${r[6]} 00:00:00`), c.num(r[7] ? 1 : 0), c.ts(r[8])], i === 2);
const OR_MEP = [["1100", 0, 412880.4], ["2100", 286310.15, 0], ["4000", 0, 1184225], ["5100", 702440.6, 0], ["6200", 48210.25, 0], ["7900", 1320.8, 0]];
const OR_BAL = [["1100", 1840220.75], ["1200", 96410], ["2100", -1288400.4], ["3000", -500000], ["4000", -9214880.15], ["5100", 6120415.6], ["6200", 402118.95], ["7900", -12030.2]];
const OR_NOTES = [
  [9001, 1100, "Agreed net 45 from January. Old invoices stay on net 30; see the email from 2026-10-14 attached.", "3F2A9C1E8B474D0A9E612C5B7F0D4A18", "250000000", "2026-10-14 09:12:44.418302"],
  [9002, 1107, "Disputed INV-2026-04807: pallets arrived short by 12. Credit note promised, not received yet.", null, "75000.5", "2026-11-02 15:40:09.000117"],
  [9003, 1114, "New bank account from 2026-12-01. Confirmed by phone with their finance lead before the change.", "A71D04B65C2E4F938D1A6E0B3C9F2754", "1200000", "2026-11-20 11:03:51.772910"],
  [9004, 1121, "Freight paid in IDR. FX at the BI middle rate of the invoice date, per contract clause 7.2.", null, "18446744073709.551615", "2026-11-28 08:55:30.240006"],
  [9005, 1128, "Moved to quarterly statements. They send one PDF a quarter; reconcile against INVOICE_LINES.", "0C9E3B7A12D84F65B0A4E9D271C3F806", null, "2026-12-03 16:21:07.905431"],
];
const OR_STATE = (when, inner, o = "") => `          <div class="state" data-when="${when}"${o} hidden>${inner}</div>`;
const orWork = `${ortabs("q1", ["q1", "q2", "q3", "q4", "q5"])}
      <div class="work-body">
        <div class="req-pane" id="req-pane">
          <div class="request-line">
            <div class="url-field"><div class="ctx"><span class="e e-oracle">OR</span><strong>${ORCONN}</strong><span class="ctx-chip ctx-db" title="Service ERPPDB1 on erp-db.internal.shop.id:1521">ERPPDB1</span><span class="sep">/</span>${sel("Schema", ["FINANCE", "HR", "AUDIT"])}</div></div>
            <button type="button" class="btn btn--save" id="save" title="Save  ⌘S">${ic("circle-check", "save-ico")}<span class="save-label">Save</span></button>${refreshBtn("q-refresh", "Run this page again", true)}${runGroup}
          </div>
          <div class="req-title"><button type="button" class="name" id="q-name">Open invoices</button><span class="path" id="q-path">Saved queries / Finance</span>${foldBtn("editor")}</div>
          <div class="section" id="q-editor">
            <div class="editor">
              <div class="editor-bar"><button type="button" class="btn btn--quiet">${ic("wand-sparkles")}Format</button></div>
${Object.entries(ORQ).map(([q, l]) => orCode(q, l, q !== "q1")).join("\n")}
            </div>
          </div>
        </div>
        <div class="divider" role="separator" aria-orientation="horizontal" aria-label="Resize panes" tabindex="0"></div>
        <section class="response" aria-label="Results">
          <nav class="subtabs" aria-label="Results">
            <button type="button" class="subtab" data-sub="results" aria-pressed="true">Results<span class="n" id="r-n">20</span></button>
            <button type="button" class="subtab" data-sub="messages" aria-pressed="false">Messages</button>
            <span class="push meta" id="r-meta"><span class="ok">OK</span><span class="dim">24&nbsp;ms</span></span>
            <div class="res-tools sub-tools">${qPager}${resActions("q")}</div>${foldBtn("results")}
          </nav>
          <div class="state" data-when="full" data-for="q1" data-page="0">${orGrid("Results of Query 1, rows 1 to 20", ORINV_COLS, MSINV.slice(0, 20).map((r, i) => orInvRow(r, i + 1)).join("\n"), inspector("VENDOR", "VARCHAR2(120)", 3, MSINV[2][2]))}
          </div>
${OR_STATE("full", orGrid("Results of Query 1, rows 21 to 34", ORINV_COLS, MSINV.slice(20).map((r, i) => orInvRow(r, i + 21)).join("\n")), ' data-for="q1" data-page="20"')}
${OR_STATE("full", orGrid("Results of Query 2, statement 2", [["ACCOUNT", "VARCHAR2(10)"], ["DEBIT", "NUMBER(14,2)"], ["CREDIT", "NUMBER(14,2)"]], OR_MEP.map((r, i) => tr(i + 1, [c.text(r[0]), c.num(r[1], true), c.num(r[2], true)])).join("\n")), ' data-for="q2"')}
${OR_STATE("full", orGrid("Results of Query 3", [["ID", "NUMBER(10)"], ["INVOICE_NO", "VARCHAR2(20)"], ["AMOUNT", "NUMBER(14,2)"]], MSINV.filter((_, i) => i % 9 === 4).map((r, i) => tr(i + 1, [c.id(r[0]), c.text(r[1]), c.num(r[3], true)])).join("\n")), ' data-for="q3"')}
${OR_STATE("full", orGrid("Results of Query 4", [["ACCOUNT", "VARCHAR2(10)"], ["BALANCE", "NUMBER"]], OR_BAL.map((r, i) => tr(i + 1, [c.text(r[0]), c.num(r[1], true)])).join("\n")), ' data-for="q4"')}
${OR_STATE("full", orGrid("Results of Query 5", [["ID", "NUMBER(10)"], ["VENDOR_ID", "NUMBER(10)"], ["NOTE", "CLOB"], ["ATTACHMENT_ID", "RAW(16)"], ["CREDIT_LIMIT", "NUMBER"], ["CREATED_AT", "TIMESTAMP(6)"]], OR_NOTES.map((r, i) => tr(i + 1, [c.id(r[0]), c.id(r[1]), c.text(r[2]), r[3] === null ? NULLC() : `<td class="mono">${r[3]}</td>`, r[4] === null ? NULLC(" num") : `<td class="num">${r[4]}</td>`, c.ts(r[5])])).join("\n"), inspector("NOTE", "CLOB", 1, OR_NOTES[0][2])), ' data-for="q5"')}
          <div class="state" data-when="loading" hidden><div class="empty"><span class="spinner"></span><strong>Running on ${ORCONN}</strong><span>Session 412, serial# 38117, started 6.1&nbsp;s ago</span><button type="button" class="btn" id="cancel">Cancel</button></div></div>
          <div class="state" data-when="cancelled" hidden>${es({ tone: "stop", icon: "circle-stop", title: "Stopped", line: "ypacapy sent alter system cancel sql '412, 38117' from a second session, and Oracle stopped the statement with ORA-01013. Anything it wrote is rolled back. The connection stays open.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="closed" hidden>${es({ tone: "stop", icon: "unplug", title: "Stopped by closing the connection", line: "This user can't run alter system cancel sql, so ypacapy closed the query's connection instead. Oracle may keep working until it next sends rows, then rolls back anything the statement wrote. The next run opens a new connection.", actions: `<button type="button" class="btn" data-rerun>${ic("rotate-ccw")}Run again</button><span class="es-hint">${kb("⌘")}${kb("↵")}</span>` })}</div>
          <div class="state" data-when="error" hidden><div class="error-box">
            <strong>There's no table called "invoices"</strong>
            <span class="hint-line">Quoted names keep their case in Oracle, and this schema's table is INVOICES. Without the quotes, invoices means INVOICES.</span>
<pre class="db-says"><span class="bad">ORA-00942: table or view does not exist</span>
Line 2, column 6</pre>
            <div class="actions"><button type="button" class="btn" id="q3-fix">Drop the quotes and run</button></div>
          </div></div>
          <div class="state" data-when="lost" hidden><div class="error-box">
            <strong>Lost the connection to ${ORCONN}</strong>
            <span class="msg">ORA-03113: end-of-file on communication channel</span>
            <span class="hint-line">erp-db.internal.shop.id:1521 closed the connection while the query ran. Oracle rolls back anything the statement wrote.</span>
            <div class="actions"><button type="button" class="btn" id="reconnect">Reconnect</button></div>
          </div></div>
          <div class="state" data-when="messages" hidden><pre class="code messages" id="or-msgs" aria-label="Messages"></pre></div>
        </section>
      </div>`;
// The tree: the user's own schema first and open, then the other schemas it can see, then one folded Oracle group with
// the schemas Oracle maintains. Their contents load when opened, so they carry no count.
const OR_SYSTEM = ["SYS", "SYSTEM", "AUDSYS", "CTXSYS", "DBSNMP", "DVSYS", "GSMADMIN_INTERNAL", "LBACSYS", "MDSYS", "OJVMSYS", "OLAPSYS", "ORDSYS", "OUTLN", "WMSYS", "XDB"];
const OR_TREE = `
${schemaRow("FINANCE", "FINANCE", 14, 0, true, false)}
${group("FINANCE/tables", "Tables", 7, 16, true)}
${[["INVOICES", "48k"], ["INVOICE_LINES", "212k"], ["PAYMENTS", "41k"], ["VENDORS", "860"], ["VENDOR_NOTES", "2.1k"], ["GL_ENTRIES", "3.1M"], ["MONTH_END_PREVIEW", ""]].map(([n, e]) => item(`FINANCE/tables/${n}`, "table-2", n, e, false, "")).join("\n")}
${group("FINANCE/views", "Views", 2, 16, false)}
${["V_OPEN_INVOICES", "V_AGING"].map((n) => item(`FINANCE/views/${n}`, "eye", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("FINANCE/packages", "Packages", 1, 16, true)}
${["PKG_MONTH_END"].map((n) => item(`FINANCE/packages/${n}`, "package", n)).join("\n")}
${group("FINANCE/procs", "Procedures", 1, 16, false)}
${["REBUILD_AGING"].map((n) => item(`FINANCE/procs/${n}`, "square-terminal", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("FINANCE/functions", "Functions", 1, 16, false)}
${["FN_NET_AMOUNT"].map((n) => item(`FINANCE/functions/${n}`, "square-function", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${group("FINANCE/sequences", "Sequences", 2, 16, false)}
${["INVOICES_SEQ", "PAYMENTS_SEQ"].map((n) => item(`FINANCE/sequences/${n}`, "hash", n).replace('class="row"', 'class="row" hidden')).join("\n")}
${schemaRow("HR", "HR", 9, 0, false, false)}
${schemaRow("AUDIT", "AUDIT", 3, 0, false, false)}
${group("oracle", "Oracle", OR_SYSTEM.length, 0, false, false).replace(`${ic("chevron-right", "caret")}`, `${ic("chevron-right", "caret")}${engIco("oracle", 14)}`).replace('<div class="row collection"', '<div class="row collection tree-owngroup" title="Schemas Oracle makes and maintains (ORACLE_MAINTAINED = \'Y\'): SYS, SYSTEM, XDB and the rest"')}
${OR_SYSTEM.map((n) => group(`oracle/${n}`, n, 0, 16, false, false).replace('<div class="row"', '<div class="row" data-row-menu="schema-menu" hidden').replace('<span class="count">(0)</span>', "")).join("\n")}
`;
const orSide = schemaSide("").replace(/(<div class="tree" id="tree">)[\s\S]*?(\n\s*<div id="tree-empty")/, (_, a, b) => `${a}${OR_TREE}${b.replace(/^\n/, "")}`).replace("Searches table, view and function names", "Searches table, view, package, procedure and function names").replace('aria-label="Filter tables, views and functions"', 'aria-label="Filter tables, views, packages, procedures and functions"');
const orhrow = (sql, time, status, cls, db = "") => hrow(sql, time, status, cls, db).replace(`shop_prod / ${db || "shop"}`, `${ORCONN} / ${db || "FINANCE"}`);
const orHistory = `
    <aside class="sidebar" data-side="history" hidden>
      <div class="side-head"><h2>History</h2><button type="button" class="btn btn--quiet" id="hist-clear">Clear</button></div>
      <div class="side-tools"><div class="search">${ic("search")}<input class="field" placeholder="Search ${ORCONN} history" aria-label="Search ${ORCONN} history" autocomplete="off" spellcheck="false"></div></div>
      <div class="tree" id="hist-list">
        <div class="day">Today</div>
${orhrow("select i.id, i.invoice_no, v.name as vendor, i.amount from invoices i join vendors v on v.id = i.vendor_id where i.status = 'OPEN' order by i.issued_on desc", "10:12", "20", "rows")}
${orhrow("begin dbms_output.put_line('Period 2026-11, as of ' || to_char(sysdate, 'YYYY-MM-DD HH24:MI')); pkg_month_end.preview_close(p_period => '2026-11'); end;", "10:06", "done", "rows")}
${orhrow("select id, invoice_no, amount from \"invoices\" where status = 'OVERDUE'", "09:58", "error", "fail")}
${orhrow("select count(*) from gl_entries where posted_on >= date '2026-11-01'", "09:31", "1", "rows")}
        <div class="day">Yesterday</div>
${orhrow("select employee_id, last_name, department_id from employees where hire_date >= date '2026-01-01'", "17:40", "12", "rows", "HR")}
      </div>
      <div class="tree" id="hist-none" hidden>
        ${esHist(ORCONN)}
      </div>
    </aside>`;
const OR_PLSQL = { sub: "ypacapy can't see what a PL/SQL block does, so it asks before running one.", kinds: ["PL/SQL block"], cmd: "begin … pkg_month_end.preview_close(p_period => '2026-11'); end;", icon: "circle-alert" };
const orAsk = (id, o) => aGuard({ conn: ORCONN, ...o }).replace('<div class="backdrop">', `<div class="backdrop" id="${id}" hidden>`).replace('<button type="button" class="btn auth-btn">Cancel</button>', '<button type="button" class="btn auth-btn" data-guard-close>Cancel</button>');
const orGuardDialogs = orAsk("guard-confirm-dlg", OR_PLSQL) + orAsk("guard-pass-dlg", { verify: true, touch: true, ...OR_PLSQL });
pages["oracle.html"] = page({
  title: "ypacapy preview, Oracle",
  desc: "Design preview of an Oracle connection in ypacapy: one service and its schemas, the row limit as fetch first, scripts split at / with DBMS_OUTPUT in Messages, quoted names, Cancel as alter system cancel sql, and Oracle's own schemas folded in one group.",
  barHtml: bar("oracle", [["results", "Results, fetch first added"], ["paged", "Paged: page 2 (offset)"], ["script", "Script: PL/SQL block, then a select"], ["messages", "DBMS_OUTPUT in Messages"], ["guard-confirm", "Low: PL/SQL block"], ["guard-pass", "Strict: PL/SQL block"], ["error", "ORA-00942: a quoted name"], ["types", "CLOB, RAW and NUMBER"], ["running", "Running"], ["cancelled", "Cancelled"], ["cancel-closed", "Cancelled, no privilege"], ["lost", "ORA-03113"], ["system", "Oracle's own schemas, open"], ["history", "History"]]),
  body: app({ current: ORCONN, conns: ORCONNS, side: orSide + orHistory + savedSide, work: orWork, overlay: orGuardDialogs }),
  script: js("page-oracle.js"),
});

pages["dyntable.html"] = page({
  title: "ypacapy preview, DynamoDB table",
  desc: "Design preview of a DynamoDB table tab in ypacapy: a Scan's pages by LastEvaluatedKey, a where sent as a PartiQL filter, items that don't share attributes, the keys and indexes from DescribeTable, and grid edits saved as one checked transaction.",
  barHtml: bar("dyntable", [["items", "Items, a scan's first page"], ["edit", "Editing items"], ["key", "A key can't change"], ["save-ask", "Save: Low asks"], ["saved", "Saved"], ["fail", "Save failed: item changed since"], ["fail-open", "Save failed, details"], ["nomatch", "Nothing matched in this page"], ["loading", "Loading"], ["indexes", "Keys and indexes"]]),
  body: app({ current: DYCONN, conns: DYCONNS, side: dySide("orders") + dyHistory + savedSide, work: dtWork, overlay: dtGuard }),
  script: js("page-dyntable.js"),
});

// ---------- Engine icons in capy style (approved 2026-12-07) ----------
// Each engine as one small flat drawing in its brand colours (capy-glyphs.mjs). Capy style or Previous swaps every icon
// on the page; the bar's Light and Dark show both schemes. Each card: the icon large, then where it really sits: the
// Home tile (22 in 40), the title strip tile (13 in 20, at rest and as the current tab), the engine picker (18).
const ICON_ENGINES = ["postgres", "mysql", "mariadb", "sqlite", "mssql", "oracle", "cockroach", "supabase", "clickhouse", "duckdb", "cassandra", "dynamodb", "mongo", "redis", "elasticsearch", "opensearch", "qdrant"];
const ICON_FRIEND = { postgres: "An elephant", mysql: "A dolphin", mariadb: "A sea lion", sqlite: "A feather", mssql: "A cylinder", oracle: "A crystal ball", cockroach: "The insect", supabase: "An electric eel", clickhouse: "Its bar tile", duckdb: "A duckling", cassandra: "The eye", dynamodb: "A lightning bolt", mongo: "A leaf", redis: "A layer stack", elasticsearch: "Three index bars", opensearch: "A ball and arc", qdrant: "A vector" };
const glyphOf = (v, engine, size) => `<svg class="engine-ico" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">${(v === "new" ? CAPY_GLYPH : PREV_ENGINE_GLYPH)[engine]}</svg>`;
const icVer = (fn) => `<span class="ic-v" data-v="new">${fn("new")}</span><span class="ic-v" data-v="cur" hidden>${fn("cur")}</span>`;
const icCard = (engine, i) => {
  const n = (i % 8) + 1;
  const t = `style="--fg: var(--proj-${n}-fg); --bg: var(--proj-${n}-bg)"`;
  return `
      <article class="ic-card">
        <div class="ic-big">${icVer((v) => glyphOf(v, engine, 64))}</div>
        <h3>${ENGINE_NAME[engine]}</h3>
        <p class="ic-note">${ICON_FRIEND[engine]}</p>
        <div class="ic-uses">
          <span class="proj-tile" ${t} title="Home tile">${icVer((v) => glyphOf(v, engine, 22))}</span>
          <span class="proj-tile proj-tile--sm" ${t} title="Tab, at rest">${icVer((v) => glyphOf(v, engine, 13))}</span>
          <span class="proj-tile proj-tile--sm ic-cur" ${t} title="Tab, current">${icVer((v) => glyphOf(v, engine, 13))}</span>
          <span class="ic-pick" title="Engine picker">${icVer((v) => glyphOf(v, engine, 18))}${ENGINE_NAME[engine]}</span>
        </div>
      </article>`;
};
pages["icons.html"] = page({
  title: "ypacapy preview, engine icons",
  desc: "Design preview of ypacapy's engine icons redrawn in capy style: each engine as one small drawing in its own colours, beside the previous set.",
  barHtml: bar("icons"),
  body: `
<div class="mg ic-page">
  <main class="mg-main">
    <div class="eg-ver"><div class="seg" role="group" aria-label="Design"><button type="button" data-ver="new" aria-pressed="true">Capy style</button><button type="button" data-ver="cur" aria-pressed="false">Previous</button></div><p>Each engine as one small drawing, an animal or object in its own colours.</p></div>
    <section class="mg-group" aria-labelledby="ic-row-h">
      <header class="mg-group-head"><h2 id="ic-row-h">In a row</h2><span class="mg-n">${ICON_ENGINES.length}</span><p>16px, as in the engine lists. A row of connections reads as one family.</p></header>
      <ul class="ic-row">${ICON_ENGINES.map((e) => `<li>${icVer((v) => glyphOf(v, e, 16))}${ENGINE_NAME[e]}</li>`).join("")}</ul>
    </section>
    <section class="mg-group" aria-labelledby="ic-all-h">
      <header class="mg-group-head"><h2 id="ic-all-h">Every engine</h2><p>Large, then where it sits: the Home tile, a tab at rest and as the current tab, and the engine picker.</p></header>
      <div class="ic-grid">${ICON_ENGINES.map(icCard).join("")}
      </div>
    </section>
  </main>
</div>`,
  script: js("page-icons.js"),
});

for (const old of ["table.css", "settings.css", "connect.css"]) fs.rmSync(`${OUT}/${old}`, { force: true });
for (const [f, html] of Object.entries(pages)) { fs.writeFileSync(`${OUT}/${f}`, html); console.log(f, html.length); }
