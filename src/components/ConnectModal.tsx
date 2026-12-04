import "./Modals.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { DEFAULT_ROW_LIMIT, uid, useStore } from "../store";
import { api, errText } from "../lib/api";
import { PORTS, READ_PREFS, connUrl, parseUrl } from "../lib/connUrl";
import { DEFAULT_LEVEL, type SearchAuth, type Conn, type Engine, type TlsMode, type ReadPref, type SecurityLevel, type SslMode } from "../types";
import { Select } from "./Select";
import { family, kindsOf, queryWords } from "../lib/engines";
import { GroupSelect } from "./GroupPicker";
import { ColorPicker, ENGINE_LABELS, EnginePicker } from "./Picker";
import { ConnTile } from "./ConnTile";
import { CONN_COLOR_COUNT } from "../lib/connColors";
import { heartbeatOn } from "../lib/heartbeat";
import { CircleAlert, CircleCheck, FolderOpen, KeyRound, Lock, PlugZap, Shield, SlidersHorizontal, TriangleAlert, ico } from "./Icon";
import { storedList, optNum, OptUnit, Tri, tri, fromTri, SetItem, Protection, Warn, SecuritySection } from "./ConnFields";

/** New connection and Edit connection: the engine, its address and sign-in, TLS, and the connection's own guard. */

const SSL_MODES: [SslMode, string][] = [["disable", "Disable"], ["prefer", "Prefer"], ["require", "Require"], ["verify-ca", "Verify CA"], ["verify-full", "Verify full"]];

/** A REST engine's form; null for any other */
const restForm = (e: Engine | undefined) => family(e).rest?.form ?? null;

const MONGO_TLS: [TlsMode, string][] = [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

/** SQL Server's Encrypt: off still encrypts the sign-in, as SQL Server's own clients do */
const MS_ENCRYPT: [TlsMode, string][] = [["off", "Off, only the sign-in is encrypted"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

type ConnTab = "general" | "options" | "ssl" | "advanced";

const CONN_TABS: [ConnTab, string, typeof PlugZap][] = [["general", "General", PlugZap], ["options", "Options", Shield], ["ssl", "SSL", Lock], ["advanced", "Advanced", SlidersHorizontal]];

const optStr = (s: string) => s.trim() || undefined;

export function ConnectModal({ conn, group: initialGroup, onClose }: { conn?: Conn; group?: string; onClose: () => void }) {
  const conns = useStore((s) => s.conns);
  // Home groups it under this name; a group's menu or New connection card starts it there
  const [group, setGroup] = useState(conn?.group ?? initialGroup ?? "");
  const groups = [...new Set(conns.map((c) => c.group).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b));
  const settings = useStore((s) => s.settings);
  const [tab, setTab] = useState<ConnTab>("general");
  const [engine, setEngine] = useState<Engine>(conn?.engine ?? "postgres");
  const [name, setName] = useState(conn?.name ?? "");
  const [color, setColor] = useState(conn?.color ?? (conns.length % CONN_COLOR_COUNT) + 1);
  const [touched, setTouched] = useState(false);
  const [urlOnly, setUrlOnly] = useState(false);
  const [file, setFile] = useState(conn?.file ?? "");
  const [host, setHost] = useState(conn?.host ?? "localhost");
  const [port, setPort] = useState(String(conn?.port ?? PORTS[conn?.engine ?? "postgres"] ?? ""));
  const [database, setDatabase] = useState(conn?.database ?? "");
  const [user, setUser] = useState(conn?.user ?? "");
  const [password, setPassword] = useState("");
  // the URL while it is being typed; null shows the one built from the fields
  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const passSet = useStore((s) => s.pass.set);
  // the connection's own level; a new one starts from Settings › Security (Low when that says Strict but no passphrase is set)
  const [level, setLevel] = useState<SecurityLevel>(() => {
    if (conn) return conn.level;
    const d = settings.defaultLevel ?? DEFAULT_LEVEL;
    return d === "strict" && !passSet ? "low" : d;
  });
  // what Low and Strict ask about, and Strict's Touch ID and unlock window; a new one lists every statement
  const [protection, setProtection] = useState<Protection>({
    touchId: !!conn?.touchId,
    window: conn?.unlockWindow ?? 0,
    list: conn?.protect ?? kindsOf(conn?.engine ?? "postgres"),
  });
  // a Strict connection stays open for lowering only while this dialog is open
  useEffect(() => () => void api.lockProtect().catch(() => {}), []);
  const [rowLimit, setRowLimit] = useState(conn?.rowLimit ? String(conn.rowLimit) : "");
  const [stmtTimeout, setStmtTimeout] = useState(conn?.statementTimeout ? String(conn.statementTimeout) : "");
  const [sslMode, setSslMode] = useState<SslMode>(conn?.sslMode ?? "prefer");
  const [sslCa, setSslCa] = useState(conn?.sslCa ?? "");
  const [appName, setAppName] = useState(conn?.appName ?? "");
  const [connectTimeout, setConnectTimeout] = useState(conn?.connectTimeout ? String(conn.connectTimeout) : "");
  const [heartbeat, setHeartbeat] = useState<"app" | "on" | "off">(conn?.heartbeat === undefined ? "app" : conn.heartbeat ? "on" : "off");
  const [keepHistory, setKeepHistory] = useState<Tri>(tri(conn?.keepHistory));
  // SQL: the warnings that ask at any security level; a new connection follows Settings
  const [warn, setWarn] = useState<Warn>({ limit: tri(conn?.warnBigLimit), update: tri(conn?.warnUpdateAll) });
  // MongoDB
  const [srv, setSrv] = useState(!!conn?.srv);
  const [authSource, setAuthSource] = useState(conn?.authSource ?? "");
  const [tls, setTls] = useState<TlsMode | "">(conn?.tls ?? "");
  const [tlsCert, setTlsCert] = useState(conn?.tlsCert ?? "");
  const [replicaSet, setReplicaSet] = useState(conn?.replicaSet ?? "");
  const [readPref, setReadPref] = useState<ReadPref>(conn?.readPref ?? "primary");
  const [direct, setDirect] = useState(!!conn?.direct);
  const [serverCheck, setServerCheck] = useState(conn?.serverCheck ? String(conn.serverCheck) : "");
  // Redis
  const [keySep, setKeySep] = useState(conn?.keySep ?? ":");
  const [scanCount, setScanCount] = useState(conn?.scanCount ? String(conn.scanCount) : "");
  // Elasticsearch and OpenSearch
  const [cloud, setCloud] = useState(!!conn?.cloudId);
  const [cloudId, setCloudId] = useState(conn?.cloudId ?? "");
  const [auth, setAuth] = useState<SearchAuth>(conn?.auth ?? (conn && restForm(conn.engine)?.password && !conn.user ? "none" : "basic"));
  const [pathPrefix, setPathPrefix] = useState(conn?.pathPrefix ?? "");
  // SQL Server
  const [instance, setInstance] = useState(conn?.instance ?? "");
  const [readIntent, setReadIntent] = useState(!!conn?.readIntent);
  // mismatch: connected, but the cluster is the other one of Elasticsearch and OpenSearch
  const [line, setLine] = useState<{ kind: "testing" | "ok" | "fail" | "stopped" | "mismatch"; text: string; swap?: Engine } | null>(null);
  // the test running now; Stop test (or closing the dialog) cancels it and its late answer is dropped
  const testId = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (testId.current) void api.cancelQuery(testId.current);
    },
    [],
  );
  const nameRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Partial<Record<ConnTab, HTMLButtonElement | null>>>({});
  const nameBad = touched && !name.trim();
  const lite = engine === "sqlite";
  const mongo = engine === "mongo";
  const redis = engine === "redis";
  // Elasticsearch, OpenSearch and Qdrant: an http(s) address, a path prefix, an API key or nothing (Qdrant has no
  // password sign-in)
  const rest = restForm(engine);
  const sql = family(engine).family === "sql";
  const ms = engine === "mssql";
  // Elastic Cloud: the Cloud ID holds the host and port (Elasticsearch only)
  const cloudOn = cloud && engine === "elasticsearch";
  // TLS as it will be, when it wasn't set. SQL Server: Encrypt on, as its drivers do since ODBC 18. A REST engine:
  // its own for a new connection; a saved one without it is off. Redis: off (redis://). MongoDB and the rest: on
  // with an SRV record or a certificate.
  const tlsUnset = (): TlsMode => {
    if (ms) return "on";
    if (rest) return conn && restForm(conn.engine) ? "off" : rest.newTls;
    return !redis && (srv || sslCa || tlsCert) ? "on" : "off";
  };
  const tlsNow: TlsMode = tls || tlsUnset();
  const url = urlDraft ?? connUrl({ engine, host, port, user: rest && auth !== "basic" ? "" : user, database, file, sslMode, srv, authSource, replicaSet, readPref, tls: tlsNow !== "off", prefix: pathPrefix, instance, tlsMode: tlsNow, readIntent });
  const [qLimit, qLimitDesc, qTimeout, qTimeoutDesc, qBeat] = queryWords(engine);

  const pickEngine = (e: Engine) => {
    // MongoDB, Redis and SQL ask about different things: switching between them starts from every kind of the new one
    if (family(e).family !== family(engine).family) setProtection((p) => ({ ...p, list: kindsOf(e) }));
    setEngine(e);
    // Qdrant signs in with an API key or nothing
    if (restForm(e)?.password === false && auth === "basic") setAuth("key");
    if (e !== "sqlite" && (!port || Object.values(PORTS).includes(Number(port)))) setPort(String(PORTS[e]));
    setLine(null);
  };

  const typeUrl = (v: string) => {
    setUrlDraft(v);
    const p = parseUrl(v);
    if (!p) return;
    if (p.engine && p.engine !== engine) pickEngine(p.engine);
    if (p.engine === "sqlite") return setFile(p.file ?? "");
    if (p.engine === "mongo") {
      setSrv(!!p.srv);
      setAuthSource(p.authSource ?? "");
      setReplicaSet(p.replicaSet ?? "");
      setReadPref(p.readPref ?? "primary");
    }
    if (p.engine === "mssql") {
      setInstance(p.instance ?? "");
      setTls(p.tlsMode ?? "on");
      setReadIntent(!!p.readIntent);
    }
    // Redis: rediss:// is TLS on; a TLS mode picked before stays when the scheme agrees
    if (p.engine === "redis") setTls(p.tls ? (tls === "insecure" ? "insecure" : "on") : "off");
    // http(s)://: Elasticsearch, OpenSearch or Qdrant's address; on another engine it is not one
    if (p.prefix !== undefined) {
      if (!rest && !restForm(p.engine)) return;
      setTls(p.tls ? (tls === "insecure" ? "insecure" : "on") : "off");
      setPathPrefix(p.prefix);
      setCloud(false);
    }
    setUser(p.user ?? "");
    setHost(p.host ?? "");
    setPort(p.port ?? "");
    setDatabase(p.database ?? "");
    if (p.sslMode) setSslMode(p.sslMode);
    // a password typed into the URL goes to the keychain field and out of the URL
    if (p.password !== undefined) {
      setPassword(p.password);
      setUrlDraft(null);
    }
  };

  const build = (): Conn => ({
    id: conn?.id ?? "",
    name: name.trim(),
    engine,
    color,
    group: group.trim() || undefined,
    level,
    protect: storedList(protection.list, engine),
    // Touch ID and the unlock window mean something only under Strict
    touchId: (level === "strict" && protection.touchId) || undefined,
    unlockWindow: level === "strict" && protection.window ? protection.window : undefined,
    rowLimit: optNum(rowLimit),
    statementTimeout: optNum(stmtTimeout),
    heartbeat: lite || heartbeat === "app" ? undefined : heartbeat === "on",
    keepHistory: fromTri(keepHistory),
    warnBigLimit: sql ? fromTri(warn.limit) : undefined,
    warnUpdateAll: sql ? fromTri(warn.update) : undefined,
    ...(lite
      ? { file: file.trim() }
      : rest
        ? {
            host: host.trim() || "localhost",
            port: Number(port) || PORTS[engine],
            user: auth === "basic" ? user.trim() || undefined : undefined,
            auth: auth === "basic" ? undefined : auth,
            // the Cloud ID's address is https; a cluster's own is what TLS says (written even when off: missing reads as off)
            tls: tlsNow,
            sslCa: optStr(sslCa),
            tlsCert: optStr(tlsCert),
            cloudId: cloudOn ? optStr(cloudId) : undefined,
            pathPrefix: optStr(pathPrefix.replace(/^\/+|\/+$/g, "")),
            connectTimeout: optNum(connectTimeout),
          }
        : {
          host: host.trim() || "localhost",
          // SQL Server: a named instance without a port asks SQL Server Browser for it
          port: (mongo && srv) || (ms && instance.trim() && !port) ? undefined : Number(port) || PORTS[engine],
          database: database.trim() || undefined,
          user: user.trim() || undefined,
          sslMode: mongo || sslMode === "prefer" ? undefined : sslMode,
          sslCa: optStr(sslCa),
          appName: engine === "postgres" || mongo || redis || ms ? optStr(appName) : undefined,
          connectTimeout: optNum(connectTimeout),
          ...(mongo
            ? {
                srv: srv || undefined,
                authSource: optStr(authSource),
                tls: tls || undefined,
                tlsCert: optStr(tlsCert),
                replicaSet: optStr(replicaSet),
                readPref: readPref === "primary" ? undefined : readPref,
                direct: direct || undefined,
                serverCheck: optNum(serverCheck),
              }
            : redis
              ? {
                  tls: tls && tls !== "off" ? tls : undefined,
                  tlsCert: optStr(tlsCert),
                  keySep: keySep === ":" ? undefined : keySep,
                  scanCount: optNum(scanCount),
                }
              : ms
                ? {
                    instance: optStr(instance),
                    // written even when on: the dialog reads a missing one as on
                    tls: tlsNow,
                    readIntent: readIntent || undefined,
                  }
                : {}),
          }),
  });

  const choose = async (title: string, set: (f: string) => void) => {
    const f = await openDialog({ multiple: false, directory: false, title }).catch(() => null);
    if (typeof f === "string") set(f);
    return typeof f === "string" ? f : null;
  };
  const chooseFile = async () => {
    const f = await choose("Choose an SQLite database", setFile);
    if (f && !name.trim()) setName(f.split("/").pop() ?? "");
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const action = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? "save";
    setTouched(true);
    if (!name.trim()) {
      setTab("general");
      setTimeout(() => nameRef.current?.focus());
      return;
    }
    // Stop test: the same button while a test runs; nothing was saved
    if (action === "test" && testId.current) {
      void api.cancelQuery(testId.current);
      testId.current = null;
      setLine({ kind: "stopped", text: "Stopped the test. Nothing was saved." });
      return;
    }
    const c = build();
    if (action === "test") {
      const id = uid();
      testId.current = id;
      setLine({ kind: "testing", text: lite ? `Opening ${file}` : cloudOn ? "Connecting to Elastic Cloud" : mongo && (srv || c.host?.includes(",")) ? `Connecting to ${c.host}` : `Connecting to ${c.host}:${c.port}` });
      try {
        const r = await api.testConnection(c, password || null, id);
        // Elasticsearch picked and OpenSearch answered (or the other way round): it works, but the type is wrong
        const other: Engine | null = engine === "elasticsearch" && r.server.startsWith("OpenSearch") ? "opensearch" : engine === "opensearch" && r.server.startsWith("Elasticsearch") ? "elasticsearch" : null;
        if (testId.current === id && other) setLine({ kind: "mismatch", text: `Connected, but it's ${r.server.split(",")[0]}, not ${ENGINE_LABELS[engine]}.`, swap: other });
        else if (testId.current === id) setLine({ kind: "ok", text: `Connected to ${r.server} in ${r.ms} ms${r.note ? `. ${r.note}` : ""}` });
      } catch (err) {
        if (testId.current === id) setLine({ kind: "fail", text: errText(err) });
      }
      if (testId.current === id) testId.current = null;
      return;
    }
    try {
      // a new connection without a password stores none; an edit keeps the keychain's when the field is empty
      const saved = await api.saveConnection(c, lite ? null : password ? password : conn ? null : "");
      const st = useStore.getState();
      await st.refreshConns();
      onClose();
      // Save & connect opens it (reconnecting a live session so it picks up the change);
      // Save only stores it, but a live session still reconnects so it runs on what was saved
      if (st.sessions[saved.id]) void st.reconnect(saved.id);
      else if (action === "connect") void st.openConn(saved.id);
    } catch (err) {
      setLine({ kind: "fail", text: errText(err) });
    }
  };

  const tabKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    const next = CONN_TABS[(i + d + CONN_TABS.length) % CONN_TABS.length][0];
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  const none = (text: string) => <p className="cx-none">{text}</p>;

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog cx cxn" role="dialog" aria-modal="true" aria-labelledby="cx-title">
        {/* the badge is the connection as Home and the tab strip will show it: its engine, in its colour */}
        <div className="auth-head cxn-head">
          <ConnTile conn={{ engine, color }} typed />
          <div className="auth-head-text">
            <h2 id="cx-title">{conn ? "Edit connection" : "New connection"}</h2>
            <p>Everything stays on this Mac, in ~/.config/ypacapy.</p>
          </div>
        </div>
        <form onSubmit={submit} noValidate>
          <div className="cxn-id">
            <div className="cxn-f">
            <label htmlFor="c-name">Name</label>
            <input
              ref={nameRef}
              id="c-name"
              className="field"
              required
              aria-required="true"
              aria-invalid={nameBad}
              aria-describedby="c-name-h"
              placeholder="shop_prod"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              value={name}
              onBlur={() => name && setTouched(true)}
              onChange={(e) => setName(e.target.value)}
            />
            {nameBad && (
              <span className="help err" id="c-name-h">
                Give the connection a name so you can find it again
              </span>
            )}
            </div>
            <div className="cxn-f">
              <label htmlFor="c-color">Color</label>
              <ColorPicker id="c-color" value={color} engine={engine} onChange={setColor} />
            </div>
            <div className="cxn-f cxn-group">
              <label htmlFor="c-group">Group</label>
              <GroupSelect id="c-group" value={group} groups={groups} onChange={setGroup} />
            </div>
          </div>

          <div className="subtabs cx-tabs" role="tablist" aria-label="Connection settings">
            {CONN_TABS.map(([k, label, TabIcon], i) => (
              <button
                key={k}
                ref={(el) => {
                  tabRefs.current[k] = el;
                }}
                type="button"
                className="subtab"
                role="tab"
                id={`ct-${k}`}
                aria-controls={`cp-${k}`}
                aria-selected={tab === k}
                tabIndex={tab === k ? 0 : -1}
                onClick={() => setTab(k)}
                onKeyDown={(e) => tabKey(e, i)}
              >
                <TabIcon {...ico} />
                {k === "ssl" && (mongo || redis || rest || ms) ? "TLS" : label}
              </button>
            ))}
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-general" aria-labelledby="ct-general" hidden={tab !== "general"}>
            <div className="cx-grid">
              <label htmlFor="c-engine">Engine</label>
              <span className="cx-full">
                <EnginePicker id="c-engine" value={engine} onChange={(e) => (pickEngine(e), setUrlDraft(null))} />
              </span>
              {lite ? (
                <>
                  <label htmlFor="c-file">File</label>
                  <span className="with-btn cx-full">
                    <input className="field mono" id="c-file" placeholder="~/data/analytics.sqlite" autoComplete="off" spellCheck={false} value={file} onChange={(e) => (setFile(e.target.value), setUrlDraft(null))} />
                    <button type="button" className="btn" onClick={chooseFile}>
                      <FolderOpen {...ico} />
                      Choose
                    </button>
                  </span>
                </>
              ) : (
                <>
                  <span className="cx-label" id="c-type-l">
                    Connection type
                  </span>
                  <span className="cx-full">
                    <span className="seg seg--lg" role="group" aria-labelledby="c-type-l">
                      <button type="button" aria-pressed={!urlOnly && !cloudOn} onClick={() => (setUrlOnly(false), setCloud(false))}>
                        Default
                      </button>
                      <button type="button" aria-pressed={urlOnly && !cloudOn} onClick={() => (setUrlOnly(true), setCloud(false))}>
                        URL only
                      </button>
                      {engine === "elasticsearch" && (
                        <button type="button" aria-pressed={cloudOn} onClick={() => (setCloud(true), setUrlOnly(false))}>
                          Cloud ID
                        </button>
                      )}
                    </span>
                  </span>
                  {cloudOn && (
                    <>
                      <label htmlFor="c-cloud">Cloud ID</label>
                      <input className="field mono cx-full" id="c-cloud" autoComplete="off" spellCheck={false} aria-describedby="c-cloud-h" value={cloudId} onChange={(e) => setCloudId(e.target.value)} />
                      <span className="help cx-full cx-under" id="c-cloud-h">
                        Copy it from the deployment's page in Elastic Cloud. It holds the host and port, and turns TLS on.
                      </span>
                    </>
                  )}
                  {rest && (
                    <>
                      <span className="cx-label" id="c-auth-l">
                        Sign in with
                      </span>
                      <span className="cx-full">
                        <span className="seg seg--lg" role="group" aria-labelledby="c-auth-l">
                          {rest.password && (
                            <button type="button" aria-pressed={auth === "basic"} onClick={() => (setAuth("basic"), setUrlDraft(null))}>
                              Password
                            </button>
                          )}
                          <button type="button" aria-pressed={auth === "key"} onClick={() => (setAuth("key"), setUrlDraft(null))}>
                            API key
                          </button>
                          <button type="button" aria-pressed={auth === "none"} onClick={() => (setAuth("none"), setUrlDraft(null))}>
                            Nothing
                          </button>
                        </span>
                      </span>
                    </>
                  )}
                  {!urlOnly && !cloudOn && (
                    <>
                      <label htmlFor="c-host">Host</label>
                      <input className={`field mono${mongo && srv ? " cx-full" : ""}`} id="c-host" autoComplete="off" spellCheck={false} value={host} onChange={(e) => (setHost(e.target.value), setUrlDraft(null))} />
                      {!(mongo && srv) && (
                        <>
                          <label htmlFor="c-port">Port</label>
                          <input className="field mono" id="c-port" inputMode="numeric" autoComplete="off" value={port} onChange={(e) => (setPort(e.target.value.replace(/\D/g, "")), setUrlDraft(null))} />
                        </>
                      )}
                      {ms && (
                        <>
                          <label htmlFor="c-inst">Instance</label>
                          <input className="field mono cx-full" id="c-inst" placeholder="Default instance" autoComplete="off" spellCheck={false} aria-describedby="c-inst-h" value={instance} onChange={(e) => (setInstance(e.target.value), setUrlDraft(null))} />
                          <span className="help cx-full cx-under" id="c-inst-h">
                            A named instance, like SQLEXPRESS. Leave Port empty and ypacapy asks SQL Server Browser on UDP 1434 for it.
                          </span>
                        </>
                      )}
                    </>
                  )}
                  {!urlOnly && (!rest || auth === "basic") && (
                    <>
                      <label htmlFor="c-user">User</label>
                      <input className="field mono cx-full" id="c-user" autoComplete="username" spellCheck={false} value={user} onChange={(e) => (setUser(e.target.value), setUrlDraft(null))} />
                    </>
                  )}
                  {(!rest || auth === "basic") && (
                    <>
                      <label htmlFor="c-pass">Password</label>
                      <input className="field cx-full" id="c-pass" type="password" autoComplete="current-password" aria-describedby="c-pass-h" placeholder={conn ? "Unchanged" : ""} value={password} onChange={(e) => setPassword(e.target.value)} />
                      {ms && !urlOnly && <span className="help cx-full cx-under">User and Password are a SQL Server login. Windows and Microsoft Entra sign-in aren't in yet.</span>}
                    </>
                  )}
                  {rest && auth === "key" && (
                    <>
                      <label htmlFor="c-apikey">API key</label>
                      <input className="field mono cx-full" id="c-apikey" type="password" autoComplete="off" spellCheck={false} aria-describedby="c-apikey-h" placeholder={conn?.auth === "key" ? "Unchanged" : ""} value={password} onChange={(e) => setPassword(e.target.value)} />
                      <span className="help cx-full cx-under" id="c-apikey-h">
                        {rest.keyHelp}
                      </span>
                    </>
                  )}
                  {!urlOnly && !rest && (
                    <>
                      <label htmlFor="c-db">Database</label>
                      <input className="field mono cx-full" id="c-db" autoComplete="off" spellCheck={false} placeholder={redis ? "0" : undefined} inputMode={redis ? "numeric" : undefined} value={database} onChange={(e) => (setDatabase(redis ? e.target.value.replace(/\D/g, "") : e.target.value), setUrlDraft(null))} />
                      {redis && <span className="help cx-full cx-under">A number, 0 to 15. Empty uses 0. Capy only peeks at this one.</span>}
                      {ms && <span className="help cx-full cx-under">Empty opens the login's default database, usually master. Switch databases from the query line.</span>}
                      {mongo && (
                        <>
                          <label htmlFor="c-authdb">Auth database</label>
                          <input className="field mono cx-full" id="c-authdb" placeholder="admin" aria-describedby="c-authdb-h" autoComplete="off" spellCheck={false} value={authSource} onChange={(e) => (setAuthSource(e.target.value), setUrlDraft(null))} />
                          <span className="help cx-full cx-under" id="c-authdb-h">
                            The database the user is defined in. Empty uses admin.
                          </span>
                          <span className="cx-label">SRV record</span>
                          <label className="check cx-full">
                            <input type="checkbox" checked={srv} onChange={(e) => (setSrv(e.target.checked), setUrlDraft(null))} />
                            Host is a DNS seed list name (mongodb+srv), so there is no port
                          </label>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
              {!lite && !(rest && auth === "none") && (
                <span className="help cx-full cx-under cxn-keychain" id="c-pass-h">
                  <KeyRound {...ico} />
                  {rest && auth === "key" ? "The API key stays in the macOS login keychain on this Mac" : "Passwords stay in the macOS login keychain on this Mac"}
                </span>
              )}
            </div>
            {/* the URL, in its own card under the fields; a Cloud ID stands in for it */}
            {!cloudOn && (
              <div className="cx-grid cxn-url">
                <label htmlFor="c-url">{ms ? "Connection string" : "URL"}</label>
                <input className="field mono cx-full" id="c-url" autoComplete="off" spellCheck={false} aria-describedby="c-url-h" value={url} onChange={(e) => typeUrl(e.target.value)} onBlur={() => setUrlDraft(null)} />
                <span className="help cx-full cx-under" id="c-url-h">
                  {ms
                    ? urlOnly
                      ? "Paste the whole connection string. A password in it moves to the field above."
                      : "Editing the connection string fills in the settings above."
                    : urlOnly
                      ? "Paste the whole URL. A password in it moves to the field above."
                      : "Editing the URL fills in the settings above."}
                </span>
              </div>
            )}
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-options" aria-labelledby="ct-options" hidden={tab !== "options"}>
            <SecuritySection
              connId={conn?.id}
              level={level}
              onLevel={(l) => (setLevel(l), setLine(null))}
              value={protection}
              onChange={setProtection}
              lockable={conn?.level === "strict" && passSet}
              engine={engine}
              warn={sql ? warn : undefined}
              onWarn={setWarn}
            />
            <h3 className="cx-h">
              Queries <span className="cx-h-note">Empty uses Global</span>
            </h3>
            <div className="set-list">
              <SetItem label={qLimit} desc={qLimitDesc} htmlFor="c-limit">
                <OptUnit id="c-limit" unit={family(engine).rowUnit} placeholder={String(settings.rowLimit ?? DEFAULT_ROW_LIMIT)} value={rowLimit} onChange={setRowLimit} />
              </SetItem>
              <SetItem label={qTimeout} desc={qTimeoutDesc} htmlFor="c-timeout">
                <OptUnit id="c-timeout" unit="s" placeholder={String(settings.statementTimeout ?? 30)} value={stmtTimeout} onChange={setStmtTimeout} />
              </SetItem>
              {!lite && (
                <SetItem label="Connection heartbeat" desc={qBeat} htmlFor="c-beat">
                  <Select id="c-beat" className="field set-choice" value={heartbeat} onChange={(e) => setHeartbeat(e.target.value as "app" | "on" | "off")}>
                    <option value="app">Use Global ({heartbeatOn(settings) ? "on" : "off"})</option>
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </Select>
                </SetItem>
              )}
              <SetItem label="Keep query history" desc="Off keeps this connection's runs out of History" htmlFor="c-hist">
                <Select id="c-hist" className="field set-choice" value={keepHistory} onChange={(e) => setKeepHistory(e.target.value as Tri)}>
                  <option value="app">Use Global ({settings.keepHistory !== false ? "on" : "off"})</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </Select>
              </SetItem>
            </div>
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-ssl" aria-labelledby="ct-ssl" hidden={tab !== "ssl"}>
            {lite ? (
              none("SQLite opens a file on this Mac. There is no network to secure.")
            ) : rest ? (
              <div className="cx-grid">
                <label htmlFor="c-tls">TLS</label>
                <span className="cx-full">
                  <Select id="c-tls" className="field" value={cloudOn ? "on" : tlsNow} disabled={cloudOn} onChange={(e) => (setTls(e.target.value as TlsMode), setUrlDraft(null))}>
                    {MONGO_TLS.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </span>
                <span className="help cx-full cx-under">{rest.tlsHelp}</span>
                <label htmlFor="c-tlsca">CA file</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-tlsca" placeholder="~/certs/http_ca.crt" aria-describedby="c-tlsca-h" autoComplete="off" spellCheck={false} value={sslCa} onChange={(e) => setSslCa(e.target.value)} />
                  <button type="button" className="btn" onClick={() => void choose("Choose a CA certificate", setSslCa)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
                <span className="help cx-full cx-under" id="c-tlsca-h">
                  {rest.caHelp}
                </span>
                <label htmlFor="c-tlscert">Client certificate</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-tlscert" placeholder="~/certs/client.pem" aria-describedby="c-tlscert-h" autoComplete="off" spellCheck={false} value={tlsCert} onChange={(e) => setTlsCert(e.target.value)} />
                  <button type="button" className="btn" onClick={() => void choose("Choose a client certificate", setTlsCert)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
                <span className="help cx-full cx-under" id="c-tlscert-h">
                  {rest.certHelp}
                </span>
              </div>
            ) : redis ? (
              <div className="cx-grid">
                <label htmlFor="c-tls">TLS</label>
                <span className="cx-full">
                  <Select id="c-tls" className="field" value={tlsNow} onChange={(e) => (setTls(e.target.value as TlsMode), setUrlDraft(null))}>
                    {MONGO_TLS.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </span>
                <span className="help cx-full cx-under">On uses rediss://. ElastiCache with encryption in transit requires it.</span>
                <label htmlFor="c-tlsca">CA file</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-tlsca" placeholder="~/certs/ca.pem" autoComplete="off" spellCheck={false} value={sslCa} onChange={(e) => setSslCa(e.target.value)} />
                  <button type="button" className="btn" onClick={() => void choose("Choose a CA certificate", setSslCa)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
                <label htmlFor="c-tlscert">Client certificate</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-tlscert" placeholder="~/certs/client.pem" aria-describedby="c-tlscert-h" autoComplete="off" spellCheck={false} value={tlsCert} onChange={(e) => setTlsCert(e.target.value)} />
                  <button type="button" className="btn" onClick={() => void choose("Choose a client certificate", setTlsCert)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
                <span className="help cx-full cx-under" id="c-tlscert-h">
                  A file with the certificate and its key. Needed only when the server asks for one.
                </span>
              </div>
            ) : ms ? (
              <div className="cx-grid">
                <label htmlFor="c-tls">Encrypt</label>
                <span className="cx-full">
                  <Select id="c-tls" className="field" value={tlsNow} onChange={(e) => (setTls(e.target.value as TlsMode), setUrlDraft(null))}>
                    {MS_ENCRYPT.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </span>
                <span className="help cx-full cx-under">Azure SQL needs On. A server with its own self-signed certificate needs its CA file, or the last choice.</span>
                <label htmlFor="c-tlsca">CA file</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-tlsca" placeholder="~/certs/sqlserver-ca.pem" autoComplete="off" spellCheck={false} disabled={tlsNow !== "on"} value={sslCa} onChange={(e) => setSslCa(e.target.value)} />
                  <button type="button" className="btn" disabled={tlsNow !== "on"} onClick={() => void choose("Choose a CA certificate", setSslCa)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
              </div>
            ) : mongo ? (
              <div className="cx-grid">
                <label htmlFor="c-tls">TLS</label>
                <span className="cx-full">
                  <Select id="c-tls" className="field" value={tlsNow} onChange={(e) => setTls(e.target.value as TlsMode)}>
                    {MONGO_TLS.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </span>
                <span className="help cx-full cx-under">An SRV record turns TLS on. Atlas requires it.</span>
                <label htmlFor="c-tlsca">CA file</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-tlsca" placeholder="~/certs/ca.pem" autoComplete="off" spellCheck={false} value={sslCa} onChange={(e) => setSslCa(e.target.value)} />
                  <button type="button" className="btn" onClick={() => void choose("Choose a CA certificate", setSslCa)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
                <label htmlFor="c-tlscert">Client certificate</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-tlscert" placeholder="~/certs/client.pem" aria-describedby="c-tlscert-h" autoComplete="off" spellCheck={false} value={tlsCert} onChange={(e) => setTlsCert(e.target.value)} />
                  <button type="button" className="btn" onClick={() => void choose("Choose a client certificate", setTlsCert)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
                <span className="help cx-full cx-under" id="c-tlscert-h">
                  For X.509 sign-in: one file with the certificate and its key. Leave the user and password empty.
                </span>
              </div>
            ) : (
              <div className="cx-grid">
                <label htmlFor="c-sslmode">Mode</label>
                <span className="cx-full">
                  <Select id="c-sslmode" className="field" value={sslMode} onChange={(e) => (setSslMode(e.target.value as SslMode), setUrlDraft(null))}>
                    {SSL_MODES.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </span>
                <span className="help cx-full cx-under">
                  {sslMode === "verify-ca" ? "Checks the server certificate against the CA file." : sslMode === "verify-full" ? "Checks the certificate and that it names this host." : "Verify CA and Verify full check the server's certificate."}
                </span>
                <label htmlFor="c-ca">CA file</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-ca" placeholder="~/certs/ca.pem" autoComplete="off" spellCheck={false} value={sslCa} onChange={(e) => setSslCa(e.target.value)} />
                  <button type="button" className="btn" onClick={() => void choose("Choose a CA certificate", setSslCa)}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
              </div>
            )}
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-advanced" aria-labelledby="ct-advanced" hidden={tab !== "advanced"}>
            {lite ? (
              none("Nothing to set for an SQLite file.")
            ) : (
              <div className="cx-grid">
                {(engine === "postgres" || mongo || redis || ms) && (
                  <>
                    <label htmlFor="c-app">Application name</label>
                    <input className="field mono cx-full" id="c-app" placeholder="ypacapy" autoComplete="off" spellCheck={false} value={appName} onChange={(e) => setAppName(e.target.value)} />
                  </>
                )}
                <label htmlFor="c-ctimeout">Connect timeout</label>
                <span className="cx-full">
                  <OptUnit id="c-ctimeout" unit="s" placeholder="15" value={connectTimeout} onChange={setConnectTimeout} />
                </span>
                {ms && (
                  <>
                    <span className="cx-label">Read-only intent</span>
                    <label className="check cx-full">
                      <input type="checkbox" aria-describedby="c-ro-h" checked={readIntent} onChange={(e) => (setReadIntent(e.target.checked), setUrlDraft(null))} />
                      Ask for a readable secondary (ApplicationIntent=ReadOnly)
                    </label>
                    <span className="help cx-full cx-under" id="c-ro-h">
                      An Always On listener sends you to a readable secondary. On any other server it changes nothing.
                    </span>
                  </>
                )}
                {rest && (
                  <>
                    <label htmlFor="c-prefix">Path prefix</label>
                    <input className="field mono cx-full" id="c-prefix" placeholder="/" aria-describedby="c-prefix-h" autoComplete="off" spellCheck={false} value={pathPrefix} onChange={(e) => (setPathPrefix(e.target.value), setUrlDraft(null))} />
                    <span className="help cx-full cx-under" id="c-prefix-h">
                      For a cluster behind a proxy on a sub-path, such as /es. Every request goes under it.
                    </span>
                  </>
                )}
                {mongo && (
                  <>
                    <label htmlFor="c-rs">Replica set</label>
                    <input className="field mono cx-full" id="c-rs" placeholder="Read from the server" autoComplete="off" spellCheck={false} value={replicaSet} onChange={(e) => (setReplicaSet(e.target.value), setUrlDraft(null))} />
                    <label htmlFor="c-readpref">Read from</label>
                    <span className="cx-full">
                      <Select id="c-readpref" className="field" value={readPref} onChange={(e) => (setReadPref(e.target.value as ReadPref), setUrlDraft(null))}>
                        {READ_PREFS.map(([v, t]) => (
                          <option key={v} value={v}>
                            {t}
                          </option>
                        ))}
                      </Select>
                    </span>
                    <span className="help cx-full cx-under">A secondary keeps your reads off the primary. Writes always go to the primary.</span>
                    <span className="cx-label">Direct connection</span>
                    <label className="check cx-full">
                      <input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} />
                      Talk to this host only, not the rest of its replica set
                    </label>
                    <label htmlFor="c-hb">Server check</label>
                    <span className="cx-full">
                      <OptUnit id="c-hb" unit="s" placeholder="60" value={serverCheck} onChange={setServerCheck} />
                    </span>
                    <span className="help cx-full cx-under">While connected, the driver sends hello to each host at this interval to find the primary. It cannot be turned off.</span>
                  </>
                )}
                {redis && (
                  <>
                    <label htmlFor="c-sep">Key separator</label>
                    <input className="field mono cx-full" id="c-sep" autoComplete="off" spellCheck={false} aria-describedby="c-sep-h" value={keySep} onChange={(e) => setKeySep(e.target.value)} />
                    <span className="help cx-full cx-under" id="c-sep-h">
                      The tree groups keys into folders on it: user:3107 goes in user. Empty shows every key flat.
                    </span>
                    <label htmlFor="c-scan">Keys per scan</label>
                    <span className="cx-full">
                      <OptUnit id="c-scan" unit="keys" placeholder="1000" value={scanCount} onChange={setScanCount} />
                    </span>
                    <span className="help cx-full cx-under">The tree reads keys with SCAN, about this many per call, and only when you ask for more. It never sends KEYS.</span>
                  </>
                )}
              </div>
            )}
          </div>

          {line && (
            <p className={`test-line${line.kind === "ok" ? " ok" : line.kind === "fail" ? " fail" : line.kind === "mismatch" ? " warn" : ""}`} role="status">
              {line.kind === "testing" ? <span className="spinner" /> : line.kind === "ok" ? <CircleCheck {...ico} /> : line.kind === "fail" ? <CircleAlert {...ico} /> : line.kind === "mismatch" ? <TriangleAlert {...ico} /> : null}
              {line.text}
              {line.swap && (
                <button type="button" className="link" onClick={() => (pickEngine(line.swap!), setLine({ kind: "ok", text: `Switched to ${ENGINE_LABELS[line.swap!]}. Test again to be sure.` }))}>
                  Switch to {ENGINE_LABELS[line.swap]}
                </button>
              )}
            </p>
          )}
          <footer className="cx-foot">
            <button type="submit" className="btn" value="test" id="c-test" aria-busy={line?.kind === "testing" || undefined}>
              {line?.kind === "testing" ? "Stop test" : "Test connection"}
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn" value="save">
              Save
            </button>
            <button type="submit" className="btn btn--primary" value="connect">
              <PlugZap {...ico} />
              Save &amp; Connect
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
