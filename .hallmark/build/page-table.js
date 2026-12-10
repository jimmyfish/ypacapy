  // Table: rows under a where filter, its columns, its indexes and keys; Run re-reads the rows with the filter
  const run = $("#run"), where = $("#where");
  const DEFAULT_WHERE = "status in ('paid', 'shipped', 'refunded')";
  let view = "rows", state = "full";
  function render() {
    $$(".subtab[data-view]").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.view === view)));
    $$(".response .state").forEach((s) => { s.hidden = view !== "rows" || s.dataset.when !== state; });
    $$("[data-view-of]").forEach((s) => { if (!s.classList.contains("state")) s.hidden = s.dataset.viewOf !== view; });
    // paging and the row actions share the Rows line: shown with rows on screen only
    $("#t-tools").hidden = view !== "rows" || state !== "full";
    const busy = state === "loading";
    run.toggleAttribute("aria-busy", busy); run.disabled = busy || view !== "rows";
    $("#t-refresh").disabled = busy || view !== "rows";
    $("#t-n").textContent = state === "empty" ? "0" : "~12k";
    $("#t-ms").textContent = busy ? "reading" : "6 ms";
  }
  $$(".subtab[data-view]").forEach((s) => s.addEventListener("click", () => { view = s.dataset.view; if (state === "loading") state = "full"; render(); }));
  $("#t-refresh").addEventListener("click", () => reload());
  function reload() {
    if (state === "loading") return;
    view = "rows"; state = "loading"; render();
    setTimeout(() => { state = /'lost'/.test(where.value) ? "empty" : "full"; $("#t-empty-q").textContent = where.value.trim(); render(); }, 500);
  }
  run.addEventListener("click", reload);
  // rows per page: a pick reads this tab's first page again (the preview replays the sample)
  $$("[data-row-pick]").forEach((s) => s.addEventListener("change", () => { $("[data-row-face]", s.parentElement).textContent = Number(s.value).toLocaleString("en-US"); reload(); }));
  where.addEventListener("keydown", (e) => { if (e.key === "Enter") reload(); });
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "Enter") { e.preventDefault(); reload(); } });
  $("#t-clear").addEventListener("click", () => { where.value = DEFAULT_WHERE; reload(); where.focus(); });

  // ---------- Columns: edit in place, review the SQL, apply ----------
  // Every cell is a quiet field. A changed cell turns green; the shredder marks a column to drop (red, struck
  // through, undo brings it back); Add column adds a green row. Nothing reaches the server until Review SQL › Apply,
  // which runs the generated statements through the write guard (one transaction on PostgreSQL and SQLite; one
  // ALTER on MySQL). Then the catalog is read again. SQLite can't change an existing column's type, nullable or
  // default without rebuilding the table, so those cells are locked there.
  const ENGINES = {
    postgres: {
      conn: "shop_prod", path: "shop_prod / shop / public", table: "public.orders",
      // T29: what a column shows is format_type's name (bigint, timestamp with time zone), so each type lists its
      // other spellings too: typing int8 finds bigint, and a column of timestamp with time zone ticks timestamptz
      types: [["smallint", "int2"], ["integer", "int4", "int"], ["bigint", "int8"], ["numeric(12,2)", "decimal(12,2)"], ["real", "float4"], ["double precision", "float8"], ["text"], ["varchar(255)", "character varying(255)"], ["char(3)", "character(3)"], ["boolean", "bool"], ["date"], ["time", "time without time zone"], ["timestamp", "timestamp without time zone"], ["timestamptz", "timestamp with time zone"], ["interval"], ["uuid"], ["json"], ["jsonb"], ["bytea"]],
      cols: [
        { name: "id", type: "bigint", nullable: false, def: "nextval('orders_id_seq'::regclass)", key: "pk" },
        { name: "customer_id", type: "bigint", nullable: false, def: "", key: "fk", ref: "customers.id", fk: "orders_customer_id_fkey" },
        { name: "status", type: "text", nullable: false, def: "'pending'::text" },
        { name: "total", type: "numeric(12,2)", nullable: false, def: "" },
        { name: "currency", type: "character(3)", nullable: false, def: "'USD'::bpchar" },
        { name: "created_at", type: "timestamp with time zone", nullable: false, def: "now()" },
        { name: "shipped_at", type: "timestamp with time zone", nullable: true, def: "" },
        { name: "meta", type: "jsonb", nullable: true, def: "" },
      ],
    },
    mysql: {
      conn: "legacy_cms", path: "legacy_cms / cms", table: "orders",
      // T29: unsigned is a MySQL and MariaDB thing (PostgreSQL has none), so the integers come both ways
      types: [["tinyint"], ["tinyint unsigned"], ["int", "integer"], ["int unsigned", "integer unsigned"], ["bigint"], ["bigint unsigned"], ["decimal(12,2)", "numeric(12,2)"], ["double"], ["varchar(255)"], ["char(3)"], ["text"], ["boolean", "tinyint(1)", "bool"], ["date"], ["datetime"], ["timestamp"], ["json"], ["blob"]],
      cols: [
        { name: "id", type: "bigint", nullable: false, def: "", key: "pk" },
        { name: "customer_id", type: "bigint", nullable: false, def: "", key: "fk", ref: "customers.id", fk: "orders_customer_id_fkey" },
        { name: "status", type: "varchar(16)", nullable: false, def: "'pending'" },
        { name: "total", type: "decimal(12,2)", nullable: false, def: "" },
        { name: "currency", type: "char(3)", nullable: false, def: "'USD'" },
        { name: "created_at", type: "datetime", nullable: false, def: "CURRENT_TIMESTAMP" },
        { name: "shipped_at", type: "datetime", nullable: true, def: "" },
        { name: "meta", type: "json", nullable: true, def: "" },
      ],
    },
    sqlite: {
      conn: "analytics.sqlite", path: "analytics.sqlite / main", table: "orders",
      types: [["INTEGER"], ["REAL"], ["NUMERIC"], ["TEXT"], ["BLOB"]],
      cols: [
        { name: "id", type: "INTEGER", nullable: false, def: "", key: "pk" },
        { name: "customer_id", type: "INTEGER", nullable: false, def: "", key: "fk", ref: "customers.id" },
        { name: "status", type: "TEXT", nullable: false, def: "'pending'" },
        { name: "total", type: "NUMERIC", nullable: false, def: "" },
        { name: "currency", type: "TEXT", nullable: false, def: "'USD'" },
        { name: "created_at", type: "TEXT", nullable: false, def: "CURRENT_TIMESTAMP" },
        { name: "shipped_at", type: "TEXT", nullable: true, def: "" },
        { name: "meta", type: "TEXT", nullable: true, def: "" },
      ],
    },
  };
  const ICO = Object.fromEntries([...$("#col-ico").content.children].map((s) => [s.querySelector("use").getAttribute("href").slice(3), s]));
  const icon = (n) => ICO[n].cloneNode(true);
  const body = $("#col-body"), ed = $(".col-ed");
  let engine = "postgres", rows = [], strict = false, failNext = false;
  const E = () => ENGINES[engine];
  const FIELDS = ["name", "type", "nullable", "def"];

  function load(eng) {
    engine = eng; ed.dataset.engine = eng;
    rows = E().cols.map((c) => ({ orig: c, cur: { ...c }, drop: false }));
    $("#col-sqlite").hidden = eng !== "sqlite";
    $("#t-path").textContent = E().path;
    draw();
  }
  const isNew = (r) => !r.orig;
  const changed = (r, f) => !isNew(r) && !r.drop && r.cur[f] !== r.orig[f];
  const touched = (r) => isNew(r) || r.drop || FIELDS.some((f) => changed(r, f));
  // SQLite: an existing column only renames or drops
  const locked = (r, f) => engine === "sqlite" && !isNew(r) && f !== "name";
  // a key column SQLite won't drop; MySQL won't drop a column a foreign key still uses
  const noDrop = (r) => (engine === "sqlite" && r.orig?.key) ? "SQLite can't drop a key column. Rebuild the table in a console." :
    (engine === "mysql" && r.orig?.key === "fk") ? `MySQL won't drop it while ${r.orig.fk} uses it. Drop the key first.` : "";

  function problems() {
    const out = [], live = rows.filter((r) => !r.drop);
    for (const r of live) {
      const label = r.cur.name || "A new column";
      if (!r.cur.name.trim()) out.push([r, "name", "Every column needs a name"]);
      else if (live.filter((o) => o.cur.name === r.cur.name).length > 1) out.push([r, "name", `There are two columns named ${r.cur.name}`]);
      if (!r.cur.type.trim()) out.push([r, "type", `${label} needs a type`]);
      if (engine === "sqlite" && isNew(r) && !r.cur.nullable && !r.cur.def.trim()) out.push([r, "def", `SQLite needs a default for ${label}, since it's NOT NULL`]);
    }
    return out;
  }

  function cell(r, f, i) {
    const td = document.createElement("td");
    td.classList.toggle("cell-edit", changed(r, f) || (isNew(r) && f !== "nullable" && !!r.cur[f]));
    if (locked(r, f)) { td.classList.add("col-lock"); td.title = "SQLite can't change this without rebuilding the table"; }
    if (f === "nullable") {
      td.classList.add("col-null");
      const lab = document.createElement("label"); lab.className = "col-chk";
      const box = document.createElement("input"); box.type = "checkbox"; box.checked = r.cur.nullable; box.disabled = r.drop || locked(r, f);
      box.setAttribute("aria-label", `${r.cur.name || "New column"} can be null`);
      box.addEventListener("change", () => { r.cur.nullable = box.checked; draw(); });
      const txt = document.createElement("span"); txt.textContent = r.cur.nullable ? "yes" : "no";
      lab.append(box, txt); td.append(lab); return td;
    }
    const inp = document.createElement("input");
    inp.className = "col-in" + (f === "name" ? "" : " mono");
    inp.value = r.cur[f]; inp.disabled = r.drop || locked(r, f); inp.spellcheck = false; inp.autocomplete = "off";
    if (f === "def") inp.placeholder = "none";
    if (f === "name" && isNew(r)) inp.placeholder = "new_column";
    inp.setAttribute("aria-label", `${{ name: "Name", type: "Type", def: "Default" }[f]} of ${r.orig?.name || "the new column"}`);
    inp.dataset.row = i; inp.dataset.f = f;
    inp.addEventListener("input", () => { r.cur[f] = inp.value; refresh(); });
    if (f === "type") typeCell(td, inp, r);
    inp.addEventListener("change", () => draw(document.activeElement));
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !isNew(r)) { e.stopPropagation(); r.cur[f] = inp.value = r.orig[f]; draw(inp); }
      if (e.key === "Enter") inp.blur();
    });
    td.prepend(inp); return td;
  }

  // ---------- T29: the Type cell's list ----------
  // WKWebView draws no dropdown for a <datalist>, so the cell has its own. The chevron, a click in the cell or ↓
  // opens every type the engine suggests, the current one ticked; typing narrows it (prefix first, then anywhere).
  // Free text stays: Enter keeps what's typed unless an arrow picked a row, so numeric(14,4) or a domain goes in.
  const tyMenu = $("#type-menu"), tyList = $("#type-list"), ENGINE_LABEL = { postgres: "PostgreSQL", mysql: "MySQL", sqlite: "SQLite" };
  let tyInp = null, tyAt = -1, tyTyped = false;
  const tyItems = () => $$(".ac-item", tyList);
  const tyBtn = (inp) => inp?.parentElement.querySelector(".col-tcell-btn");
  function tyPlace() {
    if (!tyInp) return;
    const r = tyInp.getBoundingClientRect();
    tyMenu.style.minWidth = `${Math.max(220, r.width)}px`;
    const m = tyMenu.getBoundingClientRect();
    tyMenu.style.left = `${Math.min(r.left, innerWidth - m.width - 8)}px`;
    tyMenu.style.top = `${r.bottom + m.height > innerHeight - 8 ? r.top - m.height - 4 : r.bottom + 4}px`;
  }
  function tyMark(i) {
    const v = tyItems(); tyAt = v.length ? Math.max(-1, Math.min(v.length - 1, i)) : -1;
    v.forEach((b, k) => b.setAttribute("aria-selected", String(k === tyAt)));
    v[tyAt]?.scrollIntoView({ block: "nearest" });
    tyInp?.setAttribute("aria-activedescendant", tyAt >= 0 ? v[tyAt].id : "");
    $("#type-enter").textContent = tyTyped && tyAt < 0 ? "keeps what you typed" : "sets it";
  }
  function tyFill() {
    const all = E().types, cur = tyInp.value.trim(), lc = cur.toLowerCase(), q = tyTyped ? lc : "";
    const hit = (e, f) => e.some((n) => f(n.toLowerCase()));
    const starts = all.filter((e) => hit(e, (n) => n.startsWith(q))), has = all.filter((e) => !starts.includes(e) && hit(e, (n) => n.includes(q)));
    const list = [...starts, ...has], isCur = (e) => hit(e, (n) => n === lc);
    tyList.replaceChildren(...list.map((e, k) => {
      const t = e[0];
      const b = document.createElement("button"); b.type = "button"; b.className = "ac-item enum-item"; b.id = `type-opt-${k}`;
      b.setAttribute("role", "option"); b.tabIndex = -1; b.dataset.v = t;
      b.setAttribute("aria-current", String(isCur(e)));
      const tick = icon("check"); tick.classList.add("enum-cur");
      const name = document.createElement("span"); name.className = "ac-name";
      const at = q ? t.toLowerCase().indexOf(q) : -1;
      if (at >= 0) { const hit = document.createElement("b"); hit.textContent = t.slice(at, at + q.length); name.append(t.slice(0, at), hit, t.slice(at + q.length)); } else name.textContent = t;
      b.append(tick, name);
      // the other spelling, so int8 and bigint read as one type; the one that matched what's typed, if any
      const also = e.slice(1).find((n) => q && n.toLowerCase().includes(q) && !t.toLowerCase().includes(q)) ?? e[1];
      if (also) { const m = document.createElement("span"); m.className = "ac-meta"; m.textContent = also; b.append(m); }
      b.addEventListener("mousedown", (e) => { e.preventDefault(); tyPick(t); });
      return b;
    }));
    $("#type-eng").textContent = `${ENGINE_LABEL[engine]} types`;
    $("#type-count").textContent = q ? `${list.length} of ${all.length}` : `${all.length} types`;
    const free = $("#type-free");
    free.hidden = !(tyTyped && cur && !list.length);
    if (!free.hidden) { const b = document.createElement("b"); b.textContent = cur; free.replaceChildren(b, " isn't in the list. It goes in as typed."); }
    tyMark(tyTyped ? -1 : list.findIndex(isCur));
    tyPlace();
  }
  function tyOpen(inp) {
    if (tyInp !== inp) tyClose();
    tyInp = inp; tyTyped = false;
    inp.setAttribute("aria-expanded", "true"); tyBtn(inp)?.setAttribute("aria-expanded", "true");
    tyMenu.hidden = false; tyFill();
  }
  function tyClose() {
    if (!tyInp) return;
    tyInp.setAttribute("aria-expanded", "false"); tyInp.removeAttribute("aria-activedescendant"); tyBtn(tyInp)?.setAttribute("aria-expanded", "false");
    tyInp = null; tyAt = -1; tyMenu.hidden = true;
  }
  function tyPick(v) {
    const inp = tyInp, r = rows[inp.dataset.row];
    tyClose(); r.cur.type = inp.value = v; draw(inp);
  }
  function typeCell(td, inp, r) {
    td.classList.add("col-tcell");
    inp.setAttribute("role", "combobox"); inp.setAttribute("aria-expanded", "false"); inp.setAttribute("aria-controls", "type-list"); inp.setAttribute("aria-autocomplete", "list");
    const b = document.createElement("button"); b.type = "button"; b.className = "col-tcell-btn"; b.tabIndex = -1;
    b.title = "Show the types"; b.setAttribute("aria-label", `Types for ${r.orig?.name || "the new column"}`); b.setAttribute("aria-expanded", "false");
    b.hidden = inp.disabled; b.append(icon("chevron-down"));
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => { if (tyInp === inp) tyClose(); else { inp.focus(); tyOpen(inp); } });
    inp.addEventListener("click", () => { if (tyInp !== inp) tyOpen(inp); });
    inp.addEventListener("input", () => { if (tyInp !== inp) tyOpen(inp); tyTyped = true; tyFill(); });
    inp.addEventListener("blur", () => setTimeout(() => { if (tyInp === inp && document.activeElement !== inp) tyClose(); }, 120));
    inp.addEventListener("keydown", (e) => {
      const open = tyInp === inp;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!open) tyOpen(inp); else tyMark(tyAt + (e.key === "ArrowDown" ? 1 : -1)); }
      else if (open && e.key === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); const v = tyItems()[tyAt]?.dataset.v; if (v) tyPick(v); else { tyClose(); inp.blur(); } }
      else if (open && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); tyClose(); }
      else if (e.key === "Tab") tyClose();
    });
    td.append(b);
  }
  addEventListener("resize", () => tyPlace());
  $(".col-ed .grid-wrap").addEventListener("scroll", () => tyPlace());

  function draw(focus) {
    const keep = focus && focus.dataset ? [focus.dataset.row, focus.dataset.f] : null;
    body.replaceChildren(...rows.map((r, i) => {
      const tr = document.createElement("tr");
      if (r.drop) tr.className = "row-del";
      else if (isNew(r)) tr.className = "row-edit row-new";
      FIELDS.forEach((f) => tr.append(cell(r, f, i)));
      const key = document.createElement("td");
      if (r.orig?.key) {
        const s = document.createElement("span"); s.className = "key";
        s.append(icon(r.orig.key === "pk" ? "key" : "link"), r.orig.key === "pk" ? "Primary" : r.orig.ref); key.append(s);
      }
      tr.append(key);
      const act = document.createElement("td"); act.className = "col-act";
      const b = document.createElement("button"); b.type = "button"; b.className = "icon-btn";
      if (isNew(r)) { b.append(icon("x")); b.title = "Remove this new column"; b.onclick = () => { rows.splice(i, 1); draw(); }; }
      else if (r.drop) { b.append(icon("undo-2")); b.title = "Keep this column"; b.onclick = () => { r.drop = false; draw(); }; }
      else {
        b.append(icon("shredder")); b.classList.add("col-shred");
        const why = noDrop(r);
        if (why) { b.disabled = true; b.title = why; } else { b.title = "Drop this column"; b.onclick = () => { r.drop = true; r.cur = { ...r.orig }; draw(); }; }
      }
      b.setAttribute("aria-label", b.title); act.append(b); tr.append(act);
      return tr;
    }));
    if (keep) $(`.col-in[data-row="${keep[0]}"][data-f="${keep[1]}"]`)?.focus();
    refresh();
  }

  // classes and the bar, without rebuilding the rows (typing keeps its caret)
  function refresh() {
    const bad = problems();
    $$(".col-in", body).forEach((inp) => {
      const r = rows[inp.dataset.row], f = inp.dataset.f;
      const td = inp.parentElement;
      td.classList.toggle("cell-edit", changed(r, f) || (isNew(r) && !!r.cur[f]));
      const err = bad.find(([br, bf]) => br === r && bf === f);
      err ? (inp.setAttribute("aria-invalid", "true"), td.title = err[2]) : (inp.removeAttribute("aria-invalid"), td.classList.contains("col-lock") || (td.title = ""));
    });
    const n = rows.filter(touched).length;
    // T29: the bar keeps its room while idle (hidden from sight, clicks and readers), so the grid never jumps
    $("#col-bar").classList.toggle("col-bar-idle", !n); $("#col-bar").inert = !n;
    $("#col-n").textContent = `${n} change${n === 1 ? "" : "s"}`;
    $("#col-review").disabled = !!bad.length;
    $("#col-count").textContent = rows.filter((r) => !r.drop).length;
    // T29: no summary of the changes here (the cells show them); only what's wrong, in red
    $("#col-what").textContent = bad.length ? bad[0][2] : "";
    $("#col-what").classList.toggle("err", !!bad.length);
  }

  $("#col-add").addEventListener("click", () => {
    rows.push({ orig: null, cur: { name: "", type: "", nullable: true, def: "" }, drop: false });
    draw(); $(`.col-in[data-row="${rows.length - 1}"][data-f="name"]`).focus();
  });
  $("#col-discard").addEventListener("click", () => load(engine));

  // ---------- the SQL each engine runs ----------
  const RESERVED = new Set(["order", "user", "group", "select", "from", "where", "table", "default", "key", "desc", "limit"]);
  const qi = (n) => /^[a-z_][a-z0-9_]*$/.test(n) && !RESERVED.has(n) ? n : engine === "mysql" ? "`" + n.replace(/`/g, "``") + "`" : `"${n.replace(/"/g, '""')}"`;
  const colDef = (c) => `${qi(c.name)} ${c.type}${c.nullable ? (engine === "mysql" ? " NULL" : "") : " NOT NULL"}${c.def.trim() ? ` DEFAULT ${c.def.trim()}` : ""}`;
  function sql() {
    const t = E().table, live = rows.filter(touched), out = [];
    if (engine === "postgres") {
      live.filter((r) => !isNew(r) && !r.drop && r.cur.name !== r.orig.name).forEach((r) => out.push(`ALTER TABLE ${t} RENAME COLUMN ${qi(r.orig.name)} TO ${qi(r.cur.name)};`));
      const cl = [];
      for (const r of live) {
        if (r.drop) { cl.push(`DROP COLUMN ${qi(r.orig.name)}`); continue; }
        if (isNew(r)) { cl.push(`ADD COLUMN ${colDef(r.cur)}`); continue; }
        const n = qi(r.cur.name);
        if (changed(r, "type")) cl.push(`ALTER COLUMN ${n} TYPE ${r.cur.type}`);
        if (changed(r, "nullable")) cl.push(`ALTER COLUMN ${n} ${r.cur.nullable ? "DROP" : "SET"} NOT NULL`);
        if (changed(r, "def")) cl.push(r.cur.def.trim() ? `ALTER COLUMN ${n} SET DEFAULT ${r.cur.def.trim()}` : `ALTER COLUMN ${n} DROP DEFAULT`);
      }
      if (cl.length) out.push(`ALTER TABLE ${t}\n  ${cl.join(",\n  ")};`);
      return ["BEGIN;", ...out, "COMMIT;"].join("\n");
    }
    if (engine === "mysql") {
      // MODIFY / CHANGE restate the whole column: the app reads its charset, comment and auto_increment from the catalog and keeps them
      const cl = live.map((r) => r.drop ? `DROP COLUMN ${qi(r.orig.name)}` : isNew(r) ? `ADD COLUMN ${colDef(r.cur)}` :
        ["type", "nullable", "def"].some((f) => changed(r, f)) ? (r.cur.name !== r.orig.name ? `CHANGE COLUMN ${qi(r.orig.name)} ${colDef(r.cur)}` : `MODIFY COLUMN ${colDef(r.cur)}`) :
        `RENAME COLUMN ${qi(r.orig.name)} TO ${qi(r.cur.name)}`);
      return `ALTER TABLE ${t}\n  ${cl.join(",\n  ")};`;
    }
    for (const r of live) out.push(`ALTER TABLE ${t} ${r.drop ? `DROP COLUMN ${qi(r.orig.name)}` : isNew(r) ? `ADD COLUMN ${colDef(r.cur)}` : `RENAME COLUMN ${qi(r.orig.name)} TO ${qi(r.cur.name)}`};`);
    return ["BEGIN;", ...out, "COMMIT;"].join("\n");
  }
  function warns() {
    const w = [], live = rows.filter(touched), tn = "orders";
    for (const r of live) {
      if (r.drop && r.orig.key === "pk") w.push(`${r.orig.name} is the primary key. Dropping it drops the key too, and anything that references it stops working.`);
      if (r.drop && r.orig.key === "fk" && engine === "postgres") w.push(`${r.orig.name} is a foreign key. ${r.orig.fk} goes with it.`);
      if (!isNew(r) && !r.drop && changed(r, "type")) w.push(engine === "postgres" ? `${r.cur.name} changes type. Postgres rewrites ${tn} for that and locks it till it's done. Values that don't cast make it fail.` : `${r.cur.name} changes type. MySQL copies ${tn} for that and blocks writes till it's done.`);
      if (!isNew(r) && !r.drop && changed(r, "nullable") && !r.cur.nullable) w.push(`${r.cur.name} becomes NOT NULL. If any row holds null there, it fails.`);
      if (isNew(r) && !r.cur.nullable && !r.cur.def.trim() && engine === "postgres") w.push(`${r.cur.name} is NOT NULL with no default, so it fails if ${tn} has any rows.`);
    }
    return w;
  }

  // ---------- Review SQL ----------
  const dlg = $("#col-dlg");
  function review() {
    if ($("#col-review").disabled || $("#col-bar").inert) return;
    const n = rows.filter(touched).length, dropped = rows.filter((r) => r.drop).map((r) => r.orig.name);
    $("#col-dlg-t").textContent = `Change orders on ${E().conn}?`;
    $("#col-dlg-sub").textContent = `${n} change${n === 1 ? "" : "s"} to ${E().table}. ` + (engine === "mysql" ? "One ALTER, so it all goes in or none of it does." : "They run in one transaction: all or nothing.");
    $("#col-sql").textContent = sql();
    const w = warns();
    $("#col-warns").hidden = !w.length;
    $("#col-warns").innerHTML = w.map((t) => `<li><svg aria-hidden="true" class="ico"><use href="#i-triangle-alert"/></svg><span></span></li>`).join("");
    $$("#col-warns li span").forEach((s, i) => (s.textContent = w[i]));
    $("#col-final").hidden = !dropped.length;
    $("#col-final span").textContent = `Dropping ${dropped.join(" and ")} deletes ${dropped.length > 1 ? "their values" : "its value"} in every row. It can't be undone.`;
    $("#col-strict").hidden = $("#col-pass").hidden = !strict;
    $("#col-strict span").textContent = `${E().conn} is Strict, so it needs the passphrase.`;
    const apply = $("#col-apply");
    apply.classList.toggle("auth-btn--danger", !!dropped.length); apply.classList.toggle("auth-btn--primary", !dropped.length);
    $(".col-apply-ico", apply).replaceChildren(icon(dropped.length ? "shredder" : strict ? "lock-open" : "play"));
    $("#col-apply-l").textContent = "Apply"; apply.removeAttribute("aria-busy"); apply.disabled = false;
    $("#col-err").hidden = true;
    dlg.hidden = false;
    (strict ? $("#col-pass input") : $("#col-cancel")).focus();
  }
  const close = () => { dlg.hidden = true; };
  $("#col-review").addEventListener("click", review);
  $("#col-cancel").addEventListener("click", close);
  dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  document.addEventListener("keydown", (e) => { if (e.metaKey && e.key === "s" && view === "columns") { e.preventDefault(); review(); } });
  let toastT;
  const toast = (t) => { const el = $("#col-toast"); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), 2600); };
  $("#col-console").addEventListener("click", () => { close(); toast("The SQL is in Query 6. Your edits stay here till you discard them."); });
  $("#col-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const apply = $("#col-apply");
    apply.setAttribute("aria-busy", "true"); apply.disabled = true; $("#col-apply-l").textContent = "Applying"; $(".col-apply-ico", apply).replaceChildren(icon("loader-circle"));
    setTimeout(() => {
      if (failNext) {
        failNext = false;
        apply.removeAttribute("aria-busy"); apply.disabled = false; $("#col-apply-l").textContent = "Apply";
        $(".col-apply-ico", apply).replaceChildren(icon(rows.some((r) => r.drop) ? "shredder" : strict ? "lock-open" : "play"));
        $("#col-err span").textContent = engine === "mysql" ? "Invalid use of NULL value. Nothing changed." : `column "shipped_at" of relation "orders" contains null values. Nothing changed: the transaction was rolled back.`;
        $("#col-err").hidden = false; return;
      }
      const n = rows.filter(touched).length;
      close();
      // the catalog is read again: what's on screen is what the server has now
      E().cols = rows.filter((r) => !r.drop).map((r) => ({ ...(r.orig || {}), ...r.cur }));
      ed.classList.add("col-reading");
      setTimeout(() => { ed.classList.remove("col-reading"); load(engine); toast(`${n} change${n === 1 ? "" : "s"} applied to orders`); }, 450);
    }, 700);
  });

  // ---------- Rows: editing an enum cell, and a save that failed ----------
  // status is order_status, a PostgreSQL enum. Double-click or Enter opens the box over the cell and the type's
  // labels under it; typing narrows the list (prefix first, then anywhere), arrows move, Enter or a click sets,
  // Esc keeps the old value. Only a label can be set, so the server never sees a typo.
  const rowsWrap = $('.grid-wrap[aria-label="Rows of orders"]'), enumMenu = $("#enum-menu");
  const enumCol = $$("thead th", rowsWrap).findIndex((th) => th.hasAttribute("data-enum"));
  const items = $$(".enum-item", enumMenu);
  let enumTd = null, enumWas = "", enumAt = 0;
  const shown = () => items.filter((b) => !b.hidden);
  const mark = (i) => { const v = shown(); enumAt = Math.max(0, Math.min(v.length - 1, i)); v.forEach((b, k) => b.setAttribute("aria-selected", String(k === enumAt))); v[enumAt]?.scrollIntoView({ block: "nearest" }); };
  const place = () => { if (!enumTd) return; const r = enumTd.getBoundingClientRect(), m = enumMenu.getBoundingClientRect(); enumMenu.style.left = `${Math.min(r.left, innerWidth - m.width - 8)}px`; enumMenu.style.top = `${r.bottom + m.height > innerHeight - 8 ? r.top - m.height - 4 : r.bottom + 4}px`; };
  function filter(q) {
    q = q.trim().toLowerCase();
    const starts = items.filter((b) => b.dataset.v.startsWith(q)), has = items.filter((b) => !starts.includes(b) && b.dataset.v.includes(q));
    items.forEach((b) => { b.hidden = !!q && !starts.includes(b) && !has.includes(b); });
    // prefix matches first, the rest after, each in declared order
    const list = $("#enum-list"); [...starts, ...has, ...items.filter((b) => b.hidden)].forEach((b) => list.append(b));
    $("#enum-none").hidden = shown().length > 0;
    $("#enum-count").textContent = q ? `${shown().length} of ${items.length}` : `${items.length} values`;
    mark(q ? 0 : Math.max(0, shown().findIndex((b) => b.dataset.v === enumWas)));
    place();
  }
  function openEnum(td) {
    closeEnum(false);
    enumTd = td; enumWas = td.textContent;
    td.classList.add("cell-editing"); td.classList.remove("cell-sel");
    td.innerHTML = `<input class="cell-input enum-input" aria-label="status, one of order_status" spellcheck="false" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="enum-list"><svg aria-hidden="true" class="ico enum-chev"><use href="#i-chevron-down"/></svg>`;
    const inp = $("input", td); inp.value = enumWas;
    items.forEach((b) => b.setAttribute("aria-current", String(b.dataset.v === enumWas)));
    enumMenu.hidden = false; filter("");
    inp.focus(); inp.select();
    inp.addEventListener("input", () => filter(inp.value));
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mark(enumAt + (e.key === "ArrowDown" ? 1 : -1)); }
      else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); const b = shown()[enumAt]; closeEnum(true, b?.dataset.v); }
      else if (e.key === "Escape") { e.preventDefault(); closeEnum(false); }
    });
    inp.addEventListener("blur", () => setTimeout(() => enumTd === td && closeEnum(false), 120));
  }
  function closeEnum(keep, v) {
    if (!enumTd) return;
    const td = enumTd, orig = td.dataset.orig ?? enumWas;
    enumTd = null; enumMenu.hidden = true; filter("");
    const val = keep && v ? v : enumWas;
    td.dataset.orig = orig;
    td.classList.remove("cell-editing"); td.textContent = val;
    td.classList.toggle("cell-edit", val !== orig);
    td.click(); rowsWrap.focus();
  }
  items.forEach((b) => b.addEventListener("mousedown", (e) => { e.preventDefault(); closeEnum(true, b.dataset.v); }));
  rowsWrap.addEventListener("dblclick", (e) => { const td = e.target.closest("tbody td"); if (td && td.cellIndex === enumCol) openEnum(td); });
  rowsWrap.addEventListener("keydown", (e) => { const td = $("td.cell-sel", rowsWrap); if (e.key === "Enter" && td && td.cellIndex === enumCol) { e.preventDefault(); openEnum(td); } });
  addEventListener("resize", () => enumTd && place());
  rowsWrap.addEventListener("scroll", () => enumTd && place());

  // Save failed: the failed row keeps its edits in red. On that row the inspector says why; Details shows the
  // server's text and the statement. Save failed in the edit bar goes to the row.
  const insFail = $("#t-ins-fail"), saveMore = $("#t-save-more"), failBar = $("#t-fail-bar");
  saveMore.addEventListener("click", () => { const open = saveMore.getAttribute("aria-expanded") !== "true"; saveMore.setAttribute("aria-expanded", String(open)); saveMore.textContent = open ? "Hide details" : "Details"; $("#t-save-says").hidden = !open; });
  const syncFail = () => { const td = $("td.cell-sel", rowsWrap); insFail.hidden = !td?.parentElement.classList.contains("row-fail"); };
  ["click", "keydown"].forEach((t) => rowsWrap.addEventListener(t, () => setTimeout(syncFail, 0)));
  $("#t-fail-go").addEventListener("click", () => { const tr = $("tr.row-fail", rowsWrap); if (tr) { tr.cells[totalCol].click(); rowsWrap.focus(); } });
  const firstRow = () => $("tbody tr", rowsWrap), totalCol = 3;
  const TB0 = $("tbody", rowsWrap).innerHTML;

  load("postgres");
  const BASE = structuredClone(ENGINES);
  window.pvShow = (k) => {
    close(); strict = false; failNext = false;
    for (const e of Object.keys(ENGINES)) ENGINES[e].cols = structuredClone(BASE[e].cols);
    const col = k.startsWith("col-") || k === "columns";
    view = col ? "columns" : ["indexes", "size"].includes(k) ? k : k.startsWith("ddl") ? "ddl" : "rows";
    $$(".menu:not([hidden])").forEach((m) => { m.hidden = true; });
    $$(".row.menu-open").forEach((r) => r.classList.remove("menu-open"));
    if (k === "row-menu") setTimeout(() => $$(".row").find((r) => r.dataset.path === "public/tables/orders")?.querySelector(".row-more")?.click(), 0);
    where.value = k === "no-match" ? "status = 'lost'" : DEFAULT_WHERE;
    state = { "no-match": "empty", loading: "loading" }[k] || "full";
    load(k === "col-mysql" || k === "ddl-mysql" || k === "col-type-mysql" || k === "col-type-unsigned" ? "mysql" : k.startsWith("col-sqlite") ? "sqlite" : "postgres");
    ddlShow(k);
    const by = (n) => rows.find((r) => r.orig?.name === n);
    if (["col-edit", "col-review", "col-strict", "col-fail", "col-mysql"].includes(k)) {
      by("status").cur.name = "state";
      by("total").cur.type = engine === "mysql" ? "decimal(14,2)" : "numeric(14,2)";
      by("shipped_at").cur.nullable = k === "col-fail" ? false : true;
      by("currency").cur.def = engine === "mysql" ? "'EUR'" : "'EUR'::bpchar";
      by("meta").drop = true;
      rows.push({ orig: null, cur: { name: "notes", type: "text", nullable: true, def: "" }, drop: false });
    }
    if (k === "col-sqlite" || k === "col-sqlite-bad") {
      by("status").cur.name = "state";
      by("meta").drop = true;
      rows.push({ orig: null, cur: { name: "region", type: "TEXT", nullable: k !== "col-sqlite-bad", def: "" }, drop: false });
    }
    if (k === "col-type-filter") rows.push({ orig: null, cur: { name: "paid_at", type: "time", nullable: true, def: "" }, drop: false });
    if (k === "col-type-free") by("total").cur.type = "numeric(14,4)";
    if (k === "col-type-alias") rows.push({ orig: null, cur: { name: "visits", type: "int8", nullable: false, def: "0" }, drop: false });
    if (k === "col-type-unsigned") rows.push({ orig: null, cur: { name: "views", type: "unsig", nullable: false, def: "0" }, drop: false });
    strict = k === "col-strict"; failNext = k === "col-fail";
    tyClose(); draw(); render();
    // rows: put the first row back, then the state's edits
    closeEnum(false); $("tbody", rowsWrap).innerHTML = TB0;
    const fail = k.startsWith("save-error");
    firstRow().classList.toggle("row-fail", fail); failBar.hidden = !fail;
    saveMore.setAttribute("aria-expanded", String(k === "save-error-open")); saveMore.textContent = k === "save-error-open" ? "Hide details" : "Details"; $("#t-save-says").hidden = k !== "save-error-open";
    if (fail) {
      const [st, tot] = [firstRow().cells[enumCol], firstRow().cells[totalCol]];
      st.dataset.orig = st.textContent; st.textContent = "shipped"; st.classList.add("cell-edit");
      tot.textContent = "-12.00"; tot.classList.add("cell-edit");
      // a second, fine edit further down stays green
      const ok = $$("tbody tr", rowsWrap)[3].cells[enumCol]; ok.textContent = "refunded"; ok.classList.add("cell-edit");
      setTimeout(() => { (k === "save-error-away" ? $$("tbody tr", rowsWrap)[5] : firstRow()).cells[totalCol].click(); syncFail(); }, 0);
    } else setTimeout(syncFail, 0);
    if (k.startsWith("col-type")) setTimeout(() => {
      const name = { "col-type": "created_at", "col-type-free": "total", "col-type-mysql": "id" }[k];
      const i = name ? rows.findIndex((r) => r.orig?.name === name) : rows.length - 1;
      const inp = $(`.col-in[data-row="${i}"][data-f="type"]`);
      inp.focus(); tyOpen(inp);
      if (k !== "col-type" && k !== "col-type-mysql") { tyTyped = true; tyFill(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      setTimeout(tyPlace, 400); // the grid settles after the state redraw
    }, 0);
    if (k === "enum-pick") setTimeout(() => { const td = firstRow().cells[enumCol]; td.click(); openEnum(td); }, 0);
    if (["col-review", "col-strict", "col-fail", "col-mysql"].includes(k)) review();
    if (k === "col-fail") $("#col-form").requestSubmit();
  };

  // DDL (T28): Postgres's text is rebuilt from the catalog, MySQL's is SHOW CREATE TABLE's. Copy answers with the check
  // for 1.2 s (T01); Open in a console opens a new query tab holding the text, nothing run.
  const ddlToast = $("#ddl-toast");
  let ddlT;
  const ddlSay = (t) => { ddlToast.textContent = t; ddlToast.hidden = false; clearTimeout(ddlT); ddlT = setTimeout(() => { ddlToast.hidden = true; }, 2400); };
  const ddlCopy = $("#ddl-copy"), ddlCopyRest = ddlCopy.innerHTML;
  let copyT;
  function copied(on) {
    clearTimeout(copyT);
    ddlCopy.innerHTML = ddlCopyRest; ddlCopy.removeAttribute("data-copied"); ddlCopy.title = "Copy the DDL";
    if (!on) return;
    $("use", ddlCopy).setAttribute("href", "#i-check"); $("[data-cp-w]", ddlCopy).textContent = "Copied";
    ddlCopy.title = "Copied"; ddlCopy.setAttribute("data-copied", "");
  }
  ddlCopy.addEventListener("click", () => { copied(true); copyT = setTimeout(() => copied(false), 1200); });
  $("#ddl-console").addEventListener("click", () => ddlSay("Opened in Query 6. Nothing runs until you hit Run."));
  function ddlShow(k) {
    const my = engine === "mysql";
    $("#ddl-pg").hidden = my; $("#ddl-my").hidden = !my;
    $("#ddl-src").textContent = my ? "As MySQL's SHOW CREATE TABLE gives it, without the next AUTO_INCREMENT value." : "Rebuilt from the catalog: columns, keys, checks, indexes and comments.";
    copied(k === "ddl-copied");
    ddlToast.hidden = true;
    if (k === "ddl-console") ddlSay("Opened in Query 6. Nothing runs until you hit Run.");
  }
