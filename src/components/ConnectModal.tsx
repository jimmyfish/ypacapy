import "./ConnectModal.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { DEFAULT_ROW_LIMIT, uid, useStore } from "../store";
import { api, errText } from "../lib/api";
import { READ_PREFS, connUrl, parseUrl } from "../lib/connUrl";
import { caps, ENGINE_FULL_NAME, ENGINE_NAME, isFile, PORTS } from "../lib/caps";
import { pgWire } from "../lib/sql";
import { DEFAULT_LEVEL, type Consistency, type SearchAuth, type Conn, type Engine, type TlsMode, type ReadPref, type SecurityLevel, type SslMode } from "../types";
import { Select } from "./Select";
import { family, kindsOf, queryWords } from "../lib/engines";
import { GroupSelect } from "./GroupPicker";
import { ColorPicker, EnginePicker } from "./Picker";
import { ConnTile } from "./ConnTile";
import { CONN_COLOR_COUNT } from "../lib/connColors";
import { heartbeatOn } from "../lib/heartbeat";
import { CircleAlert, CircleCheck, ClipboardCheck, ClipboardPaste, Eye, EyeOff, FolderOpen, KeyRound, Lock, PlugZap, Shield, SlidersHorizontal, TriangleAlert, X, ico, icoC } from "./Icon";
import type { ImportSeed } from "../lib/connImport";
import { storedList, optNum, OptUnit, Tri, tri, fromTri, SetItem, TriSelect, Protection, Warn, SecuritySection } from "./ConnFields";
import { basename, COPY } from "../lib/platform";

/** New connection and Edit connection: the engine, its address and sign-in, TLS, and the connection's own guard. */

const SSL_MODES: [SslMode, string][] = [["disable", "Disable"], ["prefer", "Prefer"], ["require", "Require"], ["verify-ca", "Verify CA"], ["verify-full", "Verify full"]];

/** A REST engine's form; null for any other */
const restForm = (e: Engine | undefined) => family(e).rest?.form ?? null;

/** Cassandra's consistency levels, as the Options list them; Local one is what a connection without one runs at */
const CASS_CONSISTENCY: [Consistency, string][] = [["LOCAL_ONE", "Local one"], ["LOCAL_QUORUM", "Local quorum"], ["ONE", "One"], ["QUORUM", "Quorum"], ["ALL", "All"]];
const TLS_CHOICES: [TlsMode, string][] = [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

/** SQL Server's Encrypt: off still encrypts the sign-in, as SQL Server's own clients do */
const MS_ENCRYPT: [TlsMode, string][] = [["off", "Off, only the sign-in is encrypted"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

type ConnTab = "general" | "options" | "ssl" | "advanced";

const CONN_TABS: [ConnTab, string, typeof PlugZap][] = [["general", "General", PlugZap], ["options", "Options", Shield], ["ssl", "SSL", Lock], ["advanced", "Advanced", SlidersHorizontal]];

const optStr = (s: string) => s.trim() || undefined;

/** Picks a file for set; the path, or null when the dialog was closed */
async function pickFile(title: string, set: (f: string) => void): Promise<string | null> {
  const f = await openDialog({ multiple: false, directory: false, title }).catch(() => null);
  if (typeof f === "string") set(f);
  return typeof f === "string" ? f : null;
}

/** A path with Choose beside it: a CA file, a client certificate or its key. help goes under it. */
function FileField({ id, label, placeholder, value, set, title, help, disabled }: { id: string; label: string; placeholder: string; value: string; set: (f: string) => void; title: string; help?: string; disabled?: boolean }) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <span className="with-btn cx-full">
        <input className="field mono" id={id} placeholder={placeholder} aria-describedby={help ? `${id}-h` : undefined} autoComplete="off" spellCheck={false} disabled={disabled} value={value} onChange={(e) => set(e.target.value)} />
        <button type="button" className="btn" disabled={disabled} onClick={() => void pickFile(title, set)}>
          <FolderOpen {...ico} />
          Choose
        </button>
      </span>
      {help && (
        <span className="help cx-full cx-under" id={`${id}-h`}>
          {help}
        </span>
      )}
    </>
  );
}

/** The fields an import fills or says are missing: each carries data-imp (filled) or data-imp-miss until it's edited */
type ImpField = "name" | "engine" | "host" | "port" | "database" | "user" | "password" | "file" | "authSource" | "instance";

/** what the clipboard didn't have, in the form's words (ImportCandidate.missing, lower case), and the fields it marks */
const MISS_FIELDS: Record<string, ImpField[]> = {
  host: ["host", "port"],
  port: ["port"],
  "the engine": ["engine"],
  "the file": ["file"],
  database: ["database"],
  user: ["user"],
  password: ["password"],
};

/** "a", "a and b", "a, b and c" */
const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// each import is its own form: a new one (Import from clipboard again, even the same text) starts it over from its values
const seedKeys = new WeakMap<ImportSeed, number>();
let seedCount = 0;
const seedKey = (s: ImportSeed) => {
  let k = seedKeys.get(s);
  if (k === undefined) seedKeys.set(s, (k = ++seedCount));
  return k;
};

type ConnectProps = { conn?: Conn; group?: string; imported?: ImportSeed; onClose: () => void };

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
  const impMiss = new Set<ImpField>((cand?.missing ?? []).flatMap((m) => MISS_FIELDS[m.toLowerCase()] ?? []));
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
  // the note under the head: there until it's dismissed; its keys list starts closed
  const [impNote, setImpNote] = useState(!!cand);
  const [impKeys, setImpKeys] = useState(false);
  // Home groups it under this name; a group's menu or New connection card starts it there
  const [group, setGroup] = useState(conn?.group ?? initialGroup ?? "");
  const groups = [...new Set(conns.map((c) => c.group).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b));
  const settings = useStore((s) => s.settings);
  const [tab, setTab] = useState<ConnTab>("general");
  const [engine, setEngine] = useState<Engine>(seedEngine);
  const [name, setName] = useState(seed.name ?? "");
  const [color, setColor] = useState(conn?.color ?? (conns.length % CONN_COLOR_COUNT) + 1);
  const [touched, setTouched] = useState(false);
  const [urlOnly, setUrlOnly] = useState(false);
  const [file, setFile] = useState(seed.file ?? "");
  // a Host or Port the clipboard didn't have starts empty, so its mark shows something's to fill in
  const [host, setHost] = useState(seed.host ?? (impMiss.has("host") ? "" : "localhost"));
  const [port, setPort] = useState(String(seed.port ?? (impMiss.has("port") ? "" : PORTS[seedEngine] ?? "")));
  const [database, setDatabase] = useState(seed.database ?? "");
  const [user, setUser] = useState(seed.user ?? "");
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
  const [protection, setProtection] = useState<Protection>({
    touchId: !!conn?.touchId,
    window: conn?.unlockWindow ?? 0,
    list: conn?.protect ?? kindsOf(seedEngine),
  });
  // a Strict connection stays open for lowering only while this dialog is open
  useEffect(() => () => void api.lockProtect().catch(() => {}), []);
  const [rowLimit, setRowLimit] = useState(conn?.rowLimit ? String(conn.rowLimit) : "");
  const [stmtTimeout, setStmtTimeout] = useState(conn?.statementTimeout ? String(conn.statementTimeout) : "");
  const [sslMode, setSslMode] = useState<SslMode>(seed.sslMode ?? "prefer");
  const [sslCa, setSslCa] = useState(seed.sslCa ?? "");
  const [appName, setAppName] = useState(seed.appName ?? "");
  const [connectTimeout, setConnectTimeout] = useState(seed.connectTimeout ? String(seed.connectTimeout) : "");
  const [heartbeat, setHeartbeat] = useState<Tri>(tri(conn?.heartbeat));
  const [keepHistory, setKeepHistory] = useState<Tri>(tri(conn?.keepHistory));
  // SQL: the warnings that ask at any security level; a new connection follows Settings
  const [warn, setWarn] = useState<Warn>({ limit: tri(conn?.warnBigLimit), update: tri(conn?.warnUpdateAll) });
  // MongoDB
  const [srv, setSrv] = useState(!!seed.srv);
  const [authSource, setAuthSource] = useState(seed.authSource ?? "");
  const [tls, setTls] = useState<TlsMode | "">(seed.tls ?? "");
  const [tlsCert, setTlsCert] = useState(seed.tlsCert ?? "");
  // CockroachDB: the client certificate's key (the certificate is tlsCert)
  const [tlsKey, setTlsKey] = useState(seed.tlsKey ?? "");
  const [replicaSet, setReplicaSet] = useState(seed.replicaSet ?? "");
  const [readPref, setReadPref] = useState<ReadPref>(seed.readPref ?? "primary");
  const [direct, setDirect] = useState(!!seed.direct);
  const [serverCheck, setServerCheck] = useState(seed.serverCheck ? String(seed.serverCheck) : "");
  // Redis
  const [keySep, setKeySep] = useState(seed.keySep ?? ":");
  const [scanCount, setScanCount] = useState(seed.scanCount ? String(seed.scanCount) : "");
  // Elasticsearch and OpenSearch
  const [cloud, setCloud] = useState(!!seed.cloudId);
  const [cloudId, setCloudId] = useState(seed.cloudId ?? "");
  const [auth, setAuth] = useState<SearchAuth>(
    // an imported Qdrant signs in with its API key: it has no password sign-in
    seed.auth ?? (cand && restForm(seedEngine)?.password === false ? "key" : conn && restForm(conn.engine)?.password && !conn.user ? "none" : "basic"),
  );
  const [pathPrefix, setPathPrefix] = useState(seed.pathPrefix ?? "");
  // SQL Server
  const [instance, setInstance] = useState(seed.instance ?? "");
  const [readIntent, setReadIntent] = useState(!!seed.readIntent);
  // DuckDB: the file read only, and extensions downloaded on their own
  const [readOnly, setReadOnly] = useState(!!seed.readOnly);
  const [extensions, setExtensions] = useState(!!seed.extensions);
  // Cassandra
  const [datacenter, setDatacenter] = useState(seed.datacenter ?? "");
  const [consistency, setConsistency] = useState<Consistency>(seed.consistency ?? "LOCAL_ONE");
  // mismatch: connected, but the cluster is the other one of Elasticsearch and OpenSearch. An ok line can offer a swap
  // too (MySQL and MariaDB share a driver, so nothing is wrong): `swapped` is the line once it's taken
  const [line, setLine] = useState<{ kind: "testing" | "ok" | "fail" | "stopped" | "mismatch"; text: string; swap?: Engine; swapped?: string } | null>(null);
  // while a test runs the form is locked: every field turns into a placeholder and takes no input, so what's tested
  // is what was typed. The tabs still switch (look, don't touch); Save waits; Stop test and Cancel still work
  const testing = line?.kind === "testing";
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.querySelectorAll<HTMLElement>(".cxn-id, .cx-panel").forEach((el) => (el.inert = testing));
  }, [testing]);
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
  const crdb = engine === "cockroach";
  // ClickHouse: over its HTTP interface, http on 8123 or https on 8443
  const ch = engine === "clickhouse";
  const cass = engine === "cassandra";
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
  const tlsUnset = (): TlsMode => {
    if (ms) return "on";
    if (rest) return conn && restForm(conn.engine) ? "off" : rest.newTls;
    if (redis || cass) return "off";
    return srv || sslCa || tlsCert ? "on" : "off";
  };
  const tlsNow: TlsMode = tls || tlsUnset();
  // only an engine with a URL shows one (caps `url`)
  const url = !hasUrl ? "" : urlDraft ?? connUrl({ engine, host, port, user: rest && auth !== "basic" ? "" : user, database, file, sslMode, srv, authSource, replicaSet, readPref, tls: tlsNow !== "off", prefix: pathPrefix, instance, tlsMode: tlsNow, readIntent, readOnly: dk && readOnly });
  const [qLimit, qLimitDesc, qTimeout, qTimeoutDesc, qBeat] = queryWords(engine);

  const pickEngine = (e: Engine) => {
    // MongoDB, Redis and SQL ask about different things: switching between them starts from every kind of the new one
    if (family(e).family !== family(engine).family) setProtection((p) => ({ ...p, list: kindsOf(e) }));
    setEngine(e);
    edit("engine");
    if (!caps(e).url) setUrlOnly(false);
    // Qdrant signs in with an API key or nothing
    if (restForm(e)?.password === false && auth === "basic") setAuth("key");
    if (!isFile(e) && (!port || Object.values(PORTS).includes(Number(port)))) setPort(String(PORTS[e]));
    setLine(null);
  };

  // The TLS tab of an engine that turns TLS off and on (every one but the SQL ones with an SSL mode): the choice,
  // its help line, a CA file and, where the server can ask for one, a client certificate. A function, not a
  // component: the fields keep their focus across renders.
  const tlsGrid = (o: {
    label?: string;
    options?: [TlsMode, string][];
    value?: TlsMode;
    disabled?: boolean;
    onChange: (v: TlsMode) => void;
    help: string;
    ca: { placeholder: string; help?: string; disabled?: boolean };
    cert?: { help?: string };
  }) => (
    <div className="cx-grid">
      <label htmlFor="c-tls">{o.label ?? "TLS"}</label>
      <span className="cx-full">
        <Select id="c-tls" className="field" value={o.value ?? tlsNow} disabled={o.disabled} onChange={(e) => o.onChange(e.target.value as TlsMode)}>
          {(o.options ?? TLS_CHOICES).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
      </span>
      <span className="help cx-full cx-under">{o.help}</span>
      <FileField id="c-tlsca" label="CA file" placeholder={o.ca.placeholder} value={sslCa} set={setSslCa} title="Choose a CA certificate" help={o.ca.help} disabled={o.ca.disabled} />
      {o.cert && <FileField id="c-tlscert" label="Client certificate" placeholder="~/certs/client.pem" value={tlsCert} set={setTlsCert} title="Choose a client certificate" help={o.cert.help} />}
    </div>
  );

  // ClickHouse: TLS picks the port too, while the port is one of its two (or empty)
  const chTls = (v: TlsMode) => {
    setTls(v);
    setUrlDraft(null);
    if (!port || port === "8123" || port === "8443") setPort(v === "off" ? "8123" : "8443");
  };

  const typeUrl = (v: string) => {
    setUrlDraft(v);
    const p = parseUrl(v, engine);
    if (!p) return;
    // the fields it fills are the URL's now, not the clipboard's
    edit("host", "port", "database", "user", "file", ...(p.password !== undefined ? (["password"] as const) : []));
    if (p.engine && p.engine !== engine) pickEngine(p.engine);
    if (p.engine === "sqlite") return setFile(p.file ?? "");
    if (p.engine === "duckdb") return (setFile(p.file ?? ""), setReadOnly(!!p.readOnly));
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
    // http(s)://: Elasticsearch, OpenSearch or Qdrant's address with its path prefix; on another engine it is not one
    if (p.prefix !== undefined) {
      if (!rest && !restForm(p.engine)) return;
      setPathPrefix(p.prefix);
      setCloud(false);
    }
    // rediss:// or https:// (Redis, ClickHouse, the REST engines): TLS on; a TLS mode picked before stays when the
    // scheme agrees
    if (p.tls !== undefined) setTls(p.tls ? (tls === "insecure" ? "insecure" : "on") : "off");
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

  // what an engine keeps beside the fields every server connection has
  const ownFields: Partial<Record<Engine, () => Partial<Conn>>> = {
    mongo: () => ({
      srv: srv || undefined,
      authSource: optStr(authSource),
      tls: tls || undefined,
      tlsCert: optStr(tlsCert),
      replicaSet: optStr(replicaSet),
      readPref: readPref === "primary" ? undefined : readPref,
      direct: direct || undefined,
      serverCheck: optNum(serverCheck),
    }),
    redis: () => ({
      tls: tls && tls !== "off" ? tls : undefined,
      tlsCert: optStr(tlsCert),
      keySep: keySep === ":" ? undefined : keySep,
      scanCount: optNum(scanCount),
    }),
    // TLS written even when on: the dialog reads a missing one as on
    mssql: () => ({ instance: optStr(instance), tls: tlsNow, readIntent: readIntent || undefined }),
    cockroach: () => ({ tlsCert: optStr(tlsCert), tlsKey: optStr(tlsKey) }),
    clickhouse: () => ({ tls: tlsNow }),
    cassandra: () => ({
      tls: tlsNow === "off" ? undefined : tlsNow,
      tlsCert: optStr(tlsCert),
      datacenter: optStr(datacenter),
      consistency: consistency === "LOCAL_ONE" ? undefined : consistency,
    }),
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
    heartbeat: lite ? undefined : fromTri(heartbeat),
    keepHistory: fromTri(keepHistory),
    warnBigLimit: sql ? fromTri(warn.limit) : undefined,
    warnUpdateAll: sql ? fromTri(warn.update) : undefined,
    ...(lite
      ? { file: file.trim(), ...(dk ? { readOnly: readOnly || undefined, extensions: extensions || undefined } : {}) }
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
          appName: pgWire(engine) || mongo || redis || ms ? optStr(appName) : undefined,
          connectTimeout: optNum(connectTimeout),
          ...ownFields[engine]?.(),
          }),
  });

  const chooseFile = async () => {
    const f = await pickFile(dk ? "Choose a DuckDB database" : "Choose an SQLite database", setFile);
    if (f) edit("file");
    if (f && !name.trim()) setName(basename(f));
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
        const sibling: Engine | null = engine === "mysql" && r.server.startsWith("MariaDB") ? "mariadb" : engine === "mariadb" && r.server.startsWith("MySQL") ? "mysql" : null;
        const other: Engine | null = engine === "elasticsearch" && r.server.startsWith("OpenSearch") ? "opensearch" : engine === "opensearch" && r.server.startsWith("Elasticsearch") ? "elasticsearch" : null;
        if (testId.current === id && other) setLine({ kind: "mismatch", text: `Connected, but it's ${r.server.split(",")[0]}, not ${ENGINE_FULL_NAME[engine]}.`, swap: other });
        // MySQL picked and MariaDB answered (or the other way round): it works as is, only the name is off
        else if (testId.current === id && sibling)
          setLine({ kind: "ok", text: `Connected in ${r.ms} ms. It's ${r.server}, not ${ENGINE_FULL_NAME[engine]}, and that's fine: same driver.`, swap: sibling, swapped: `Connected to ${r.server} in ${r.ms} ms` });
        // DuckDB: a file that isn't there yet (Connect makes it, Test never does), or an SQLite file picked as DuckDB
        else if (testId.current === id && r.mismatch) setLine({ kind: "mismatch", text: r.note ?? "", swap: r.mismatch.kind === "engine" ? r.mismatch.engine : undefined });
        else if (testId.current === id && dk) setLine({ kind: "ok", text: `Opened${readOnly ? " read only" : ""} in ${r.ms} ms: ${r.server}${r.note ? `, ${r.note}` : ""}` });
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
  // "a Laravel .env", "key and value rows", "JSON" (rows and JSON take no "a"), as the import list says it
  const impFrom = imported ? (imported.label === "key and value rows" || imported.label === "JSON" ? imported.label : `a ${imported.label}`) : "";

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog cx cxn" role="dialog" aria-modal="true" aria-labelledby="cx-title">
        {/* the badge is the connection as Home and the tab strip will show it: its engine, in its colour */}
        <div className="auth-head cxn-head">
          <ConnTile conn={{ engine, color }} typed />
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
        {cand && imported && impNote && (
          <div className="cxn-imp" role="status">
            <div className="cxn-imp-top">
              <ClipboardCheck {...icoC("cxn-imp-ico")} />
              <p>
                <strong>Filled from the clipboard.</strong>{" "}
                {cand.keys.length === 0 ? (
                  <>From {impFrom}.</>
                ) : (
                  <>
                    {cand.keys.length} {cand.keys.length === 1 ? "key" : "keys"}
                    {cand.prefix ? (
                      <>
                        {" "}
                        starting with <code>{cand.prefix}</code>,
                      </>
                    ) : null}{" "}
                    from {impFrom}.
                  </>
                )}
              </p>
              <button type="button" className="btn btn--quiet cxn-imp-more" aria-expanded={impKeys} aria-controls="c-imp-map" onClick={() => setImpKeys(!impKeys)}>
                {impKeys ? "Hide keys" : "Show keys"}
              </button>
              <button type="button" className="icon-btn cxn-imp-x" aria-label="Hide this note" title="Hide this note" onClick={() => setImpNote(false)}>
                <X {...ico} />
              </button>
            </div>
            {cand.missing.length > 0 && (
              <p className="cxn-imp-miss">
                <TriangleAlert {...ico} />
                <span>
                  Not in the clipboard: {andList(cand.missing)}.{impMiss.has("engine") ? " PostgreSQL is only a guess, so check it." : ""}
                </span>
              </p>
            )}
            <dl className="cxn-imp-map" id="c-imp-map" hidden={!impKeys}>
              {cand.keys.map((k) => (
                <div key={k.key}>
                  <dt>
                    <code>{k.key}</code>
                  </dt>
                  <dd>
                    {k.to}
                    {k.note && <small>{k.note}</small>}
                  </dd>
                </div>
              ))}
              {imported.unused.length > 0 && (
                <div className="cxn-imp-unused">
                  <dt>Not used</dt>
                  <dd>
                    {imported.unused.map((u) => (
                      <code key={u}>{u}</code>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}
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
              onChange={(e) => (setName(e.target.value), edit("name"))}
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
                    <input className="field mono" id="c-file" placeholder={dk ? "~/data/funnels.duckdb" : "~/data/analytics.sqlite"} autoComplete="off" spellCheck={false} value={file} {...mark("file")} onChange={(e) => (setFile(e.target.value), setUrlDraft(null), edit("file"))} />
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
                        <input type="checkbox" aria-describedby="c-dkro-h" checked={readOnly} onChange={(e) => (setReadOnly(e.target.checked), setUrlDraft(null), setLine(null))} />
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
                      <input className={`field mono${mongo && srv ? " cx-full" : ""}`} id="c-host" autoComplete="off" spellCheck={false} value={host} {...mark("host")} onChange={(e) => (setHost(e.target.value), setUrlDraft(null), edit("host"))} />
                      {!(mongo && srv) && (
                        <>
                          <label htmlFor="c-port">Port</label>
                          <input className="field mono" id="c-port" inputMode="numeric" autoComplete="off" value={port} {...mark("port")} onChange={(e) => (setPort(e.target.value.replace(/\D/g, "")), setUrlDraft(null), edit("port"))} />
                        </>
                      )}
                      {help.host && <span className="help cx-full cx-under">{help.host}</span>}
                      {ms && (
                        <>
                          <label htmlFor="c-inst">Instance</label>
                          <input className="field mono cx-full" id="c-inst" placeholder="Default instance" autoComplete="off" spellCheck={false} aria-describedby="c-inst-h" value={instance} {...mark("instance")} onChange={(e) => (setInstance(e.target.value), setUrlDraft(null), edit("instance"))} />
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
                      <input className="field mono cx-full" id="c-user" autoComplete="username" spellCheck={false} placeholder={ch ? "default" : undefined} value={user} {...mark("user")} onChange={(e) => (setUser(e.target.value), setUrlDraft(null), edit("user"))} />
                    </>
                  )}
                  {(!rest || auth === "basic") && (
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
                  {rest && auth === "key" && (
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
                      <input className="field mono cx-full" id="c-db" autoComplete="off" spellCheck={false} placeholder={redis ? "0" : ch ? "default" : undefined} inputMode={redis ? "numeric" : undefined} value={database} {...mark("database")} onChange={(e) => (edit("database"), setDatabase(redis ? e.target.value.replace(/\D/g, "") : e.target.value), setUrlDraft(null))} />
                      {help.db && <span className="help cx-full cx-under">{help.db}</span>}
                      {cass && (
                        <>
                          <label htmlFor="c-dc">Datacenter</label>
                          <input className="field mono cx-full" id="c-dc" autoComplete="off" spellCheck={false} aria-describedby="c-dc-h" value={datacenter} onChange={(e) => setDatacenter(e.target.value)} />
                          <span className="help cx-full cx-under" id="c-dc-h">
                            Reads and writes go to this datacenter's nodes. Empty uses the one Host is in.
                          </span>
                        </>
                      )}
                      {mongo && (
                        <>
                          <label htmlFor="c-authdb">Auth database</label>
                          <input className="field mono cx-full" id="c-authdb" placeholder="admin" aria-describedby="c-authdb-h" autoComplete="off" spellCheck={false} value={authSource} {...mark("authSource")} onChange={(e) => (setAuthSource(e.target.value), setUrlDraft(null), edit("authSource"))} />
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
                  {rest && auth === "key" ? `The API key stays in ${COPY.store} on ${COPY.here}` : `Passwords stay in ${COPY.store} on ${COPY.here}`}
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
              <SetItem label={qLimit} desc={qLimitDesc} htmlFor="c-limit">
                <OptUnit id="c-limit" unit={family(engine).rowUnit} placeholder={String(settings.rowLimit ?? DEFAULT_ROW_LIMIT)} value={rowLimit} onChange={setRowLimit} />
              </SetItem>
              <SetItem label={qTimeout} desc={qTimeoutDesc} htmlFor="c-timeout">
                <OptUnit id="c-timeout" unit="s" placeholder={String(settings.statementTimeout ?? 30)} value={stmtTimeout} onChange={setStmtTimeout} />
              </SetItem>
              {!lite && (
                <SetItem label="Connection heartbeat" desc={qBeat} htmlFor="c-beat">
                  <TriSelect id="c-beat" value={heartbeat} onChange={setHeartbeat} on={heartbeatOn(settings)} />
                </SetItem>
              )}
              {cass && (
                <SetItem label="Consistency" desc="For every read and write on this connection. Local quorum waits for most replicas in the datacenter" htmlFor="c-cl">
                  <Select id="c-cl" className="field set-choice" value={consistency} onChange={(e) => setConsistency(e.target.value as Consistency)}>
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
            {lite ? (
              none(`${ENGINE_NAME[engine]} opens a file on ${COPY.here}. There is no network to secure.`)
            ) : rest ? (
              tlsGrid({
                value: cloudOn ? "on" : tlsNow,
                disabled: cloudOn,
                onChange: (v) => (setTls(v), setUrlDraft(null)),
                help: rest.tlsHelp,
                ca: { placeholder: "~/certs/http_ca.crt", help: rest.caHelp },
                cert: { help: rest.certHelp },
              })
            ) : redis ? (
              tlsGrid({
                onChange: (v) => (setTls(v), setUrlDraft(null)),
                help: "On uses rediss://. ElastiCache with encryption in transit requires it.",
                ca: { placeholder: "~/certs/ca.pem" },
                cert: { help: "A file with the certificate and its key. Needed only when the server asks for one." },
              })
            ) : ms ? (
              tlsGrid({
                label: "Encrypt",
                options: MS_ENCRYPT,
                onChange: (v) => (setTls(v), setUrlDraft(null)),
                help: "Azure SQL needs On. A server with its own self-signed certificate needs its CA file, or the last choice.",
                ca: { placeholder: "~/certs/sqlserver-ca.pem", disabled: tlsNow !== "on" },
              })
            ) : mongo ? (
              tlsGrid({
                onChange: setTls,
                help: "An SRV record turns TLS on. Atlas requires it.",
                ca: { placeholder: "~/certs/ca.pem" },
                cert: { help: "For X.509 sign-in: one file with the certificate and its key. Leave the user and password empty." },
              })
            ) : cass ? (
              tlsGrid({
                onChange: (v) => setTls(v),
                help: "On when the cluster has client_encryption_options enabled. Same port, 9042. Astra DB's secure connect bundle isn't in yet.",
                ca: { placeholder: "~/certs/cassandra-ca.pem", disabled: tlsNow === "off" },
                cert: { help: "A file with the certificate and its key. Needed only when the cluster asks for one." },
              })
            ) : ch ? (
              tlsGrid({
                onChange: chTls,
                help: "On uses https, on port 8443. ClickHouse Cloud needs it.",
                ca: { placeholder: "~/certs/clickhouse-ca.pem", disabled: tlsNow === "off" },
              })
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
                <FileField id="c-ca" label="CA file" placeholder="~/certs/ca.pem" value={sslCa} set={setSslCa} title="Choose a CA certificate" />
                {crdb && (
                  <>
                    <span className="help cx-full cx-under">CockroachDB Cloud: Verify full, and the CA file can stay empty. A local cluster started with --insecure: Disable.</span>
                    <FileField id="c-crcert" label="Client certificate" placeholder="~/.cockroach-certs/client.ops.crt" value={tlsCert} set={setTlsCert} title="Choose the client certificate" />
                    <FileField
                      id="c-crkey"
                      label="Client key"
                      placeholder="~/.cockroach-certs/client.ops.key"
                      value={tlsKey}
                      set={setTlsKey}
                      title="Choose the client key"
                      help="For a self-hosted cluster that signs users in with certificates. With both set, Password can stay empty."
                    />
                  </>
                )}
              </div>
            )}
          </div>

          <div className="cx-panel" role="tabpanel" id="cp-advanced" aria-labelledby="ct-advanced" hidden={tab !== "advanced"}>
            {dk ? (
              <div className="cx-grid">
                <span className="cx-label">Extensions</span>
                <label className="check cx-full">
                  <input type="checkbox" aria-describedby="c-dkext-h" checked={extensions} onChange={(e) => setExtensions(e.target.checked)} />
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
                {(pgWire(engine) || mongo || redis || ms) && (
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
                <button type="button" className="link" onClick={() => (pickEngine(line.swap!), setLine({ kind: "ok", text: line.swapped ?? `Switched to ${ENGINE_FULL_NAME[line.swap!]}. Test again to be sure.` }))}>
                  {line.kind === "ok" ? "Call it" : "Switch to"} {ENGINE_FULL_NAME[line.swap]}
                </button>
              )}
            </p>
          )}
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
