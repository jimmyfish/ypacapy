// Checkbox (proposal, 2026-12-11; redone 2026-12-12 from Phosphor's own square, check-square and minus-square duotone,
// as the owner asked): ypacapy's own checkbox in place of the Mac's. Still the real <input type="checkbox"> (keyboard,
// its label, screen readers), drawn in CSS with those icons as masks. The switches (.switch) are left as they are.
// ?cb=native on any screen shows the Mac's, for the before.
import { bar, page } from "./kit.mjs";

const STATES = [
  ["Not checked", ""],
  ["Checked", " checked"],
  ["Some checked", " data-cb-some"],
  ["Not checked, can't change", " disabled"],
  ["Checked, can't change", " checked disabled"],
];
// [file, state, title, what to look at, crop x, crop y] in the page's 1440 x 900 window
const SCENES = [["table", "col-edit", "Table, editing columns", "The nullable column: small, in a dense table.", 560, 240]];
// the rest sit in dialogs, which don't draw inside a frame: each opens whole, the Mac's or ours
const DIALOGS = [
  ["diagram", "picker", "Diagram, the table picker", "a list of them: three picked, the rest not"],
  ["connect", "dk-ro", "Connect, DuckDB read only", "one beside its label and help line"],
  ["import", "", "Import from the clipboard", "one per connection found, at the start of each row"],
];
const url = (f, show, native) => { const q = [show && `show=${show}`, native && "cb=native"].filter(Boolean).join("&amp;"); return `./${f}.html${q ? `?${q}` : ""}`; };
const FRAME = { w: 660, h: 400 };
const frame = ([f, show, title, , x, y], native) => {
  const q = `${show ? `show=${show}&amp;` : ""}${native ? "cb=native" : ""}`.replace(/&amp;$/, "");
  return `
          <figure class="ip-frame">
            <figcaption>${native ? "The Mac's (before)" : "Ours"} <a class="link" href="./${f}.html${q ? `?${q}` : ""}" data-ip-base="./${f}.html${q ? `?${q}` : ""}">Open the whole screen</a></figcaption>
            <div class="ip-crop" style="width: ${FRAME.w}px; height: ${FRAME.h}px"><iframe title="${title}, ${native ? "the Mac's checkbox" : "ours"}" tabindex="-1" style="transform: translate(-${x}px, -${y}px)" data-ip-base="./${f}.html?embed${q ? `&amp;${q}` : ""}"></iframe></div>
          </figure>`;
};
// the frames and their Open links follow the bar's theme and density, as on the icon packs page
const SYNC_JS = `{
  const sync = () => {
    const here = new URLSearchParams(location.search); here.delete("show"); here.delete("cb");
    $$("[data-ip-base]").forEach((el) => {
      const u = new URL(el.dataset.ipBase, location.href); here.forEach((v, k) => u.searchParams.set(k, v));
      const attr = el.tagName === "IFRAME" ? "src" : "href";
      if (el.getAttribute(attr) !== u.href) el.setAttribute(attr, u.href);
    });
  };
  $(".pv-bar")?.addEventListener("click", () => setTimeout(sync, 0));
  sync();
  // "Some checked" has no attribute of its own: the app sets it in code, as here
  $$("[data-cb-some]").forEach((el) => { el.indeterminate = true; });
}`;

export const pages = {
  "checkbox.html": page({
    title: "ypacapy preview, checkbox",
    desc: "Design preview of ypacapy's own checkbox: every state beside the Mac's, then the screens that use one.",
    barHtml: bar("checkbox"),
    body: `
<div class="mg ic-page cb-page">
  <main class="mg-main">
    <section class="mg-group" aria-labelledby="cb-states-h">
      <header class="mg-group-head"><h2 id="cb-states-h">Every state</h2><p>Click one of ours, or Tab to it for the focus ring. Light and Dark are in the bar.</p></header>
      <div class="cb-board" role="table" aria-label="Checkbox states">
        <div class="cb-row cb-head" role="row"><span role="columnheader">State</span><span role="columnheader">The Mac's (before)</span><span role="columnheader">Ours</span></div>${STATES.map(([label, attrs]) => `
        <div class="cb-row" role="row"><span role="rowheader">${label}</span><span role="cell"><label class="cb-try"><input type="checkbox" class="cb-mac"${attrs} aria-label="${label}, the Mac's"></label></span><span role="cell"><label class="cb-try"><input type="checkbox"${attrs} aria-label="${label}, ours"><span>orders</span></label></span></div>`).join("")}
      </div>
    </section>
    <section class="mg-group" aria-labelledby="cb-real-h">
      <header class="mg-group-head"><h2 id="cb-real-h">Real screens</h2><span class="mg-n">${SCENES.length}</span><p>The switches (on/off, track and knob) stay as they are.</p></header>
      <div class="ip-scenes">${SCENES.map((s) => `
        <article class="ip-scene">
          <header class="ip-scene-head"><h3>${s[2]}</h3><p>${s[3]}</p></header>
          <div class="ip-frames">${frame(s, true)}${frame(s, false)}
          </div>
        </article>`).join("")}
      </div>
    </section>
    <section class="mg-group" aria-labelledby="cb-dlg-h">
      <header class="mg-group-head"><h2 id="cb-dlg-h">In dialogs</h2><span class="mg-n">${DIALOGS.length}</span><p>Each opens the whole screen.</p></header>
      <ul class="cb-dlgs">${DIALOGS.map(([f, show, title, look]) => `
        <li><strong>${title}</strong>: ${look}. <a class="link" href="${url(f, show, false)}" data-ip-base="${url(f, show, false)}">Ours</a> <a class="link" href="${url(f, show, true)}" data-ip-base="${url(f, show, true)}">The Mac's</a></li>`).join("")}
      </ul>
    </section>
  </main>
</div>`,
    script: SYNC_JS,
  }),
};
