  // Font and size pickers, SetPicker on the scheme picker's look: a trigger, a menu fixed under it. A font
  // menu searches (every word must hit the family), lists the default first, then the families in their own face, and
  // offers Use "…" for a family the scan missed. Arrows move, Enter or a click picks, Esc and Tab close the menu only.
  // The highlighted font or size shows on the sample below until the menu closes.
  const FP_ALL = ["American Typewriter", "Andale Mono", "Arial", "Avenir", "Avenir Next", "Baskerville", "Charter", "Courier New", "Didot", "Futura", "Georgia", "Gill Sans", "Helvetica Neue", "Hoefler Text", "Inter", "Iowan Old Style", "JetBrains Mono", "Menlo", "Monaco", "Optima", "Palatino", "PT Mono", "PT Sans", "PT Serif", "Rockwell", "SF Mono", "SF Pro", "Times New Roman", "Trebuchet MS", "Verdana"];
  const FP_MONO = ["Andale Mono", "Courier New", "JetBrains Mono", "Menlo", "Monaco", "PT Mono", "SF Mono"];
  const FP_MONO_PROPS = ["--font-table", "--font-mono"];
  const fp = { w: null, q: "", active: 0 };
  const fpFace = (f, prop) => `"${f.replace(/"/g, "")}", ${FP_MONO_PROPS.includes(prop) ? "monospace" : "sans-serif"}`;
  const fpFamily = (prop) => (fonts[prop] || "").match(/^"([^"]+)"/)?.[1] ?? "";
  const fpValue = (w) => (w.dataset.sizes ? String(parseInt(fonts[w.dataset.prop], 10) || w.dataset.def) : fpFamily(w.dataset.prop));
  function fpItems(w) {
    if (w.dataset.sizes) return w.dataset.sizes.split(",").map((n) => ({ value: n, label: n, meta: n === w.dataset.def ? "default" : "" }));
    const prop = w.dataset.prop, words = fp.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = words.length ? [] : [{ value: "", label: w.dataset.ph, group: "Default", unset: true }];
    const list = w.dataset.list === "mono" ? FP_MONO : FP_ALL;
    for (const f of list) if (words.every((x) => f.toLowerCase().includes(x))) rows.push({ value: f, label: f, group: w.dataset.list === "mono" ? "Monospaced" : "Installed", face: fpFace(f, prop) });
    const typed = fp.q.trim();
    if (typed && !list.some((f) => f.toLowerCase() === typed.toLowerCase())) rows.push({ value: typed, label: typed, use: true });
    return rows;
  }
  const fpHit = (name) => {
    const w = fp.q.trim().toLowerCase().split(/\s+/)[0];
    const i = w ? name.toLowerCase().indexOf(w) : -1;
    return i < 0 ? esc(name) : `${esc(name.slice(0, i))}<mark>${esc(name.slice(i, i + w.length))}</mark>${esc(name.slice(i + w.length))}`;
  };
  // the triggers show what is saved: the family in its own face, or the default muted; the size as a number
  function fpFaces() {
    $$("[data-fp]").forEach((w) => {
      const n = $(".ths-trigger .name", w), v = fpValue(w);
      if (w.dataset.sizes) { n.textContent = v; return; }
      n.textContent = v || w.dataset.ph;
      n.classList.toggle("unset", !v);
      n.style.fontFamily = v ? fpFace(v, w.dataset.prop) : "";
    });
  }
  // what the highlighted row would set, on the sample only
  function fpPeek(v) {
    $$("[data-peek]").forEach((el) => { if (el.dataset.base === undefined) el.dataset.base = el.getAttribute("style") ?? ""; el.setAttribute("style", el.dataset.base); });
    if (!fp.w || v == null) return;
    const prop = fp.w.dataset.prop, el = $$("[data-peek]").find((x) => x.dataset.peek.split(" ").includes(prop));
    if (!el) return;
    if (fp.w.dataset.sizes) el.style.fontSize = `${v}px`;
    else el.style.fontFamily = v ? fpFace(v, prop) : FALLBACK[prop];
  }
  function fpRender() {
    $$(".fp-menu").forEach((m) => m.remove());
    $$("[data-fp] [data-fp-open]").forEach((b) => b.setAttribute("aria-expanded", String(!!fp.w && b.closest("[data-fp]") === fp.w)));
    if (!fp.w) return;
    const w = fp.w, sized = !!w.dataset.sizes, list = fpItems(w), cur = fpValue(w), label = w.dataset.label;
    const search = sized ? "" : `<div class="search">${ico("search")}<input class="field" id="fp-q" placeholder="Search fonts" aria-label="Search fonts" aria-controls="fp-list" aria-activedescendant="fp-o${fp.active}" spellcheck="false" autocomplete="off" value="${esc(fp.q)}"></div>`;
    let rows = "";
    list.forEach((x, i) => {
      if (x.group && x.group !== list[i - 1]?.group) rows += `<div class="ths-group">${esc(x.group)}</div>`;
      const on = !x.use && x.value === cur;
      rows += `<button type="button" role="option" id="fp-o${i}" data-fp-i="${i}" aria-selected="${on}" class="${i === fp.active ? "active" : ""}">${
        x.use ? `${ico("plus")}<span class="name use">Use <q>${esc(x.label)}</q></span>`
        : `${on ? ico("check") : '<span class="tick-gap"></span>'}<span class="name${x.unset ? " unset" : ""}"${x.face ? ` style="font-family:${esc(x.face)}"` : ""}>${sized ? esc(x.label) : fpHit(x.label)}</span>${x.meta ? `<span class="meta">${x.meta}</span>` : ""}`}</button>`;
    });
    const body = list.length ? `<div class="ths-list" id="fp-list" role="listbox" aria-label="${esc(label)}"${sized ? ` tabindex="-1" aria-activedescendant="fp-o${fp.active}"` : ""}>${rows}</div>` : '<div class="ths-empty">No font matches</div>';
    w.insertAdjacentHTML("beforeend", `<div class="menu ths-menu fp-menu ${sized ? "set-size-menu" : "set-font-menu"}" role="dialog" aria-label="${esc(label)}">${search}${body}</div>`);
    // below the trigger, right edges lined up; above it, pinned by its bottom edge, when only that side has room
    const menu = $(".fp-menu", w), a = $("[data-fp-open]", w).getBoundingClientRect(), m = menu.getBoundingClientRect();
    const room = innerHeight - a.bottom - 12;
    menu.style.left = `${Math.max(8, a.right - m.width)}px`;
    if (m.height > room && a.top - 12 > room) menu.style.bottom = `${innerHeight - a.top + 4}px`;
    else menu.style.top = `${a.bottom + 4}px`;
    const q = $("#fp-q");
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } else $("#fp-list")?.focus();
    fpInView();
  }
  function fpInView() {
    const l = $("#fp-list"), b = l && $(".active", l);
    if (!b) return;
    const head = b.previousElementSibling;
    const top = head?.classList.contains("ths-group") ? head.offsetTop : b.offsetTop;
    if (top < l.scrollTop) l.scrollTop = top;
    else if (b.offsetTop + b.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = b.offsetTop + b.offsetHeight - l.clientHeight;
  }
  function fpMove(i) {
    fp.active = i;
    $("#fp-list .active")?.classList.remove("active");
    $(`#fp-o${i}`)?.classList.add("active");
    ($("#fp-q") ?? $("#fp-list"))?.setAttribute("aria-activedescendant", `fp-o${i}`);
    fpInView();
    const x = fpItems(fp.w)[i];
    fpPeek(x && !x.use ? x.value : null);
  }
  function fpOpen(w) {
    fp.w = w; fp.q = "";
    fp.active = Math.max(0, fpItems(w).findIndex((x) => !x.use && x.value === fpValue(w)));
    fpRender();
  }
  function fpClose(refocus = true, pick) {
    const w = fp.w; if (!w) return;
    fp.w = null; fp.q = ""; fpPeek(null); fpRender();
    if (pick !== undefined) {
      const prop = w.dataset.prop, v = pick.trim();
      if (w.dataset.sizes) setFont(prop, v === w.dataset.def ? "" : `${v}px`);
      else setFont(prop, v ? fpFace(v, prop).replace(/(monospace|sans-serif)$/, FALLBACK[prop]) : "");
      fpFaces();
    }
    if (refocus) $("[data-fp-open]", w).focus();
  }
  document.addEventListener("click", (e) => {
    const o = e.target.closest("[data-fp-open]");
    if (o) { const w = o.closest("[data-fp]"); fp.w === w ? fpClose() : fpOpen(w); return; }
    const r = e.target.closest(".fp-menu [data-fp-i]");
    if (r) { const x = fpItems(fp.w)[Number(r.dataset.fpI)]; if (x) fpClose(true, x.value); }
  });
  document.addEventListener("mousedown", (e) => {
    if (!fp.w) return;
    if (!fp.w.contains(e.target)) { fpClose(false); return; }
    // a press in the list keeps focus in the search, so the arrows still work after a click
    if (e.target.closest(".fp-menu .ths-list")) e.preventDefault();
  });
  document.addEventListener("mousemove", (e) => {
    const b = e.target.closest(".fp-menu [data-fp-i]");
    if (b && Number(b.dataset.fpI) !== fp.active) fpMove(Number(b.dataset.fpI));
  });
  document.addEventListener("input", (e) => {
    if (e.target.id !== "fp-q") return;
    fp.q = e.target.value; fp.active = 0; fpPeek(null); fpRender();
  });
  // fixed where it opened, so the page moving under it closes it; its own list may scroll
  const fpDrift = (e) => { if (fp.w && !(e.target instanceof Node && e.target.closest?.(".fp-menu"))) fpClose(false); };
  window.addEventListener("scroll", fpDrift, true);
  window.addEventListener("resize", fpDrift);
  // capture, ahead of Settings' own Escape: Esc here closes the menu only
  document.addEventListener("keydown", (e) => {
    if (!fp.w) return;
    const list = fpItems(fp.w), n = list.length;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); fpClose(); return; }
    if (e.key === "Tab") { e.preventDefault(); fpClose(); return; }
    if (e.key === "Enter") { e.preventDefault(); if (list[fp.active]) fpClose(true, list[fp.active].value); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (n) fpMove((fp.active + (e.key === "ArrowDown" ? 1 : n - 1)) % n); }
  }, true);
  $("#set-reset")?.addEventListener("click", fpFaces);
  fpFaces();
  // Settings: the left list picks the pane
  const go = (k) => {
    $$("[data-section]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.section === k)));
    $$("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== k; });
  };
  $$("[data-section]").forEach((b) => b.addEventListener("click", () => go(b.dataset.section)));
  window.pvShow = go;
  // the dialog follows its body's height on a spring, top pinned, only the bottom moves (the app's followHeight)
  (() => {
    const box = $(".set-dlg"), inner = box && $(".vars.settings", box);
    if (!inner || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const W = 24;
    let chrome = -1, top = 0, h = 0, v = 0, goal = 0, raf = 0, prev = 0;
    const place = () => {
      box.style.height = `${h}px`;
      box.style.marginTop = `${Math.max(16, Math.min(top, (innerHeight - h) / 2))}px`;
    };
    const step = (t) => {
      const dt = Math.max(0, Math.min(0.032, (t - prev) / 1000));
      prev = t;
      v += (W * W * (goal - h) - 2 * W * v) * dt;
      h += v * dt;
      if (Math.abs(goal - h) < 0.5 && Math.abs(v) < 10) {
        h = goal; v = 0; raf = 0; place();
        box.style.height = ""; box.style.overflow = "";
        return;
      }
      place();
      raf = requestAnimationFrame(step);
    };
    const anchor = () => {
      box.style.alignSelf = ""; box.style.marginTop = "";
      top = box.offsetTop;
      box.style.alignSelf = "start"; box.style.marginTop = `${top}px`;
    };
    addEventListener("resize", () => { if (!raf) anchor(); });
    new ResizeObserver(() => {
      if (chrome < 0) { chrome = box.offsetHeight - inner.offsetHeight; h = goal = box.offsetHeight; anchor(); return; }
      goal = inner.offsetHeight + chrome;
      if (raf || Math.abs(goal - h) < 0.5) return;
      box.style.overflow = "hidden";
      place();
      prev = performance.now();
      raf = requestAnimationFrame(step);
    }).observe(inner);
  })();
  // Connection group: only when Settings opens from a connection tab; from Home only Global shows, without its heading
  const fromConn = (on) => {
    $$("[data-conn-group]").forEach((el) => { el.hidden = !on; });
    const x = $(".set-dlg .sh-close"); x.dataset.base = on ? "./index.html" : "./home.html"; x.dataset.href = x.dataset.base;
  };
  // Connection > Queries says what the connection's engine does: a Cassandra one (shop_cass) words the limit, the
  // timeout and the heartbeat its way, and sets its consistency here too, as in the Connect dialog's Options
  const connEngine = (e) => {
    $$("[data-cn-name]").forEach((el) => { el.textContent = e === "ca" ? "shop_cass" : "shop_prod"; });
    $$("[data-cn-for]").forEach((el) => { el.hidden = el.dataset.cnFor !== e; });
  };
  // Connection > Security: None asks about nothing, so What to ask about hides; the warnings stay
  const cnLevel = $("#cn-level");
  // Strict is locked: picking None or Low asks for the passphrase (Lower), Change opens the list (Unlock)
  let cnSaved = cnLevel.value, cnUnlocked = false;
  const renderCn = () => {
    const strict = cnLevel.value === "strict";
    cnLevel.dispatchEvent(new Event("level-draw"));
    $("[data-pane=\"conn-security\"] .set-item .desc").textContent = { none: "Every statement runs", low: "Low asks to confirm before a write", strict: strict && !cnUnlocked ? "Locked. Lowering asks for the passphrase" : "Strict asks for the passphrase before a write" }[cnLevel.value];
    $("[data-cn-guarded]").hidden = cnLevel.value === "none";
    $("#cn-protect-toggle").hidden = !strict;
    $$("[data-cn-guarded] .switch").forEach((s) => { s.disabled = strict && !cnUnlocked; });
    const t = $("#cn-protect-toggle");
    $("use", t).setAttribute("href", cnUnlocked ? "#i-lock-open" : "#i-lock");
    $("span", t).textContent = cnUnlocked ? "Lock" : "Unlock";
  };
  const openAuth = (k, { to = "none", touch = false, wrong = false } = {}) => {
    $$("[data-auth]").forEach((d) => { d.hidden = d.dataset.auth !== k; });
    const d = $(`[data-auth="${k}"]`);
    $$("[data-auth-to]", d).forEach((el) => { el.hidden = el.dataset.authTo !== to; });
    $("[data-auth-touch]", d).hidden = !touch;
    const input = $("input", d);
    input.type = "password";
    $("[data-auth-eye] use", d).setAttribute("href", "#i-eye");
    $("[data-auth-caps]", d).hidden = true;
    input.value = wrong ? "hunter2" : "";
    wrong ? input.setAttribute("aria-invalid", "true") : input.removeAttribute("aria-invalid");
    $("[data-auth-err]", d).hidden = !wrong;
    d.dataset.to = to;
    input.focus();
  };
  const closeAuth = () => $$("[data-auth]").forEach((d) => { d.hidden = true; });
  // the app is checking: the action keeps its label, its icon turns into a loader, then the work finishes
  const busyThen = (btn, done) => {
    const svg = btn.querySelector("svg"), use = svg && $("use", svg), was = use?.getAttribute("href");
    btn.disabled = true; btn.setAttribute("aria-busy", "true");
    if (use) { use.setAttribute("href", "#i-loader-circle"); svg.classList.add("spin"); }
    setTimeout(() => { btn.disabled = false; btn.removeAttribute("aria-busy"); if (use) { use.setAttribute("href", was); svg.classList.remove("spin"); } done(); }, 700);
  };
  // show or hide what was typed; Caps Lock says so while typing
  $$("[data-auth-eye]").forEach((b) => b.addEventListener("click", () => {
    const input = b.previousElementSibling, show = input.type === "password";
    input.type = show ? "text" : "password";
    b.setAttribute("aria-pressed", String(show)); b.setAttribute("aria-label", show ? "Hide passphrase" : "Show passphrase");
    $("use", b).setAttribute("href", show ? "#i-eye-off" : "#i-eye");
    input.focus();
  }));
  $$(".auth-input input").forEach((input) => ["keydown", "keyup"].forEach((ev) => input.addEventListener(ev, (e) => {
    $("[data-auth-caps]", input.closest("form")).hidden = !e.getModifierState?.("CapsLock");
    if (ev === "keydown" && e.key.length === 1) { input.removeAttribute("aria-invalid"); $("[data-auth-err]", input.closest("form")).hidden = true; }
  })));
  $$("[data-auth-cancel]").forEach((b) => b.addEventListener("click", () => { closeAuth(); cnLevel.value = cnSaved; renderCn(); }));
  $$(".auth-backdrop").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) { closeAuth(); cnLevel.value = cnSaved; renderCn(); } }));
  $$("[data-auth-form]").forEach((form) => form.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = form.closest("[data-auth]"), input = $("input", form);
    // the preview takes any passphrase but "hunter2"
    if (!input.value || input.value === "hunter2") {
      input.setAttribute("aria-invalid", "true"); $("[data-auth-err]", d).hidden = false;
      d.querySelector(".dialog").classList.remove("auth-shake"); void d.offsetWidth; d.querySelector(".dialog").classList.add("auth-shake");
      input.focus(); return;
    }
    busyThen($('[type="submit"]', form), () => {
      closeAuth();
      if (form.dataset.authForm === "lower") { cnLevel.value = d.dataset.to; cnSaved = cnLevel.value; cnUnlocked = false; }
      else cnUnlocked = true;
      renderCn();
    });
  }));
  cnLevel.addEventListener("change", () => {
    if (cnSaved === "strict" && cnLevel.value !== "strict") { const to = cnLevel.value; cnLevel.value = "strict"; openAuth("lower", { to }); return; }
    cnSaved = cnLevel.value; renderCn();
  });
  $("#cn-protect-toggle").addEventListener("click", () => { if (cnUnlocked) { cnUnlocked = false; renderCn(); } else openAuth("unlock"); });
  // Console history: -1 keeps all, 0 keeps none, any whole number above 0 keeps that many. Anything else is refused:
  // the field turns red and the last good number stays in force.
  const keep = $("#set-ch-keep"), keepDesc = $("[data-keep-desc]");
  const KEEP_OK = "Per connection. -1 keeps all of them, 0 keeps none";
  const checkKeep = () => {
    const v = keep.value.trim(), ok = /^(-1|0|[1-9]\d*)$/.test(v);
    keep.setAttribute("aria-invalid", String(!ok));
    keepDesc.textContent = ok ? (v === "0" ? "Per connection. 0 keeps none, so nothing is logged" : v === "-1" ? "Per connection. -1 keeps all of them, until ypacapy quits" : KEEP_OK) : "Use -1, 0 or a whole number above 0";
  };
  keep.addEventListener("input", checkKeep);
  // Open rows: one at a time is an accordion (opening a row closes the open one); many at once is the log as it is
  const detail = (k) => {
    $$("[data-ch-detail]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.chDetail === k)));
    $("[data-open-desc]").textContent = k === "one" ? "Opening a row closes the one that's open" : "Open as many as you like; Collapse all closes them";
  };
  $$("[data-ch-detail]").forEach((b) => b.addEventListener("click", () => detail(b.dataset.chDetail)));
  // Heartbeat: on by default; its interval row exists only while it is on
  const beat = $("#set-beat");
  beat.addEventListener("change", () => { $("[data-when-beat]").hidden = !beat.checked; });
  // Security: passphrase set or not; set, change and disable each open their own dialog; change and disable need the current one
  let passSet = false;
  const renderPass = () => {
    const strictOpt = $('#sec-level option[value="strict"]');
    strictOpt.disabled = !passSet;
    strictOpt.textContent = passSet ? "Strict" : "Strict (set a passphrase below)";
    if (!passSet && $("#sec-level").value === "strict") $("#sec-level").value = "low";
    $("#sec-level").dispatchEvent(new Event("change"));
    $$("[data-pass]").forEach((c) => { c.hidden = c.dataset.pass !== (passSet ? "set" : "none"); });
    $("[data-pass-desc]").textContent = passSet ? "Set, in the macOS login keychain" : "Not set. With one, the statements you pick ask for it before they run";
    $$("[data-needs-pass]").forEach((r) => { r.hidden = !passSet; });
  };
  const openSub = (k) => {
    $$("[data-sub]").forEach((d) => { d.hidden = d.dataset.sub !== k; });
    const d = $(`[data-sub="${k}"]`); if (!d) return;
    $("form", d).reset(); $("[data-sub-err]", d).textContent = "";
    $("[data-auth-err]", d)?.setAttribute("hidden", ""); $("[data-auth-caps]", d)?.setAttribute("hidden", "");
    $$("[data-auth-eye]", d).forEach((b) => { b.previousElementSibling.type = "password"; $("use", b).setAttribute("href", "#i-eye"); });
    $$("input", d).forEach((i) => i.removeAttribute("aria-invalid"));
    $("input", d).focus();
  };
  const closeSub = () => $$("[data-sub]").forEach((d) => { d.hidden = true; });
  $$("[data-open-sub]").forEach((b) => b.addEventListener("click", () => openSub(b.dataset.openSub)));
  $$("[data-sub-cancel]").forEach((b) => b.addEventListener("click", closeSub));
  $$(".sub-backdrop").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) closeSub(); }));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("[data-sub]:not([hidden])")) { e.stopPropagation(); closeSub(); } }, true);
  // the preview checks only that fields are filled and match; in the app the current passphrase is checked against the keychain
  $$("[data-sub-form]").forEach((form) => form.addEventListener("submit", (e) => {
    e.preventDefault();
    const inputs = $$("input", form), err = $("[data-sub-err]", form);
    // the asks in the passphrase shape show the reason under the field, and shake
    const fail = (msg) => {
      err.textContent = msg; err.closest("[data-auth-err]")?.removeAttribute("hidden");
      const dlg = form.closest(".dialog.auth"); if (dlg) { dlg.classList.remove("auth-shake"); void dlg.offsetWidth; dlg.classList.add("auth-shake"); }
    };
    const empty = inputs.find((i) => !i.value);
    inputs.forEach((i) => i.setAttribute("aria-invalid", String(!i.value)));
    if (empty) { fail(form.dataset.subForm === "disable" ? "Enter the passphrase." : "Fill in every field."); empty.focus(); return; }
    // the preview takes any passphrase but "hunter2"
    if (form.dataset.subForm === "disable" && inputs[0].value === "hunter2") { inputs[0].setAttribute("aria-invalid", "true"); fail("That passphrase is not right."); inputs[0].select(); return; }
    const pair = inputs.slice(-2);
    if (form.dataset.subForm !== "disable" && pair[0].value !== pair[1].value) { pair[1].setAttribute("aria-invalid", "true"); fail("The two passphrases differ."); pair[1].focus(); return; }
    busyThen($('[type="submit"]', form), () => { passSet = form.dataset.subForm !== "disable"; renderPass(); closeSub(); });
  }));
  // a new passphrase typed twice: say whether the two match, once the second has text
  $$("[data-auth-pair]").forEach((form) => {
    const ins = $$("input", form), a = ins[ins.length - 2], b = ins[ins.length - 1], m = $("[data-auth-match]", form);
    const check = () => {
      m.hidden = !b.value;
      const ok = a.value === b.value;
      m.className = "auth-match " + (ok ? "auth-match--ok" : "auth-match--bad");
      m.innerHTML = `<svg aria-hidden="true" class="ico"><use href="#i-${ok ? "circle-check" : "circle-alert"}"/></svg>${ok ? "They match" : "They differ"}`;
    };
    [a, b].forEach((i) => i.addEventListener("input", check));
    form.addEventListener("reset", () => { m.hidden = true; });
  });
  renderPass();
  // Updates: one onsen hero per updater state; a dev build has the launch check off and locked
  const updState = (st) => {
    $$("[data-upd-st]").forEach((r) => { r.hidden = r.dataset.updSt !== st; });
    const dev = st === "dev", auto = $("#set-auto-update");
    auto.disabled = dev; auto.checked = !dev;
    $("[data-upd-auto]").setAttribute("aria-disabled", String(dev));
    $("[data-auto-desc]").textContent = dev ? "Off in dev builds, so nothing overwrites this one" : "Peek for a new version every time ypacapy opens";
  };
  updState("current");
  window.pvShow = (k) => {
    closeSub();
    connEngine(k === "conn-queries-ca" ? "ca" : "sql");
    $("#sec-level").value = "none";
    fpClose(false);
    if (["appearance", "queries", "data"].includes(k)) { go(k); return; }
    // the font menus open after the pane draws, so they sit under their triggers
    if (k.startsWith("fonts-")) {
      go("appearance");
      const w = $(k === "fonts-size" ? "#set-ui-font-size" : k === "fonts-search" ? "#set-table-font" : "#set-ui-font").closest("[data-fp]");
      setTimeout(() => { fpOpen(w); if (k === "fonts-search") { fp.q = "mono"; fpRender(); } if (k === "fonts-menu") fpMove(3); }, 0);
      return;
    }
    if (k.startsWith("console")) {
      fromConn(true); go("console");
      keep.value = { "console-bad": "-5", "console-none": "0" }[k] ?? "1000"; checkKeep();
      detail(k === "console-one" ? "one" : "many");
      return;
    }
    fromConn(k !== "home");
    if (k === "home") { go("appearance"); return; }
    closeAuth(); cnUnlocked = false;
    if (k === "conn-security" || k === "conn-strict") { go("conn-security"); cnLevel.value = cnSaved = k === "conn-strict" ? "strict" : "low"; renderCn(); return; }
    if (["lower-ask", "lower-low", "lower-wrong", "unlock-ask"].includes(k)) {
      go("conn-security"); cnLevel.value = cnSaved = "strict"; renderCn();
      if (k === "unlock-ask") openAuth("unlock", { touch: true });
      else openAuth("lower", { to: k === "lower-low" ? "low" : "none", touch: k === "lower-low", wrong: k === "lower-wrong" });
      return;
    }
    if (k === "conn-queries" || k === "conn-queries-ca") { go("conn-queries"); return; }
    if (k === "updates" || k.startsWith("upd-")) { go("updates"); updState(k === "updates" ? "current" : k.slice(4)); return; }
    go("security");
    passSet = k !== "security" && k !== "pass-new"; renderPass();
    if (k === "pass-new" || k === "pass-new-differ") { openSub("new"); if (k === "pass-new-differ") { $("#p-new").value = "capybara"; $("#p-new2").value = "capybra"; $("#p-new2").dispatchEvent(new Event("input")); } } else if (k === "pass-change") openSub("change"); else if (k === "pass-disable" || k === "pass-disable-wrong") { openSub("disable"); if (k === "pass-disable-wrong") { const i = $("#p-cur2"); i.value = "hunter2"; $("[data-sub-form=\"disable\"]").requestSubmit(); } } else if (k === "pass-reset") openSub("reset");
  };
