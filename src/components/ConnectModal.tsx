import "./ConnectModal.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useStore } from "../store";
import { api, errText } from "../lib/api";
import { READ_PREFS, connUrl, parseUrl, serverOf } from "../lib/connUrl";
import { tlsDefault, portless } from "../lib/connRules";
import { caps, isFile, PORTS } from "../lib/caps";
import { pgWire } from "../lib/sql";
import { DEFAULT_LEVEL, type Consistency, type Conn, type Engine, type TlsMode, type ReadPref, type SecurityLevel } from "../types";
import { Select } from "./Select";
import { family, kindsOf, queryWords } from "../lib/engines";
import { GroupSelect } from "./GroupPicker";
import { ColorPicker, EnginePicker } from "./Picker";
import { ConnTile } from "./ConnTile";
import { CONN_COLOR_COUNT } from "../lib/connColors";
import { heartbeatOn } from "../lib/heartbeat";
import { ClipboardPaste, Eye, EyeOff, FolderOpen, KeyRound, Lock, PlugZap, Shield, SlidersHorizontal, ico } from "./Icon";
import type { ImportSeed, MissingField } from "../lib/connImport";
import { storedList, optNum, numText, OptUnit, Tri, tri, fromTri, SetItem, TriSelect, Protection, SecuritySection, strictOnly, QueryLimits, protectionOf, warnOf, useProtectLock } from "./ConnFields";
import { ConnImportNote } from "./ConnImportNote";
import { ConnTestLine, useConnTest } from "./ConnTest";
import { ConnTls, pickFile, restForm } from "./ConnTls";
import { basename, COPY } from "../lib/platform";

/** New connection and Edit connection: the engine, its address and sign-in, TLS, and the connection's own guard. */

/** Cassandra's consistency levels, as the Options list them; Local one is what a connection without one runs at */
const CASS_CONSISTENCY: [Consistency, string][] = [["LOCAL_ONE", "Local one"], ["LOCAL_QUORUM", "Local quorum"], ["ONE", "One"], ["QUORUM", "Quorum"], ["ALL", "All"]];
type ConnTab = "general" | "options" | "ssl" | "advanced";

const CONN_TABS: [ConnTab, string, typeof PlugZap][] = [["general", "General", PlugZap], ["options", "Options", Shield], ["ssl", "SSL", Lock], ["advanced", "Advanced", SlidersHorizontal]];

const optStr = (s: string) => s.trim() || undefined;

/** The fields an import fills or says are missing: each carries data-imp (filled) or data-imp-miss until it's edited */
type ImpField = "name" | "engine" | "host" | "port" | "database" | "user" | "password" | "file" | "authSource" | "instance";

/** what the clipboard didn't have (ImportCandidate.missing), and the fields it marks */
const MISS_FIELDS: Record<MissingField, ImpField[]> = {
  host: ["host", "port"],
  port: ["port"],
  engine: ["engine"],
  file: ["file"],
  database: ["database"],
  user: ["user"],
  password: ["password"],
};

// each import is its own form: a new one (Import from clipboard again, even the same text) starts it over from its values
const seedKeys = new WeakMap<ImportSeed, number>();
let seedCount = 0;
const seedKey = (s: ImportSeed) => {
  let k = seedKeys.get(s);
  if (k === undefined) seedKeys.set(s, (k = ++seedCount));
  return k;
};

type ConnectProps = { conn?: Conn; group?: string; imported?: ImportSeed; onClose: () => void };

/** The form as typed: a Conn's own fields, every one there. The numbers are their text, and TLS is "" until one is
 *  picked (tlsNow is what it will be). The guard's level, what it asks about, the warnings and the three-way switches
 *  keep their own state, shaped as the Options rows take them */
export type ConnDraft = Required<
  Pick<Conn, "name" | "engine" | "color" | "group" | "file" | "host" | "database" | "user" | "sslMode" | "sslCa" | "appName" | "srv" | "authSource" | "tlsCert" | "tlsKey" | "replicaSet" | "readPref" | "direct" | "keySep" | "cloudId" | "auth" | "pathPrefix" | "instance" | "readIntent" | "readOnly" | "extensions" | "datacenter" | "consistency">
> &
  Record<"port" | "rowLimit" | "statementTimeout" | "connectTimeout" | "serverCheck" | "scanCount", string> & { tls: TlsMode | "" };

export function ConnectModal(props: ConnectProps) {
  // an import is always a new connection: with conn, it's an edit and the import is ignored
  const imported = props.conn ? undefined : props.imported;
  return <ConnectForm key={imported ? seedKey(imported) : 0} {...props} imported={imported} />;
}

function ConnectForm({ conn, group: initialGroup, imported, onClose }: ConnectProps) {
  const conns = useStore((s) => s.conns);
  // where the fields start: the connection being edited, or what an import found (conn still means editing everywhere
  // else: the id, the level, the Unchanged placeholder)
  const cand = imported?.cand;
  const seed: Partial<Conn> = conn ?? (cand ? { ...cand.conn, name: cand.name, engine: cand.engine ?? undefined } : {});
  const seedEngine: Engine = seed.engine ?? "postgres";
  // the import's marks: filled fields and the ones the clipboard didn't have; editing a field drops its mark
  const impMiss = new Set<ImpField>((cand?.missing ?? []).flatMap((m) => MISS_FIELDS[m] ?? []));
  const impFilled = new Set<ImpField>(
    cand
      ? (
          [
            ["name", cand.name],
            ["engine", cand.engine],
            ["host", cand.conn.host],
            ["port", cand.conn.port],
            ["database", cand.conn.database],
            ["user", cand.conn.user],
            ["password", cand.password],
            ["file", cand.conn.file],
            ["authSource", cand.conn.authSource],
            ["instance", cand.conn.instance],
          ] as const
        )
          .filter(([, v]) => v !== undefined && v !== null && v !== "")
          .map(([f]) => f)
      : [],
  );
  const [edited, setEdited] = useState<ReadonlySet<ImpField>>(() => new Set());
  const edit = (...fs: ImpField[]) => setEdited((s) => (fs.every((f) => s.has(f)) ? s : new Set([...s, ...fs])));
  const mark = (f: ImpField) => (!cand || edited.has(f) ? {} : impMiss.has(f) ? { "data-imp-miss": "" } : impFilled.has(f) ? { "data-imp": "" } : {});
  // the note under the head: there until it's dismissed
  const [impNote, setImpNote] = useState(!!cand);
  const groups = [...new Set(conns.map((c) => c.group).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b));
  const settings = useStore((s) => s.settings);
  const [tab, setTab] = useState<ConnTab>("general");
  const [draft, setDraft] = useState<ConnDraft>(() => ({
    name: seed.name ?? "",
    engine: seedEngine,
    color: conn?.color ?? (conns.length % CONN_COLOR_COUNT) + 1,
    // Home groups it under this name; a group's menu or New connection card starts it there
    group: conn?.group ?? initialGroup ?? "",
    file: seed.file ?? "",
    // a Host or Port the clipboard didn't have starts empty, so its mark shows something's to fill in
    host: seed.host ?? (impMiss.has("host") ? "" : "localhost"),
    port: String(seed.port ?? (impMiss.has("port") ? "" : PORTS[seedEngine] ?? "")),
    database: seed.database ?? "",
    user: seed.user ?? "",
    rowLimit: numText(conn?.rowLimit),
    statementTimeout: numText(conn?.statementTimeout),
    sslMode: seed.sslMode ?? "prefer",
    sslCa: seed.sslCa ?? "",
    appName: seed.appName ?? "",
    connectTimeout: numText(seed.connectTimeout),
    // MongoDB
    srv: !!seed.srv,
    authSource: seed.authSource ?? "",
    tls: seed.tls ?? "",
    tlsCert: seed.tlsCert ?? "",
    // CockroachDB: the client certificate's key (the certificate is tlsCert)
    tlsKey: seed.tlsKey ?? "",
    replicaSet: seed.replicaSet ?? "",
    readPref: seed.readPref ?? "primary",
    direct: !!seed.direct,
    serverCheck: numText(seed.serverCheck),
    // Redis
    keySep: seed.keySep ?? ":",
    scanCount: numText(seed.scanCount),
    // Elasticsearch and OpenSearch
    cloudId: seed.cloudId ?? "",
    auth:
      // an imported Qdrant signs in with its API key: it has no password sign-in
      seed.auth ?? (cand && restForm(seedEngine)?.password === false ? "key" : conn && restForm(conn.engine)?.password && !conn.user ? "none" : "basic"),
    pathPrefix: seed.pathPrefix ?? "",
    // SQL Server
    instance: seed.instance ?? "",
    readIntent: !!seed.readIntent,
    // DuckDB: the file read only, and extensions downloaded on their own
    readOnly: !!seed.readOnly,
    extensions: !!seed.extensions,
    // Cassandra
    datacenter: seed.datacenter ?? "",
    consistency: seed.consistency ?? "LOCAL_ONE",
  }));
  // each change is a patch merged into the fields as they are by then, so several in one event all land
  const set = (patch: Partial<ConnDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const { engine, name } = draft;
  const [touched, setTouched] = useState(false);
  const [urlOnly, setUrlOnly] = useState(false);
  // an import writes its password in, so the eye is there to check it
  const [password, setPassword] = useState(cand?.password ?? "");
  // Password eye: there only while the field holds something typed (or moved over from a URL) in this dialog. An edit
  // starts empty, Unchanged, so the keychain's password is never on show; emptying the field hides it again
  const [showPass, setShowPass] = useState(false);
  useEffect(() => {
    if (!password) setShowPass(false);
  }, [password]);
  const passRef = useRef<HTMLInputElement>(null);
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
  const [protection, setProtection] = useState<Protection>(protectionOf(conn, seedEngine));
  // a Strict connection stays open for lowering only while this dialog is open
  useProtectLock();
  const [heartbeat, setHeartbeat] = useState<Tri>(tri(conn?.heartbeat));
  const [keepHistory, setKeepHistory] = useState<Tri>(tri(conn?.keepHistory));
  // SQL: the warnings that ask at any security level; a new connection follows Settings
  const [warn, setWarn] = useState(warnOf(conn));
  // Elastic Cloud: the Cloud ID in place of Host and Port (the Connection type's third choice)
  const [cloud, setCloud] = useState(!!seed.cloudId);
  const test = useConnTest();
  const { line, setLine } = test;
  // while a test runs the form is locked: every field turns into a placeholder and takes no input, so what's tested
  // is what was typed. The tabs still switch (look, don't touch); Save waits; Stop test and Cancel still work
  const testing = test.testing;
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.querySelectorAll<HTMLElement>(".cxn-id, .cx-panel").forEach((el) => (el.inert = testing));
  }, [testing]);
  const nameRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Partial<Record<ConnTab, HTMLButtonElement | null>>>({});
  const nameBad = touched && !name.trim();
  // a file on this Mac (SQLite, DuckDB): no host, password or network
  const lite = isFile(engine);
  const dk = engine === "duckdb";
  const mongo = engine === "mongo";
  const redis = engine === "redis";
  // Elasticsearch, OpenSearch and Qdrant: an http(s) address, a path prefix, an API key or nothing (Qdrant has no
  // password sign-in)
  const rest = restForm(engine);
  const sql = family(engine).family === "sql";
  const ms = engine === "mssql";
  // ClickHouse: over its HTTP interface, http on 8123 or https on 8443
  const ch = engine === "clickhouse";
  const cass = engine === "cassandra";
  // the engines that tell the server an application name (Advanced)
  const appNamed = pgWire(engine) || mongo || redis || ms;
  const can = caps(engine);
  // the help under Host, Password and the database field, where the engine has some
  const { help } = can;
  // a URL card and URL only, where the engine has a URL (Cassandra's CQL has none)
  const hasUrl = can.url;
  // Elastic Cloud: the Cloud ID holds the host and port (Elasticsearch only)
  const cloudOn = cloud && engine === "elasticsearch";
  // TLS as it will be, when it wasn't set. SQL Server: Encrypt on, as its drivers do since ODBC 18. A REST engine:
  // its own for a new connection; a saved one without it is off. Redis and Cassandra: off until picked (redis://; a
  // CA file doesn't turn Cassandra's on). MongoDB and the rest: on with an SRV record or a certificate.
  const tlsNow: TlsMode = draft.tls || tlsDefault(engine, { port: Number(draft.port) || undefined, srv: draft.srv, sslCa: draft.sslCa, tlsCert: draft.tlsCert }, !!conn && !!restForm(conn.engine));
  // only an engine with a URL shows one (caps `url`)
  const url = !hasUrl
    ? ""
    : urlDraft ??
      connUrl({
        engine,
        host: draft.host,
        port: draft.port,
        user: rest && draft.auth !== "basic" ? "" : draft.user,
        database: draft.database,
        file: draft.file,
        sslMode: draft.sslMode,
        srv: draft.srv,
        authSource: draft.authSource,
        replicaSet: draft.replicaSet,
        readPref: draft.readPref,
        tls: tlsNow !== "off",
        prefix: draft.pathPrefix,
        instance: draft.instance,
        tlsMode: tlsNow,
        readIntent: draft.readIntent,
        readOnly: dk && draft.readOnly,
      });
  const qBeat = queryWords(engine)[4];

  const pickEngine = (e: Engine) => {
    // MongoDB, Redis and SQL ask about different things: switching between them starts from every kind of the new one
    if (family(e).family !== family(engine).family) setProtection((p) => ({ ...p, list: kindsOf(e) }));
    set({ engine: e });
    edit("engine");
    if (!caps(e).url) setUrlOnly(false);
    // Qdrant signs in with an API key or nothing
    if (restForm(e)?.password === false && draft.auth === "basic") set({ auth: "key" });
    if (!isFile(e) && (!draft.port || Object.values(PORTS).includes(Number(draft.port)))) set({ port: String(PORTS[e]) });
    setLine(null);
  };

  const typeUrl = (v: string) => {
    setUrlDraft(v);
    const p = parseUrl(v, engine);
    if (!p) return;
    // the fields it fills are the URL's now, not the clipboard's
    edit("host", "port", "database", "user", "file", ...(p.password !== undefined ? (["password"] as const) : []));
    if (p.engine && p.engine !== engine) pickEngine(p.engine);
    if (p.engine === "sqlite") return set({ file: p.file ?? "" });
    if (p.engine === "duckdb") return set({ file: p.file ?? "", readOnly: !!p.readOnly });
    // the engine's own fields, then what every server URL has
    const f: Partial<ConnDraft> =
      p.engine === "mongo"
        ? { srv: !!p.srv, authSource: p.authSource ?? "", replicaSet: p.replicaSet ?? "", readPref: p.readPref ?? "primary" }
        : p.engine === "mssql"
          ? { instance: p.instance ?? "", tls: p.tlsMode ?? "on", readIntent: !!p.readIntent }
          : {};
    // http(s)://: Elasticsearch, OpenSearch or Qdrant's address with its path prefix; on another engine it is not one
    if (p.prefix !== undefined) {
      if (!rest && !restForm(p.engine)) return set(f);
      f.pathPrefix = p.prefix;
      setCloud(false);
    }
    // rediss:// or https:// (Redis, ClickHouse, the REST engines): TLS on; a TLS mode picked before stays when the
    // scheme agrees
    if (p.tls !== undefined && !p.tlsMode) f.tls = p.tls ? (draft.tls === "insecure" ? "insecure" : "on") : "off";
    set({ ...f, user: p.user ?? "", host: p.host ?? "", port: p.port ?? "", database: p.database ?? "", ...(p.sslMode ? { sslMode: p.sslMode } : {}) });
    // a password typed into the URL goes to the keychain field and out of the URL
    if (p.password !== undefined) {
      setPassword(p.password);
      setUrlDraft(null);
    }
  };

  // what an engine keeps beside the fields every server connection has
  const ownFields: Partial<Record<Engine, () => Partial<Conn>>> = {
    mongo: () => ({
      srv: draft.srv || undefined,
      authSource: optStr(draft.authSource),
      tls: draft.tls || undefined,
      tlsCert: optStr(draft.tlsCert),
      replicaSet: optStr(draft.replicaSet),
      readPref: draft.readPref === "primary" ? undefined : draft.readPref,
      direct: draft.direct || undefined,
      serverCheck: optNum(draft.serverCheck),
    }),
    redis: () => ({
      tls: draft.tls && draft.tls !== "off" ? draft.tls : undefined,
      tlsCert: optStr(draft.tlsCert),
      keySep: draft.keySep === ":" ? undefined : draft.keySep,
      scanCount: optNum(draft.scanCount),
    }),
    // TLS written even when on: the dialog reads a missing one as on
    mssql: () => ({ instance: optStr(draft.instance), tls: tlsNow, readIntent: draft.readIntent || undefined }),
    cockroach: () => ({ tlsCert: optStr(draft.tlsCert), tlsKey: optStr(draft.tlsKey) }),
    clickhouse: () => ({ tls: tlsNow }),
    cassandra: () => ({
      tls: tlsNow === "off" ? undefined : tlsNow,
      tlsCert: optStr(draft.tlsCert),
      datacenter: optStr(draft.datacenter),
      consistency: draft.consistency === "LOCAL_ONE" ? undefined : draft.consistency,
    }),
  };

  const build = (): Conn => ({
    id: conn?.id ?? "",
    name: name.trim(),
    engine,
    color: draft.color,
    group: draft.group.trim() || undefined,
    level,
    protect: storedList(protection.list, engine),
    // Touch ID and the unlock window mean something only under Strict
    ...strictOnly(level, protection),
    rowLimit: optNum(draft.rowLimit),
    statementTimeout: optNum(draft.statementTimeout),
    heartbeat: lite ? undefined : fromTri(heartbeat),
    keepHistory: fromTri(keepHistory),
    warnBigLimit: sql ? fromTri(warn.limit) : undefined,
    warnUpdateAll: sql ? fromTri(warn.update) : undefined,
    ...(lite
      ? { file: draft.file.trim(), ...(dk ? { readOnly: draft.readOnly || undefined, extensions: draft.extensions || undefined } : {}) }
      : rest
        ? {
            host: draft.host.trim() || "localhost",
            port: Number(draft.port) || PORTS[engine],
            user: draft.auth === "basic" ? draft.user.trim() || undefined : undefined,
            auth: draft.auth === "basic" ? undefined : draft.auth,
            // the Cloud ID's address is https; a cluster's own is what TLS says (written even when off: missing reads as off)
            tls: tlsNow,
            sslCa: optStr(draft.sslCa),
            tlsCert: optStr(draft.tlsCert),
            cloudId: cloudOn ? optStr(draft.cloudId) : undefined,
            pathPrefix: optStr(draft.pathPrefix.replace(/^\/+|\/+$/g, "")),
            connectTimeout: optNum(draft.connectTimeout),
          }
        : {
          host: draft.host.trim() || "localhost",
          // SQL Server: a named instance without a port asks SQL Server Browser for it
          port: portless(engine, { srv: draft.srv, instance: draft.instance, port: draft.port }) ? undefined : Number(draft.port) || PORTS[engine],
          database: draft.database.trim() || undefined,
          user: draft.user.trim() || undefined,
          sslMode: mongo || draft.sslMode === "prefer" ? undefined : draft.sslMode,
          sslCa: optStr(draft.sslCa),
          appName: appNamed ? optStr(draft.appName) : undefined,
          connectTimeout: optNum(draft.connectTimeout),
          ...ownFields[engine]?.(),
          }),
  });

  const chooseFile = async () => {
    const f = await pickFile(dk ? "Choose a DuckDB database" : "Choose an SQLite database", (v) => set({ file: v }));
    if (f) edit("file");
    if (f && !name.trim()) set({ name: basename(f) });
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
    if (action === "test" && test.stop()) return;
    const c = build();
    if (action === "test") {
      // a SQL Server named instance has no port: host\instance
      return void test.run(c, password || null, lite ? `Opening ${draft.file}` : cloudOn ? "Connecting to Elastic Cloud" : `Connecting to ${serverOf(c)}`);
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
          <ConnTile conn={{ engine, color: draft.color }} typed />
          <div className="auth-head-text">
            <h2 id="cx-title">{conn ? "Edit connection" : "New connection"}</h2>
            <p>Everything stays on {COPY.here}, in {COPY.dataDir}.</p>
          </div>
          {/* one connection in the clipboard opens a fresh New connection, filled; two or more (or none), the import list */}
          {!conn && (
            <button type="button" className="btn btn--quiet cxn-paste" title="Fill this form from the clipboard" onClick={() => void useStore.getState().importClipboard()}>
              <ClipboardPaste {...ico} />
              Import from clipboard
            </button>
          )}
        </div>
        {/* what an import filled, from which keys, and what wasn't there. Values are never repeated here, so it can't
            show the password */}
        {cand && imported && impNote && <ConnImportNote imported={imported} guess={impMiss.has("engine")} onHide={() => setImpNote(false)} />}
        <form ref={formRef} onSubmit={submit} noValidate data-testing={testing || undefined} aria-busy={testing || undefined}>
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
              {...mark("name")}
              onBlur={() => name && setTouched(true)}
              onChange={(e) => (set({ name: e.target.value }), edit("name"))}
            />
            {nameBad && (
              <span className="help err" id="c-name-h">
                Give the connection a name so you can find it again
              </span>
            )}
            </div>
            <div className="cxn-f">
              <label htmlFor="c-color">Color</label>
              <ColorPicker id="c-color" value={draft.color} engine={engine} onChange={(c) => set({ color: c })} />
            </div>
            <div className="cxn-f cxn-group">
              <label htmlFor="c-group">Group</label>
              <GroupSelect id="c-group" value={draft.group} groups={groups} onChange={(g) => set({ group: g })} />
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
                {k === "ssl" ? can.tlsTab : label}
              </button>
            ))}
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-general" aria-labelledby="ct-general" hidden={tab !== "general"}>
            <div className="cx-grid">
              <label htmlFor="c-engine">Engine</label>
              <span className="cx-full cxn-eng" {...mark("engine")}>
                <EnginePicker id="c-engine" value={engine} onChange={(e) => (pickEngine(e), setUrlDraft(null))} />
              </span>
              {lite ? (
                <>
                  <label htmlFor="c-file">File</label>
                  <span className="with-btn cx-full">
                    <input className="field mono" id="c-file" placeholder={dk ? "~/data/funnels.duckdb" : "~/data/analytics.sqlite"} autoComplete="off" spellCheck={false} value={draft.file} {...mark("file")} onChange={(e) => (set({ file: e.target.value }), setUrlDraft(null), edit("file"))} />
                    <button type="button" className="btn" onClick={chooseFile}>
                      <FolderOpen {...ico} />
                      Choose
                    </button>
                  </span>
                  {dk && (
                    <>
                      <span className="help cx-full cx-under">A file that isn't there yet is made when you connect.</span>
                      <span className="cx-label">Read only</span>
                      <label className="check cx-full">
                        <input type="checkbox" aria-describedby="c-dkro-h" checked={draft.readOnly} onChange={(e) => (set({ readOnly: e.target.checked }), setUrlDraft(null), setLine(null))} />
                        Open the file read only
                      </label>
                      <span className="help cx-full cx-under" id="c-dkro-h">
                        DuckDB lets one program at a time open a file to write, and no one else in while it does. Read only shares the file with other programs that only read it.
                      </span>
                    </>
                  )}
                </>
              ) : (
                <>
                  {hasUrl && (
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
                    </>
                  )}
                  {cloudOn && (
                    <>
                      <label htmlFor="c-cloud">Cloud ID</label>
                      <input className="field mono cx-full" id="c-cloud" autoComplete="off" spellCheck={false} aria-describedby="c-cloud-h" value={draft.cloudId} onChange={(e) => set({ cloudId: e.target.value })} />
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
                            <button type="button" aria-pressed={draft.auth === "basic"} onClick={() => (set({ auth: "basic" }), setUrlDraft(null))}>
                              Password
                            </button>
                          )}
                          <button type="button" aria-pressed={draft.auth === "key"} onClick={() => (set({ auth: "key" }), setUrlDraft(null))}>
                            API key
                          </button>
                          <button type="button" aria-pressed={draft.auth === "none"} onClick={() => (set({ auth: "none" }), setUrlDraft(null))}>
                            Nothing
                          </button>
                        </span>
                      </span>
                    </>
                  )}
                  {!urlOnly && !cloudOn && (
                    <>
                      <label htmlFor="c-host">Host</label>
                      <input className={`field mono${mongo && draft.srv ? " cx-full" : ""}`} id="c-host" autoComplete="off" spellCheck={false} value={draft.host} {...mark("host")} onChange={(e) => (set({ host: e.target.value }), setUrlDraft(null), edit("host"))} />
                      {!(mongo && draft.srv) && (
                        <>
                          <label htmlFor="c-port">Port</label>
                          <input className="field mono" id="c-port" inputMode="numeric" autoComplete="off" value={draft.port} {...mark("port")} onChange={(e) => (set({ port: e.target.value.replace(/\D/g, "") }), setUrlDraft(null), edit("port"))} />
                        </>
                      )}
                      {help.host && <span className="help cx-full cx-under">{help.host}</span>}
                      {ms && (
                        <>
                          <label htmlFor="c-inst">Instance</label>
                          <input className="field mono cx-full" id="c-inst" placeholder="Default instance" autoComplete="off" spellCheck={false} aria-describedby="c-inst-h" value={draft.instance} {...mark("instance")} onChange={(e) => (set({ instance: e.target.value }), setUrlDraft(null), edit("instance"))} />
                          <span className="help cx-full cx-under" id="c-inst-h">
                            A named instance, like SQLEXPRESS. Leave Port empty and ypacapy asks SQL Server Browser on UDP 1434 for it.
                          </span>
                        </>
                      )}
                    </>
                  )}
                  {!urlOnly && (!rest || draft.auth === "basic") && (
                    <>
                      <label htmlFor="c-user">User</label>
                      <input className="field mono cx-full" id="c-user" autoComplete="username" spellCheck={false} placeholder={ch ? "default" : undefined} value={draft.user} {...mark("user")} onChange={(e) => (set({ user: e.target.value }), setUrlDraft(null), edit("user"))} />
                    </>
                  )}
                  {(!rest || draft.auth === "basic") && (
                    <>
                      <label htmlFor="c-pass">Password</label>
                      <span className="cx-full cx-pw">
                        <input ref={passRef} className="field" id="c-pass" type={showPass ? "text" : "password"} autoComplete="current-password" spellCheck={false} aria-describedby="c-pass-h" placeholder={conn ? "Unchanged" : ""} value={password} {...mark("password")} onChange={(e) => (setPassword(e.target.value), edit("password"))} />
                        {password && (
                          <button type="button" className="cx-eye" aria-label={showPass ? "Hide password" : "Show password"} aria-pressed={showPass} aria-controls="c-pass" onClick={() => (setShowPass(!showPass), passRef.current?.focus())}>
                            {showPass ? <EyeOff {...ico} /> : <Eye {...ico} />}
                          </button>
                        )}
                      </span>
                      {help.password && !urlOnly && <span className="help cx-full cx-under">{help.password}</span>}
                    </>
                  )}
                  {rest && draft.auth === "key" && (
                    <>
                      <label htmlFor="c-apikey">API key</label>
                      <input className="field mono cx-full" id="c-apikey" type="password" autoComplete="off" spellCheck={false} aria-describedby="c-apikey-h" placeholder={conn?.auth === "key" ? "Unchanged" : ""} value={password} {...mark("password")} onChange={(e) => (setPassword(e.target.value), edit("password"))} />
                      <span className="help cx-full cx-under" id="c-apikey-h">
                        {rest.keyHelp}
                      </span>
                    </>
                  )}
                  {!urlOnly && !rest && (
                    <>
                      <label htmlFor="c-db">{can.db}</label>
                      <input className="field mono cx-full" id="c-db" autoComplete="off" spellCheck={false} placeholder={redis ? "0" : ch ? "default" : undefined} inputMode={redis ? "numeric" : undefined} value={draft.database} {...mark("database")} onChange={(e) => (edit("database"), set({ database: redis ? e.target.value.replace(/\D/g, "") : e.target.value }), setUrlDraft(null))} />
                      {help.db && <span className="help cx-full cx-under">{help.db}</span>}
                      {cass && (
                        <>
                          <label htmlFor="c-dc">Datacenter</label>
                          <input className="field mono cx-full" id="c-dc" autoComplete="off" spellCheck={false} aria-describedby="c-dc-h" value={draft.datacenter} onChange={(e) => set({ datacenter: e.target.value })} />
                          <span className="help cx-full cx-under" id="c-dc-h">
                            Reads and writes go to this datacenter's nodes. Empty uses the one Host is in.
                          </span>
                        </>
                      )}
                      {mongo && (
                        <>
                          <label htmlFor="c-authdb">Auth database</label>
                          <input className="field mono cx-full" id="c-authdb" placeholder="admin" aria-describedby="c-authdb-h" autoComplete="off" spellCheck={false} value={draft.authSource} {...mark("authSource")} onChange={(e) => (set({ authSource: e.target.value }), setUrlDraft(null), edit("authSource"))} />
                          <span className="help cx-full cx-under" id="c-authdb-h">
                            The database the user is defined in. Empty uses admin.
                          </span>
                          <span className="cx-label">SRV record</span>
                          <label className="check cx-full">
                            <input type="checkbox" checked={draft.srv} onChange={(e) => (set({ srv: e.target.checked }), setUrlDraft(null))} />
                            Host is a DNS seed list name (mongodb+srv), so there is no port
                          </label>
                        </>
                      )}
                    </>
                  )}
                </>
              )}
              {!lite && !(rest && draft.auth === "none") && (
                <span className="help cx-full cx-under cxn-keychain" id="c-pass-h">
                  <KeyRound {...ico} />
                  {rest && draft.auth === "key" ? `The API key stays in ${COPY.store} on ${COPY.here}` : `Passwords stay in ${COPY.store} on ${COPY.here}`}
                </span>
              )}
            </div>
            {/* the URL, in its own card under the fields; a Cloud ID stands in for it */}
            {!cloudOn && hasUrl && (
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
              <QueryLimits id="c" engine={engine} rowLimit={draft.rowLimit} onRowLimit={(v) => set({ rowLimit: v })} stmtTimeout={draft.statementTimeout} onStmtTimeout={(v) => set({ statementTimeout: v })} />
              {!lite && (
                <SetItem label="Connection heartbeat" desc={qBeat} htmlFor="c-beat">
                  <TriSelect id="c-beat" value={heartbeat} onChange={setHeartbeat} on={heartbeatOn(settings)} />
                </SetItem>
              )}
              {cass && (
                <SetItem label="Consistency" desc="For every read and write on this connection. Local quorum waits for most replicas in the datacenter" htmlFor="c-cl">
                  <Select id="c-cl" className="field set-choice" value={draft.consistency} onChange={(e) => set({ consistency: e.target.value as Consistency })}>
                    {CASS_CONSISTENCY.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </SetItem>
              )}
              <SetItem label="Keep query history" desc="Off keeps this connection's runs out of History" htmlFor="c-hist">
                <TriSelect id="c-hist" value={keepHistory} onChange={setKeepHistory} on={settings.keepHistory !== false} />
              </SetItem>
            </div>
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-ssl" aria-labelledby="ct-ssl" hidden={tab !== "ssl"}>
            <ConnTls draft={draft} set={set} tlsNow={tlsNow} cloudOn={cloudOn} dropUrl={() => setUrlDraft(null)} />
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-advanced" aria-labelledby="ct-advanced" hidden={tab !== "advanced"}>
            {dk ? (
              <div className="cx-grid">
                <span className="cx-label">Extensions</span>
                <label className="check cx-full">
                  <input type="checkbox" aria-describedby="c-dkext-h" checked={draft.extensions} onChange={(e) => set({ extensions: e.target.checked })} />
                  Install the ones a query needs, from extensions.duckdb.org
                </label>
                <span className="help cx-full cx-under" id="c-dkext-h">
                  Off, ypacapy never downloads one on its own: a query that needs httpfs or spatial says so. Parquet and JSON are built in. A typed INSTALL still works, and the guard asks about it.
                </span>
              </div>
            ) : lite ? (
              none("Nothing to set for an SQLite file.")
            ) : (
              <div className="cx-grid">
                {appNamed && (
                  <>
                    <label htmlFor="c-app">Application name</label>
                    <input className="field mono cx-full" id="c-app" placeholder="ypacapy" autoComplete="off" spellCheck={false} value={draft.appName} onChange={(e) => set({ appName: e.target.value })} />
                  </>
                )}
                <label htmlFor="c-ctimeout">Connect timeout</label>
                <span className="cx-full">
                  <OptUnit id="c-ctimeout" unit="s" placeholder="15" value={draft.connectTimeout} onChange={(v) => set({ connectTimeout: v })} />
                </span>
                {ms && (
                  <>
                    <span className="cx-label">Read-only intent</span>
                    <label className="check cx-full">
                      <input type="checkbox" aria-describedby="c-ro-h" checked={draft.readIntent} onChange={(e) => (set({ readIntent: e.target.checked }), setUrlDraft(null))} />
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
                    <input className="field mono cx-full" id="c-prefix" placeholder="/" aria-describedby="c-prefix-h" autoComplete="off" spellCheck={false} value={draft.pathPrefix} onChange={(e) => (set({ pathPrefix: e.target.value }), setUrlDraft(null))} />
                    <span className="help cx-full cx-under" id="c-prefix-h">
                      For a cluster behind a proxy on a sub-path, such as /es. Every request goes under it.
                    </span>
                  </>
                )}
                {mongo && (
                  <>
                    <label htmlFor="c-rs">Replica set</label>
                    <input className="field mono cx-full" id="c-rs" placeholder="Read from the server" autoComplete="off" spellCheck={false} value={draft.replicaSet} onChange={(e) => (set({ replicaSet: e.target.value }), setUrlDraft(null))} />
                    <label htmlFor="c-readpref">Read from</label>
                    <span className="cx-full">
                      <Select id="c-readpref" className="field" value={draft.readPref} onChange={(e) => (set({ readPref: e.target.value as ReadPref }), setUrlDraft(null))}>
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
                      <input type="checkbox" checked={draft.direct} onChange={(e) => set({ direct: e.target.checked })} />
                      Talk to this host only, not the rest of its replica set
                    </label>
                    <label htmlFor="c-hb">Server check</label>
                    <span className="cx-full">
                      <OptUnit id="c-hb" unit="s" placeholder="60" value={draft.serverCheck} onChange={(v) => set({ serverCheck: v })} />
                    </span>
                    <span className="help cx-full cx-under">While connected, the driver sends hello to each host at this interval to find the primary. It cannot be turned off.</span>
                  </>
                )}
                {redis && (
                  <>
                    <label htmlFor="c-sep">Key separator</label>
                    <input className="field mono cx-full" id="c-sep" autoComplete="off" spellCheck={false} aria-describedby="c-sep-h" value={draft.keySep} onChange={(e) => set({ keySep: e.target.value })} />
                    <span className="help cx-full cx-under" id="c-sep-h">
                      The tree groups keys into folders on it: user:3107 goes in user. Empty shows every key flat.
                    </span>
                    <label htmlFor="c-scan">Keys per scan</label>
                    <span className="cx-full">
                      <OptUnit id="c-scan" unit="keys" placeholder="1000" value={draft.scanCount} onChange={(v) => set({ scanCount: v })} />
                    </span>
                    <span className="help cx-full cx-under">The tree reads keys with SCAN, about this many per call, and only when you ask for more. It never sends KEYS.</span>
                  </>
                )}
              </div>
            )}
          </div>

          {line && <ConnTestLine line={line} setLine={setLine} pickEngine={pickEngine} />}
          <footer className="cx-foot">
            <button type="submit" className="btn" value="test" id="c-test" aria-busy={testing || undefined}>
              {testing ? "Stop test" : "Test connection"}
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn" value="save" disabled={testing}>
              Save
            </button>
            <button type="submit" className="btn btn--primary" value="connect" disabled={testing}>
              <PlugZap {...ico} />
              Save &amp; Connect
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
