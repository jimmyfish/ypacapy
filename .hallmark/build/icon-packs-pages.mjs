// Icon packs (proposal, 2026-12-11): the inventory screen. Every UI icon the preview draws, in Lucide (today) and in
// the three proposed packs, side by side. The real screens show a pack through the bar's Icons pick (icon-packs.js);
// this screen is where each mapping can be checked. Engine icons are left out: they stay ypacapy's own drawings.
import fs from "node:fs";
import { bar, page, esc, ICON_NAMES, lucideBody, SCREENS } from "./kit.mjs";
import { PACKS, SUBST, OWN, packBody, packViewBox } from "./icon-packs.mjs";

const svgOf = (pack, name, size) => {
  const body = pack === "lucide" ? null : packBody(pack, name);
  return body
    ? `<svg class="ico" width="${size}" height="${size}" viewBox="${packViewBox(pack)}" aria-hidden="true" focusable="false">${body}</svg>`
    : `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${lucideBody(name)}</svg>`;
};
const COLS = [["lucide", "Lucide", "Before", "ISC"], ...Object.entries(PACKS).map(([k, p]) => [k, p.name, p.style, p.license])];
// the ones a toolbar, a tab and an empty state lean on most, shown at the sizes the app draws them
const SAMPLE = ["plus", "search", "refresh-cw", "play", "copy", "download", "shredder", "x", "settings-2", "table-2", "square-code", "history", "bookmark", "folder", "key-round", "circle-check", "triangle-alert", "inbox"];
const SIZES = [[14, "14px, menus and tabs"], [16, "16px, toolbars"], [20, "20px, the rail"]];
// Real screens: each one is the real preview page (?embed hides its bar) in one pack, at 1:1, cropped to where the icons
// sit. [file, state, title, what to look at, crop x, crop y] in the page's 1440 x 900 window.
const SCENES = [
  ["index", "tab-menu", "Query, the tab menu open", "The schema tree, the tab icons and the menu's close icons.", 120, 0],
  ["table", "rows", "Table, toolbar and column heads", "Run, the pager, Columns, Copy and Export, and the type icon on each column head.", 780, 40],
  ["home", "card-menu", "Home, a card's menu", "Edit, Duplicate, Pin, the group folders and Remove (the shredder's stand-in).", 100, 190],
  ["diagram", "export-menu", "Diagram, the export menu", "The toolbar (Tables, Export, Save, zoom, fit, undo) and the key and link icons in the tables.", 330, 40],
  ["collection", "docs", "MongoDB collection", "The braces on collections, JSON and Table, Add document, Copy and Export, and the carets.", 350, 50],
];
const FRAME = { w: 660, h: 400 };
// the owner's lean (Solar) beside the newest ask (Iconoir) on the first row of each scene, then the rest
const FRAME_ORDER = ["solar", "iconoir", "lucide", "mingcute", "ph"];
const scene = ([f, show, title, look, x, y]) => `
      <article class="ip-scene">
        <header class="ip-scene-head"><h3>${title}</h3><p>${look}</p></header>
        <div class="ip-frames">${FRAME_ORDER.map((k) => COLS.find((c) => c[0] === k)).map(([k, name]) => `
          <figure class="ip-frame">
            <figcaption>${name} <a class="link" data-ip-open href="./${f}.html?show=${show}&amp;icons=${k}" data-ip-base="./${f}.html?show=${show}&amp;icons=${k}">Open the whole screen</a></figcaption>
            <div class="ip-crop" style="width: ${FRAME.w}px; height: ${FRAME.h}px"><iframe title="${title}, ${name} icons" loading="lazy" tabindex="-1" style="transform: translate(-${x}px, -${y}px)" data-ip-base="./${f}.html?embed&amp;show=${show}&amp;icons=${k}" src="./${f}.html?embed&amp;show=${show}&amp;icons=${k}"></iframe></div>
          </figure>`).join("")}
        </div>
      </article>`;
// the frames and their Open links follow the bar's theme and density: they carry this page's URL on top of their own
const SCENES_JS = `{
  const sync = () => {
    const here = new URLSearchParams(location.search); here.delete("show"); here.delete("icons");
    $$("[data-ip-base]").forEach((el) => {
      const u = new URL(el.dataset.ipBase, location.href); here.forEach((v, k) => u.searchParams.set(k, v));
      const attr = el.tagName === "IFRAME" ? "src" : "href";
      if (el.getAttribute(attr) !== u.href) el.setAttribute(attr, u.href);
    });
  };
  $(".pv-bar")?.addEventListener("click", () => setTimeout(sync, 0));
  sync();
}`;

export const pages = {
  "packs.html": page({
    title: "ypacapy preview, icon packs",
    desc: "Design preview of ypacapy's UI icons in a softer free pack: Lucide beside MingCute, Phosphor duotone and Solar line duotone, every icon side by side.",
    barHtml: bar("packs"),
    body: `
<div class="mg ic-page ip-page">
  <main class="mg-main">
    <div class="eg-ver"><p>Five real screens, each in all five packs at 1:1. Engine icons don't change: they stay ypacapy's own drawings. Pick <strong>Icons</strong> in the bar on any other screen to see it in a pack.</p></div>
    <section class="mg-group" aria-labelledby="ip-real-h">
      <header class="mg-group-head"><h2 id="ip-real-h">Real screens</h2><span class="mg-n">${SCENES.length}</span><p>Light and Dark in the bar switch every frame.</p></header>
      <div class="ip-scenes">${SCENES.map(scene).join("")}
      </div>
    </section>
    <section class="mg-group" aria-labelledby="ip-packs-h">
      <header class="mg-group-head"><h2 id="ip-packs-h">The packs</h2><span class="mg-n">${COLS.length}</span><p>All free. Each is softer than Lucide in its own way; Iconoir is the calmest.</p></header>
      <div class="ip-packs">${Object.entries(PACKS).map(([k, p]) => `
        <article class="ip-pack">
          <h3>${p.name} <span>${p.style}</span></h3>
          <p>${p.note}</p>
          <p class="ip-lic">${p.license}, by ${esc(p.credit)}</p>
        </article>`).join("")}
      </div>
    </section>
    <section class="mg-group" aria-labelledby="ip-sizes-h">
      <header class="mg-group-head"><h2 id="ip-sizes-h">At the sizes the app draws them</h2><p>The icons a toolbar, a tab and an empty state lean on most.</p></header>
      <div class="ip-sizes">${COLS.map(([k, name, style]) => `
        <div class="ip-size-row">
          <p class="ip-size-name">${name} <span>${style}</span></p>
          <div class="ip-strips">${SIZES.map(([s, label]) => `<p class="ip-strip" title="${label}">${SAMPLE.map((n) => svgOf(k, n, s)).join("")}</p>`).join("")}</div>
        </div>`).join("")}
      </div>
    </section>
    <section class="mg-group" aria-labelledby="ip-all-h">
      <header class="mg-group-head"><h2 id="ip-all-h">Every icon</h2><span class="mg-n">${ICON_NAMES.length}</span><p>Each Lucide icon the app draws, and what stands in for it in each pack.</p></header>
      <div class="ip-wrap">
        <table class="ip-table">
          <thead><tr><th scope="col">Lucide name</th>${COLS.map(([, name, style]) => `<th scope="col">${name}<span>${style}</span></th>`).join("")}</tr></thead>
          <tbody>${ICON_NAMES.map((n) => `
            <tr><th scope="row"><code>${n}</code>${SUBST[n] ? `<span class="ip-sub">${SUBST[n]}</span>` : ""}${Object.entries(OWN).filter(([, o]) => o[n]).map(([k]) => `<span class="ip-sub">${PACKS[k].name}: ours, drawn in its style.</span>`).join("")}</th>${COLS.map(([k]) => `<td>${svgOf(k, n, 20)}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
    </section>
  </main>
</div>`,
    script: SCENES_JS,
  }),
};

// All screens in one pack (2026-12-11: Solar, then Phosphor, on the owner's ask): every preview screen, full size, in
// that pack, one after another, each with its own state picker. Built last: each screen's states are read from its
// built page's bar. ALL_SCREENS: the pack key and the page it gets.
export const ALL_SCREENS = { solar: "solar", ph: "phosphor" };
// the pack's own drawings for the names we redrew, read from the vendored file before OWN replaced them
const OWN_WAS = Object.fromEntries(Object.entries(OWN).map(([k, o]) => {
  const raw = JSON.parse(fs.readFileSync(new URL("./icon-packs-data.json", import.meta.url), "utf8"));
  return [k, Object.fromEntries(Object.keys(o).map((n) => [n, raw[k].icons[n]]))];
}));
const SOL_SKIP = new Set(["packs", "icons", ...Object.values(ALL_SCREENS)]);
const statesOf = (html) => {
  const sel = html.match(/<select data-pv-state>([\s\S]*?)<\/select>/);
  return sel ? [...sel[1].matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map(([, v, l]) => [v, l]) : [];
};
// each frame and Open link carries the page's theme and density on top of its own screen, state and icons
const SOL_JS = `{
  const sync = () => {
    const here = new URLSearchParams(location.search); here.delete("show"); here.delete("icons");
    $$("[data-sol-url]").forEach((el) => {
      const u = new URL(el.dataset.solUrl, location.href); here.forEach((v, k) => u.searchParams.set(k, v));
      const attr = el.tagName === "IFRAME" ? "src" : "href";
      if (el.getAttribute(attr) !== u.href) el.setAttribute(attr, u.href);
    });
  };
  $(".pv-bar")?.addEventListener("click", () => setTimeout(sync, 0));
  // a screen's own state picker points its frame and its Open link at that state
  $$("[data-sol-state]").forEach((sel) => sel.addEventListener("change", () => {
    $$("[data-sol-url]", sel.closest(".sol-screen")).forEach((el) => {
      const u = new URL(el.dataset.solUrl, location.href); u.searchParams.set("show", sel.value);
      el.dataset.solUrl = u.href;
    });
    sync();
  }));
  sync();
}`;
export const packPage = (pack, built) => {
  const P = PACKS[pack];
  const packLabel = `${P.name}${P.style === "Duotone" || P.style === "Line Duotone" ? " duotone" : ""}`;
  const screens = SCREENS.filter(([f]) => !SOL_SKIP.has(f) && built[`${f}.html`]);
  const sec = ([f, label]) => {
    const states = statesOf(built[`${f}.html`]);
    const first = states[0]?.[0];
    const q = (extra) => `./${f}.html?${extra}icons=${pack}${first ? `&amp;show=${first}` : ""}`;
    return `
    <section class="sol-screen" id="sol-${f}" aria-labelledby="sol-${f}-h">
      <header class="sol-head">
        <h2 id="sol-${f}-h">${label}</h2>${states.length > 1 ? `
        <label class="sol-pick">State <select data-sol-state="${f}">${states.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
        <span class="sol-n">${states.length} states</span>` : ""}
        <a class="link" data-sol-url="${q("")}" href="${q("")}">Open the whole screen</a>
      </header>
      <div class="sol-frame"><iframe title="${label}, ${P.name} icons" loading="lazy" data-sol-url="${q("embed&amp;")}" src="${q("embed&amp;")}"></iframe></div>
    </section>`;
  };
  return page({
    title: `ypacapy preview, all screens in ${P.name}`,
    desc: `Design preview of every ypacapy screen with its UI icons from ${P.name} (${P.style.toLowerCase()}), each screen with its own state picker.`,
    barHtml: bar(ALL_SCREENS[pack]),
    body: `
<div class="mg ic-page sol-page">
  <main class="mg-main">
    <div class="eg-ver"><p>Every screen with its UI icons from ${packLabel}, at full size. Pick a state above each one. Engine icons stay ours. No pack has a shredder, so ${P.name}'s trash stands in until we draw one.</p></div>
${OWN[pack] ? `
    <section class="sol-own" aria-labelledby="sol-own-h">
      <h2 id="sol-own-h">Ours in ${P.name}'s style</h2>
      <p>${P.name}'s own puts a 20% square behind these. Ours keep its line and round ends, without the square.</p>
      <div class="sol-own-grid">${Object.keys(OWN[pack]).map((n) => `
        <div class="sol-own-item"><code>${n}</code>
          <span class="sol-own-was" title="${P.name}'s own">${[14, 16, 24].map((z) => `<svg class="ico" width="${z}" height="${z}" viewBox="${packViewBox(pack)}" aria-hidden="true"><g fill="none" stroke="none">${OWN_WAS[pack][n]}</g></svg>`).join("")}</span>
          <span class="sol-own-now" title="Ours">${[14, 16, 24].map((z) => svgOf(pack, n, z)).join("")}</span>
        </div>`).join("")}
      </div>
    </section>` : ""}
    <nav class="sol-toc" aria-label="Screens">${screens.map(([f, label]) => `<a class="link" href="#sol-${f}">${label}</a>`).join("")}</nav>${screens.map(sec).join("")}
  </main>
</div>`,
    script: SOL_JS,
  });
};
