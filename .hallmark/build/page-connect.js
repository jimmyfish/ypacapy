  // New connection: tabs, engine swaps the fields, URL and fields fill each other, the name is required.
  // Test and Save call Tauri commands in the app; the preview has no backend.
  const form = $("#connect-form"), line = $("#test-line"), test = $("#c-test"), name = $("#c-name"), help = $("#c-name-h");
  const f = (id) => $("#" + id);
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  function selectTab(k) {
    for (const t of tabs) {
      const on = t.id === "t-" + k;
      t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
      f(t.getAttribute("aria-controls")).hidden = !on;
    }
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => selectTab(t.id.slice(2)));
    t.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
      const n = tabs[(i + d + tabs.length) % tabs.length]; selectTab(n.id.slice(2)); n.focus();
    });
  });

  let urlOnly = false, cloud = false, auth = "basic", dyAuth = "profile", orBy = "service";
  const showFor = (sel, on) => document.querySelectorAll(`[data-for="${sel}"]`).forEach((el) => (el.hidden = !on));
  function layout() {
    const e = f("c-engine").value, dk = e === "duckdb", lite = e === "sqlite" || dk, mongo = e === "mongo", redis = e === "redis", el = e === "elasticsearch" || e === "opensearch", ms = e === "mssql", qd = e === "qdrant", ch = e === "clickhouse", ca = e === "cassandra", dy = e === "dynamodb", or = e === "oracle";
    // Cassandra has no URL format of its own, so URL only isn't offered and the URL row is gone
    if ((ca || dy) && urlOnly) { urlOnly = false; document.querySelectorAll("[data-type]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.type === "default"))); }
    // Qdrant has no users: an API key (or a JWT when RBAC is on) or nothing, so Password isn't offered
    if (qd && auth === "basic") { auth = "key"; document.querySelectorAll("[data-auth]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.auth === auth))); }
    // Cloud ID is Elastic's; OpenSearch falls back to host and port
    if (cloud && e !== "elasticsearch") { cloud = false; document.querySelectorAll("[data-type]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.type === "default"))); }
    showFor("sqlite", lite); showFor("server", !lite);
    // DuckDB: a file like SQLite's, plus Read only (its write lock) and whether extensions may be downloaded (Advanced)
    showFor("dk", dk); showFor("lite-only", e === "sqlite");
    f("c-file").placeholder = dk ? "~/data/funnels.duckdb" : "~/data/analytics.sqlite";
    f("c-none-ssl").textContent = `${dk ? "DuckDB" : "SQLite"} opens a file on this Mac. There is no network to secure.`; showFor("fields", !lite && !urlOnly && !cloud && !dy); showFor("db-fields", !lite && !urlOnly && !el && !qd && !dy);
    showFor("sql-server", !lite && !mongo && !redis && !el && !ms && !qd && !ch && !ca && !dy && !or); showFor("sql", !mongo && !redis && !el && !qd);
    // What to protect: a statement only its engines have, or one this engine lacks, is gone from the list
    $$("[data-only]").forEach((x) => { x.hidden ||= !x.dataset.only.split(" ").includes(e); });
    $$("[data-not]").forEach((x) => { x.hidden ||= x.dataset.not.split(" ").includes(e); });
    showFor("sql-only", !mongo && !redis && !el && !qd && !ch && !ca && !dy && !or); showFor("mongo", mongo); showFor("mongo-fields", mongo && !urlOnly);
    showFor("redis", redis); showFor("no-redis", !redis && !el && !qd); showFor("qd", qd); showFor("redis-fields", redis && !urlOnly);
    // Elasticsearch and OpenSearch: sign in with a password, an API key or nothing; Elastic Cloud by its Cloud ID
    // SQL Server: a named instance, a SQL login only, its own Encrypt choice and read-only intent
    showFor("ms", ms); showFor("ms-fields", ms && !urlOnly);
    // Oracle: host and port 1521, a service name (or a SID on old databases), its own TLS (TCPS) and Sign in as
    showFor("or", or); showFor("or-fields", or && !urlOnly);
    $$("[data-orby]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.orby === orBy)));
    f("c-or-db-h").textContent = orBy === "sid"
      ? "For an older database that has no service name. A pluggable database (12c and later) is reached by service name."
      : "Like ERPPDB1 or FREEPDB1: SERVICE_NAME in tnsnames.ora. On 12c and later each pluggable database has its own.";
    // CockroachDB: PostgreSQL's fields and SSL modes, plus a client certificate and key for a self-hosted secure cluster
    showFor("cr", e === "cockroach");
    // Supabase: PostgreSQL's fields and SSL modes; the line under Host says which way in it is (pooler or direct)
    showFor("sb", e === "supabase"); showFor("sb-fields", e === "supabase" && !urlOnly); sbHostHelp();
    // ClickHouse: over HTTP (8123, or 8443 with TLS), its own TLS choice; the database is where it starts, not a limit
    showFor("ch", ch); showFor("ch-fields", ch && !urlOnly);
    // Cassandra: contact point and port 9042, a keyspace to start in, the local datacenter, its own TLS choice
    showFor("ca", ca); showFor("ca-fields", ca); showFor("has-url", !ca && !dy);
    // DynamoDB: no host, user or URL. An AWS profile from ~/.aws or an access key, a region, and an Endpoint only for
    // DynamoDB Local or LocalStack; nothing to set on the TLS tab
    showFor("dy", dy); showFor("dy-profile", dy && dyAuth === "profile"); showFor("dy-keys", dy && dyAuth === "keys");
    // with URL only gone, Default would be the only choice: no Connection type row at all
    f("c-type-l").hidden = ca || dy || lite; f("c-type-l").nextElementSibling.hidden = ca || dy || lite;
    $('label[for="c-db"]').textContent = ca ? "Keyspace" : or ? (orBy === "sid" ? "SID" : "Service name") : "Database";
    showFor("el", el); showFor("es-only", e === "elasticsearch"); showFor("el-cloud", el && cloud); showFor("el-fields", el || qd); showFor("el-key", (el || qd) && auth === "key");
    $('[data-auth="basic"]').hidden = qd;
    f("c-apikey-h").textContent = qd ? "The cluster's API key, or a JWT when RBAC is on. ypacapy sends it in the api-key header. A read-only key works too: writes then fail at Qdrant." : "The encoded key, as Kibana shows it once. ypacapy sends it as ApiKey in the Authorization header.";
    const userOn = !(el || qd) || auth === "basic";
    [f("c-user"), $('label[for="c-user"]')].forEach((x) => { x.hidden = !userOn; });
    f("c-pass-row").hidden = lite || !userOn || dy;
    // the keychain line names what is kept there: a password, an API key, or nothing at all
    const kh = f("c-pass-h"); kh.hidden = lite || ((el || qd) && auth === "none") || (dy && dyAuth === "profile");
    kh.lastChild.textContent = dy ? "The secret access key and session token stay in the macOS login keychain on this Mac" : (el || qd) && auth === "key" ? "The API key stays in the macOS login keychain on this Mac" : "Passwords stay in the macOS login keychain on this Mac";
    // a Cloud ID stands in for the URL
    f("c-url").closest(".cx-grid").querySelectorAll('[for="c-url"], #c-url, #c-url-h').forEach((x) => { x.hidden = cloud; });
    f("c-url").closest(".cx-grid").hidden = cloud || ca || dy;
    // the engine field, its list and the badge follow the select, whoever set it (the list, the URL, a preview state)
    $$(".cxn-opt").forEach((o) => o.setAttribute("aria-selected", String(o.dataset.engine === e)));
    const cur = $(`.cxn-opt[data-engine="${e}"]`), eb = f("c-engine-btn");
    if (cur) {
      const glyph = cur.querySelector("svg");
      f("c-badge").replaceChildren(glyph.cloneNode(true)); eb.querySelector(".cxn-eng-glyph").replaceChildren(glyph.cloneNode(true));
      eb.querySelector(".cxn-eng-name").textContent = cur.dataset.name; eb.querySelector(".cxn-eng-fam").textContent = cur.closest("[data-family]").dataset.family;
    }
    f("c-user").placeholder = e === "supabase" ? "postgres.<project ref>" : "";
    f("c-host").placeholder = e === "supabase" ? "aws-0-<region>.pooler.supabase.com" : "";
    f("c-db").placeholder = or ? (orBy === "sid" ? "ORCL" : "ERPPDB1") : redis ? "0" : e === "supabase" ? "postgres" : e === "cockroach" ? "defaultdb" : ch ? "default" : ca ? "None" : "";
    // MongoDB: an SRV name has no port; the SSL tab is TLS
    const srv = mongo && f("c-srv").checked;
    [f("c-port"), $('label[for="c-port"]')].forEach((el) => { el.hidden = srv; });
    // no port: Host takes the whole row, so User stays on its own line
    f("c-host").classList.toggle("cx-full", srv);
    f("t-ssl").lastChild.textContent = mongo || redis || el || ms || qd || ch || ca || dy || or ? "TLS" : "SSL";
    // SQL Server has no URL of its own: the field is an ADO.NET connection string
    $('label[for="c-url"]').textContent = ms || or ? "Connection string" : "URL";
    f("c-url-h").textContent = or ? (urlOnly ? "An Easy Connect string (host:port/service) or a whole TNS descriptor, (DESCRIPTION=…). The password goes in the field above it." : "Editing the connection string fills in the settings above.") : ms ? (urlOnly ? "Paste the whole connection string. A Password in it moves to the keychain." : "Editing the connection string fills in the settings above.") : urlOnly ? "Paste the whole URL. The password goes in the field above it." : "Editing the URL fills in the settings above.";
  }
  // Supabase's three ways in, read from Host and Port: the Session pooler (5432 on *.pooler.supabase.com), the
  // Transaction pooler (6543 on the same host), or the direct host (db.<ref>.supabase.co, IPv6 only without the add-on)
  function sbHostHelp() {
    const h = f("c-host").value.trim(), p = f("c-port").value.trim(), el = f("c-sb-host-h");
    if (!el) return;
    el.textContent = /\.pooler\.supabase\.com$/.test(h)
      ? p === "6543"
        ? "Transaction pooler. ypacapy sends no prepared statements here, and each run can get another server connection, so a SET or a temp table doesn't last to the next run. Port 5432 on the same host is the Session pooler."
        : "Session pooler. Works on any network and keeps one server connection per ypacapy connection, like plain PostgreSQL."
      : /^db\.[a-z0-9]+\.supabase\.co$/.test(h)
        ? "Direct host. It has only an IPv6 address unless the project has the IPv4 add-on, so many networks can't reach it. The Session pooler works everywhere."
        : "Copy the host from the project's Connect button. The Session pooler works on any network.";
  }
  function setEngine(v) {
    f("c-engine").value = v;
    if (v === "supabase" && f("c-sslmode").value === "prefer") f("c-sslmode").value = "require";
    if (v !== "sqlite" && v !== "duckdb") f("c-port").value = { mysql: "3306", mariadb: "3306", mssql: "1433", oracle: f("c-otls").value === "off" ? "1521" : "2484", cockroach: "26257", clickhouse: f("c-ctls").value === "off" ? "8123" : "8443", cassandra: "9042", mongo: "27017", redis: "6379", elasticsearch: "9200", opensearch: "9200", qdrant: "6333" }[v] || "5432";
    f("c-engine").closest(".cx-driver").querySelector("use").setAttribute("href", v === "sqlite" || v === "duckdb" ? "#i-hard-drive" : "#i-server");
    layout(); toUrl();
  }
  function setType(t) {
    urlOnly = t === "url"; cloud = t === "cloud";
    document.querySelectorAll("[data-type]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.type === t)));
    layout();
  }
  document.querySelectorAll("[data-type]").forEach((b) => b.addEventListener("click", () => setType(b.dataset.type)));
  function setAuth(a) {
    auth = a;
    document.querySelectorAll("[data-auth]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.auth === a)));
    layout(); toUrl();
  }
  document.querySelectorAll("[data-auth]").forEach((b) => b.addEventListener("click", () => setAuth(b.dataset.auth)));
  function setDyAuth(a) {
    dyAuth = a;
    document.querySelectorAll("[data-dyauth]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dyauth === a)));
    // keys carry no region of their own, so the profile's choice goes
    const r = f("c-dyregion"); r.options[0].hidden = a === "keys"; if (a === "keys" && r.value === "profile") r.value = "ap-southeast-1";
    layout();
  }
  document.querySelectorAll("[data-dyauth]").forEach((b) => b.addEventListener("click", () => setDyAuth(b.dataset.dyauth)));
  f("c-engine").addEventListener("change", (e) => setEngine(e.target.value));
  // the engine picker: a field that opens a list grouped by family, with a filter on top.
  // The list sits at dialog level, so the scrolling panel doesn't clip it; it closes when the panel scrolls.
  const eBtn = f("c-engine-btn"), ePop = f("c-engine-pop"), eQ = f("c-engine-q"), eNone = f("c-engine-none");
  let manyEngines = false; // the "20 engines" preview state shows the made-up ones too
  const shown = () => $$(".cxn-opt").filter((o) => !o.hidden);
  function filterEng() {
    const q = eQ.value.trim().toLowerCase();
    $$(".cxn-opt").forEach((o) => { o.hidden = (o.hasAttribute("data-example") && !manyEngines) || (q !== "" && !`${o.dataset.k} ${o.closest("[data-family]").dataset.family.toLowerCase()}`.includes(q)); });
    $$(".cxn-eng-grp").forEach((g) => { g.hidden = !g.querySelector(".cxn-opt:not([hidden])"); });
    eNone.hidden = shown().length > 0;
  }
  // placed in layout coordinates (offsets, not rects), so the dialog's open animation can't skew it
  function placeEng() {
    const dlg = ePop.offsetParent; let x = 0, y = eBtn.offsetHeight + 6;
    for (let n = eBtn; n && n !== dlg; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    for (let n = eBtn.parentElement; n && n !== dlg; n = n.parentElement) { x -= n.scrollLeft; y -= n.scrollTop; }
    ePop.style.left = `${x}px`; ePop.style.top = `${y}px`; ePop.style.width = `${eBtn.offsetWidth}px`;
  }
  function openEng() {
    ePop.hidden = false; eBtn.setAttribute("aria-expanded", "true"); eQ.value = ""; filterEng(); placeEng();
    $('.cxn-opt[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); eQ.focus();
  }
  function closeEng(back) {
    if (ePop.hidden) return;
    ePop.hidden = true; eBtn.setAttribute("aria-expanded", "false"); if (back) eBtn.focus();
  }
  function pickEng(o) { if (o.hasAttribute("data-example")) return; setEngine(o.dataset.engine); closeEng(true); }
  eBtn.addEventListener("click", () => (ePop.hidden ? openEng() : closeEng(true)));
  eBtn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" && ePop.hidden) { e.preventDefault(); openEng(); } });
  eQ.addEventListener("input", filterEng);
  // in the filter: Down goes into the list, Enter takes the first match
  eQ.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); shown()[0]?.focus(); }
    if (e.key === "Enter") { e.preventDefault(); const o = shown().find((x) => !x.hasAttribute("data-example")); if (o) pickEng(o); }
  });
  $$(".cxn-opt").forEach((o) => {
    o.addEventListener("click", () => pickEng(o));
    // arrows walk the visible options in reading order; Up from the first goes back to the filter
    o.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
      e.preventDefault(); const l = shown(), i = l.indexOf(o) + d;
      if (i < 0) eQ.focus(); else l[Math.min(i, l.length - 1)].focus();
    });
  });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !ePop.hidden) { e.stopPropagation(); closeEng(true); } }, true);
  document.addEventListener("mousedown", (e) => { if (!ePop.hidden && !ePop.contains(e.target) && !eBtn.contains(e.target)) closeEng(false); });
  f("p-general").addEventListener("scroll", () => closeEng(false));
  window.addEventListener("resize", () => { if (!ePop.hidden) placeEng(); });
  f("c-color").addEventListener("change", (e) => {
    f("c-color").closest(".cx-color").style.setProperty("--fg", `var(--proj-${e.target.value}-fg)`);
    f("c-badge").style.setProperty("--fg", `var(--proj-${e.target.value}-fg)`); f("c-badge").style.setProperty("--bg", `var(--proj-${e.target.value}-bg)`);
  });

  // fields to URL, and URL back to fields; a password typed into the URL moves to the keychain field
  const SCHEME = { postgres: "postgresql", mysql: "mysql", mariadb: "mariadb", cockroach: "postgresql", supabase: "postgresql" };
  const crQs = () => [["sslmode", f("c-sslmode").value === "prefer" ? "" : f("c-sslmode").value]].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("&");
  // MongoDB: mongodb:// or mongodb+srv://; auth database, replica set and read preference ride in the query string
  function mongoUrl() {
    const srv = f("c-srv").checked, u = f("c-user").value, h = f("c-host").value, p = f("c-port").value, d = f("c-db").value;
    const qs = [["authSource", f("c-authdb").value], ["replicaSet", f("c-rs").value], ["readPreference", f("c-readpref").value === "primary" ? "" : f("c-readpref").value]].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("&");
    return `mongodb${srv ? "+srv" : ""}://${u ? u + "@" : ""}${h}${p && !srv && !h.includes(",") ? ":" + p : ""}/${d}${qs ? "?" + qs : ""}`;
  }
  // Redis: redis:// or rediss:// (TLS on); the database is the number after the slash
  const redisUrl = () => {
    const u = f("c-user").value, h = f("c-host").value, p = f("c-port").value, d = f("c-db").value;
    return `redis${f("c-rtls").value === "off" ? "" : "s"}://${u ? u + "@" : ""}${h}${p ? ":" + p : ""}${d ? "/" + d : ""}`;
  };
  // Elasticsearch and OpenSearch: http or https (TLS), the path prefix after the port; an API key never goes in it
  const elUrl = () => {
    const u = auth === "basic" ? f("c-user").value : "", h = f("c-host").value, p = f("c-port").value, pre = f("c-prefix").value.replace(/\/+$/, "");
    return `http${f("c-etls").value === "off" ? "" : "s"}://${u ? u + "@" : ""}${h}${p ? ":" + p : ""}${pre && pre !== "/" ? (pre.startsWith("/") ? pre : "/" + pre) : ""}`;
  };
  // Qdrant: http or https (TLS) to the REST port, 6333; the API key never goes in it
  const qdUrl = () => { const h = f("c-host").value, p = f("c-port").value; return `http${f("c-qtls").value === "off" ? "" : "s"}://${h}${p ? ":" + p : ""}`; };
  // ClickHouse: http or https (TLS) to the HTTP port; the database rides as ?database=, as ClickHouse's HTTP interface takes it
  const chUrl = () => { const u = f("c-user").value, h = f("c-host").value, p = f("c-port").value, d = f("c-db").value; return `http${f("c-ctls").value === "off" ? "" : "s"}://${u ? u + "@" : ""}${h}${p ? ":" + p : ""}/${d ? "?database=" + d : ""}`; };
  // SQL Server: an ADO.NET connection string; a named instance goes after a backslash, a port after a comma
  const msUrl = () => {
    const h = f("c-host").value, p = f("c-port").value, i = f("c-inst").value.trim(), t = f("c-mtls").value;
    const server = `Server=tcp:${h}${i ? "\\" + i : ""}${p ? "," + p : ""}`;
    return [server, f("c-db").value && `Database=${f("c-db").value}`, f("c-user").value && `User Id=${f("c-user").value}`, `Encrypt=${t === "off" ? "False" : "True"}`, t === "insecure" && "TrustServerCertificate=True", f("c-ro").checked && "ApplicationIntent=ReadOnly"].filter(Boolean).join(";");
  };
  // Oracle: Easy Connect (host:port/service, tcps:// for TLS); a SID has no Easy Connect form, so it's a TNS descriptor
  const orUrl = () => {
    const h = f("c-host").value, p = f("c-port").value, d = f("c-db").value, tls = f("c-otls").value !== "off";
    if (orBy === "sid") return `(DESCRIPTION=(ADDRESS=(PROTOCOL=${tls ? "TCPS" : "TCP"})(HOST=${h})(PORT=${p || "1521"}))(CONNECT_DATA=(SID=${d})))`;
    return `${tls ? "tcps://" : ""}${h}${p ? ":" + p : ""}/${d}`;
  };
  function toUrl() {
    const e = f("c-engine").value;
    if (e === "oracle") { f("c-url").value = orUrl(); return; }
    if (e === "mssql") { f("c-url").value = msUrl(); return; }
    if (e === "elasticsearch" || e === "opensearch") { f("c-url").value = elUrl(); return; }
    if (e === "qdrant") { f("c-url").value = qdUrl(); return; }
    if (e === "clickhouse") { f("c-url").value = chUrl(); return; }
    if (e === "cassandra" || e === "dynamodb") { f("c-url").value = ""; return; }
    if (e === "redis") { f("c-url").value = redisUrl(); return; }
    if (e === "sqlite") { f("c-url").value = "sqlite:" + (f("c-file").value || ""); return; }
    if (e === "duckdb") { f("c-url").value = "duckdb:" + (f("c-file").value || "") + (f("c-dkro").checked ? "?access_mode=read_only" : ""); return; }
    if (e === "mongo") { f("c-url").value = mongoUrl(); return; }
    const u = f("c-user").value, h = f("c-host").value, p = f("c-port").value, d = f("c-db").value;
    const qs = e === "cockroach" || e === "supabase" ? crQs() : "";
    f("c-url").value = `${SCHEME[e]}://${u ? u + "@" : ""}${h}${p ? ":" + p : ""}${d ? "/" + d : ""}${qs ? "?" + qs : ""}`;
  }
  function fromUrl() {
    const v = f("c-url").value.trim();
    // Oracle: a TNS descriptor, or Easy Connect ([tcps://]host[:port]/service) while Oracle is the engine
    const oDesc = /^\(\s*DESCRIPTION\s*=/i.test(v), oEz = (f("c-engine").value === "oracle" || /^tcps?:\/\//i.test(v)) && v.match(/^(tcps?:\/\/)?([^:/\s]+)(?::(\d+))?\/([\w.$#-]+)$/i);
    if (oDesc || oEz) {
      if (f("c-engine").value !== "oracle") { f("c-engine").value = "oracle"; }
      const kv = (k) => (v.match(new RegExp(`\\(\\s*${k}\\s*=\\s*([^)]+)\\)`, "i")) || [])[1]?.trim() || "";
      if (oDesc) {
        const sid = kv("SID");
        orBy = sid ? "sid" : "service";
        f("c-host").value = kv("HOST"); f("c-port").value = kv("PORT") || "1521"; f("c-db").value = sid || kv("SERVICE_NAME");
        f("c-otls").value = /^tcps$/i.test(kv("PROTOCOL")) ? "on" : "off";
      } else {
        orBy = "service";
        f("c-host").value = oEz[2]; f("c-port").value = oEz[3] || (/^tcps/i.test(oEz[1] || "") ? "2484" : "1521"); f("c-db").value = oEz[4];
        f("c-otls").value = /^tcps/i.test(oEz[1] || "") ? "on" : "off";
      }
      layout();
      if (oDesc) f("c-url-h").textContent = "ypacapy connects with this descriptor as written, so its retry and security settings stay. Host, Port and the service above are read from it.";
      return;
    }
    // key=value;key=value with a Server or Data Source key: SQL Server's connection string
    if (/(^|;)\s*(server|data source|address)\s*=/i.test(v)) {
      if (f("c-engine").value !== "mssql") { f("c-engine").value = "mssql"; layout(); }
      const kv = Object.fromEntries(v.split(";").map((x) => x.split("=")).filter((x) => x.length > 1).map(([k, ...r]) => [k.trim().toLowerCase(), r.join("=").trim()]));
      const sv = (kv.server || kv["data source"] || kv.address || "").replace(/^tcp:/i, "").match(/^([^\\,]*)(?:\\([^,]*))?(?:,(\d+))?$/) || [];
      f("c-host").value = sv[1] || ""; f("c-inst").value = sv[2] || ""; f("c-port").value = sv[3] || (sv[2] ? "" : "1433");
      f("c-db").value = kv.database || kv["initial catalog"] || ""; f("c-user").value = kv["user id"] || kv.uid || kv.user || "";
      const enc = (kv.encrypt || "true").toLowerCase(), trust = (kv.trustservercertificate || "").toLowerCase() === "true";
      f("c-mtls").value = ["false", "no", "optional"].includes(enc) ? "off" : trust ? "insecure" : "on";
      f("c-ro").checked = (kv.applicationintent || "").toLowerCase() === "readonly";
      if (kv.password || kv.pwd) { f("c-pass").value = kv.password || kv.pwd; toUrl(); }
      return;
    }
    if (/^duckdb:/.test(v)) { if (f("c-engine").value !== "duckdb") setEngine("duckdb"); const [file, qs] = v.slice(7).split("?"); f("c-file").value = file; f("c-dkro").checked = new URLSearchParams(qs || "").get("access_mode") === "read_only"; return; }
    if (/^sqlite:/.test(v)) { if (f("c-engine").value !== "sqlite") setEngine("sqlite"); f("c-file").value = v.slice(7); return; }
    // a seed list (h1:27017,h2:27017) stays whole in Host
    const mg = v.match(/^mongodb(\+srv)?:\/\/(?:([^@/:]*)(?::([^@]*))?@)?([^/?]*)(?:\/([^?]*))?(?:\?(.*))?$/);
    if (mg) {
      if (f("c-engine").value !== "mongo") { f("c-engine").value = "mongo"; }
      f("c-srv").checked = !!mg[1];
      const hosts = mg[4] || "", one = !hosts.includes(",") && hosts.match(/^(.*?)(?::(\d+))?$/);
      f("c-host").value = one ? one[1] : hosts; f("c-port").value = one && one[2] ? one[2] : mg[1] ? "" : "27017";
      f("c-user").value = mg[2] || ""; f("c-db").value = mg[5] || "";
      const qs = new URLSearchParams(mg[6] || "");
      f("c-authdb").value = qs.get("authSource") || ""; f("c-rs").value = qs.get("replicaSet") || ""; f("c-readpref").value = qs.get("readPreference") || "primary";
      layout();
      if (mg[3]) { f("c-pass").value = decodeURIComponent(mg[3]); toUrl(); }
      return;
    }
    const rd = v.match(/^redis(s)?:\/\/(?:([^@/:]*)(?::([^@]*))?@)?([^:/?]*)(?::(\d+))?(?:\/(\d*))?/);
    if (rd) {
      if (f("c-engine").value !== "redis") { f("c-engine").value = "redis"; layout(); }
      f("c-rtls").value = rd[1] ? (f("c-rtls").value === "off" ? "on" : f("c-rtls").value) : "off";
      f("c-user").value = rd[2] || ""; f("c-host").value = rd[4] || ""; f("c-port").value = rd[5] || "6379"; f("c-db").value = rd[6] || "0";
      if (rd[3]) { f("c-pass").value = decodeURIComponent(rd[3]); toUrl(); }
      return;
    }
    const hp = v.match(/^http(s)?:\/\/(?:([^@/:]*)(?::([^@]*))?@)?([^:/?]*)(?::(\d+))?(\/[^?]*)?/);
    // ClickHouse's HTTP ports (8123, 8443), or a ClickHouse Cloud host, read as ClickHouse
    if (hp && (f("c-engine").value === "clickhouse" || ["8123", "8443"].includes(hp[5]) || /\.clickhouse\.cloud$/.test(hp[4] || ""))) {
      if (f("c-engine").value !== "clickhouse") { f("c-engine").value = "clickhouse"; layout(); }
      f("c-ctls").value = hp[1] ? (f("c-ctls").value === "off" ? "on" : f("c-ctls").value) : "off";
      f("c-user").value = hp[2] || ""; f("c-host").value = hp[4] || ""; f("c-port").value = hp[5] || (hp[1] ? "8443" : "8123");
      f("c-db").value = new URLSearchParams((v.split("?")[1] || "")).get("database") || "";
      if (hp[3]) { f("c-pass").value = decodeURIComponent(hp[3]); toUrl(); }
      return;
    }
    // Qdrant's REST port (6333), or a Qdrant Cloud host, reads as Qdrant; any other http URL as Elasticsearch
    if (hp && (f("c-engine").value === "qdrant" || hp[5] === "6333" || /\.cloud\.qdrant\.io$/.test(hp[4] || ""))) {
      if (f("c-engine").value !== "qdrant") { f("c-engine").value = "qdrant"; layout(); }
      f("c-qtls").value = hp[1] ? (f("c-qtls").value === "off" ? "on" : f("c-qtls").value) : "off";
      f("c-host").value = hp[4] || ""; f("c-port").value = hp[5] || "6333";
      return;
    }
    if (hp) {
      if (!["elasticsearch", "opensearch"].includes(f("c-engine").value)) { f("c-engine").value = "elasticsearch"; layout(); }
      f("c-etls").value = hp[1] ? (f("c-etls").value === "off" ? "on" : f("c-etls").value) : "off";
      f("c-user").value = hp[2] || ""; f("c-host").value = hp[4] || ""; f("c-port").value = hp[5] || (hp[1] ? "443" : "80"); f("c-prefix").value = hp[6] && hp[6] !== "/" ? hp[6] : "";
      if (hp[3]) { f("c-pass").value = decodeURIComponent(hp[3]); toUrl(); }
      return;
    }
    const m = v.match(/^(postgres(?:ql)?|mysql|mariadb|cockroachdb):\/\/(?:([^@/:]*)(?::([^@]*))?@)?([^:/?]*)(?::(\d+))?(?:\/([^?]*))?(?:\?(.*))?/);
    if (!m) return;
    // mysql:// and mariadb:// are one wire protocol; the scheme only says which name to show
    const my = m[1] === "mysql" || m[1] === "mariadb";
    const crdb = m[1] === "cockroachdb" || (!my && (m[5] === "26257" || /\.cockroachlabs\.cloud$/.test(m[4] || "")));
    // a Supabase host (a pooler or db.<ref>.supabase.co), as the project's Connect button gives it, reads as Supabase
    const sb = !my && !crdb && /\.supabase\.(co|com)$/.test(m[4] || "");
    const eng = my ? m[1] : crdb ? "cockroach" : sb ? "supabase" : "postgres";
    if (!my) { const qs = new URLSearchParams(m[7] || ""); f("c-sslmode").value = qs.get("sslmode") || (sb ? "require" : "prefer"); f("c-ca").value = qs.get("sslrootcert") || ""; f("c-crcert").value = qs.get("sslcert") || ""; f("c-crkey").value = qs.get("sslkey") || ""; }
    if (f("c-engine").value !== eng) { f("c-engine").value = eng; layout(); }
    f("c-user").value = m[2] || ""; f("c-host").value = m[4] || ""; f("c-port").value = m[5] || ""; f("c-db").value = m[6] || "";
    sbHostHelp();
    // Supabase's Connect string carries a [YOUR-PASSWORD] placeholder: it's not a password, so it isn't kept
    if (m[3] === "[YOUR-PASSWORD]") { f("c-pass").value = ""; toUrl(); setLine("sbpw"); return; }
    if (m[3]) { f("c-pass").value = decodeURIComponent(m[3]); toUrl(); }
  }
  ["c-host", "c-port", "c-user", "c-db", "c-file", "c-authdb", "c-rs", "c-inst"].forEach((id) => f(id).addEventListener("input", toUrl));
  ["c-host", "c-port"].forEach((id) => f(id).addEventListener("input", sbHostHelp));
  f("c-dkro").addEventListener("change", toUrl);
  ["c-mtls", "c-ro", "c-sslmode"].forEach((id) => f(id).addEventListener("change", toUrl));
  f("c-otls").addEventListener("change", () => { const p = f("c-port"), off = f("c-otls").value === "off"; if (p.value === (off ? "2484" : "1521")) p.value = off ? "1521" : "2484"; toUrl(); });
  $$("[data-orby]").forEach((b) => b.addEventListener("click", () => { orBy = b.dataset.orby; layout(); toUrl(); }));
    f("c-prefix").addEventListener("input", toUrl);
  // ClickHouse: TLS on or off moves the port between 8123 and 8443 when it's still the other default
  f("c-ctls").addEventListener("change", () => { const p = f("c-port"), off = f("c-ctls").value === "off"; if (p.value === (off ? "8443" : "8123")) p.value = off ? "8123" : "8443"; toUrl(); });
  ["c-srv", "c-readpref", "c-rtls", "c-etls", "c-qtls"].forEach((id) => f(id).addEventListener("change", () => { layout(); toUrl(); }));
  f("c-url").addEventListener("input", fromUrl);
  f("c-url").addEventListener("change", fromUrl);

  function validate() {
    const bad = !name.value.trim();
    name.setAttribute("aria-invalid", String(bad));
    help.classList.toggle("err", bad);
    help.textContent = bad ? "Give the connection a name so you can find it again" : "";
    return !bad;
  }
  name.addEventListener("blur", () => { if (name.dataset.touched) validate(); });
  name.addEventListener("input", () => { name.dataset.touched = "1"; if (name.getAttribute("aria-invalid") === "true") validate(); });
  // while a test runs the form is locked: every field turns into a placeholder and takes no input, so what's tested
  // is what was typed. The tabs still switch (look, don't touch); Save waits; Stop test and Cancel still work
  const saves = [...form.querySelectorAll('.cx-foot [value="save"], .cx-foot [value="connect"]')];
  function lock(on) {
    form.toggleAttribute("data-testing", on); form.setAttribute("aria-busy", String(on));
    form.querySelectorAll(".cxn-id, .cx-panel").forEach((el) => { el.inert = on; });
    saves.forEach((b) => { b.disabled = on; });
  }
  function setLine(kind, text) {
    lock(kind === "testing");
    // while a test runs, its button is Stop test: a host that never answers can be given up on before the timeout
    test.removeAttribute("aria-busy"); test.disabled = false; line.className = "test-line"; line.hidden = !kind && !text; line.title = "";
    test.textContent = kind === "testing" ? "Stop test" : "Test connection";
    test.toggleAttribute("data-stop", kind === "testing");
    const mongo = f("c-engine").value === "mongo", redis = f("c-engine").value === "redis", os = f("c-engine").value === "opensearch", el = os || f("c-engine").value === "elasticsearch", ms = f("c-engine").value === "mssql", qd = f("c-engine").value === "qdrant", cr = f("c-engine").value === "cockroach", ch = f("c-engine").value === "clickhouse", ca = f("c-engine").value === "cassandra", dy = f("c-engine").value === "dynamodb", md = f("c-engine").value === "mariadb", sb = f("c-engine").value === "supabase", or = f("c-engine").value === "oracle";
    const sbHost = f("c-host").value, sbWay = /\.pooler\.supabase\.com$/.test(sbHost) ? (f("c-port").value === "6543" ? "Transaction pooler" : "Session pooler") : "direct";
    if (kind === "stopped") { line.textContent = "Stopped the test. Nothing was saved."; return; }
    // DuckDB: Test opens the file the way Connect will (read only or not) and closes it again, so the lock is let go
    const dk = f("c-engine").value === "duckdb", dkFile = f("c-file").value, ok = '<svg aria-hidden="true" class="ico"><use href="#i-circle-check"/></svg>', warn = '<svg aria-hidden="true" class="ico"><use href="#i-triangle-alert"/></svg>';
    if (dk && kind === "testing") { test.setAttribute("aria-busy", "true"); line.innerHTML = `<span class="spinner"></span>Opening ${dkFile}`; return; }
    if (dk && kind === "ok") { line.classList.add("ok"); line.innerHTML = ok + (f("c-dkro").checked ? "Opened read only in 4&nbsp;ms: DuckDB v2.0.1, 5 tables and 2 views in main" : "Opened in 5&nbsp;ms: DuckDB v2.0.1, 5 tables and 2 views in main"); return; }
    // no file there: nothing wrong, Connect makes one; read only can't, so that one's a fail
    if (kind === "dk-new") { line.classList.add("warn"); line.innerHTML = `${warn}There's no file at ${dkFile} yet. Connect makes an empty DuckDB database there.`; return; }
    // another program holds the write lock: DuckDB names it, ypacapy says what to do
    if (kind === "dk-locked") { line.classList.add("fail"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-circle-alert"/></svg>python3.12 (PID 41207) has funnels.duckdb open to write, and DuckDB lets only one program in while it does. Close it there and test again.'; line.title = `IO Error: Could not set lock on file "/Users/rina/data/funnels.duckdb": Conflicting lock is held in /opt/homebrew/bin/python3.12 (PID 41207) by user rina.`; return; }
    // the file starts with SQLite's header: ypacapy says so and offers the SQLite engine
    if (kind === "dk-sqlite") { line.classList.add("warn"); line.innerHTML = `${warn}That's an SQLite file, not DuckDB. <button type="button" class="link" id="c-swap">Switch to SQLite</button>`; $("#c-swap").addEventListener("click", () => { setEngine("sqlite"); setLine("ok"); }); return; }
    // DynamoDB: Test signs in (STS GetCallerIdentity), then lists the region's tables. It says who you are, and where
    const dyEnd = f("c-dyend").value.trim(), dyRegion = f("c-dyregion").value === "profile" ? "ap-southeast-1" : f("c-dyregion").value;
    if (dy && kind === "testing") { test.setAttribute("aria-busy", "true"); line.innerHTML = `<span class="spinner"></span>${dyEnd ? `Connecting to ${dyEnd}` : `Signing in with ${dyAuth === "profile" ? f("c-dyprof").value : "the access key"}, in ${dyRegion}`}`; return; }
    if (dy && kind === "ok") { line.classList.add("ok"); line.innerHTML = ok + (dyEnd ? "Connected to DynamoDB Local 3.1.0 at localhost:8000 in 4&nbsp;ms. 2 tables" : `Signed in as role DataOps in account 123456789012, through ${f("c-dyprof").value}. 6 tables in ${dyRegion}, in 184&nbsp;ms`); return; }
    if (dy && kind === "fail") { line.classList.add("fail"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-circle-alert"/></svg>' + "AWS doesn't know this access key: UnrecognizedClientException, the security token included in the request is invalid. Check the key ID and secret, and the session token if the key starts with ASIA."; line.title = line.textContent; return; }
    if (kind === "dysso") { line.classList.add("fail"); line.innerHTML = `<svg aria-hidden="true" class="ico"><use href="#i-circle-alert"/></svg>The SSO sign-in for ${f("c-dyprof").value} has expired. Run aws sso login --profile ${f("c-dyprof").value} in a terminal, then test again. <button type="button" class="link" id="c-dycopy">Copy the command</button>`; $("#c-dycopy").addEventListener("click", (e) => { e.currentTarget.textContent = "Copied"; }); return; }
    if (kind === "dydenied") { line.classList.add("warn"); line.innerHTML = `${warn}Signed in as role analytics-readonly, but it can't list tables (dynamodb:ListTables isn't allowed). The tree stays empty. A table you name in a query still works if the role can read it.`; return; }
    if (kind === "testing") { test.setAttribute("aria-busy", "true"); line.innerHTML = `<span class="spinner"></span>Connecting to ${mongo ? f("c-host").value : redis || el || qd ? `${f("c-host").value}:${f("c-port").value}` : ms ? (f("c-inst").value ? `${f("c-host").value}\\${f("c-inst").value}, asking SQL Server Browser for its port` : `${f("c-host").value}:${f("c-port").value}`) : or ? `${f("c-host").value}:${f("c-port").value}, ${orBy === "sid" ? "SID" : "service"} ${f("c-db").value}` : cr || ch || ca || md || sb ? `${f("c-host").value}:${f("c-port").value}` : "localhost:5432"}`; }
    else if (kind === "ok") { line.classList.add("ok"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-circle-check"/></svg>' + (or ? (f("c-host").value === "localhost" ? "Connected to Oracle AI Database 26ai Free (23.26.0.0.0) in 7&nbsp;ms. Signed in as FINANCE" : `Connected to Oracle Database 19c Enterprise Edition (19.27.0.0.0) in 31&nbsp;ms. Signed in as ${f("c-user").value.toUpperCase()}${f("c-orpriv").value !== "normal" ? `, as ${f("c-orpriv").value.toUpperCase()}` : ""}`) : sb ? `Connected to PostgreSQL 17.6 on Supabase, ${sbWay}, in ${sbWay === "direct" ? 22 : sbWay === "Session pooler" ? 38 : 41}&nbsp;ms` : md ? "Connected to MariaDB 11.8.3 in 6&nbsp;ms" : ca ? (f("c-host").value === "localhost" ? "Connected to Cassandra 5.0.6, cluster Test Cluster, datacenter datacenter1 (1 node), in 4&nbsp;ms" : "Connected to Cassandra 5.0.6, cluster shop_ring, datacenter ap-southeast-1 (3 nodes), in 11&nbsp;ms") : ch ? (f("c-host").value === "localhost" ? "Connected to ClickHouse 25.8.9.20 in 3&nbsp;ms" : "Connected to ClickHouse 25.8.9.20 in 52&nbsp;ms") : cr ? (f("c-host").value === "localhost" ? "Connected to CockroachDB v26.4.2 in 4&nbsp;ms" : "Connected to CockroachDB v26.4.2 in 41&nbsp;ms") : qd ? (f("c-host").value === "localhost" ? "Connected to Qdrant 1.16.2 in 3&nbsp;ms. 2 collections" : "Connected to Qdrant 1.16.2, 3 peers, in 38&nbsp;ms. 4 collections") : ms ? "Connected to SQL Server 2022 (16.0.4135.4), Standard Edition, in 21&nbsp;ms. The login opened erp" : os ? "Connected to OpenSearch 2.17.0, cluster audit (green, 1 node), in 6&nbsp;ms" : el ? "Connected to Elasticsearch 8.15.1, cluster logs-prod (green, 3 nodes), in 64&nbsp;ms" : mongo ? "Connected to MongoDB 7.0.14, replica set atlas-x1y2z-shard-0 (3 hosts), in 112&nbsp;ms" : redis ? "Connected to Redis 7.1.0, a primary with 1 replica, in 9&nbsp;ms. db0 holds 1,204,331 keys" : "Connected to PostgreSQL 16.4 in 14&nbsp;ms"); }
    else if (kind === "fail") { line.classList.add("fail"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-circle-alert"/></svg>' + (or ? "ORA-01017: invalid username/password; logon denied. If the password is right, the user may still have only an old 10G password version, which ypacapy can't sign in with. A DBA resetting the password fixes it." : sb ? `password authentication failed for user "${f("c-user").value}". It's the database password, set under the project's Database settings, not your Supabase sign-in.` : ca ? "Authentication error on host 10.0.4.31:9042: Provided username ops and/or password are incorrect" : ch ? "Code: 516. DB::Exception: ops: Authentication failed: password is incorrect, or there is no user with such name. (AUTHENTICATION_FAILED)" : cr ? 'password authentication failed for user ops' : qd ? "401 Unauthorized: Invalid api-key" : ms ? "Msg 18456, Level 14, State 1: Login failed for user 'ops'." : el ? "401 security_exception: unable to authenticate user [ops] for REST request [/]" : mongo ? "AuthenticationFailed: user ops was not found in auth database admin, or the password is wrong" : redis ? "WRONGPASS invalid username-password pair or user is disabled." : 'password authentication failed for user "ops"'); line.title = line.textContent; }
    // ClickHouse's native port answers HTTP with a pointer to 8123; ypacapy says what that means and offers the HTTP port
    else if (kind === "native") { line.classList.add("warn"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-triangle-alert"/></svg>9000 is ClickHouse\'s native port. ypacapy uses HTTP: 8123, or 8443 with TLS. <button type="button" class="link" id="c-http">Use 8123</button>'; $("#c-http").addEventListener("click", () => { f("c-port").value = "8123"; toUrl(); setLine("ok"); }); }
    // Cassandra: a datacenter name that isn't in the cluster leaves the driver no nodes to use; ypacapy names the ones there are
    else if (kind === "dc") { line.classList.add("warn"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-triangle-alert"/></svg>There\'s no datacenter dc1 in shop_ring. It has ap-southeast-1 and ap-southeast-3. <button type="button" class="link" id="c-dcfix">Use ap-southeast-1</button>'; $("#c-dcfix").addEventListener("click", () => { f("c-dc").value = "ap-southeast-1"; setLine("ok"); }); }
    // MySQL picked, MariaDB answered (or the other way): nothing is wrong, the driver is the same. The line passes and
    // offers the right name, so the connection shows the icon and name of what it really is
    else if (kind === "maria") { line.classList.add("ok"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-circle-check"/></svg>Connected in 6&nbsp;ms. It\'s MariaDB 11.8.3, not MySQL, and that\'s fine: same driver. <button type="button" class="link" id="c-swap">Call it MariaDB</button>'; $("#c-swap").addEventListener("click", () => { setEngine("mariadb"); setLine("ok"); }); }
    // Supabase's direct host is IPv6 only without the IPv4 add-on; ypacapy says so and points to the Session pooler
    else if (kind === "sbdirect") { line.classList.add("fail"); line.innerHTML = `<svg aria-hidden="true" class="ico"><use href="#i-circle-alert"/></svg>${sbHost} has only an IPv6 address, and this network can't reach IPv6. Use the Session pooler: copy its string from the project's Connect button and paste it in URL.`; line.title = "error communicating with database: Network is unreachable (os error 51)"; }
    // Oracle: the listener doesn't know that service name. Old databases are reached by SID, so ypacapy offers it
    else if (kind === "or12514") { line.classList.add("warn"); const d = f("c-db").value; line.innerHTML = `${warn}ORA-12514: the listener at ${f("c-host").value}:${f("c-port").value} doesn't know a service called ${d}. If ${d} is a SID, connect by SID. <button type="button" class="link" id="c-orsid">Connect by SID</button>`; $("#c-orsid").addEventListener("click", () => { orBy = "sid"; layout(); toUrl(); setLine("ok"); }); }
    else if (kind === "sbpw") { line.classList.add("warn"); line.innerHTML = `${warn}The URL still says [YOUR-PASSWORD]. Type the database password in Password, and ypacapy keeps it in the keychain.`; }
    // PostgreSQL picked, the host is Supabase's: the same driver, so the line passes and offers the right name
    else if (kind === "supa") { line.classList.add("ok"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-circle-check"/></svg>Connected in 38&nbsp;ms. It\'s a Supabase project, and that\'s fine: same driver. <button type="button" class="link" id="c-swap">Call it Supabase</button>'; $("#c-swap").addEventListener("click", () => { setEngine("supabase"); setLine("ok"); }); }
    else if (kind === "mismatch") { line.classList.add("warn"); line.innerHTML = '<svg aria-hidden="true" class="ico"><use href="#i-triangle-alert"/></svg>Connected, but it\'s OpenSearch 2.17.0, not Elasticsearch. <button type="button" class="link" id="c-swap">Switch to OpenSearch</button>'; $("#c-swap").addEventListener("click", () => { setEngine("opensearch"); f("c-port").value = "9200"; setLine("ok"); }); }
    else { line.textContent = text || ""; line.title = line.textContent; }
  }
  // Password eye: there only while the field holds something typed (or pasted, or moved over from a URL) in this
  // dialog. An edit starts empty, Unchanged, so the keychain's password is never on show; emptying the field hides it again
  const pass = f("c-pass"), eye = f("c-pass-eye");
  function showPass(on) {
    pass.type = on ? "text" : "password"; eye.setAttribute("aria-pressed", String(on));
    eye.setAttribute("aria-label", on ? "Hide password" : "Show password");
    eye.querySelector("use").setAttribute("href", on ? "#i-eye-off" : "#i-eye");
  }
  function syncEye() { eye.hidden = !pass.value; if (!pass.value) showPass(false); }
  eye.addEventListener("click", () => { showPass(pass.type === "password"); pass.focus(); });
  form.addEventListener("input", syncEye);
  let testTimer;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    // Stop test: the app drops the attempt (cancel_query on the test's id); nothing was saved
    if (e.submitter === test && test.hasAttribute("data-stop")) { clearTimeout(testTimer); setLine("stopped"); test.focus(); return; }
    if (!validate()) { selectTab("general"); name.focus(); return; }
    setLine("testing");
    // a slow host here, so Stop test can be tried
    testTimer = setTimeout(() => setLine("", `Not sent: the preview has no backend; the app calls ${e.submitter.value === "save" ? "save_connection" : "test_connection"} here`), e.submitter === test ? 6000 : 600);
  });

  // Security level: None, Low (confirm) or Strict (passphrase). Strict needs a passphrase, set in Settings › Security;
  // Touch ID and Stay unlocked for belong to Strict; the statements list to Low and Strict
  let passSet = true;
  const LEVEL_DESC = { none: "Every statement runs", low: "Confirm the statements below", strict: "Passphrase for the statements below" };
  const renderPass = () => {
    const sel = f("c-level"), strictOpt = $('option[value="strict"]', sel);
    strictOpt.disabled = !passSet;
    strictOpt.textContent = passSet ? "Strict" : "Strict (needs a passphrase, in Settings)";
    if (!passSet && sel.value === "strict") sel.value = "low";
    sel.dispatchEvent(new Event("change"));
  };
  const openSub = (k) => {
    $$("[data-sub]").forEach((d) => { d.hidden = d.dataset.sub !== k; });
    const d = $(`[data-sub="${k}"]`); if (!d) return;
    $("form", d).reset(); $("[data-sub-err]", d).textContent = "";
    $$("input", d).forEach((i) => i.removeAttribute("aria-invalid"));
    $("input", d).focus();
  };
  const closeSub = () => $$("[data-sub]").forEach((d) => { d.hidden = true; });
  $$("[data-open-sub]").forEach((b) => b.addEventListener("click", () => openSub(b.dataset.openSub)));
  $$("[data-sub-cancel]").forEach((b) => b.addEventListener("click", closeSub));
  $$(".sub-backdrop").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) closeSub(); }));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("[data-sub]:not([hidden])")) { e.stopPropagation(); closeSub(); } }, true);
  $$("[data-sub-form]").forEach((sf) => sf.addEventListener("submit", (e) => {
    e.preventDefault(); e.stopPropagation();
    const inputs = $$("input", sf), err = $("[data-sub-err]", sf);
    const empty = inputs.find((i) => !i.value);
    inputs.forEach((i) => i.setAttribute("aria-invalid", String(!i.value)));
    if (empty) { err.textContent = "Fill in every field."; empty.focus(); return; }
    const pair = inputs.slice(-2);
    if (sf.dataset.subForm === "unlock") { unlocked = true; renderLock(); closeSub(); return; }
    if (sf.dataset.subForm !== "disable" && pair[0].value !== pair[1].value) { pair[1].setAttribute("aria-invalid", "true"); err.textContent = "The two passphrases differ."; pair[1].focus(); return; }
    passSet = sf.dataset.subForm !== "disable"; renderPass(); closeSub();
  }));
  // What to protect: locked until the passphrase opens it, as in Settings
  let unlocked = false;
  const renderLock = () => {
    if (!passSet) unlocked = false;
    $$("#protect .switch").forEach((sw) => { sw.disabled = f("c-level").value === "strict" && !unlocked; });
    const t = f("protect-toggle");
    $("use", t).setAttribute("href", unlocked ? "#i-lock-open" : "#i-lock");
    $("span", t).textContent = unlocked ? "Lock" : "Unlock";
  };
  f("protect-toggle").addEventListener("click", () => {
    if (unlocked) { unlocked = false; renderLock(); return; }
    openSub("unlock");
    $("[data-touch-hint]").hidden = !f("c-touch").checked;
  });

  const renderLevel = () => {
    const lvl = f("c-level").value;
    $("[data-level-desc]").textContent = LEVEL_DESC[lvl].replace("statements", f("c-engine").value === "redis" ? "commands" : ["elasticsearch", "opensearch", "qdrant"].includes(f("c-engine").value) ? "requests" : "statements");
    $$("[data-when-strict]").forEach((r) => { r.hidden = lvl !== "strict"; });
    $("[data-when-guarded]").hidden = lvl === "none";
    // Strict locks the list behind the passphrase; Low leaves it open
    if (lvl !== "strict") unlocked = false;
    $$("#protect .switch").forEach((sw) => { sw.disabled = lvl === "strict" && !unlocked; });
  };
  f("c-level").addEventListener("change", renderLevel);

  // Group: a menu of the groups on Home. No group first, New group… last; New group turns the field into a name field.
  // The hidden input keeps the value for the form; a new name lives in the list only until the connection is saved.
  const gWrap = $(".group-pick"), gIn = f("c-group"), gBtn = f("c-group-btn"), gNew = f("c-group-new"), gMenu = f("c-group-menu"), gHelp = f("c-group-h");
  let groups = gWrap.dataset.groups.split(",").filter(Boolean);
  const icoUse = (name, cls) => `<svg class="ico${cls ? " " + cls : ""}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const closeGroup = () => { gMenu.hidden = true; gBtn.setAttribute("aria-expanded", "false"); };
  const pickGroup = (g) => { gIn.value = g; gIn.dispatchEvent(new Event("change")); };
  const drawGroup = () => {
    const v = gIn.value, all = v && !groups.includes(v) ? [...groups, v].sort((a, b) => a.localeCompare(b)) : groups;
    $(".env-name", gBtn).textContent = v || "No group";
    $(".grp-ico use", gBtn).setAttribute("href", `#i-${v ? "folder" : "folder-minus"}`);
    gBtn.toggleAttribute("data-none", !v);
    gMenu.innerHTML = [["", "No group", "folder-minus"], ...all.map((g) => [g, g, "folder"])]
      .map(([g, label, icon]) => `<button type="button" role="menuitemradio" aria-checked="${g === v}" data-g="${g.replace(/"/g, "&quot;")}">${icoUse(icon)}<span class="menu-name">${label}</span>${icoUse("check", "tick")}</button>`)
      .join("") + `<hr><button type="button" role="menuitem" data-new-group>${icoUse("folder-plus")}New group…</button>`;
    $$("[data-g]", gMenu).forEach((b) => b.addEventListener("click", () => { closeGroup(); pickGroup(b.dataset.g); gBtn.focus(); }));
    $("[data-new-group]", gMenu).addEventListener("click", () => { closeGroup(); naming(true); });
  };
  const naming = (on) => {
    gBtn.hidden = on; gNew.hidden = !on; gHelp.hidden = !on;
    if (on) { gNew.value = ""; gNew.focus(); } else gBtn.focus();
  };
  const keepNew = () => {
    const g = gNew.value.trim();
    if (g) pickGroup(g);
    naming(false);
  };
  gNew.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); keepNew(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); naming(false); }
  });
  gNew.addEventListener("blur", () => { if (!gNew.hidden) keepNew(); });
  gIn.addEventListener("change", drawGroup);
  drawGroup();

  window.pvShow = (k) => {
    const dk = k === "dk" || k.startsWith("dk-");
    const mongo = k.startsWith("mongo"), redis = k.startsWith("redis"), es = k === "es" || k.startsWith("es-"), os = k === "os" || k.startsWith("os-"), ms = k === "ms" || k.startsWith("ms-"), qd = k === "qd" || k.startsWith("qd-"), cr = k === "cr" || k.startsWith("cr-"), crLocal = k === "cr-local", crSelf = k === "cr-tls", ch = k === "ch" || k.startsWith("ch-"), chLocal = k === "ch-local" || k === "ch-native", ca = k === "ca" || k.startsWith("ca-"), caLocal = k === "ca-local", md = k === "md" || k.startsWith("md-"), sb = k === "sb" || k.startsWith("sb-"), sbDirect = k === "sb-direct" || k === "sb-direct-failed", dy = k === "dy" || k.startsWith("dy-"), dyLocal = k === "dy-local" || k === "dy-local-ok";
    const or = k === "or" || k.startsWith("or-"), orLocal = k === "or-local";
    orBy = k === "or-sid" ? "sid" : "service";
    f("c-otls").value = k === "or-tls" ? "on" : "off"; f("c-otlsca").value = k === "or-tls" ? "~/certs/oracle-ca.pem" : ""; f("c-orpriv").value = k === "or-advanced" ? "sysdba" : "normal";
    setType(k === "or-url" || k === "sb-url" || k === "md-url" || k === "ch-url" || k === "cr-url" || k === "url-only" || k === "mongo-url" || k === "redis-url" || k === "es-url" || k === "ms-url" || k === "qd-url" ? "url" : k === "es-cloud" ? "cloud" : "default");
    auth = k === "es-apikey" || (qd && k !== "qd-local") ? "key" : k === "qd-local" ? "none" : "basic";
    document.querySelectorAll("[data-auth]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.auth === auth)));
    f("c-cloud").value = k === "es-cloud" ? "logs-prod:YXAtc291dGhlYXN0LTEuYXdzLmZvdW5kLmlvJGE4ZjNjMjkxZDQ0YjRlMGQ5YjE3YzA1ZTZmMmE3YzQxJGI3NjFlZTkwYzRkMTRmYWJhOWM1ZGYzMzIwZDE4YjZh" : "";
    f("c-apikey").value = k === "es-apikey" ? "VnVhQ2ZHY0JDZGJrUW0tZTVhT3g6dWkybHAyYXhUTm1zeWFrdzl0dk5udw==" : qd && k !== "qd-local" ? "qd_3f9a7c21e8b44d06a15e9c2f7b80d413" : "";
    f("c-qtls").value = k === "qd-local" ? "off" : "on";
    f("c-etls").value = os ? "off" : "on"; f("c-prefix").value = k === "es-advanced" ? "/es" : "";
    // MongoDB states: an Atlas SRV host, or a plain host and port
    f("c-srv").checked = mongo && k !== "mongo-host";
    f("c-inst").value = k === "ms-instance" ? "SQLEXPRESS" : ""; f("c-mtls").value = k === "ms-tls" ? "insecure" : "on"; f("c-ro").checked = k === "ms-advanced";
    f("c-ctls").value = chLocal ? "off" : k === "ch-tls" ? "insecure" : "on"; f("c-ctlsca").value = k === "ch-tls" ? "~/certs/clickhouse-ca.pem" : "";
    f("c-atls").value = k === "ca-tls" ? "on" : "off"; f("c-atlsca").value = k === "ca-tls" ? "~/certs/cassandra-ca.pem" : ""; f("c-cl").value = k === "ca-options" ? "LOCAL_QUORUM" : "LOCAL_ONE";
    f("c-dc").value = ca && !caLocal ? (k === "ca-dc" ? "dc1" : "ap-southeast-1") : "";
    f("c-host").value = or ? (orLocal ? "localhost" : k === "or-sid" ? "10.0.4.12" : "erp-db.internal.shop.id") : sb ? (sbDirect ? "db.kxqwfzbmtnrvhjplydca.supabase.co" : "aws-0-ap-southeast-1.pooler.supabase.com") : md ? "10.0.4.40" : ca ? (caLocal ? "localhost" : "10.0.4.31") : ch ? (chLocal ? "localhost" : k === "ch-tls" ? "ch-1.internal.shop.id" : "kq8r2m4x1z.ap-southeast-1.aws.clickhouse.cloud") : cr ? (crLocal ? "localhost" : crSelf ? "crdb-1.internal.shop.id" : "shop-prod-8812.j77.aws-ap-southeast-1.cockroachlabs.cloud") : qd ? (k === "qd-local" ? "localhost" : "a1b2c3d4-5e6f.us-east4-0.gcp.cloud.qdrant.io") : ms ? (k === "ms-instance" ? "10.0.4.20" : "erp-prod.abc123xyz789.ap-southeast-3.rds.amazonaws.com") : es ? "logs-prod.es.ap-southeast-1.aws.found.io" : os ? "localhost" : redis ? "cache-prod.k3j9qa.ng.0001.apse3.cache.amazonaws.com" : !mongo ? "localhost" : k === "mongo-host" ? "localhost" : "events-prod.x1y2z.mongodb.net";
    f("c-db").value = or ? (orLocal ? "FREEPDB1" : k === "or-sid" ? "ERPLEG" : k === "or-12514" ? "ERP" : "ERPPDB1") : sb ? "postgres" : md ? "wordpress" : mongo ? "events" : redis ? "0" : ms ? "erp" : ch ? "analytics" : "shop"; f("c-user").value = or ? (orLocal ? "finance" : k === "or-advanced" ? "sys" : "ops") : sb ? (sbDirect ? "postgres" : "postgres.kxqwfzbmtnrvhjplydca") : crLocal ? "root" : chLocal ? "default" : caLocal ? "" : "ops"; f("c-rtls").value = "on";
    f("c-authdb").value = mongo ? "admin" : ""; f("c-rs").value = ""; f("c-readpref").value = k === "mongo-advanced" ? "secondaryPreferred" : "primary";
    f("c-dkro").checked = k === "dk-ro"; f("c-dkext").checked = false;
    setEngine(["mysql", "sqlite"].includes(k) ? k : dk ? "duckdb" : k === "md-mismatch" ? "mysql" : k === "sb-mismatch" ? "postgres" : sb ? "supabase" : md ? "mariadb" : or ? "oracle" : ms ? "mssql" : cr ? "cockroach" : ch ? "clickhouse" : ca ? "cassandra" : dy ? "dynamodb" : mongo ? "mongo" : redis ? "redis" : es ? "elasticsearch" : os ? "opensearch" : qd ? "qdrant" : "postgres");
    // DynamoDB: a profile, or a key; DynamoDB Local takes any key, so the local states use a made-up one
    f("c-dyprof").value = k === "dy-denied" ? "analytics-ro" : "shop-prod";
    f("c-dyakid").value = dyLocal ? "local" : k === "dy-keys" || k === "dy-keys-failed" ? "AKIAIOSFODNN7EXAMPLE" : "";
    f("c-dysecret").value = dyLocal ? "local" : k === "dy-keys" || k === "dy-keys-failed" ? "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" : "";
    f("c-dytoken").value = "";
    f("c-dyend").value = dyLocal ? "http://localhost:8000" : "";
    f("c-dyread").value = k === "dy-options" ? "strong" : "eventual";
    setDyAuth(dyLocal || k === "dy-keys" || k === "dy-keys-failed" ? "keys" : "profile");
    if (dy) f("c-dyregion").value = dyLocal || k === "dy-keys" || k === "dy-keys-failed" ? "ap-southeast-1" : "profile";
    if (es) f("c-port").value = "9243";
    if (k === "ms-instance") f("c-port").value = "";
    if (k === "ch-native") f("c-port").value = "9000";
    if (k === "sb-6543") f("c-port").value = "6543";
    f("c-sslmode").value = cr ? (crLocal ? "disable" : "verify-full") : sb ? "require" : "prefer";
    sbHostHelp();
    f("c-ca").value = crSelf ? "~/.cockroach-certs/ca.crt" : ""; f("c-crcert").value = crSelf ? "~/.cockroach-certs/client.ops.crt" : ""; f("c-crkey").value = crSelf ? "~/.cockroach-certs/client.ops.key" : "";
    selectTab({ options: "options", "level-menu": "options", "options-low": "options", "options-strict": "options", "options-nopass": "options", ssl: "ssl", advanced: "advanced", "mongo-options": "options", "mongo-tls": "ssl", "mongo-advanced": "advanced", "redis-options": "options", "redis-tls": "ssl", "redis-advanced": "advanced", "es-options": "options", "es-tls": "ssl", "es-advanced": "advanced", "ms-options": "options", "ms-tls": "ssl", "ms-advanced": "advanced", "or-tls": "ssl", "or-options": "options", "or-advanced": "advanced", "qd-options": "options", "qd-tls": "ssl", "cr-tls": "ssl", "sb-ssl": "ssl", "ch-tls": "ssl", "ca-tls": "ssl", "ca-options": "options", "dy-options": "options", "dy-tls": "ssl", "dk-advanced": "advanced" }[k] || "general");
    f("c-level").value = k === "options-low" || k === "mongo-options" || k === "redis-options" || k === "es-options" || k === "ms-options" || k === "or-options" || k === "qd-options" || k === "ca-options" || k === "dy-options" ? "low" : k === "options-strict" ? "strict" : "none";
    closeSub();
    passSet = k !== "options-nopass"; unlocked = false; renderPass(); renderLock();
    name.value = k === "name-missing" ? "" : k === "sqlite" ? "analytics" : dk ? (k === "dk-new" ? "scratch" : k === "dk-sqlite" ? "Chinook" : "funnels") : md ? "wp_blog" : sb ? "shop_supabase" : or ? (orLocal ? "erp_local" : k === "or-sid" ? "erp_legacy" : k === "or-tns" ? "erp_adb" : "erp_oracle") : mongo ? (k === "mongo-host" ? "events_dev" : "events_prod") : redis ? "cache_prod" : es ? "logs_prod" : os ? "audit_local" : ms ? (k === "ms-instance" ? "erp_dev" : "erp_prod") : qd ? (k === "qd-local" ? "vectors_local" : "vectors_prod") : cr ? (crLocal ? "shop_local" : crSelf ? "shop_onprem" : "shop_crdb") : ch ? (chLocal ? "clicks_local" : k === "ch-tls" ? "clicks_onprem" : "clicks_prod") : ca ? (caLocal ? "shop_cass_local" : "shop_cass") : dy ? (dyLocal ? "shop_dynamo_local" : k === "dy-denied" ? "analytics_dynamo" : "shop_dynamo") : "shop_prod";
    if (k === "name-missing") validate(); else { name.removeAttribute("aria-invalid"); help.classList.remove("err"); help.textContent = ""; }
    f("c-file").value = k === "sqlite" ? "~/data/analytics.sqlite" : k === "dk-new" ? "~/data/scratch.duckdb" : k === "dk-sqlite" ? "~/Downloads/Chinook.db" : dk ? "~/data/analytics/funnels.duckdb" : "";
    f("c-pass").value = ["or", "or-sid", "or-url", "or-tns", "or-local", "or-tls", "or-options", "or-advanced", "or-test-ok", "or-test-failed", "or-12514", "sb", "sb-6543", "sb-direct", "sb-ssl", "sb-test-ok", "sb-test-failed", "sb-direct-failed", "sb-mismatch", "md-url", "md-test-ok", "md-mismatch", "pass-shown", "testing", "test-ok", "test-failed", "url-only", "mongo-url", "mongo-test-ok", "mongo-test-failed", "redis-url", "redis-test-ok", "redis-test-failed", "es-url", "es-test-ok", "es-test-failed", "es-mismatch", "os-test-ok", "ms-url", "ms-test-ok", "ms-test-failed", "cr", "cr-url", "cr-test-ok", "cr-test-failed", "ch", "ch-url", "ch-test-ok", "ch-test-failed", "ca", "ca-tls", "ca-test-ok", "ca-test-failed", "ca-dc"].includes(k) ? "correct-horse" : "";
    toUrl();
    if (k === "url-only") f("c-url").value = "postgresql://ops@billing-staging.abc123xyz789.ap-southeast-3.rds.amazonaws.com:5432/postgres?sslmode=require";
    if (k === "redis-url") { f("c-url").value = "rediss://ops@cache-prod.k3j9qa.ng.0001.apse3.cache.amazonaws.com:6379/0"; fromUrl(); }
    if (k === "or-url") { f("c-url").value = "erp-db.internal.shop.id:1521/ERPPDB1"; fromUrl(); }
    if (k === "or-tns") { f("c-url").value = "(description=(retry_count=20)(retry_delay=3)(address=(protocol=tcps)(port=1521)(host=adb.ap-singapore-1.oraclecloud.com))(connect_data=(service_name=g4c1e8a2b7d9f03_erpadb_low.adb.oraclecloud.com))(security=(ssl_server_dn_match=yes)))"; fromUrl(); }
    if (k === "ms-url") { f("c-url").value = "Server=tcp:erp-prod.abc123xyz789.ap-southeast-3.rds.amazonaws.com,1433;Database=erp;User Id=ops;Encrypt=True"; fromUrl(); }
    if (k === "md-url") { setEngine("postgres"); f("c-url").value = "mariadb://ops:correct-horse@10.0.4.40:3306/wordpress"; fromUrl(); }
    if (k === "sb-url") { setEngine("postgres"); f("c-url").value = "postgresql://postgres.kxqwfzbmtnrvhjplydca:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"; fromUrl(); }
    if (k === "cr-url") { setEngine("postgres"); f("c-url").value = "postgresql://ops:correct-horse@shop-prod-8812.j77.aws-ap-southeast-1.cockroachlabs.cloud:26257/shop?sslmode=verify-full"; fromUrl(); }
    if (k === "ch-url") { setEngine("postgres"); f("c-url").value = "https://ops:correct-horse@kq8r2m4x1z.ap-southeast-1.aws.clickhouse.cloud:8443/?database=analytics"; fromUrl(); }
    if (k === "qd-url") { f("c-url").value = "https://a1b2c3d4-5e6f.us-east4-0.gcp.cloud.qdrant.io:6333"; fromUrl(); }
    if (k === "es-url") { f("c-url").value = "https://ops@logs-prod.es.ap-southeast-1.aws.found.io:9243"; fromUrl(); }
    if (k === "mongo-url") { f("c-url").value = "mongodb+srv://ops@events-prod.x1y2z.mongodb.net/events?authSource=admin&readPreference=secondaryPreferred"; fromUrl(); }
    // editing a saved connection: the password field starts empty, the keychain keeps the old one
    $("#cx-title").textContent = k === "edit-pass" ? "Edit connection" : "New connection";
    pass.placeholder = k === "edit-pass" ? "Unchanged" : "";
    if (k === "edit-pass") pass.value = "";
    syncEye(); showPass(k === "pass-shown");
    clearTimeout(testTimer);
    if (k !== "sb-url") setLine({ "or-test-ok": "ok", "or-test-failed": "fail", "or-12514": "or12514", "sb-test-ok": "ok", "sb-test-failed": "fail", "sb-direct-failed": "sbdirect", "sb-mismatch": "supa", "dk-test-ok": "ok", "dk-new": "dk-new", "dk-locked": "dk-locked", "dk-sqlite": "dk-sqlite", "md-test-ok": "ok", "md-mismatch": "maria", testing: "testing", "test-stopped": "stopped", "test-ok": "ok", "test-failed": "fail", "mongo-test-ok": "ok", "mongo-test-failed": "fail", "redis-test-ok": "ok", "redis-test-failed": "fail", "es-test-ok": "ok", "es-test-failed": "fail", "es-mismatch": "mismatch", "os-test-ok": "ok", "ms-test-ok": "ok", "ms-test-failed": "fail", "qd-test-ok": "ok", "qd-test-failed": "fail", "cr-test-ok": "ok", "cr-test-failed": "fail", "ch-test-ok": "ok", "ch-test-failed": "fail", "ch-native": "native", "ca-test-ok": "ok", "ca-test-failed": "fail", "ca-dc": "dc", "dy-test-ok": "ok", "dy-local-ok": "ok", "dy-keys-failed": "fail", "dy-sso": "dysso", "dy-denied": "dydenied" }[k] || "");
    // New connection here (a group's menu or its New connection card): Group starts with that group
    f("c-group").value = k === "group-menu" ? "Production" : q.get("group") || "";
    naming(false); drawGroup();
    if (k === "group-menu") { gMenu.hidden = false; gBtn.setAttribute("aria-expanded", "true"); }
    if (k === "group-new") { naming(true); gNew.value = "Analytics"; }
    // the level picker, open
    const lm = f("c-level-menu"); lm.hidden = k !== "level-menu"; f("c-level-btn").setAttribute("aria-expanded", String(k === "level-menu"));
    // the engine picker: open, open with a filter typed, open with 20 engines
    closeEng(false); manyEngines = k === "engines-20";
    if (["engine-menu", "engine-filter", "engines-20"].includes(k)) { openEng(); if (k === "engine-filter") { eQ.value = "sql"; filterEng(); } }
  };

  // Import from the clipboard (proposal). One connection found, so the form opens filled; the note under the head says
  // which keys went where and what wasn't there. Values are never repeated in the note, so it can't leak the password.
  // A filled field carries data-imp until you edit it; a field the clipboard didn't have carries data-imp-miss.
  const IMP = {
    env: { sum: "6 keys starting with <code>DB_</code>, from a Laravel .env.", name: "shop", engine: "mysql", host: "mysql-prod.internal.shop.id", port: "3306", db: "shop", user: "shop_app", pass: "Tq9!vmR2#kw",
      map: [["DB_CONNECTION", "Engine", "mysql means MySQL"], ["DB_HOST", "Host"], ["DB_PORT", "Port"], ["DB_DATABASE", "Database and Name"], ["DB_USERNAME", "User"], ["DB_PASSWORD", "Password"]],
      unused: ["APP_KEY", "MEMCACHED_HOST", "MAIL_HOST"] },
    missing: { sum: "3 keys starting with <code>DB_</code>, from a .env.", name: "billing", engine: "", host: "", port: "", db: "billing", user: "billing_app", pass: "q7#Lm2!vR9",
      map: [["DB_NAME", "Database and Name"], ["DB_USER", "User"], ["DB_PASS", "Password"]], unused: ["DB_POOL"],
      miss: "Not in the clipboard: the engine, Host and Port. PostgreSQL is only a guess, so check it." },
    redis: { sum: "3 keys starting with <code>REDIS_</code>, from a Laravel .env.", name: "redis", engine: "redis", host: "cache-prod.internal.shop.id", port: "6379",
      map: [["REDIS_HOST", "Host"], ["REDIS_PORT", "Port"], ["REDIS_PASSWORD", "Password", "null means none"]], unused: ["REDIS_CLIENT"] },
  };
  // Review from the import list (proposal): the same form, opened over the list for one connection it found. Nothing
  // saves here, so the head says so, Import from clipboard and Save & Connect are gone, and the two ways out name where
  // they go. Back to the list (and Escape, and a click outside) takes the changes back to the row unsaved; the list's
  // Save N connections saves them with the rest. Put back the clipboard's values undoes them.
  const RV = {
    "rv-shop": { d: "env", n: 1, back: "env", next: ["redis", "rv-redis"] },
    "rv-shop-edited": { d: "env", n: 1, back: "edited", next: ["redis", "rv-redis"], name: "shop_prod", changed: ["Name"] },
    "rv-redis": { d: "redis", n: 2, back: "env" },
  };
  const pvBase = window.pvShow, imp = f("c-imp"), impMore = f("c-imp-more"), impMap = f("c-imp-map"), impMiss = f("c-imp-miss");
  const IMP_FIELDS = { name: "c-name", host: "c-host", port: "c-port", db: "c-db", user: "c-user", pass: "c-pass" };
  const impKeys = (open) => { impMap.hidden = !open; impMore.setAttribute("aria-expanded", String(open)); impMore.textContent = open ? "Hide keys" : "Show keys"; };
  impMore.addEventListener("click", () => impKeys(impMap.hidden));
  f("c-imp-x").addEventListener("click", () => { imp.hidden = true; });
  const chg = f("c-imp-chg"), rvNext = f("c-rv-next"), rvBack = f("c-rv-back"), backdrop = $(".backdrop"), SUB = f("cx-sub").textContent;
  let rv = null, rvKey = "", changed = new Set();
  const showChanged = () => {
    const list = [...changed];
    chg.hidden = !list.length;
    chg.querySelector("span").textContent = list.length ? `You changed ${list.join(", ")} here. It goes back to the list unsaved.` : "";
    $("span", rvBack).textContent = list.length ? "Keep my changes, back to the list" : "Back to the list";
  };
  const review = (r) => {
    rv = r;
    $$("[data-std]").forEach((b) => { b.hidden = !!r; });
    $$("[data-rv]").forEach((b) => { b.hidden = !r; });
    f("c-paste").hidden = !!r;
    if (!r) { f("cx-sub").textContent = SUB; backdrop.dataset.close = "./home.html"; chg.hidden = true; return; }
    const d = IMP[r.d];
    $("#cx-title").textContent = `Review ${d.name}`;
    f("cx-sub").textContent = `Connection ${r.n} of 2 from the clipboard. Nothing saves here: your changes go back to the list, and Save there saves them.`;
    rvNext.hidden = !r.next;
    if (r.next) { rvNext.textContent = `Review ${r.next[0]} next`; rvNext.dataset.href = `./connect.html?show=${r.next[1]}`; }
    rvBack.dataset.href = backdrop.dataset.close = `./import.html?show=${r.back}`;
    changed = new Set(r.changed || []); showChanged();
  };
  form.addEventListener("input", (e) => {
    e.target.removeAttribute("data-imp"); e.target.removeAttribute("data-imp-miss");
    if (!rv) return;
    const l = e.target.id && $(`label[for="${e.target.id}"]`);
    if (l) { changed.add(l.textContent.trim()); showChanged(); rvBack.dataset.href = backdrop.dataset.close = "./import.html?show=edited"; }
  });
  f("c-imp-undo").addEventListener("click", () => window.pvShow(rvKey === "rv-shop-edited" ? "rv-shop" : rvKey));
  window.pvShow = (k) => {
    $$("[data-imp], [data-imp-miss]").forEach((x) => { x.removeAttribute("data-imp"); x.removeAttribute("data-imp-miss"); });
    const r = RV[k] || null; rvKey = k;
    const d = r ? IMP[r.d] : k.startsWith("clip-") ? IMP[k === "clip-missing" ? "missing" : "env"] : null;
    review(null);
    pvBase(d ? (["mysql", "redis"].includes(d.engine) ? d.engine : "postgres") : k);
    imp.hidden = !d; if (!d) return;
    setEngine(d.engine || "postgres");
    if (d.engine) f("c-engine-btn").setAttribute("data-imp", ""); else f("c-engine-btn").setAttribute("data-imp-miss", "");
    for (const [key, id] of Object.entries(IMP_FIELDS)) {
      // a key the engine's import doesn't fill (Redis has no user or database here) stays empty and unmarked
      const el = f(id); el.value = d[key] ?? "";
      if (key in d) el.setAttribute(d[key] ? "data-imp" : "data-imp-miss", "");
    }
    if (r) {
      review(r);
      if (r.name) { const nm = f("c-name"); nm.value = r.name; nm.removeAttribute("data-imp"); }
    }
    name.removeAttribute("aria-invalid"); help.classList.remove("err"); help.textContent = "";
    toUrl(); syncEye(); showPass(k === "clip-pass");
    f("c-imp-sum").innerHTML = d.sum;
    impMiss.hidden = !d.miss; impMiss.querySelector("span").textContent = d.miss || "";
    impMap.innerHTML = d.map.map(([key, to, note]) => `<div><dt><code>${key}</code></dt><dd>${to}${note ? `<small>${note}</small>` : ""}</dd></div>`).join("")
      + (d.unused.length ? `<div class="cxn-imp-unused"><dt>Not used</dt><dd>${d.unused.map((u) => `<code>${u}</code>`).join(" ")}</dd></div>` : "");
    impKeys(k === "clip-keys");
  };
