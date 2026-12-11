// Icon packs (proposal, 2026-12-11): the everyday UI icons (Lucide today) drawn from a softer free pack instead.
// The engine icons are not part of this: they stay ypacapy's own capy drawings (capy-glyphs.mjs).
//
// MAP turns each Lucide name the sprite carries (kit.mjs ICON_NAMES) into the pack's own name, only where the two
// differ. The pack's style suffix (-line, -duotone, -line-duotone) is added on top. The drawings themselves are
// vendored in icon-packs-data.json, taken from the Iconify JSON packages; run
//   node .hallmark/build/icon-packs-vendor.mjs <folder holding mingcute/, ph/ and solar/ from @iconify-json/*>
// after changing MAP or ICONS. A name a pack has no drawing for keeps Lucide's (SUBST says which).
// Iconoir added 2026-12-11 on the owner's ask, beside the three first proposed.
import fs from "node:fs";

export const PACKS = {
  mingcute: { name: "MingCute", style: "Line", suffix: "-line", license: "Apache-2.0", credit: "MingCute Design", url: "https://github.com/Richard9394/MingCute", note: "Rounded corners, drawn as filled outlines. Reads a bit heavier at 14 to 16px." },
  ph: { name: "Phosphor", style: "Duotone", suffix: "-duotone", license: "MIT", credit: "Phosphor Icons", url: "https://phosphoricons.com", note: "Round line plus a 20% fill. The soft fill is where the cute comes from." },
  iconoir: { name: "Iconoir", style: "Regular", suffix: "", license: "MIT", credit: "Luca Burgio and contributors", url: "https://iconoir.com", note: "Even 1.5px line, round ends, no fill. Calm and light, the closest to Lucide." },
  solar: { name: "Solar", style: "Line Duotone", suffix: "-line-duotone", license: "CC BY 4.0", credit: "480 Design", url: "https://www.figma.com/community/file/1166831539721848736", note: "Thin, bubbly line with a half-tone second stroke. CC BY: the About screen has to credit 480 Design." },
};

export const MAP = {
  mingcute: { plus: "add", clock: "time", save: "save-2", house: "home-3", "plug-zap": "flash", database: "storage", "list-tree": "folder-tree", "hard-drive": "hard-drive-download", x: "close", "refresh-cw": "refresh-1", ellipsis: "more-1", "ellipsis-vertical": "more-2", shredder: "delete-2", "chevron-down": "down", "chevron-right": "right", "chevron-left": "left", "chevron-up": "up", "square-function": "formula", "square-code": "code", "panel-left-close": "layout-leftbar-close", "circle-check": "check-circle", "circle-alert": "warning", "key-round": "key-2", key: "key-1", type: "text", hash: "hashtag", "calendar-clock": "calendar-2", "arrow-up-down": "transfer-vertical", minus: "minimize", "shield-check": "safe-shield", "shield-off": "safe-alert", "wand-sparkles": "magic-2", "file-plus": "file-new", "folder-plus": "new-folder", "pin-off": "pin-2", "circle-arrow-down": "arrow-down-circle", "loader-circle": "loading", "triangle-alert": "alert", "id-card": "idcard", info: "information", "table-properties": "table-2", timer: "stopwatch", network: "sitemap", maximize: "fullscreen", "undo-2": "back-2", "list-checks": "list-check-3", image: "pic", "file-down": "file-download", "circle-plus": "add-circle", "sliders-horizontal": "settings-6", "rotate-ccw": "refresh-anticlockwise-1", funnel: "filter", unplug: "plugin", "search-x": "search-none", "timer-off": "stopwatch-2-off", "circle-slash": "forbid-circle", "chevrons-left": "arrows-left", "circle-stop": "stop-circle", activity: "heartbeat-2", "arrow-right-to-line": "align-arrow-right", "arrow-left-to-line": "align-arrow-left", "square-terminal": "terminal-box", "circle-x": "close-circle", "scan-search": "scan", "move-up-right": "arrow-right-up", "book-open": "book-6", "clipboard-check": "clipboard", "code-xml": "code" },
  ph: { radio: "broadcast", "panel-left-open": "sidebar", "arrow-down-to-line": "arrow-line-down", "plug-zap": "plug-charging", "list-tree": "tree-view", history: "clock-counter-clockwise", server: "hard-drives", "settings-2": "gear-six", search: "magnifying-glass", "refresh-cw": "arrows-clockwise", ellipsis: "dots-three", "ellipsis-vertical": "dots-three-vertical", shredder: "trash", "chevron-down": "caret-down", "chevron-right": "caret-right", "chevron-left": "caret-left", "chevron-up": "caret-up", "square-function": "function", "table-2": "table", "square-code": "code-block", "panel-left-close": "sidebar-simple", "columns-2": "square-split-horizontal", "circle-check": "check-circle", "circle-alert": "warning-circle", "key-round": "key", type: "text-t", "calendar-clock": "calendar-dot", braces: "brackets-curly", brackets: "brackets-square", "arrow-up-down": "arrows-down-up", "columns-3": "columns", "shield-off": "shield-slash", "wand-sparkles": "magic-wand", "folder-input": "folder-notch-open", pin: "push-pin", "pin-off": "push-pin-slash", "circle-arrow-down": "arrow-circle-down", "loader-circle": "circle-notch", "triangle-alert": "warning", "external-link": "arrow-square-out", github: "github-logo", "circle-dot": "radio-button", "id-card": "identification-card", "table-properties": "list-dashes", "file-check": "check-square-offset", "zoom-in": "magnifying-glass-plus", "zoom-out": "magnifying-glass-minus", maximize: "corners-out", "undo-2": "arrow-u-up-left", locate: "crosshair", "eye-off": "eye-slash", save: "floppy-disk", "file-down": "file-arrow-down", "chevrons-up-down": "caret-up-down", "chevrons-down-up": "arrows-in-line-vertical", "circle-plus": "plus-circle", "copy-plus": "copy-simple", "rotate-ccw": "arrow-counter-clockwise", unplug: "plugs", "search-x": "binoculars", "timer-off": "hourglass-low", inbox: "tray", "circle-slash": "prohibit", "message-square-text": "chat-text", "chevrons-left": "caret-double-left", "rows-3": "rows", unlink: "link-break", "circle-stop": "stop-circle", "copy-x": "x-square", "arrow-right-to-line": "arrow-line-right", "arrow-left-to-line": "arrow-line-left", "square-terminal": "terminal-window", "circle-x": "x-circle", layers: "stack", "scan-search": "scan", "move-up-right": "arrow-up-right", "clipboard-paste": "clipboard-text", "clipboard-x": "clipboard", "clipboard-check": "check-square-offset", "code-xml": "code" },
  iconoir: { "plug-zap": "ev-plug-charging", "list-tree": "list", history: "clock-rotate-right", house: "home-simple", "settings-2": "settings", "refresh-cw": "refresh-double", ellipsis: "more-horiz", "ellipsis-vertical": "more-vert", shredder: "trash", "chevron-down": "nav-arrow-down", "chevron-right": "nav-arrow-right", "chevron-left": "nav-arrow-left", "chevron-up": "nav-arrow-up", "square-function": "sigma-function", "table-2": "table", "square-code": "code-brackets-square", "panel-left-close": "sidebar-collapse", "columns-2": "view-columns-2", "columns-3": "view-columns-3", "circle-check": "check-circle", "circle-alert": "warning-circle", "key-round": "key", "folder-open": "folder", "lock-open": "lock-slash", hash: "hashtag", "calendar-clock": "calendar-rotate", "toggle-left": "switch-off", braces: "code-brackets", brackets: "code-brackets", "arrow-up-down": "sort", "shield-off": "shield-broken", "wand-sparkles": "magic-wand", "file-plus": "page-plus", pencil: "edit-pencil", "folder-input": "import", "pin-off": "pin-slash", "circle-arrow-down": "arrow-down-circle", "loader-circle": "refresh-circle", "triangle-alert": "warning-triangle", "external-link": "open-new-window", "circle-dot": "circle", "hand-heart": "donate", "id-card": "credit-card", info: "info-circle", "table-properties": "table-rows", "file-check": "clipboard-check", "undo-2": "undo", locate: "position", "list-checks": "task-list", save: "floppy-disk", image: "media-image", "file-code": "page-edit", "file-down": "page-down", "chevrons-up-down": "expand", "chevrons-down-up": "collapse", "circle-plus": "plus-circle", "copy-plus": "multiple-pages-plus", "sliders-horizontal": "filter-list", "rotate-ccw": "undo-circle", funnel: "filter", unplug: "ev-plug-xmark", "search-x": "page-search", inbox: "archive", "circle-slash": "prohibition", "message-square-text": "chat-lines", "chevrons-left": "fast-arrow-left", "rows-3": "table-rows", unlink: "link-slash", "circle-stop": "xmark-circle", "copy-x": "multiple-pages-xmark", "arrow-right-to-line": "log-out", "arrow-left-to-line": "log-in", "square-terminal": "terminal-tag", radio: "antenna-signal", "circle-x": "xmark-circle", layers: "multiple-pages", "scan-search": "scanning", "move-up-right": "arrow-up-right", "book-open": "open-book", "clipboard-paste": "paste-clipboard", "clipboard-x": "paste-clipboard", "code-xml": "code" },
  solar: { "plug-zap": "plug-circle", "list-tree": "folder-tree", "hard-drive": "ssd-square", x: "close-circle", plus: "add-square", "settings-2": "settings", search: "magnifer", "refresh-cw": "refresh", ellipsis: "menu-dots", "ellipsis-vertical": "menu-dots-vertical", shredder: "trash-bin-minimalistic", "chevron-down": "alt-arrow-down", "chevron-right": "alt-arrow-right", "chevron-left": "alt-arrow-left", "chevron-up": "alt-arrow-up", "square-function": "calculator", "table-2": "table", "square-code": "code-square", "circle-check": "check-circle", "circle-alert": "danger-circle", "key-round": "key-minimalistic", type: "text", terminal: "programming", "lock-open": "lock-unlocked", hash: "hashtag", "calendar-clock": "calendar-mark", "arrow-up-down": "sort-vertical", "wand-sparkles": "magic-stick-3", pencil: "pen", "folder-input": "folder-open", "circle-arrow-down": "round-arrow-down", "loader-circle": "refresh-circle", "triangle-alert": "danger-triangle", "external-link": "square-arrow-right-up", "id-card": "user-id", info: "info-circle", timer: "stopwatch", network: "structure", "zoom-in": "magnifer-zoom-in", "zoom-out": "magnifer-zoom-out", "undo-2": "undo-left", locate: "gps", "list-checks": "checklist", save: "diskette", image: "gallery", "file-down": "file-download", "circle-plus": "add-circle", "sliders-horizontal": "tuning-2", "rotate-ccw": "restart", funnel: "filter", unplug: "plug", "search-x": "magnifer-bug", "timer-off": "stopwatch-pause", "circle-slash": "forbidden-circle", "message-square-text": "chat-square", "chevrons-left": "double-alt-arrow-left", "circle-stop": "stop-circle", activity: "pulse", "square-terminal": "programming", "circle-x": "close-circle", clock: "clock-circle", "scan-search": "scanner", "move-up-right": "arrow-right-up", "book-open": "book", package: "box", "code-xml": "code" },
};

// where a pack has no drawing of its own for the thing, and what stands in
export const SUBST = {
  shredder: "None of the packs has a shredder: each one's trash stands in. We'd draw a shredder in the picked pack's style.",
  github: "Solar has no brand marks: Lucide's GitHub mark stays.",
};

// { pack: { width, height, icons: { lucideName: body } } }
const DATA_FILE = new URL("./icon-packs-data.json", import.meta.url);
export const DATA = fs.existsSync(DATA_FILE) ? JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) : {};

// Ours, drawn in a pack's style where the pack's own reads wrong (2026-12-11, the owner on Phosphor's ×, + and ✓: the 20%
// square behind them turns a close button into a tinted box). Phosphor's grid is 256 and its line is 16; these keep
// both, with round ends and no square. × is a little shorter than Phosphor's (68 to 188, not 56 to 200) so it sits
// light in a tab; + keeps its arms off the edges (56 to 200, not 40 to 216).
const LINE = `fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round"`;
const SIDEBAR = (chevron) =>
  `<rect ${LINE} x="28" y="40" width="200" height="176" rx="48"/><path ${LINE} opacity=".5" d="M96 40v176"/><path ${LINE} stroke-linejoin="round" d="${chevron}"/>`;
export const OWN = {
  ph: {
    x: `<path ${LINE} d="M68 68l120 120M188 68L68 188"/>`,
    plus: `<path ${LINE} d="M128 56v144M56 128h144"/>`,
    // the owner didn't like Phosphor's ✓ either (same square behind it): ours, centred on the grid (52 to 204 across,
    // 76 to 180 down), the long arm about twice the short one, as Lucide's was
    check: `<path ${LINE} stroke-linejoin="round" d="M52 132l48 48L204 76"/>`,
    // the sidebar toggle (2026-12-11, the owner liked Solar's): our own drawing of that idea, not Solar's path (Solar
    // is CC BY): a soft rounded frame, the pane's edge at half strength, a chevron in the free side saying which way
    "panel-left-close": SIDEBAR("M176 96l-32 32 32 32"),
    "panel-left-open": SIDEBAR("M144 96l32 32-32 32"),
  },
};
for (const [pack, icons] of Object.entries(OWN)) if (DATA[pack]) Object.assign(DATA[pack].icons, icons);

// Recentred (2026-12-11, the owner: "some of the icon is not aligned with the text"). Phosphor places some drawings
// off the middle of its 256 grid (shields 12 low, locks 12 high, chevrons 8 off); Lucide centred every one, and the
// layouts sit icons beside text on that centre. [dx, dy] moves a drawing so its box is centred, measured in WebKit
// (getBBox). Vertical: every one off by 4 or more. Sideways only the chevrons and the query tab's icon: play, the
// GitHub mark and the wand lean on purpose. Not the loading spinner: it turns on its own centre.
export const NUDGE = {
  ph: {
    "message-square-text": [0, -16], download: [0, 12], lock: [0, 12], "lock-open": [0, 12], shield: [0, -12], "shield-check": [0, -12],
    "square-code": [12, 12], "calendar-clock": [0, 8], "chevron-down": [0, -8], "chevron-up": [0, 8], funnel: [0, -8], pin: [0, 8],
    "shield-off": [0, -8], shredder: [0, 8], timer: [0, 8], "undo-2": [0, 8], "pin-off": [0, 8], activity: [0, 4],
    "arrow-down-to-line": [0, 4], bookmark: [0, -4], camera: [0, 4], "clipboard-paste": [0, 4], "clipboard-x": [0, 4],
    "folder-input": [0, -4], "folder-open": [0, -4], "hand-heart": [0, 4], house: [0, 4], key: [0, 4], "key-round": [0, 4],
    network: [0, 4], pencil: [0, 4], "triangle-alert": [0, 4], "chevron-left": [8, 0], "chevron-right": [-8, 0], "chevrons-left": [8, 0],
  },
};
export const nudged = (pack, name, body) => {
  const n = NUDGE[pack]?.[name];
  return n ? `<g transform="translate(${n[0]} ${n[1]})">${body}</g>` : body;
};
for (const [pack, moves] of Object.entries(NUDGE)) if (DATA[pack]) for (const name of Object.keys(moves)) if (DATA[pack].icons[name]) DATA[pack].icons[name] = nudged(pack, name, DATA[pack].icons[name]);

// one pack's drawing for a Lucide name, as an inline <svg> (null: the pack has none, Lucide's stays). The wrapper's
// fill and stroke stop .ico's Lucide stroke from reaching drawings that are filled shapes.
export const packBody = (pack, name) => {
  const body = DATA[pack]?.icons[name];
  return body ? `<g fill="none" stroke="none">${body}</g>` : null;
};
export const packViewBox = (pack) => `0 0 ${DATA[pack].width} ${DATA[pack].height}`;

// icon-packs.js for ../preview: every page loads it; common.js calls YpaIcons.apply(pack) on load and when the bar's
// Icons pick changes. It swaps each sprite symbol's drawing in place, so every icon on the page, the ones scripts add
// later included, draws from the picked pack. Lucide puts the originals back.
export const packsScript = () => `/* Generated by build.mjs from icon-packs.mjs and icon-packs-data.json. Proposal: the UI icons in a softer pack. */
(() => {
  const PACKS = ${JSON.stringify(Object.fromEntries(Object.entries(PACKS).map(([k, p]) => [k, { name: p.name, style: p.style, viewBox: packViewBox(k), icons: Object.fromEntries(Object.keys(DATA[k].icons).map((n) => [n, packBody(k, n)])) }])))};
  const orig = new Map();
  const apply = (pack) => {
    const P = PACKS[pack];
    document.documentElement.dataset.icons = P ? pack : "lucide";
    document.querySelectorAll('symbol[id^="i-"]').forEach((s) => {
      if (!orig.has(s)) orig.set(s, [s.innerHTML, s.getAttribute("viewBox")]);
      const body = P?.icons[s.id.slice(2)];
      const [h, vb] = body ? [body, P.viewBox] : orig.get(s);
      s.setAttribute("viewBox", vb);
      s.innerHTML = h;
    });
  };
  window.YpaIcons = { PACKS, apply };
})();
`;
