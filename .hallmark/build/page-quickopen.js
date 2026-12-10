  // Quick open (proposed), over the Query screen. ⌘P finds a table, view or open tab of shop_prod; ⇧⌘P, or ">" typed
  // first, runs an app action. It searches what the tree has read already (public here), so opening it runs nothing.
  // Each ⌘P also re-reads the schemas the tree has loaded and merges the answer in, as Refresh, reconnect and Capy's own
  // DDL will: a table made elsewhere since (invoices) is added, a dropped one goes, the rest stays put, in the sidebar too. A schema the tree hasn't read (audit) is one row: Enter loads it, the same as opening it in the tree.
  // Typing, arrows, Enter, Esc, ⌘P and ⇧⌘P all work; the bar's states set the box up.
  {
    const qo = $("#qo"), box = $("#qo-box"), input = $("#qo-q"), list = $("#qo-list"), foot = $("#qo-foot");
    const TABS_OPEN = [
      { id: "orders", icon: "table-2", name: "orders", where: "public", pinned: true },
      { id: "q1", icon: "square-code", name: "Refunds by customer", where: "Saved queries / Reports" },
      { id: "q2", icon: "square-code", name: "Query 2", where: "Not saved", dirty: true },
      { id: "q3", icon: "square-code", name: "Query 3", where: "Not saved" },
      { id: "q4", icon: "square-code", name: "Query 4", where: "Not saved" },
      { id: "q5", icon: "square-code", name: "Query 5", where: "Not saved" },
    ];
    const SCHEMAS = {
      public: [["invoices", "table", "", true], ["orders", "table", "12k"], ["order_items", "table", "41k"], ["customers", "table", "3.2k"], ["products", "table", "640"], ["refunds", "table", "318"], ["shipments", "table", "11k"], ["warehouses", "table", "4"], ["schema_migrations", "table", "57"], ["daily_revenue", "view"], ["open_orders", "view"]],
      audit: [["order_events", "table", "1.4M"], ["row_changes", "table", "380k"], ["logins", "table", "96k"], ["recent_changes", "view"]],
    };
    const ACTIONS = [
      ["Query", "play", "Run query", "⌘↵"], ["Query", "save", "Save query", "⌘S"], ["Query", "wand-sparkles", "Format SQL"],
      ["Tabs", "plus", "New query tab", "⌘T"], ["Tabs", "x", "Close tab", "⌘W"], ["Tabs", "pin", "Pin tab"],
      ["Connection", "refresh-cw", "Refresh schema"], ["Connection", "network", "Show diagram", "", "public"], ["Connection", "database", "Switch database", "", "shop"],
      ["Connection", "shield", "Change security level", "", "Low"], ["Connection", "plug-zap", "Reconnect"], ["Connection", "unplug", "Close connection"],
      ["View", "panel-left-close", "Hide sidebar", "⌘\\"], ["View", "history", "History"], ["View", "bookmark", "Saved queries"], ["View", "terminal", "Console history", "⌘J"],
      ["App", "settings-2", "Settings", "⌘,"], ["App", "circle-plus", "New connection"], ["App", "clipboard-paste", "Import from clipboard"], ["App", "activity", "Task manager"],
      ["App", "circle-arrow-down", "Check for updates"], ["App", "house", "Go to Home"], ["App", "info", "About ypacapy"],
    ];
    let read = { public: true, audit: false }, reading = false, sel = 0, shown = [];
    // check: "busy" while ⌘P's re-read runs, "done" once it landed, "fail" when it couldn't (the cached list stays)
    let check = "done", checkTimer;

    // where `w` sits in `text`: as one run (best, more so at a word start), else letter by letter in order
    function fuzzy(text, w) {
      const t = text.toLowerCase(), at = t.indexOf(w);
      if (at >= 0) return { score: 1000 - at + (at === 0 || /[\s/_.]/.test(t[at - 1]) ? 100 : 0), hits: Array.from({ length: w.length }, (_, i) => at + i) };
      const hits = []; let gaps = 0;
      for (let i = 0, j = 0; i < t.length && j < w.length; i++) {
        if (t[i] !== w[j]) continue;
        if (hits.length) gaps += i - hits[hits.length - 1] - 1;
        hits.push(i); j++;
      }
      return hits.length < w.length ? null : { score: 400 - gaps * 4 - hits[0], hits };
    }
    // every word hits the name or where it lives ("pub rev", "audit.log"); null when one doesn't
    function score(name, where, words) {
      const out = { score: 0, name: new Set(), where: new Set() };
      for (const w of words) {
        const a = fuzzy(name, w), b = where ? fuzzy(where, w) : null;
        if (!a && !b) return null;
        const useA = a && (!b || a.score >= b.score * 0.6);
        out.score += useA ? a.score : b.score * 0.6;
        (useA ? a : b).hits.forEach((h) => (useA ? out.name : out.where).add(h));
      }
      return out;
    }
    const marked = (text, hits) => {
      if (!hits || !hits.size) return esc(text);
      let out = "", i = 0;
      while (i < text.length) { const on = hits.has(i); let j = i; while (j < text.length && hits.has(j) === on) j++; out += on ? `<mark>${esc(text.slice(i, j))}</mark>` : esc(text.slice(i, j)); i = j; }
      return out;
    };

    function items(q) {
      const actions = q.startsWith(">");
      const words = (actions ? q.slice(1) : q).trim().toLowerCase().split(/[\s.]+/).filter(Boolean);
      if (actions) {
        const all = ACTIONS.flatMap(([group, icon, name, keys, where], i) => {
          const m = words.length ? score(`${name} ${group}`, "", words) : { score: -i, name: new Set() };
          return m ? [{ group, icon, name, nameHits: m.name, where, trail: keys ? `<kbd>${keys}</kbd>` : "", score: m.score, kind: "action" }] : [];
        });
        return words.length ? all.sort((a, b) => b.score - a.score).map((x) => ({ ...x, group: "" })) : all;
      }
      const tabs = TABS_OPEN.flatMap((t, i) => {
        const m = words.length ? score(t.name, t.where, words) : { score: -i };
        return m ? [{ group: "Open tabs", icon: t.icon, name: t.name, nameHits: m.name, where: t.where, whereHits: m.where, dirty: t.dirty, trail: t.pinned ? ico("pin").replace('class="ico"', 'class="ico pin-ico"') : "", score: m.score, kind: "tab" }] : [];
      });
      const objs = [];
      for (const [schema, rows] of Object.entries(SCHEMAS)) {
        if (!read[schema]) continue;
        // nothing typed: the query line's schema only
        if (!words.length && schema !== "public") continue;
        for (const [name, kind, est, fresh] of rows) {
          if (fresh && check !== "done") continue; // made elsewhere; only the re-read finds it
          if (schema === "public" && name === "orders") continue; // open already, listed with the tabs
          const m = words.length ? score(name, schema, words) : { score: -name.charCodeAt(0) };
          if (m) objs.push({ group: words.length ? "Tables and views" : "Tables and views in public", icon: kind === "view" ? "eye" : "table-2", name, nameHits: m.name, where: words.length ? schema : "", whereHits: m.where, trail: est ? `<span class="tag" title="Estimate from table statistics">~${est}</span>` : "", score: m.score, kind: "object" });
        }
      }
      const out = [...tabs.sort((a, b) => b.score - a.score), ...objs.sort((a, b) => b.score - a.score).slice(0, 50)];
      // a schema the tree hasn't read: one row that reads it, only once something is typed
      if (words.length && !read.audit) out.push({ group: "Not loaded yet", icon: reading ? "" : "folder", spin: reading, name: reading ? "Loading audit's tables…" : "audit", where: reading ? "" : "tables not loaded yet", trail: reading ? "" : '<span class="tag">Load</span>', load: true, kind: "load" });
      return out;
    }

    // the re-read lands in the tree too: invoices shows up under public's tables
    function syncTree() {
      const at = $('#tree .row[data-path="public/tables/orders"]'), have = $('#tree .row[data-path="public/tables/invoices"]');
      if (check === "done" && !have && at) {
        const row = at.cloneNode(true);
        row.dataset.path = "public/tables/invoices"; row.removeAttribute("aria-current");
        $(".name", row).textContent = "invoices"; $(".count", row)?.remove(); $(".row-main", row).removeAttribute("data-href");
        at.before(row);
      } else if (check !== "done" && have) have.remove();
      const n = $('#tree .row[data-path="public/tables"] .count');
      if (n) n.textContent = check === "done" ? "(9)" : "(8)";
    }
    function render() {
      syncTree();
      const q = input.value, actions = q.startsWith(">");
      shown = items(q);
      sel = Math.max(0, Math.min(sel, shown.length - 1));
      box.classList.toggle("qo--actions", actions);
      box.setAttribute("aria-label", actions ? "Actions" : "Quick open");
      $("#qo-glyph").innerHTML = ico(actions ? "chevron-right" : "search");
      input.placeholder = actions ? "Run an action" : "Find a table, view or open tab";
      input.setAttribute("aria-label", actions ? "Search actions" : "Search tables, views and open tabs");
      $("#qo-scope").hidden = actions;
      let html = "", last = null;
      shown.forEach((it, i) => {
        if (it.group && it.group !== last) html += `<div class="qo-grp">${it.group}</div>`;
        last = it.group;
        html += `<button type="button" class="qo-row${it.load ? " qo-row--load" : ""}" role="option" id="qo-${i}" tabindex="-1" aria-selected="${i === sel}" data-i="${i}">${it.spin ? '<span class="spinner" aria-hidden="true"></span>' : ico(it.icon)}<span class="qo-txt"><span class="name">${marked(it.name, it.nameHits)}</span>${it.dirty ? '<span class="dirty" role="img" aria-label="Unsaved changes"></span>' : ""}${it.where ? `<span class="where">${marked(it.where, it.whereHits)}</span>` : ""}</span>${it.trail}</button>`;
      });
      if (!shown.length) {
        const t = q.replace(/^>/, "").trim();
        html = actions
          ? `<div class="qo-empty">${ico("search-x")}<strong>No action matches “${esc(t)}”</strong></div>`
          : `<div class="qo-empty">${ico("search-x")}<strong>Nothing matches “${esc(t)}”</strong><span>Searched ${read.audit ? "public and audit" : "public"} in shop. Other databases aren't searched: switch with the database picker first.</span></div>`;
      }
      list.innerHTML = html;
      input.setAttribute("aria-activedescendant", shown.length ? `qo-${sel}` : "");
      $(`#qo-${sel}`)?.scrollIntoView({ block: "nearest" });
      const open = shown[sel]?.load ? "load" : actions ? "run" : "open";
      const status = actions ? "" : check === "busy" ? '<span class="qo-check"><span class="spinner" aria-hidden="true"></span>Checking shop for changes</span>' : check === "fail" ? `<span class="qo-check qo-check--fail" title="Lost the connection to shop_prod">${ico("circle-alert")}Couldn't check for changes, list from 14:02</span>` : "";
      foot.innerHTML = `${shown.length ? `<span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> ${open}</span>` : ""}<span><kbd>esc</kbd> close</span>${status}${actions ? '<span class="push">Delete <kbd>&gt;</kbd> to find tables</span>' : ""}`;
    }

    // one re-read per opening, and only once tables are searched: ⇧⌘P's actions are the app's own, nothing to fetch.
    // Opened as ⇧⌘P, it fetches when you switch to tables (⌘P, or delete the ">"); typing and arrows fetch nothing.
    let fetched = false;
    const fetchOnce = () => {
      if (fetched || input.value.startsWith(">")) return;
      fetched = true; check = "busy"; clearTimeout(checkTimer);
      checkTimer = setTimeout(() => { check = "done"; render(); }, 700);
    };
    const openBox = (q, live = true) => {
      if (qo.hidden) fetched = !live; // the bar's states draw a fixed moment: no fetch of their own
      qo.hidden = false; input.value = q; sel = 0;
      if (!live) clearTimeout(checkTimer);
      fetchOnce();
      render(); input.focus();
    };
    const close = () => { qo.hidden = true; };
    function pick(i) {
      const it = shown[i];
      if (!it) return;
      if (it.load) {
        if (reading) return;
        reading = true; render();
        setTimeout(() => { reading = false; read.audit = true; render(); }, 800);
        return;
      }
      close();
    }

    input.addEventListener("input", () => { sel = 0; fetchOnce(); render(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (shown.length) { sel = (sel + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length; render(); }
      } else if (e.key === "Enter") { e.preventDefault(); pick(sel); }
    });
    list.addEventListener("mousemove", (e) => { const r = e.target.closest(".qo-row"); if (r && Number(r.dataset.i) !== sel) { sel = Number(r.dataset.i); render(); } });
    list.addEventListener("click", (e) => { const r = e.target.closest(".qo-row"); if (r) pick(Number(r.dataset.i)); });
    qo.addEventListener("mousedown", (e) => { if (e.target === qo) close(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !qo.hidden) { e.preventDefault(); close(); return; }
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "p") return;
      e.preventDefault();
      const actions = e.shiftKey;
      // the same key again closes it; the other key swaps the mode on the same box
      if (!qo.hidden && input.value.startsWith(">") === actions) close();
      else openBox(actions ? ">" : "");
    }, true);

    const basePv = window.pvShow;
    window.pvShow = (k) => {
      basePv("results");
      reading = k === "reading";
      read = { public: true, audit: k === "read" || k === "none" };
      if (k === "closed") return close();
      check = { checking: "busy", "check-fail": "fail" }[k] ?? "done";
      openBox({ empty: "", checking: "inv", "new-table": "inv", "check-fail": "inv", typed: "ord", words: "pub rev", unread: "event", reading: "event", read: "event", none: "payouts", actions: ">", "actions-typed": ">diag" }[k] ?? "", false);
      if (k === "unread" || k === "reading") { sel = shown.findIndex((x) => x.load); render(); }
    };
  }
