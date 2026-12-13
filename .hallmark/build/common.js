  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const root = document.documentElement;
  const q = new URLSearchParams(location.search);
  // ?embed: the screen inside another preview page (the checkbox page's frames), without the bar
  if (q.has("embed")) root.dataset.embed = "";
  // ?cb=native: the Mac's checkbox in place of ours, for the checkbox page's before frames
  if (q.get("cb") === "native") root.dataset.cb = "native";
  // Motion (proposal 2026-12-11, the owner: "everything should not be bababam"): what opens and shuts glides.
  // glide(els, change) notes where each element sits, runs the change, and before the next paint (after every click
  // handler, so a page script that hides more rows counts) moves each from its old place to its new one; one that
  // appears fades in, one that goes fades out where it was. transform and opacity only. Reduced motion: at once.
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
  const seen = (el) => !el.hidden && el.getClientRects().length > 0;
  window.glide = (els, change) => {
    if (calm.matches) return change();
    els.forEach((el) => el._ghostDone?.());
    const was = new Map(els.map((el) => [el, seen(el) ? el.getBoundingClientRect() : null]));
    change();
    requestAnimationFrame(() => els.forEach((el) => {
      el.getAnimations().forEach((x) => x.cancel());
      const a = was.get(el), on = seen(el);
      if (a && on) { const dy = a.top - el.getBoundingClientRect().top; if (Math.abs(dy) > 0.5) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 220, easing: EASE }); }
      else if (on) el.animate([{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 180, delay: 40, easing: EASE, fill: "backwards" });
      else if (a) leave(el, a);
    }));
  };
  // a leaving element stays a moment where it was, out of the flow, and fades; a new glide ends it at once
  const GHOST = ["position", "width", "pointerEvents", "margin", "top", "left"];
  function leave(el, a) {
    el.hidden = false;
    Object.assign(el.style, { position: "absolute", width: `${a.width}px`, pointerEvents: "none", margin: "0" });
    const box = el.offsetParent, b = box?.getBoundingClientRect();
    if (box) { el.style.top = `${a.top - b.top - box.clientTop + box.scrollTop}px`; el.style.left = `${a.left - b.left - box.clientLeft + box.scrollLeft}px`; }
    const anim = el.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(-4px)" }], { duration: 140, easing: "ease-in", fill: "forwards" });
    const done = () => { if (el._ghostDone !== done) return; el._ghostDone = null; anim.cancel(); el.hidden = true; GHOST.forEach((k) => { el.style[k] = ""; }); };
    el._ghostDone = done; anim.onfinish = done;
  }
  // Switches (.seg: This schema / Whole database, Light / Dark, ...): one thumb per switch slides to the picked
  // option and takes its width, instead of one button's fill going off and the next one's on. It's sized to where it
  // goes and slides from where it was (transform only); without scripting the buttons' own fill shows. The same thumb
  // slides in the Connect form's tabs, the Settings nav and the rail.
  const PICKED = 'button:is([aria-pressed="true"], [aria-selected="true"], [aria-current]:not([aria-current="false"]))';
  $$(".seg, .cx-tabs, .settings > ul, .rail").forEach((seg) => {
    const th = document.createElement("span");
    th.className = "seg-thumb"; th.setAttribute("aria-hidden", "true");
    seg.append(th); seg.dataset.thumb = "";
    let at = null;
    const place = (slide) => {
      const b = $(PICKED, seg);
      if (!b?.offsetWidth) { th.style.opacity = "0"; at = null; return; }
      const to = { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight };
      if (at && at.x === to.x && at.y === to.y && at.w === to.w && at.h === to.h) return;
      Object.assign(th.style, { opacity: "1", width: `${to.w}px`, height: `${to.h}px`, transform: `translate(${to.x}px, ${to.y}px)` });
      if (slide && at && !calm.matches) th.animate([{ transform: `translate(${at.x}px, ${at.y}px) scaleX(${at.w / to.w})` }, { transform: `translate(${to.x}px, ${to.y}px)` }], { duration: 220, easing: EASE });
      at = to;
    };
    place(false);
    new MutationObserver(() => place(true)).observe(seg, { subtree: true, attributes: true, attributeFilter: ["aria-pressed", "aria-selected", "aria-current"] });
    new ResizeObserver(() => place(false)).observe(seg);
  });
  // Subtabs (Rows, Columns, Indexes, ...; Results, Messages): one bar per strip slides under the picked tab and takes its
  // width, instead of one tab's border going off and the next one's on. Without scripting the borders still show. Not the
  // Connect form's tabs: those are pills, not an underline.
  $$(".subtabs:not(.cx-tabs)").forEach((strip) => {
    const ink = document.createElement("span");
    ink.className = "sub-ink"; ink.setAttribute("aria-hidden", "true");
    strip.append(ink); strip.dataset.ink = "";
    const place = (slide) => {
      const t = $('.subtab[aria-pressed="true"], .subtab[aria-selected="true"]', strip);
      ink.style.transition = slide && !calm.matches ? "" : "none";
      ink.style.opacity = t?.offsetWidth ? "1" : "0";
      if (t) ink.style.transform = `translate(${t.offsetLeft}px, ${t.offsetTop + t.offsetHeight - 2}px) scaleX(${t.offsetWidth})`;
    };
    place(false);
    new MutationObserver(() => place(true)).observe(strip, { subtree: true, attributes: true, attributeFilter: ["aria-pressed", "aria-selected"] });
    new ResizeObserver(() => place(false)).observe(strip);
  });

  // Theme: Auto/Light/Dark plus a colour scheme per appearance. The bar's Light/Dark stands in for the Mac's appearance.
  const { SCHEMES, BUILTIN, DEFAULT_SCHEME, FAMILIES, findScheme, isDark, schemeTokens, schemeSwatch, sideCss } = window.YpaThemes;
  const DEF = { mode: "auto", light: DEFAULT_SCHEME.light, dark: DEFAULT_SCHEME.dark, os: "light", density: "", pf: "mac" };
  const st = Object.fromEntries(Object.entries(DEF).map(([k, v]) => [k, q.get(k) ?? v]));
  // Fonts: the values Settings writes (UI, mono and console faces and size, plus the table face and size)
  const FONT = { "--font-ui": "fui", "--font-table": "ftable", "--font-mono": "fmono", "--font-size-ui": "sui", "--font-size-table": "stable", "--font-size-code": "scode" };
  const fonts = {};

  // every link between screens carries the theme, density and fonts, so a pick survives the jump
  function writeUrl() {
    const u = new URL(location);
    for (const k of Object.keys(DEF)) st[k] !== DEF[k] ? u.searchParams.set(k, st[k]) : u.searchParams.delete(k);
    for (const [prop, k] of Object.entries(FONT)) fonts[prop] ? u.searchParams.set(k, fonts[prop]) : u.searchParams.delete(k);
    history.replaceState(null, "", u);
    const carry = new URLSearchParams(u.search); carry.delete("show");
    $$("[data-href], [data-close]").forEach((a) => {
      const attr = a.dataset.href ? "data-href" : "data-close";
      const base = a.dataset.base || (a.dataset.base = a.getAttribute(attr));
      const t = new URL(base, location.href); carry.forEach((v, k) => t.searchParams.set(k, v));
      a.setAttribute(attr, t.href);
    });
  }

  // Colour scheme picker: a searchable menu per slot. The light slot lists light schemes, the dark slot dark
  // ones (a saved pick of the other tone stays listed). Type to filter by name or family, arrows move, Enter or a click
  // picks, Esc puts the saved one back. The highlighted scheme shows on the whole page until then.
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const ico = (n) => `<svg aria-hidden="true" class="ico"><use href="#i-${n}"/></svg>`;
  const ALL = [
    ...Object.entries(BUILTIN).map(([id, b]) => ({ id, name: b.name, family: "ypacapy", dark: b.dark })),
    ...SCHEMES.map((x) => ({ id: x.id, name: x.name, family: x.family, dark: isDark(x) })),
  ];
  const byId = (id) => ALL.find((x) => x.id === id) ?? ALL[0];
  const pk = { open: null, q: "", active: 0, peek: null };
  const pool = () => ALL.filter((x) => x.dark === (pk.open === "dark") || x.id === st[pk.open]);
  // every word must hit the name or the family: "mono", "gruv", "pro spec"
  const matches = () => {
    const words = pk.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return pool().filter((x) => words.every((w) => `${x.name} ${x.family}`.toLowerCase().includes(w)));
  };
  const hl = (name) => {
    const w = pk.q.trim().toLowerCase().split(/\s+/)[0];
    const i = w ? name.toLowerCase().indexOf(w) : -1;
    return i < 0 ? esc(name) : `${esc(name.slice(0, i))}<mark>${esc(name.slice(i, i + w.length))}</mark>${esc(name.slice(i + w.length))}`;
  };
  // A scheme's chip: three lines of code in the scheme's own colours on its background (keyword blue, text, string
  // green, number yellow, error red), the scheme as the editor shows it. schemeSwatch gives the background, then green,
  // yellow, blue, red; the text colour comes from the scheme (the two built-ins carry tokens.css's ink).
  const INK = { "ypacapy-light": "#0e2949", "ypacapy-dark": "#e3e8f2" };
  const dotsHtml = (id) => {
    const [bg, green, yellow, blue, red] = schemeSwatch(id);
    const fg = INK[id] ?? findScheme(id)?.g.fg ?? INK["ypacapy-light"];
    return `<span class="scheme-chip" aria-hidden="true" style="--sw-bg:${bg};--sw-fg:${fg};--sw-1:${green};--sw-2:${yellow};--sw-3:${blue};--sw-4:${red}"><span><b class="k"></b><b class="t"></b></span><span><b class="t2"></b><b class="s"></b></span><span><b class="n"></b><b class="e"></b></span></span>`;
  };
  function menuHtml() {
    const slot = pk.open, list = matches(), tone = slot === "dark" ? "dark" : "light";
    const search = `<div class="search">${ico("search")}<input class="field" id="ths-q" placeholder="Search themes" aria-label="Search themes" aria-controls="ths-list" aria-activedescendant="ths-opt-${pk.active}" spellcheck="false" autocomplete="off" value="${esc(pk.q)}"></div>`;
    if (!list.length) return `<div class="menu ths-menu" role="dialog" aria-label="Pick a ${tone} scheme">${search}<div class="ths-empty">No scheme matches</div></div>`;
    let html = "", fam = null;
    list.forEach((x, i) => {
      if (x.family !== fam) { if (fam !== null) html += "</div>"; fam = x.family; html += `<div role="group" aria-label="${esc(fam)}"><div class="ths-group">${esc(fam)}</div>`; }
      const cur = x.id === st[slot];
      html += `<button type="button" role="option" id="ths-opt-${i}" data-ths-pick="${x.id}" data-i="${i}" aria-selected="${cur}" class="${i === pk.active ? "active" : ""}">${cur ? ico("check") : '<span class="tick-gap"></span>'}${dotsHtml(x.id)}<span class="name">${hl(x.name)}</span></button>`;
    });
    return `<div class="menu ths-menu" role="dialog" aria-label="Pick a ${tone} scheme">${search}<div class="ths-list" id="ths-list" role="listbox" aria-label="${tone === "dark" ? "Dark" : "Light"} schemes">${html}</div></div></div>`;
  }
  function renderMenu() {
    const caret = $("#ths-q")?.selectionStart;
    $$(".ths-menu").forEach((m) => m.remove());
    $$("[data-ths-open]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.thsOpen === pk.open)));
    if (!pk.open) return;
    $(`[data-ths="${pk.open}"]`).insertAdjacentHTML("beforeend", menuHtml());
    // fixed to the window, as SettingsModal: below the trigger, right edges lined up; above it when only that
    // side has room, pinned by its bottom edge so the menu shrinking as the search narrows keeps it against the trigger
    const menu = $(".ths-menu"), a = $(`[data-ths-open="${pk.open}"]`).getBoundingClientRect(), m = menu.getBoundingClientRect();
    const room = innerHeight - a.bottom - 12;
    menu.style.left = `${Math.max(8, a.right - m.width)}px`;
    if (m.height > room && a.top - 12 > room) menu.style.bottom = `${innerHeight - a.top + 4}px`;
    else menu.style.top = `${a.bottom + 4}px`;
    const q = $("#ths-q");
    q.focus(); if (caret != null) q.setSelectionRange(caret, caret);
    keepActiveInView();
  }
  // scroll the list only (scrollIntoView could move the page, and the page moving closes the menu); a family's first
  // row brings its heading along
  function keepActiveInView() {
    const l = $(".ths-list"), b = l && $(".active", l);
    if (!b) return;
    const head = b.previousElementSibling;
    const top = head?.classList.contains("ths-group") ? head.offsetTop : b.offsetTop;
    if (top < l.scrollTop) l.scrollTop = top;
    else if (b.offsetTop + b.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = b.offsetTop + b.offsetHeight - l.clientHeight;
  }
  // opening puts the highlight on the saved scheme; nothing previews until the highlight moves
  function openThs(slot) {
    pk.open = slot; pk.q = ""; pk.peek = null;
    pk.active = Math.max(0, pool().findIndex((x) => x.id === st[slot]));
    renderMenu(); apply();
  }
  function closeThs(refocus = true, pick) {
    const slot = pk.open; if (!slot) return;
    if (pick) st[slot] = pick;
    pk.open = null; pk.peek = null; pk.q = "";
    renderMenu(); apply();
    if (refocus) $(`[data-ths-open="${slot}"]`)?.focus();
  }
  const peekActive = () => { const x = matches()[pk.active]; pk.peek = x ? x.id : null; };
  document.addEventListener("mousedown", (e) => {
    if (!pk.open) return;
    if (!e.target.closest(".ths")) { closeThs(false); return; }
    // a press in the list keeps focus in the search field, so the arrow keys still work after a click
    if (e.target.closest(".ths-list")) e.preventDefault();
  });
  // the menu stays where it opened, so the page moving under it (scroll, resize) closes it; its own list may scroll
  const drift = (e) => { if (pk.open && !(e.target instanceof Node && e.target.closest?.(".ths-menu"))) closeThs(false); };
  window.addEventListener("scroll", drift, true);
  window.addEventListener("resize", drift);
  document.addEventListener("click", (e) => {
    const p = e.target.closest("[data-ths-pick]"); if (p) { closeThs(true, p.dataset.thsPick); return; }
    const o = e.target.closest("[data-ths-open]"); if (o) pk.open === o.dataset.thsOpen ? closeThs() : openThs(o.dataset.thsOpen);
  });
  document.addEventListener("mousemove", (e) => {
    const b = e.target.closest(".ths-list [data-i]");
    if (b && Number(b.dataset.i) !== pk.active) setActive(Number(b.dataset.i));
  });
  // move the highlight in place (no rebuild, so the list keeps its scroll) and show that scheme on the page
  function setActive(i) {
    pk.active = i;
    $(".ths-list .active")?.classList.remove("active");
    $(`#ths-opt-${i}`)?.classList.add("active");
    $("#ths-q")?.setAttribute("aria-activedescendant", `ths-opt-${i}`);
    keepActiveInView(); peekActive(); apply();
  }
  document.addEventListener("input", (e) => {
    if (e.target.id !== "ths-q") return;
    pk.q = e.target.value; pk.active = 0; pk.peek = null; renderMenu(); apply();
  });
  // capture phase, ahead of the page's own Escape (which closes Settings): Esc here only closes the menu
  document.addEventListener("keydown", (e) => {
    if (!pk.open) return;
    const n = matches().length;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeThs(); return; }
    if (e.key === "Tab") { e.preventDefault(); closeThs(); return; }
    if (e.key === "Enter") { e.preventDefault(); const x = matches()[pk.active]; if (x) closeThs(true, x.id); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); if (!n) return;
      setActive((pk.active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    }
  }, true);

  let set = [];
  function apply() {
    const id = pk.peek ?? st[st.mode === "auto" ? st.os : st.mode];
    set.forEach((k) => root.style.removeProperty(k)); set = [];
    const sc = findScheme(id);
    root.dataset.theme = sc ? (isDark(sc) ? "dark" : "light") : BUILTIN[id]?.dark ? "dark" : "light";
    if (sc) Object.entries(schemeTokens(sc)).forEach(([k, v]) => { root.style.setProperty(k, v); set.push(k); });
    // a scheme with its own sidebar colour (Slack's aubergine) recolours the window frame and the sidebar
    const tint = $("#side-tint") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "side-tint" }));
    tint.textContent = sideCss(sc);
    if (st.density) root.dataset.density = st.density; else delete root.dataset.density;
    // rows: both slots under Auto, one under Light or Dark
    const auto = st.mode === "auto";
    $$("[data-scheme-row]").forEach((row) => {
      const slot = row.dataset.schemeRow;
      row.hidden = !auto && slot !== st.mode;
      if (row.hidden) return;
      $("[data-scheme-label]", row).textContent = auto ? (slot === "light" ? "Light theme" : "Dark theme") : "Color scheme";
      const sd = $("[data-scheme-desc]", row); if (sd) sd.textContent = auto ? `Used while your Mac is ${slot}` : `Any ${slot} scheme`;
      $(".ths-trigger .name", row).textContent = byId(st[slot]).name;
      $(".scheme-chip", row).outerHTML = dotsHtml(st[slot]);
    });
    $$("[data-set-theme]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.setTheme === st.mode)));
    $$("[data-os-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.osSet === st.os)));
    $$("[data-density-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.densitySet === st.density)));
    const compact = $("#set-compact"); if (compact) compact.checked = st.density === "compact";
    writeUrl();
  }
  $$("[data-set-theme]").forEach((b) => b.addEventListener("click", () => { closeThs(); st.mode = b.dataset.setTheme; apply(); }));
  $$("[data-os-set]").forEach((b) => b.addEventListener("click", () => { st.os = b.dataset.osSet; apply(); }));
  $$("[data-density-set]").forEach((b) => b.addEventListener("click", () => { st.density = b.dataset.densitySet; apply(); }));
  $("#set-compact")?.addEventListener("change", (e) => { st.density = e.target.checked ? "compact" : ""; apply(); });

  // a font named in Settings gets its kind of fallback; the bar's selects carry whole stacks
  const FALLBACK = { "--font-ui": "ui-sans-serif, system-ui, sans-serif", "--font-table": "ui-monospace, monospace", "--font-mono": "ui-monospace, monospace" };
  function setFont(prop, v) {
    fonts[prop] = v;
    if (v) root.style.setProperty(prop, v); else root.style.removeProperty(prop);
    $$(`select[data-font="${prop}"], select[data-size="${prop}"]`).forEach((s) => { s.value = [...s.options].some((o) => o.value === v) ? v : ""; });
    writeUrl();
  }
  for (const [prop, k] of Object.entries(FONT)) if (q.get(k)) setFont(prop, q.get(k));
  $$("select[data-font], select[data-size]").forEach((sel) => sel.addEventListener("change", () => setFont(sel.dataset.font || sel.dataset.size, sel.value)));
  $$("input[data-font-name]").forEach((inp) => inp.addEventListener("input", () => {
    const prop = inp.dataset.fontName, v = inp.value.trim();
    setFont(prop, v ? `"${v}", ${FALLBACK[prop]}` : "");
  }));
  $("#set-reset")?.addEventListener("click", () => {
    Object.assign(st, { mode: DEF.mode, light: DEF.light, dark: DEF.dark, density: "" });
    Object.keys(FONT).forEach((p) => setFont(p, ""));
    $$("input[data-font-name]").forEach((i) => { i.value = ""; });
    apply();
  });
  // a pick in a results menu (Go to a column) closes that menu
  $$(".res-actions .menu button").forEach((b) => b.addEventListener("click", () => { const m = b.closest(".menu"); m.hidden = true; $(`[data-menu="${m.id}"]`)?.setAttribute("aria-expanded", "false"); }));

  // Screens and states
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-href]"); if (t && !t.disabled) { location.href = t.dataset.href; return; }
    const b = e.target.closest("[data-close]"); if (b && e.target === b) location.href = b.dataset.close;
  });
  document.addEventListener("keydown", (e) => {
    const b = $("[data-close]"); if (e.key === "Escape" && b && !$(".menu:not([hidden])")) location.href = b.dataset.close;
    if ((root.dataset.platform === "mac" ? e.metaKey : e.ctrlKey) && e.key === ",") { e.preventDefault(); location.href = $(".strip-settings").dataset.href; }
  });
  // the bar: a screen picker that carries the theme, density and fonts to the next page, and a state picker
  $("[data-pv-screen]")?.addEventListener("change", (e) => {
    const t = new URL(e.target.value, location.href);
    new URLSearchParams(location.search).forEach((v, k) => { if (k !== "show") t.searchParams.set(k, v); });
    location.href = t.href;
  });
  const stateSel = $("[data-pv-state]");
  const shows = stateSel ? [...stateSel.options].map((o) => o.value) : [];
  window.pvShow = () => {};
  function show(k) {
    if (stateSel) {
      stateSel.value = k;
      $(".pv-count").textContent = `${stateSel.selectedIndex + 1} of ${stateSel.options.length}`;
      $$("[data-pv-step]").forEach((b) => { b.disabled = b.dataset.pvStep === "-1" ? stateSel.selectedIndex === 0 : stateSel.selectedIndex === stateSel.options.length - 1; });
    }
    window.pvShow(k);
    const u = new URL(location); u.searchParams.set("show", k); history.replaceState(null, "", u);
  }
  // named so no page script can clash with it: common.js and the page share one <script>
  const stepState = (d) => { const i = stateSel.selectedIndex + d; if (i >= 0 && i < stateSel.options.length) show(stateSel.options[i].value); };
  stateSel?.addEventListener("change", () => show(stateSel.value));
  $$("[data-pv-step]").forEach((b) => b.addEventListener("click", () => stepState(Number(b.dataset.pvStep))));
  document.addEventListener("keydown", (e) => {
    if (!stateSel || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "[" && e.key !== "]")) return;
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    e.preventDefault(); stepState(e.key === "[" ? -1 : 1);
  });
  // preview-only: the shop_prod colour picker in the bar recolours its title-strip tab and rides in the URL as ?tabc=
  function tabColor(n) {
    const tab = $(".ptab--project");
    if (tab) { tab.style.setProperty("--fg", `var(--proj-${n}-fg)`); tab.style.setProperty("--bg", `var(--proj-${n}-bg)`); }
  }
  $$("select[data-tabc]").forEach((sel) => {
    const n = q.get("tabc"); if (n) { sel.value = n; tabColor(n); }
    sel.addEventListener("change", () => {
      tabColor(sel.value);
      const u = new URL(location); sel.value === "6" ? u.searchParams.delete("tabc") : u.searchParams.set("tabc", sel.value);
      history.replaceState(null, "", u); writeUrl();
    });
  });
  function pvStart() { if (!shows.length) return; const k = q.get("show"); show(shows.includes(k) ? k : shows[0]); }

  // ---------- the app itself (shipped behaviour) ----------
  // Rail: Schema, History and Saved queries swap the sidebar; the tabs bar toggle hides it
  {
    const panel = $(".panel");
    $$(".rail-item[data-rail]").forEach((r) => r.addEventListener("click", () => {
      $$(".rail-item[data-rail]").forEach((x) => x.toggleAttribute("aria-current", x === r) || x.removeAttribute("aria-current"));
      r.setAttribute("aria-current", "page");
      $$("[data-side]").forEach((s) => { s.hidden = s.dataset.side !== r.dataset.rail; });
      if (panel?.classList.contains("no-side")) { slide(); panel.classList.remove("no-side"); }
    }));
    // data-moving clips the sidebar for the slide only; at rest the resize handle reaches past its edge
    const slide = () => { panel.dataset.moving = ""; clearTimeout(slide.t); slide.t = setTimeout(() => delete panel.dataset.moving, 400); };
    const tgl = $(".side-toggle");
    tgl?.addEventListener("click", () => {
      slide();
      const off = panel.classList.toggle("no-side");
      // the column slides (CSS); the toggle's chevron points the way the sidebar will go
      $("use", tgl).setAttribute("href", off ? "#i-panel-left-open" : "#i-panel-left-close");
      tgl.setAttribute("aria-label", off ? "Show sidebar" : "Hide sidebar");
      tgl.title = off ? "Show sidebar  ⌘\\" : "Hide sidebar  ⌘\\";
    });
  }
  // Schema tree: groups open and close; the filter narrows by name and says when nothing matches
  {
    const rows = $$('#tree .row[data-path]');
    const shown = (row) => { const parts = row.dataset.path.split("/"); for (let i = 1; i < parts.length; i++) { const g = rows.find((r) => r.dataset.path === parts.slice(0, i).join("/")); if (g && $(".row-main", g).getAttribute("aria-expanded") === "false") return false; } return true; };
    const layout = (filter = "") => {
      let any = false;
      rows.forEach((r) => {
        const leaf = !$(".row-main", r).hasAttribute("aria-expanded");
        const hit = !filter || !leaf || $(".name", r).textContent.toLowerCase().includes(filter);
        r.hidden = filter ? !(leaf && hit) && !(!leaf && rows.some((x) => x.dataset.path.startsWith(r.dataset.path + "/") && !$(".row-main", x).hasAttribute("aria-expanded") && $(".name", x).textContent.toLowerCase().includes(filter))) : !shown(r);
        if (leaf && !r.hidden) any = true;
      });
      const empty = $("#tree-empty"); if (empty) { empty.hidden = !filter || any; $("#tree-empty-q").textContent = filter; }
    };
    // the caret turns by CSS (aria-expanded); the rows under it glide in, the rows below glide down
    $$("#tree [data-group]").forEach((g) => g.addEventListener("click", () => glide(rows, () => {
      g.setAttribute("aria-expanded", String(g.getAttribute("aria-expanded") !== "true"));
      layout($("#tree-filter").value.trim().toLowerCase());
    })));
    const f = $("#tree-filter");
    f?.addEventListener("input", () => layout(f.value.trim().toLowerCase()));
    $("#tree-clear")?.addEventListener("click", () => { f.value = ""; layout(); f.focus(); });
  }
  function fillCols(m) {
    const wrap = $(".grid-wrap[tabindex]").find((w) => w.offsetParent !== null); if (!wrap) return;
    const heads = $("thead th", wrap).filter((h) => !h.classList.contains("rownum"));
    m.innerHTML = `<p class="menu-note">${heads.length} columns</p>` + heads.map((h, i) => `<button type="button" role="menuitem" data-col="${i + 1}"><span>${$(".col-name", h).textContent}</span><span class="col-t">${$(".col-type", h).textContent}</span></button>`).join("");
    $("[data-col]", m).forEach((b) => b.addEventListener("click", () => {
      const cell = $(`tbody tr td:nth-child(${+b.dataset.col + 1})`, wrap);
      heads[+b.dataset.col - 1].scrollIntoView({ block: "nearest", inline: "center" });
      if (cell) cell.click();
      m.hidden = true; $(`[data-menu="${m.id}"]`).setAttribute("aria-expanded", "false"); wrap.focus();
    }));
  }
  // Security level pickers in dialogs: the menu sets the hidden select; the select's value and disabled options draw the button and menu
  $$("[data-level-pick]").forEach((wrap) => {
    const sel = $("select", wrap), btn = $(".level-btn", wrap), menu = $(".menu", wrap);
    const draw = () => {
      const v = sel.value, item = $(`[data-pick="${v}"]`, menu);
      $(".env-name", btn).textContent = $(".gm-text > span", item).textContent;
      $(".guard-ico use", btn).setAttribute("href", `#i-${item.dataset.icon}`);
      btn.dataset.level = v;
      btn.setAttribute("aria-label", `Security level: ${$(".env-name", btn).textContent}`);
      $$("[data-pick]", menu).forEach((b) => {
        const opt = $(`option[value="${b.dataset.pick}"]`, sel), small = $("small", b);
        b.setAttribute("aria-checked", String(b.dataset.pick === v));
        b.disabled = opt.disabled;
        small.textContent = opt.disabled && b.dataset.pick === "strict" ? "Set a passphrase in Settings first" : small.dataset.desc;
      });
    };
    sel.addEventListener("change", draw);
    // a script that sets the value without a change (Settings restoring a level after Abort) asks for a redraw
    sel.addEventListener("level-draw", draw);
    $$("[data-pick]", menu).forEach((b) => b.addEventListener("click", () => {
      menu.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.focus();
      if (sel.value === b.dataset.pick) return;
      sel.value = b.dataset.pick; sel.dispatchEvent(new Event("change"));
    }));
    draw();
  });
  // Menus: the row "…" menu and Run's menu; Escape or a click elsewhere closes them
  {
    const rowMenu = $("#row-menu");
    const closeAll = () => {
      $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
      $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open"));
      $$('[aria-haspopup="menu"][aria-expanded="true"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
    };
    $$(".row-more").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const row = b.closest(".row"), open = !row.classList.contains("menu-open");
      closeAll(); if (!open || !rowMenu) return;
      // a row can name its own menu (a schema's); table rows share #row-menu
      const m = row.dataset.rowMenu ? $(`#${row.dataset.rowMenu}`) : rowMenu;
      row.append(m); m.hidden = false; row.classList.add("menu-open"); b.setAttribute("aria-expanded", "true");
      m.querySelector("button").focus();
    }));
    $$("[data-menu]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const m = $(`#${b.dataset.menu}`), open = m.hidden;
      if (open && m.hasAttribute("data-cols")) fillCols(m);
      closeAll(); if (!open) return;
      m.hidden = false; b.setAttribute("aria-expanded", "true"); m.querySelector("button").focus();
    }));
    // Right-click on a tree row opens the same menu as its "…"
    $$(".row").forEach((row) => row.addEventListener("contextmenu", (e) => {
      const b = $(".row-more", row); if (!b) return;
      e.preventDefault(); closeAll(); b.click();
    }));
    document.addEventListener("mousedown", (e) => { if (!e.target.closest(".menu, .row-more, [data-menu]")) closeAll(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });
  }
  // Right-click on a result cell: copy its value, or its row in the Copy button's formats. Opens at the pointer.
  const cellMenu = document.createElement("div");
  cellMenu.className = "menu ctx-menu"; cellMenu.id = "cell-menu"; cellMenu.hidden = true;
  cellMenu.setAttribute("role", "menu"); cellMenu.setAttribute("aria-label", "Cell");
  cellMenu.innerHTML = `<button type="button" role="menuitem" data-ctx="value">Copy value<kbd>⌘C</kbd></button><hr><p class="menu-note">Copy row as</p>${["Plain text", "JSON", "Markdown table", "CSV"].map((f) => `<button type="button" role="menuitem">${f}</button>`).join("")}`;
  document.body.append(cellMenu);
  $$("button", cellMenu).forEach((b) => b.addEventListener("click", () => { cellMenu.hidden = true; }));
  const openCellMenu = (x, y, isNull) => {
    $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
    $('[data-ctx="value"]', cellMenu).disabled = isNull;
    cellMenu.hidden = false;
    const r = cellMenu.getBoundingClientRect();
    cellMenu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    cellMenu.style.top = `${y + r.height > innerHeight - 8 ? Math.max(8, y - r.height) : y}px`;
    $("button:not(:disabled)", cellMenu).focus();
  };
  // Grid: a cell is the unit. Click or arrow to a cell; the inspector under the grid shows its column, type, row and full value.
  // A head sorts the rows already on screen (no new query); the row numbers keep the order the database returned.
  $$(".grid-wrap[tabindex]").forEach((wrap) => {
    const ins = wrap.parentElement.querySelector(".inspector");
    const heads = () => $$("thead th", wrap);
    let cur = null;
    const pick = (td, scroll = true) => {
      if (!td || td.classList.contains("rownum")) return;
      $$("td.cell-sel", wrap).forEach((x) => x.classList.remove("cell-sel"));
      $$('tbody tr[aria-selected="true"]', wrap).forEach((r) => r.removeAttribute("aria-selected"));
      td.classList.add("cell-sel"); td.parentElement.setAttribute("aria-selected", "true"); cur = td;
      if (ins) {
        const th = heads()[td.cellIndex];
        $(".ins-col", ins).textContent = $(".col-name", th).textContent;
        $(".ins-type", ins).textContent = $(".col-type", th).textContent;
        $(".ins-row", ins).textContent = `row ${td.parentElement.sectionRowIndex + 1}`;
        // MongoDB: a missing field is not null; the document has no such field
        const v = $(".ins-value", ins), isNull = td.classList.contains("null"), isMissing = td.classList.contains("missing");
        v.textContent = isMissing ? "missing, this document has no such field" : isNull ? "null, no value" : td.dataset.full ?? td.textContent;
        v.classList.toggle("is-null", isNull || isMissing);
      }
      if (scroll) td.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    wrap.addEventListener("click", (e) => {
      const td = e.target.closest("tbody td"); if (!td) return;
      pick(td.classList.contains("rownum") ? td.nextElementSibling : td);
    });
    wrap.addEventListener("contextmenu", (e) => {
      let td = e.target.closest("tbody td"); if (!td) return;
      e.preventDefault();
      if (td.classList.contains("rownum")) td = td.nextElementSibling;
      pick(td, false);
      openCellMenu(e.clientX, e.clientY, td.classList.contains("null") || td.classList.contains("missing"));
    });
    wrap.addEventListener("keydown", (e) => {
      const d = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      if (!d || !cur) return;
      e.preventDefault();
      const rows = $$("tbody tr", wrap), row = rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(cur.parentElement) + d[0]))];
      pick(row.cells[Math.max(1, Math.min(row.cells.length - 1, cur.cellIndex + d[1]))]);
    });
    ins && $(".ins-copy", ins).addEventListener("click", () => { navigator.clipboard?.writeText($(".ins-value", ins).textContent).catch(() => {}); });
    $$("thead .th-btn", wrap).forEach((b) => b.addEventListener("click", () => {
      const th = b.closest("th"), i = th.cellIndex, dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
      heads().forEach((h) => { if (h.hasAttribute("aria-sort")) { h.setAttribute("aria-sort", "none"); const u = $(".sort-ico use", h); if (u) u.setAttribute("href", "#i-arrow-up-down"); } });
      th.setAttribute("aria-sort", dir); $(".sort-ico use", th).setAttribute("href", dir === "ascending" ? "#i-arrow-up" : "#i-arrow-down");
      const key = (tr) => {
        const td = tr.cells[i]; if (td.classList.contains("null") || td.classList.contains("missing")) return null;
        const v = td.dataset.full ?? td.textContent, n = Number(v.replace(/,/g, ""));
        return th.classList.contains("num") && !Number.isNaN(n) ? n : v;
      };
      const tb = $("tbody", wrap);
      $$("tr", tb).sort((x, y) => { const p = key(x), q = key(y); if (p === null) return 1; if (q === null) return -1; const r = p < q ? -1 : p > q ? 1 : 0; return dir === "ascending" ? r : -r; }).forEach((r) => tb.append(r));
    }));
    const start = $('tbody tr[aria-selected="true"] td:not(.rownum)', wrap); if (start) pick(start, false);
  });
  // The divider between query and results, by pointer and arrow keys
  {
    const d = $(".divider"), top = $("#req-pane");
    if (d && top) {
      let ratio = 1;
      const setR = (r) => { ratio = Math.max(0.3, Math.min(3, r)); top.style.flexGrow = String(ratio); };
      d.addEventListener("pointerdown", (e) => {
        // no text selection stretched across the editor by the drag
        e.preventDefault();
        d.setPointerCapture(e.pointerId);
        const wb = d.parentElement, body = wb.getBoundingClientRect();
        wb.dataset.drag = "";
        // Snap: dragged into the editor's or the results' last 40px, that pane dims; let go there and it folds, and the
        // ratio goes back to where the drag began. From a folded pane, dragging out of its zone opens it; a nudge doesn't.
        const SNAP = 40, start = ratio;
        // the title line's bottom is the editor's top, folded or not (the section has no top padding)
        const editorTop = $(".req-title", top).getBoundingClientRect().bottom - body.top;
        const stripH = $(".response > .subtabs", wb).getBoundingClientRect().height;
        let folded = wb.dataset.fold || null, snap = null;
        const move = (ev) => {
          const y = ev.clientY - body.top;
          snap = y < editorTop + SNAP ? "editor" : body.height - y - d.offsetHeight < stripH + SNAP ? "results" : null;
          if (folded && snap === folded) return;
          if (folded) { setFold(""); folded = null; }
          if (snap) wb.dataset.snap = snap; else delete wb.dataset.snap;
          setR((y / (body.height - y)) * 1.1);
        };
        const up = (ev) => {
          d.removeEventListener("pointermove", move); d.removeEventListener("pointerup", up); d.removeEventListener("pointercancel", up);
          delete wb.dataset.snap; delete wb.dataset.drag;
          if (snap && snap !== folded && ev.type === "pointerup") { setR(start); setFold(snap); }
        };
        d.addEventListener("pointercancel", up);
        d.addEventListener("pointermove", move); d.addEventListener("pointerup", up);
      });
      // the arrows open a folded pane, else resize; Home folds the editor, End the results (a splitter's min and max)
      d.addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); if (wb.dataset.fold) setFold(""); else setR(ratio * (e.key === "ArrowUp" ? 0.9 : 1.1)); }
        if (e.key === "Home") { e.preventDefault(); setFold("editor"); } if (e.key === "End") { e.preventDefault(); setFold("results"); }
      });
      // Fold: work-body carries data-fold="editor" | "results"; the CSS hides that pane's body. One pane stays open, so
      // folding the second opens the first. The resize ratio is kept and comes back when the pane opens. The divider
      // stays while a pane is folded.
      const wb = d.parentElement;
      // Folding slides: each pane's floor is its title line or tab strip (--fold-ed, --fold-res), so folding is its
      // flex-grow going to 0 while the other takes the room; data-moving clips both panes for the slide only
      const floor = (pane, head) => { const p = pane.getBoundingClientRect(), cs = getComputedStyle(pane); return `${head.getBoundingClientRect().bottom - p.top + parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth)}px`; };
      const res = $(".response", wb), floors = () => { wb.style.setProperty("--fold-ed", floor(top, $(".req-title", top))); wb.style.setProperty("--fold-res", floor(res, $(".subtabs", res))); };
      floors(); new ResizeObserver(floors).observe($(".req-title", top)); new ResizeObserver(floors).observe($(".subtabs", res));
      let moving;
      const fold = (which) => setFold(which === (wb.dataset.fold || "") ? "" : which);
      function setFold(next) {
        if (!calm.matches) { wb.dataset.moving = ""; clearTimeout(moving); moving = setTimeout(() => delete wb.dataset.moving, 260); }
        if (next) wb.dataset.fold = next; else delete wb.dataset.fold;
        top.style.flexGrow = next === "editor" ? "0" : String(ratio);
        $$("[data-fold-btn]").forEach((b) => {
          const shut = b.dataset.foldBtn === next, name = b.dataset.foldBtn;
          b.setAttribute("aria-expanded", String(!shut));
          // the chevron turns over by CSS (aria-expanded)
          b.title = `${shut ? "Show" : "Hide"} ${name}`; b.setAttribute("aria-label", b.title);
        });
      }
      $$("[data-fold-btn]").forEach((b) => b.addEventListener("click", () => fold(b.dataset.foldBtn)));
      // a folded results pane opens when you pick Results or Messages, or run: a run never answers into a hidden pane
      const open = (which) => { if (wb.dataset.fold === which) fold(which); };
      $$(".response .subtab").forEach((s) => s.addEventListener("click", () => open("results")));
      $("#run")?.addEventListener("click", () => open("results"));
      window.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") open("results"); });
    }
  }

  apply();
  // many tabs: the row scrolls sideways with no scrollbar; the edge with tabs past it fades, and a mouse wheel scrolls the row
  $$(".tabs").forEach((el) => {
    const edges = () => { el.dataset.fadeStart = String(el.scrollLeft > 1); el.dataset.fadeEnd = String(el.scrollLeft + el.clientWidth < el.scrollWidth - 1); };
    new ResizeObserver(edges).observe(el);
    el.addEventListener("scroll", edges, { passive: true });
    el.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY; }, { passive: true });
    edges();
  });
  // Tabs: right-click for Pin tab / Unpin tab, Close tab, and Close other tabs / to the right / to the left (never a
  // pinned tab; greyed out when there's none to close; in the app one ask covers the tabs with unsaved work). A pinned tab joins the pinned ones at the left, keeps its
  // width, and shows a pin where its close button was (click the pin to unpin). It stays open: Close and ⌘W skip it.
  // In the app a pinned tab is kept with its connection, across a restart and a reconnect. A tab marked
  // data-unpinnable (a diagram) has no Pin tab: once saved, Show diagram reopens it as saved.
  {
    const tabsEl = $(".tabs");
    if (tabsEl) {
      const icon = (n) => `<svg aria-hidden="true" class="ico"><use href="#i-${n}"/></svg>`;
      const menu = document.createElement("div");
      menu.className = "menu ctx-menu"; menu.id = "tab-menu"; menu.hidden = true;
      menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", "Tab");
      menu.innerHTML = `<button type="button" role="menuitem" data-tm="pin"></button><hr><button type="button" role="menuitem" data-tm="close">${icon("x")}Close tab<kbd>⌘W</kbd></button><button type="button" role="menuitem" data-tm="others">${icon("copy-x")}Close other tabs</button><button type="button" role="menuitem" data-tm="right">${icon("arrow-right-to-line")}Close tabs to the right</button><button type="button" role="menuitem" data-tm="left">${icon("arrow-left-to-line")}Close tabs to the left</button><p class="menu-note" data-tm-note hidden>Unpin the tab to close it</p><p class="menu-note tm-wrap" data-tm-unpin hidden>Diagrams are not pinned. Once saved, Show diagram reopens this one as saved.</p>`;
      document.body.append(menu);
      let cur = null;
      // the tabs each bulk close takes: shown, unpinned, not the tab itself
      const bulk = (t) => {
        const all = $$(".tab", tabsEl).filter((x) => !x.hidden);
        const i = all.indexOf(t);
        const ids = (list) => list.filter((x) => x !== t && !x.hasAttribute("data-pinned"));
        return { others: ids(all), right: ids(all.slice(i + 1)), left: ids(all.slice(0, i)) };
      };
      const pinned = () => $$(".tab[data-pinned]", tabsEl);
      const setPinned = (t, on) => {
        t.toggleAttribute("data-pinned", on);
        const last = pinned().filter((x) => x !== t).pop();
        last ? last.after(t) : tabsEl.prepend(t);
        t.scrollIntoView({ block: "nearest", inline: "nearest" });
      };
      $$(".tab .pin", tabsEl).forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); setPinned(b.closest(".tab"), false); }));
      $$(".tab", tabsEl).forEach((t) => t.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
        cur = t;
        const on = t.hasAttribute("data-pinned"), fixed = t.hasAttribute("data-unpinnable");
        $('[data-tm="pin"]', menu).hidden = fixed; $("hr", menu).hidden = fixed; $("[data-tm-unpin]", menu).hidden = !fixed;
        $('[data-tm="pin"]', menu).innerHTML = on ? `${icon("pin-off")}Unpin tab` : `${icon("pin")}Pin tab`;
        $('[data-tm="close"]', menu).disabled = on;
        $("[data-tm-note]", menu).hidden = !on;
        for (const [k, list] of Object.entries(bulk(t))) $(`[data-tm="${k}"]`, menu).disabled = !list.length;
        menu.hidden = false;
        const r = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.min(e.clientX, innerWidth - r.width - 8))}px`;
        menu.style.top = `${e.clientY + r.height > innerHeight - 8 ? Math.max(8, e.clientY - r.height) : e.clientY}px`;
        $("button:not([hidden])", menu).focus();
      }));
      $('[data-tm="pin"]', menu).addEventListener("click", () => { menu.hidden = true; if (cur) setPinned(cur, !cur.hasAttribute("data-pinned")); });
      $('[data-tm="close"]', menu).addEventListener("click", () => { menu.hidden = true; if (cur && !cur.hasAttribute("data-pinned")) cur.hidden = true; });
      for (const k of ["others", "right", "left"]) $(`[data-tm="${k}"]`, menu).addEventListener("click", () => { menu.hidden = true; if (cur) bulk(cur)[k].forEach((x) => (x.hidden = true)); });
    }
  }
  // Security level of the open connection: None, Low or Strict; lowering from Strict asks for the passphrase first (in the app)
  {
    const btn = $("#guard-btn");
    if (btn) {
      const LABEL = { none: "None", low: "Low", strict: "Strict" };
      const setLevel = (lvl) => {
        $$("[data-guard]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.guard === lvl)));
        btn.dataset.level = lvl;
        $("#guard-name").textContent = LABEL[lvl];
        $(".guard-ico use", btn).setAttribute("href", `#i-${$(`[data-guard="${lvl}"]`).dataset.icon}`);
        btn.setAttribute("aria-label", `Security level for shop_prod: ${LABEL[lvl]}`);
      };
      $$("[data-guard]").forEach((b) => b.addEventListener("click", () => { setLevel(b.dataset.guard); $("#guard-menu").hidden = true; btn.setAttribute("aria-expanded", "false"); btn.focus(); }));
      setLevel("low");
    }
  }

  // Modal exit, preview flavour of src/lib/modalExit.ts: pages close a dialog by setting `hidden`, so a hidden
  // .backdrop gets an inert copy beside it that plays .closing and removes itself.
  new MutationObserver((records) => {
    for (const r of records) {
      const d = r.target;
      if (r.oldValue !== null || !d.hidden || !d.classList.contains("backdrop") || d.classList.contains("closing")) continue;
      const g = d.cloneNode(true);
      g.removeAttribute("id"); g.hidden = false; g.inert = true; g.classList.add("closing");
      d.after(g);
      const rm = () => g.remove();
      g.addEventListener("animationend", (e) => e.target === g && rm());
      setTimeout(rm, 600);
    }
  }).observe(document.body, { attributes: true, attributeFilter: ["hidden"], attributeOldValue: true, subtree: true });


  // ---------- platform (proposal): macOS, Windows or Linux ----------
  // The bar's Platform picks the OS the screens are drawn for (?pf=, carried between screens like the theme). macOS is
  // the app as it ships. Windows and Linux get the port's changes, the same rules src/lib/platform.ts follows:
  // Ctrl+ labels for the ⌘ glyphs, the per-OS words for the keychain, the file manager and "this Mac", no Touch ID
  // (passphrase only), no in-app passphrase reset (the passphrase row says where to remove it), and no 84px gap for the
  // traffic lights in the title strip (CSS: :root[data-platform]). The window's own title bar is the OS's and isn't drawn.
  {
    const pf = ["mac", "windows", "linux"].includes(st.pf) ? st.pf : "mac";
    root.dataset.platform = pf;
    $$("[data-pf-set]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.pfSet === pf));
      b.addEventListener("click", () => { if (b.dataset.pfSet === pf) return; st.pf = b.dataset.pfSet; writeUrl(); location.reload(); });
    });
    if (pf !== "mac") {
      const W = pf === "windows";
      // ⌘ glyphs as words: Ctrl, Alt, Shift, then the key (Windows and Linux order)
      const KEY = { "↵": "Enter", "⌫": "Backspace" };
      const keyParts = (g) => {
        const mods = new Set(); let key = "";
        for (const c of g) { if (c === "⌘" || c === "⌃") mods.add("Ctrl"); else if (c === "⌥") mods.add("Alt"); else if (c === "⇧") mods.add("Shift"); else key += KEY[c] ?? c; }
        return [...["Ctrl", "Alt", "Shift"].filter((m) => mods.has(m)), ...(key ? [key] : [])];
      };
      const keyLabel = (g) => keyParts(g).join("+");
      const GLYPHS = /[⇧⌥⌃⌘]+[⇧⌥⌃⌘]*(?:↵|⌫|[A-Za-z0-9,\\./\[\]]|↑|↓|←|→)?/g;
      const DATA = W ? "%APPDATA%\\ypacapy" : "~/.config/ypacapy";
      const HERE = W ? "this PC" : "this computer";
      const STORE = W ? "Windows Credential Manager" : "your system keyring";
      // longest first; each is a sentence the app shows, as it reads on this platform
      const PHRASES = [
        ["If you forget it, reset it with Touch ID or your login password.", W ? "If you forget it, remove ypacapy:app-passphrase in Credential Manager and set a new one." : "If you forget it, remove ypacapy's app-passphrase from your keyring (Seahorse or KWallet) and set a new one."],
        ["The API key stays in the macOS login keychain on this Mac", `The API key stays in ${STORE} on ${HERE}`],
        ["Passwords stay in the macOS login keychain on this Mac", `Passwords stay in ${STORE} on ${HERE}`],
        ["Passwords go to the macOS login keychain when you save.", `Passwords go to ${STORE} when you save.`],
        ["Passwords stay in the macOS keychain.", `Passwords stay in ${STORE}.`],
        ["Set, in the macOS login keychain", `Set, in ${STORE}`],
        ["Never synced to iCloud", W ? "Kept on this PC, never roams" : "GNOME Keyring, KWallet or KeePassXC"],
        ["macOS login keychain", W ? "Windows Credential Manager" : "System keyring (Secret Service)"],
        ["keychain password", "saved password"],
        ["moves to the keychain", W ? "moves to Credential Manager" : "moves to the keyring"],
        ["goes into the keychain", W ? "goes into Credential Manager" : "goes into the keyring"],
        ["the keychain", W ? "Credential Manager" : "the keyring"],
        ["Show in Finder", W ? "Show in Explorer" : "Show in folder"],
        ["On this Mac", W ? "On this PC" : "On this computer"],
        // the Settings nav item and its heading: "Data on this computer" wraps in the nav, so Linux says Local data
        ["Data on this Mac", W ? "Data on this PC" : "Local data"],
        ["this Mac", HERE],
      ];
      const rewrite = (t) => {
        let out = t;
        for (const [a, b] of PHRASES) if (out.includes(a)) out = out.split(a).join(b);
        out = out.replace(/~\/\.config\/ypacapy((?:\/[\w.-]+)*)/g, (_, rest) => W ? DATA + rest.replace(/\//g, "\\") : DATA + rest);
        return out.replace(GLYPHS, (g) => keyLabel(g));
      };
      const skip = (el) => el.closest(".pv-bar, script, style, pre.code, textarea, .code-ed, .cm");
      // a run of glyph <kbd>s (⇧ ⌘ ↵) becomes one <kbd> per word (Ctrl Shift Enter); a lone <kbd>⌘C</kbd> reads Ctrl+C
      const fixKbds = (scope) => {
        $$("kbd", scope).forEach((k) => {
          if (!k.isConnected || k.dataset.pf || skip(k)) return;
          const run = [k];
          for (let n = k.nextSibling; n; n = n.nextSibling) {
            if (n.nodeType === 3 && !n.data.trim()) continue;
            if (n.nodeType === 1 && n.tagName === "KBD" && /^[⇧⌥⌃⌘↵⌫]$/.test(n.textContent) && /^[⇧⌥⌃⌘]$/.test(run[run.length - 1].textContent)) { run.push(n); continue; }
            break;
          }
          const g = run.map((x) => x.textContent).join("");
          if (!/[⇧⌥⌃⌘]/.test(g)) { k.dataset.pf = "1"; return; }
          const parts = run.length > 1 ? keyParts(g) : [keyLabel(g)];
          const made = parts.map((p) => { const e = document.createElement("kbd"); e.textContent = p; e.dataset.pf = "1"; return e; });
          k.replaceWith(...made); run.slice(1).forEach((x) => x.remove());
        });
      };
      // Touch ID is macOS only: its buttons, switches, hints and effect rows go, with the "or" in front of a button
      const hideTouch = (scope) => {
        $$("button, li, .set-item, [data-touch-hint]", scope).forEach((el) => {
          if (el.dataset.pfTouch || skip(el)) return;
          const own = el.matches("[data-touch-hint]") || (el.querySelector('use[href="#i-fingerprint"]') && /Touch ID/.test(el.textContent)) || (el.matches(".set-item") && /^\s*Allow Touch ID/.test($(".set-label, label", el)?.textContent ?? ""));
          if (!own) return;
          el.dataset.pfTouch = "1"; el.style.display = "none";
          const prev = el.previousElementSibling; if (prev?.matches(".auth-or")) prev.style.display = "none";
        });
        // Forgot passphrase? has no in-app reset here: the row says where to remove it instead
        $$(".pass-forgot", scope).forEach((b) => {
          if (b.dataset.pfTouch) return;
          b.dataset.pfTouch = "1"; b.style.display = "none";
          const note = document.createElement("span"); note.className = "pass-forgot-note"; note.dataset.pass = "set"; note.hidden = b.hidden;
          note.textContent = W ? "Forgot it? Remove it in Credential Manager, then set a new one." : "Forgot it? Remove it in your keyring app, then set a new one.";
          note.title = W ? "Windows Credentials › ypacapy:app-passphrase" : "The item named ypacapy: app-passphrase, in Seahorse or KWallet Manager";
          b.after(note);
          new MutationObserver(() => { note.hidden = b.hidden; }).observe(b, { attributes: true, attributeFilter: ["hidden"] });
        });
      };
      const walk = (scope) => {
        const tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        for (let n; (n = tw.nextNode()); ) { if (n.parentElement && !skip(n.parentElement)) { const v = rewrite(n.data); if (v !== n.data) n.data = v; } }
        const els = scope.nodeType === 1 ? [scope, ...$$("[title], [aria-label], [placeholder]", scope)] : [];
        els.forEach((el) => { if (skip(el)) return; for (const a of ["title", "aria-label", "placeholder"]) { const v = el.getAttribute(a); if (v) { const r = rewrite(v); if (r !== v) el.setAttribute(a, r); } } });
        if (scope.nodeType === 1) { fixKbds(scope); hideTouch(scope); }
      };
      walk(document.body);
      // page scripts write text later (a state switch, a picked engine): rewrite what they write
      let busy = false;
      new MutationObserver((ms) => {
        if (busy) return; busy = true;
        for (const m of ms) {
          if (m.type === "characterData") { const n = m.target; if (n.parentElement && !skip(n.parentElement)) { const v = rewrite(n.data); if (v !== n.data) n.data = v; } }
          else if (m.type === "attributes") { const el = m.target, v = el.getAttribute(m.attributeName); if (v && !skip(el)) { const r = rewrite(v); if (r !== v) el.setAttribute(m.attributeName, r); } }
          else m.addedNodes.forEach((n) => { if (n.nodeType === 1) walk(n); else if (n.nodeType === 3 && n.parentElement && !skip(n.parentElement)) { const v = rewrite(n.data); if (v !== n.data) n.data = v; } });
        }
        busy = false;
      }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["title", "aria-label", "placeholder"] });
    }
  }
