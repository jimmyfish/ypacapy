import "./ConnectModal.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useStore } from "../store";
import { errText } from "../lib/api";
import { connUrl, parseUrl, serverOf } from "../lib/connUrl";
import { buildConn, connSecret, draftTls, newDraft, optionsOf, reviewChanges, sshSecretOf, urlPatch, urlParts, type ConnDraft, type ConnOptions as ConnOptionsT, type SshDraft } from "../lib/connDraft";
import { newConnLevel } from "../lib/connDefaults";
import { addrOf, connSpec, dbField as dbFieldOf } from "../lib/connSpec";
import { caps, PORTS } from "../lib/caps";
import type { Conn, Engine, TlsMode } from "../types";
import { family, kindsOf } from "../lib/engines";
import { GroupSelect } from "./GroupPicker";
import { ColorPicker, EnginePicker } from "./Picker";
import { ConnTile } from "./ConnTile";
import { Dialog } from "./Dialog";
import { CONN_COLOR_COUNT } from "../lib/connColors";
import { ArrowLeft, ClipboardPaste, Eye, EyeOff, FolderOpen, KeyRound, Lock, PlugZap, Shield, SlidersHorizontal, Terminal, ico } from "./Icon";
import type { ImportSeed, MissingField, ReviewKept } from "../lib/connImport";
import { OptUnit, useProtectLock } from "./ConnFields";
import { AwsFields, Block } from "./ConnBlocks";
import { ConnOptions } from "./ConnOptions";
import { ConnImportNote } from "./ConnImportNote";
import { ConnTestLine, useConnTest, type TestSsh } from "./ConnTest";
import { ConnSsh, sshServer } from "./ConnSsh";
import { useHostKey } from "./ConnHostKey";
import { sshLabel, sshUnavailable } from "../lib/sshTunnel";
import { ConnTls, pickFile } from "./ConnTls";
import { basename, COPY } from "../lib/platform";
import { SUPABASE_PASSWORD_PLACEHOLDER } from "../lib/engine/supabase";
import { SegThumb } from "./SegThumb";

/** New connection and Edit connection: the engine, its address and sign-in, TLS, and the connection's own guard. */

type ConnTab = "general" | "options" | "ssl" | "ssh" | "advanced";

const CONN_TABS: [ConnTab, string, typeof PlugZap][] = [["general", "General", PlugZap], ["options", "Options", Shield], ["ssl", "SSL", Lock], ["ssh", "SSH", Terminal], ["advanced", "Advanced", SlidersHorizontal]];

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

type ConnectProps = { conn?: Conn; group?: string; imported?: ImportSeed; onClose: () => void };

// each import is its own form: a new one (Import from clipboard again, even the same text) opens anew (Modals keys it)
export function ConnectModal({ conn, group: initialGroup, imported: seedIn, onClose }: ConnectProps) {
  // an import is always a new connection: with conn, it's an edit and the import is ignored
  const imported = conn ? undefined : seedIn;
  const conns = useStore((s) => s.conns);
  // where the fields start: the connection being edited, or what an import found (conn still means editing everywhere
  // else: the id, the level, the Unchanged placeholder)
  const cand = imported?.cand;
  // opened from a row's Review on the import list: nothing saves here, the changes go back to the row
  const review = imported?.review;
  // a Review from a .ypacapy file (ImportConns): the file's name where the clipboard's Review says the clipboard
  const fromFile = imported?.file;
  const seed: Partial<Conn> = conn ?? (cand ? { ...cand.conn, name: cand.name, engine: cand.engine ?? undefined } : {});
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
  // the note under the head: there until it's dismissed
  const [impNote, setImpNote] = useState(!!cand);
  const groups = [...new Set(conns.map((c) => c.group).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b));
  const settings = useStore((s) => s.settings);
  const passSet = useStore((s) => s.pass.set);
  const [tab, setTab] = useState<ConnTab>("general");
  // what the clipboard (or the connection being edited) fills in; a new one's level from Settings › Security (Low when
  // that says Strict but no passphrase is set). A Review starts in the colour the list drew the row in
  const [origin] = useState<ConnDraft>(() => {
    const d = newDraft(seed, { conn, color: review?.color ?? (conns.length % CONN_COLOR_COUNT) + 1, group: initialGroup, imported: !!cand, missing: cand?.missing, level: newConnLevel(settings, passSet), sessionToken: cand?.sessionToken });
    // a connection from a .ypacapy file brings its own security level and Options, as an edit's do
    return fromFile ? { ...d, opts: optionsOf(seed as Conn, d.engine, d.opts.level) } : d;
  });
  // where the fields start: what an earlier Review of this row kept, or the clipboard's values
  const start = review?.kept?.draft ?? origin;
  // the fields, and the URL while it is being typed (null shows the one built from the fields)
  const [form, setForm] = useState<{ draft: ConnDraft; url: string | null }>(() => ({ draft: start, url: null }));
  const { draft, url: urlDraft } = form;
  // each change is a patch merged into the fields as they are by then, so several in one event all land; any change
  // to the fields builds the URL from them again. What the engine changes besides goes with it (Oracle: an edited Host
  // drops a pasted descriptor)
  const withEdits = (d: ConnDraft, patch: Partial<ConnDraft>): ConnDraft => {
    const next = { ...d, ...patch };
    return { ...next, ...connSpec(next.engine).edited?.(d, next) };
  };
  const set = (patch: Partial<ConnDraft>) => setForm((f) => ({ draft: withEdits(f.draft, patch), url: null }));
  const setOpts = (patch: Partial<ConnOptionsT>) => setForm((f) => ({ draft: { ...f.draft, opts: { ...f.draft.opts, ...patch } }, url: null }));
  const setSsh = (patch: Partial<SshDraft>) => setForm((f) => ({ ...f, draft: { ...f.draft, ssh: { ...f.draft.ssh, ...patch } } }));
  const { engine, name } = draft;
  const [touched, setTouched] = useState(false);
  // an import writes its password in, so the eye is there to check it
  const [password, setPassword] = useState(review?.kept?.password ?? cand?.password ?? "");
  // Password eye: there only while the field holds something typed (or moved over from a URL) in this dialog. An edit
  // starts empty, Unchanged, so the keychain's password is never on show; emptying the field hides it again
  const [showPass, setShowPass] = useState(false);
  const shown = showPass && !!password;
  // a field keeps the import's mark (filled, or missing) while it holds what the import put there
  const mark = (f: ImpField): Record<string, string> => {
    if (!cand || (f === "password" ? password !== (cand.password ?? "") : draft[f] !== origin[f])) return {};
    return impMiss.has(f) ? { "data-imp-miss": "" } : impFilled.has(f) ? { "data-imp": "" } : {};
  };
  const passRef = useRef<HTMLInputElement>(null);
  const hostRef = useRef<HTMLInputElement>(null);
  // a Strict connection stays open for lowering only while this dialog is open
  useProtectLock();
  // the Connection type: Default (the fields), URL only, or Elastic Cloud's Cloud ID in place of Host and Port
  const [mode, setMode] = useState<"fields" | "url" | "cloud">(start.cloudId ? "cloud" : "fields");
  const test = useConnTest();
  const { line, setLine } = test;
  // the SSH server's host key, checked before Test or Save & Connect goes through a tunnel; its asks
  const hostKey = useHostKey();
  // while a test runs the form is locked: every field turns into a placeholder and takes no input, so what's tested
  // is what was typed. The tabs still switch (look, don't touch); Save waits; Stop test and Cancel still work
  const testing = test.testing;
  // a save in flight: a second Save or Save & Connect (a double-click) waits for it instead of saving another copy
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.querySelectorAll<HTMLElement>(".cxn-id, .cx-panel").forEach((el) => {
      el.inert = testing;
    });
  }, [testing]);
  const nameRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Partial<Record<ConnTab, HTMLButtonElement | null>>>({});
  const nameBad = touched && !name.trim();
  // what the engine has of its own: where its server is, its URL, its blocks of fields, its placeholders
  const spec = connSpec(engine);
  // a file on this Mac (SQLite, DuckDB): no host, password or network
  const lite = spec.addr === "file";
  // AWS signs it in (DynamoDB): a profile or an access key, a region and an endpoint
  const aws = spec.addr === "aws";
  // Elasticsearch, OpenSearch and Qdrant: an http(s) address, a path prefix, an API key or nothing (Qdrant has no
  // password sign-in); their form's words
  const rest = spec.addr === "rest" ? spec.form : undefined;
  const can = caps(engine);
  // the help under Host, User and Password, where the engine has some
  const { help } = can;
  // the database field's label, help and placeholder (Oracle: Service name or SID, as the fields are)
  const dbField = dbFieldOf(draft);
  // a Review's note and Back to the list name what differs from the clipboard's values
  const changed = review ? reviewChanges(origin, draft, password !== (cand?.password ?? ""), dbField.label) : [];
  // the engine's blocks of its own fields, drawn with the dialog's fields and marks
  const bp = { draft, set, mark, untest: () => setLine(null) };
  const urlOnly = mode === "url";
  // Elastic Cloud: the Cloud ID holds the host and port (where the engine takes one)
  const cloudOn = mode === "cloud" && !!spec.cloud;
  // MongoDB's SRV record: Host is a seed list name, with no port
  const srvOn = !!spec.srv && draft.srv;
  // TLS as it will be, when it wasn't set (draftTls); tlsNow: the fields' as they are in this render
  const tlsOf = (d: ConnDraft): TlsMode => draftTls(d, addrOf(conn?.engine) === "rest");
  const tlsNow = tlsOf(draft);
  // only an engine with a URL shows one (CQL's native protocol has none)
  const url = !spec.url ? "" : (urlDraft ?? connUrl(urlParts(draft, tlsNow)));
  // the SSH tab's tunnel, when it's on and the engine can go through one; General says where Host and Port are seen from
  const sshFor = (d: ConnDraft): TestSsh | undefined => {
    if (!d.ssh.enabled || sshUnavailable(d.engine, d.srv)) return undefined;
    const sv = sshServer(d.ssh);
    return { secret: sshSecretOf(d, conn).test, gate: hostKey.gate(sv), label: sshLabel(sv), host: sv.host };
  };
  const through = draft.ssh.enabled && !sshUnavailable(engine, draft.srv) ? draft.ssh.host.trim() : "";

  const pickEngine = (e: Engine) => {
    // MongoDB, Redis and SQL ask about different things: switching between them starts from every kind of the new one
    if (family(e).family !== family(engine).family) setOpts({ protection: { ...draft.opts.protection, list: kindsOf(e) } });
    set({ engine: e });
    if (mode === "url" && !connSpec(e).url) setMode("fields");
    // Qdrant signs in with an API key or nothing
    if (connSpec(e).form?.password === false && draft.auth === "basic") set({ auth: "key" });
    // an empty port, or another engine's default, takes the engine's own
    const defaultPort = !draft.port || Object.values(PORTS).includes(Number(draft.port));
    if (addrOf(e) !== "file" && defaultPort) set({ port: String(PORTS[e]) });
    // what the engine fills in when picked (Supabase: SSL mode Require, database postgres; Oracle with TLS: TCPS's port)
    const picked = connSpec(e).picked;
    if (picked) set(picked(draft, defaultPort));
    setLine(null);
  };

  const typeUrl = (v: string) => {
    const keep = () => setForm((f) => ({ ...f, url: v }));
    const p = parseUrl(v, engine);
    if (!p) return keep();
    if (p.engine && p.engine !== engine) pickEngine(p.engine);
    const patch = urlPatch(p, draft);
    if (!patch) return keep();
    if (patch.pathPrefix !== undefined && mode === "cloud") setMode("fields");
    // a password typed into the URL goes to the keychain field and out of the URL. Supabase's Connect string says
    // [YOUR-PASSWORD] where it goes: that's no password, so Password keeps what it has and the line says to type it
    const pw = p.password;
    const placeholder = pw === SUPABASE_PASSWORD_PLACEHOLDER;
    if (pw !== undefined && !placeholder) setPassword(pw);
    setForm((f) => ({ draft: { ...f.draft, ...patch }, url: pw === undefined ? v : null }));
    if (placeholder) setLine({ kind: "mismatch", text: `The URL still says ${SUPABASE_PASSWORD_PLACEHOLDER}. Type the database password in Password, and ypacapy keeps it in the keychain.` });
  };

  // d: the fields to build from, when they're newer than this render's (a test line's fix, then a test)
  const build = (d: ConnDraft = draft): Conn =>
    buildConn(d, { id: conn?.id ?? "", tls: d === draft ? tlsNow : tlsOf(d), cloud: cloudOn });

  /** Tests the fields as d has them */
  const runTest = (d: ConnDraft = draft) => {
    const c = build(d);
    // a SQL Server named instance has no port: host\instance
    // a DynamoDB profile signs in with no secret of ypacapy's
    const server = serverOf(c);
    // a file opens, DynamoDB signs in, Elastic Cloud's Cloud ID, Oracle's service: the engine's own words (connSpec)
    const text = spec.test?.testing?.(c, server) ?? `Connecting to ${server}`;
    const secrets = connSecret(d, { conn, password });
    return void test.run(c, secrets.test, text, sshFor(d), secrets.sessionTest);
  };

  // a test line's fix (Oracle's Connect by SID after ORA-12514): the fields change, and the test runs again on them
  const fixAndTest = (patch: Partial<ConnDraft>) => {
    const next = withEdits(draft, patch);
    setForm({ draft: next, url: null });
    runTest(next);
  };

  const chooseFile = async () => {
    const f = await pickFile(spec.file?.title ?? "", (v) => set({ file: v }));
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
    if (action === "test") return runTest();
    // a Review never saves: its changes go back to the list, and the list's Save saves them
    if (review || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const c = build();
    // Save & Connect through a tunnel: the SSH server's key first (a new one asks, a changed one stops), then save
    const ssh = action === "connect" ? sshFor(draft) : undefined;
    try {
      if (ssh && !(await test.pass(ssh.gate))) return;
      // the password as connSecret says (a new connection without one stores none; an edit keeps the keychain's when
      // the field is empty). Save & connect opens it (reconnecting a live session so it picks up the change);
      // Save only stores it, but a live session still reconnects so it runs on what was saved
      const secrets = connSecret(draft, { conn, password });
      await useStore.getState().saveConn(c, secrets.save, {
        saved: action === "connect" ? () => useStore.getState().openModal(null) : onClose,
        reconnect: true,
        open: action === "connect",
        sshSecret: sshSecretOf(draft, conn).save,
        sessionToken: secrets.sessionSave,
      });
    } catch (err) {
      setLine({ kind: "fail", text: errText(err) });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Review's ways out (Back to the list, Review the next one, Escape, a press outside): the changes go back to the row
  // unsaved, as the connection the list's Save stores. A test still running stops. An empty name leaves too: nothing is
  // saved here, and the list shows the row as it is
  const leave = (next: boolean) => {
    if (!review) return;
    test.stop();
    const secrets = connSecret(draft, { password });
    const kept: ReviewKept | null = changed.length ? { draft, password, conn: build(), secret: secrets.save, sshSecret: sshSecretOf(draft).save, sessionToken: secrets.sessionSave, changed } : null;
    onClose();
    review.leave(kept, next);
  };

  // Put back the clipboard's values: the form as the clipboard filled it
  const undo = () => {
    setForm({ draft: origin, url: null });
    setPassword(cand?.password ?? "");
    setLine(null);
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
    <Dialog
      className="cx cxn"
      headClass="cxn-head"
      // the badge is the connection as Home and the tab strip will show it: its engine, in its colour
      tile={<ConnTile conn={{ engine, color: draft.color }} typed />}
      title={conn ? "Edit connection" : review && cand ? `Review ${cand.name}` : "New connection"}
      sub={
        review
          ? `Connection ${review.n} of ${review.of} from ${fromFile ?? "the clipboard"}. Nothing saves here: your changes go back to the list, and ${fromFile ? "Import" : "Save"} there saves them.`
          : `Everything stays on ${COPY.here}, in ${COPY.dataDir}.`
      }
      headEnd={
        // one connection in the clipboard opens a fresh New connection, filled; two or more (or none), the import list.
        // Not while reviewing one of the list's: that import is already open under the form
        !conn &&
        !review && (
          <button type="button" className="btn btn--quiet cxn-paste" title="Fill this form from the clipboard" onClick={() => void useStore.getState().importClipboard()}>
            <ClipboardPaste {...ico} />
            Import from clipboard
          </button>
        )
      }
      // in a Review, Escape and a press outside keep the changes, as Back to the list does
      onClose={review ? () => leave(false) : onClose}
    >
      {/* what an import filled, from which keys, and what wasn't there. Values are never repeated here, so it can't
          show the password. A Review's changes show in it, so it's back while there are some, even after Hide */}
      {cand && imported && (impNote || changed.length > 0) && <ConnImportNote imported={imported} from={fromFile} guess={impMiss.has("engine")} onHide={() => setImpNote(false)} changed={changed} onUndo={undo} />}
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
              placeholder={spec.placeholder?.name ?? "shop_prod"}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              value={name}
              {...mark("name")}
              onBlur={() => name && setTouched(true)}
              onChange={(e) => set({ name: e.target.value })}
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
          <SegThumb />
        </div>

        <div className="cx-panel" role="tabpanel" id="cp-general" aria-labelledby="ct-general" hidden={tab !== "general"}>
          <div className="cx-grid">
            <label htmlFor="c-engine">Engine</label>
            <span className="cx-full cxn-eng" {...mark("engine")}>
              <EnginePicker id="c-engine" value={engine} onChange={pickEngine} />
            </span>
            {lite ? (
              <>
                <label htmlFor="c-file">File</label>
                <span className="with-btn cx-full">
                  <input className="field mono" id="c-file" placeholder={spec.file?.placeholder} autoComplete="off" spellCheck={false} value={draft.file} {...mark("file")} onChange={(e) => set({ file: e.target.value })} />
                  <button type="button" className="btn" onClick={chooseFile}>
                    <FolderOpen {...ico} />
                    Choose
                  </button>
                </span>
                <Block name={spec.blocks?.file} {...bp} />
              </>
            ) : aws ? (
              <AwsFields {...bp} password={password} setPassword={setPassword} conn={conn} />
            ) : (
              <>
                {spec.url && (
                  <>
                    <span className="cx-label" id="c-type-l">
                      Connection type
                    </span>
                    <span className="cx-full">
                      {/* biome-ignore lint/a11y/useSemanticElements: .seg is a flex row of toggle buttons; a <fieldset> would add UA border, padding and min-width and break it */}
                      <span className="seg seg--lg" role="group" aria-labelledby="c-type-l">
                        <button type="button" aria-pressed={!urlOnly && !cloudOn} onClick={() => setMode("fields")}>
                          Default
                        </button>
                        <button type="button" aria-pressed={urlOnly} onClick={() => setMode("url")}>
                          URL only
                        </button>
                        {spec.cloud && (
                          <button type="button" aria-pressed={cloudOn} onClick={() => setMode("cloud")}>
                            Cloud ID
                          </button>
                        )}
                        <SegThumb />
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
                      {/* biome-ignore lint/a11y/useSemanticElements: .seg is a flex row of toggle buttons; a <fieldset> would add UA border, padding and min-width and break it */}
                      <span className="seg seg--lg" role="group" aria-labelledby="c-auth-l">
                        {rest.password && (
                          <button type="button" aria-pressed={draft.auth === "basic"} onClick={() => set({ auth: "basic" })}>
                            Password
                          </button>
                        )}
                        <button type="button" aria-pressed={draft.auth === "key"} onClick={() => set({ auth: "key" })}>
                          API key
                        </button>
                        <button type="button" aria-pressed={draft.auth === "none"} onClick={() => set({ auth: "none" })}>
                          Nothing
                        </button>
                        <SegThumb />
                      </span>
                    </span>
                  </>
                )}
                {!urlOnly && !cloudOn && (
                  <>
                    <label htmlFor="c-host">Host</label>
                    <input ref={hostRef} className={`field mono${srvOn ? " cx-full" : ""}`} id="c-host" autoComplete="off" spellCheck={false} placeholder={spec.placeholder?.host} value={draft.host} {...mark("host")} onChange={(e) => set({ host: e.target.value })} />
                    {!srvOn && (
                      <>
                        <label htmlFor="c-port">Port</label>
                        <input className="field mono" id="c-port" inputMode="numeric" autoComplete="off" value={draft.port} {...mark("port")} onChange={(e) => set({ port: e.target.value.replace(/\D/g, "") })} />
                      </>
                    )}
                    {through && !srvOn && <span className="help cx-full cx-under">{`Through ${through}: the database as that server sees it.`}</span>}
                    {help.host && <span className="help cx-full cx-under">{help.host}</span>}
                    <Block name={spec.blocks?.host} {...bp} />
                  </>
                )}
                {(!urlOnly || spec.url?.noUser) && (!rest || draft.auth === "basic") && (
                  <>
                    <label htmlFor="c-user">User</label>
                    <input className="field mono cx-full" id="c-user" autoComplete="username" spellCheck={false} placeholder={spec.placeholder?.user} value={draft.user} {...mark("user")} onChange={(e) => set({ user: e.target.value })} />
                    {help.user && <span className="help cx-full cx-under">{help.user}</span>}
                  </>
                )}
                {(!rest || draft.auth === "basic") && (
                  <>
                    <label htmlFor="c-pass">Password</label>
                    <span className="cx-full cx-pw">
                      <input ref={passRef} className="field" id="c-pass" type={shown ? "text" : "password"} autoComplete="current-password" spellCheck={false} aria-describedby="c-pass-h" placeholder={conn ? "Unchanged" : ""} value={password} {...mark("password")} onChange={(e) => setPassword(e.target.value)} />
                      {password && (
                        <button type="button" className="cx-eye" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} aria-controls="c-pass" onClick={() => { setShowPass(!shown); passRef.current?.focus(); }}>
                          {shown ? <EyeOff {...ico} /> : <Eye {...ico} />}
                        </button>
                      )}
                    </span>
                    {help.password && !urlOnly && <span className="help cx-full cx-under">{help.password}</span>}
                  </>
                )}
                {rest && draft.auth === "key" && (
                  <>
                    <label htmlFor="c-apikey">API key</label>
                    <input className="field mono cx-full" id="c-apikey" type="password" autoComplete="off" spellCheck={false} aria-describedby="c-apikey-h" placeholder={conn?.auth === "key" ? "Unchanged" : ""} value={password} {...mark("password")} onChange={(e) => setPassword(e.target.value)} />
                    <span className="help cx-full cx-under" id="c-apikey-h">
                      {rest.keyHelp}
                    </span>
                  </>
                )}
                {!urlOnly && !rest && (
                  <>
                    <Block name={spec.blocks?.beforeDb} {...bp} />
                    <label htmlFor="c-db">{dbField.label}</label>
                    <input className="field mono cx-full" id="c-db" autoComplete="off" spellCheck={false} placeholder={dbField.placeholder} inputMode={spec.dbDigits ? "numeric" : undefined} value={draft.database} {...mark("database")} onChange={(e) => set({ database: spec.dbDigits ? e.target.value.replace(/\D/g, "") : e.target.value })} />
                    {dbField.help && <span className="help cx-full cx-under">{dbField.help}</span>}
                    <Block name={spec.blocks?.db} {...bp} />
                  </>
                )}
              </>
            )}
            {/* what the keychain keeps: a password, an API key, an AWS secret and session token, or nothing at all */}
            {!lite && !(rest && draft.auth === "none") && !(aws && draft.awsAuth !== "keys") && (
              <span className="help cx-full cx-under cxn-keychain" id="c-pass-h">
                <KeyRound {...ico} />
                {aws
                  ? `The secret access key and session token stay in ${COPY.store} on ${COPY.here}`
                  : rest && draft.auth === "key"
                    ? `The API key stays in ${COPY.store} on ${COPY.here}`
                    : `Passwords stay in ${COPY.store} on ${COPY.here}`}
              </span>
            )}
          </div>
          {/* the URL, in its own card under the fields; a Cloud ID stands in for it */}
          {!cloudOn && spec.url && (
            <div className="cx-grid cxn-url">
              <label htmlFor="c-url">{spec.url.word[0].toUpperCase() + spec.url.word.slice(1)}</label>
              <input className="field mono cx-full" id="c-url" autoComplete="off" spellCheck={false} aria-describedby="c-url-h" value={url} onChange={(e) => typeUrl(e.target.value)} onBlur={() => setForm((f) => ({ ...f, url: null }))} />
              <span className="help cx-full cx-under" id="c-url-h">
                {spec.url.note?.(draft, urlOnly) ?? (urlOnly ? `Paste the whole ${spec.url.word}. A password in it moves to the field above.` : `Editing the ${spec.url.word} fills in the settings above.`)}
              </span>
            </div>
          )}
        </div>

        <div className="cx-panel" role="tabpanel" id="cp-options" aria-labelledby="ct-options" hidden={tab !== "options"}>
          <ConnOptions
            id="c"
            engine={engine}
            conn={conn}
            value={draft.opts}
            onChange={(p) => {
              setOpts(p);
              if (p.level) setLine(null);
            }}
          />
        </div>

        <div className="cx-panel" role="tabpanel" id="cp-ssl" aria-labelledby="ct-ssl" hidden={tab !== "ssl"}>
          <ConnTls draft={draft} set={set} tlsNow={tlsNow} cloudOn={cloudOn} />
        </div>

        <div className="cx-panel" role="tabpanel" id="cp-ssh" aria-labelledby="ct-ssh" hidden={tab !== "ssh"}>
          <ConnSsh draft={draft} setSsh={setSsh} setSecret={(v) => set({ sshSecret: v })} conn={conn} open={tab === "ssh"} tlsNow={tlsNow} seen={hostKey.seen} setGeneral={set} />
        </div>

        <div className="cx-panel" role="tabpanel" id="cp-advanced" aria-labelledby="ct-advanced" hidden={tab !== "advanced"}>
          {lite ? (
            spec.blocks?.advanced ? <Block name={spec.blocks.advanced} {...bp} /> : none(`Nothing to set for an ${can.name} file.`)
          ) : (
            <div className="cx-grid">
              {spec.appName && (
                <>
                  <label htmlFor="c-app">Application name</label>
                  <input className="field mono cx-full" id="c-app" placeholder="ypacapy" autoComplete="off" spellCheck={false} value={draft.appName} onChange={(e) => set({ appName: e.target.value })} />
                </>
              )}
              <label htmlFor="c-ctimeout">Connect timeout</label>
              <span className="cx-full">
                <OptUnit id="c-ctimeout" unit="s" placeholder="15" value={draft.connectTimeout} onChange={(v) => set({ connectTimeout: v })} />
              </span>
              <Block name={spec.blocks?.advanced} {...bp} />
            </div>
          )}
        </div>

        {line && (
          <ConnTestLine
            line={line}
            setLine={setLine}
            pickEngine={pickEngine}
            onFix={fixAndTest}
            onGeneral={() => {
              setTab("general");
              setTimeout(() => hostRef.current?.focus());
            }}
          />
        )}
        <footer className="cx-foot">
          <button type="submit" className="btn" value="test" id="c-test" aria-busy={testing || undefined}>
            {testing ? "Stop test" : "Test connection"}
          </button>
          {review ? (
            // Review from the import list: nothing saves here, so neither way out says Save
            <>
              {review.nextName && (
                <button type="button" className="btn" disabled={testing} onClick={() => leave(true)}>
                  Review {review.nextName} next
                </button>
              )}
              <button type="button" className="btn btn--primary" disabled={testing} onClick={() => leave(false)}>
                <ArrowLeft {...ico} />
                {changed.length ? "Keep my changes, back to the list" : "Back to the list"}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn" value="save" disabled={testing || saving}>
                Save
              </button>
              <button type="submit" className="btn btn--primary" value="connect" disabled={testing || saving}>
                <PlugZap {...ico} />
                Save &amp; Connect
              </button>
            </>
          )}
        </footer>
      </form>
      {/* the host-key asks, outside the form so their submit stays their own */}
      {hostKey.node}
    </Dialog>
  );
}
