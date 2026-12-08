import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ENGINE_NAME } from "../lib/caps";
import { restForm, type ConnDraft } from "../lib/connDraft";
import { connSpec } from "../lib/connSpec";
import { COPY } from "../lib/platform";
import type { SslMode, TlsMode } from "../types";
import { Select } from "./Select";
import { FolderOpen, ico } from "./Icon";

/** The Connect dialog's TLS (or SSL) tab: TLS off and on, or an SSL mode, with the CA file and client certificate. */

const SSL_MODES: [SslMode, string][] = [["disable", "Disable"], ["prefer", "Prefer"], ["require", "Require"], ["verify-ca", "Verify CA"], ["verify-full", "Verify full"]];

const TLS_CHOICES: [TlsMode, string][] = [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

/** Picks a file for set; the path, or null when the dialog was closed */
export async function pickFile(title: string, set: (f: string) => void): Promise<string | null> {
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

export function ConnTls(p: {
  /** the dialog's fields, and its setter that merges a patch into them */
  draft: ConnDraft;
  set: (patch: Partial<ConnDraft>) => void;
  /** TLS as it will be: picked, or the engine's default */
  tlsNow: TlsMode;
  cloudOn: boolean;
}) {
  const { draft, set, tlsNow, cloudOn } = p;
  const { engine, sslMode, sslCa, tlsCert } = draft;
  const panel = connSpec(engine).tlsPanel;
  const setSslCa = (v: string) => set({ sslCa: v });
  const setTlsCert = (v: string) => set({ tlsCert: v });

  // The TLS tab of an engine that turns TLS off and on (every one but the SQL ones with an SSL mode): the choice,
  // its help line, a CA file and, where the server can ask for one, a client certificate. A function, not a
  // component: the fields keep their focus across renders.
  const tlsGrid = (o: {
    label?: string;
    options?: readonly [TlsMode, string][];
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

  if (panel.kind === "file") return <p className="cx-none">{`${ENGINE_NAME[engine]} opens a file on ${COPY.here}. There is no network to secure.`}</p>;
  // nothing to pick: the engine's own TLS, and why (DynamoDB on AWS is always HTTPS)
  if (panel.kind === "none") return <p className="cx-none">{panel.text}</p>;
  const rest = restForm(engine);
  if (panel.kind === "rest" && rest)
    return tlsGrid({
      value: cloudOn ? "on" : tlsNow,
      disabled: cloudOn,
      onChange: (v) => set({ tls: v }),
      help: rest.tlsHelp,
      ca: { placeholder: "~/certs/http_ca.crt", help: rest.caHelp },
      cert: { help: rest.certHelp },
    });
  if (panel.kind === "tls") {
    const { ports } = panel;
    return tlsGrid({
      label: panel.label,
      options: panel.choices,
      // ClickHouse: TLS picks the port too, while the port is one of its two (or empty)
      onChange: (v) => set({ tls: v, ...(ports && (!draft.port || ports.includes(draft.port)) ? { port: ports[v === "off" ? 0 : 1] } : {}) }),
      help: panel.help,
      ca: { placeholder: panel.ca, disabled: panel.caOff?.(tlsNow) },
      cert: panel.cert ? { help: panel.cert } : undefined,
    });
  }
  return (
    <div className="cx-grid">
      <label htmlFor="c-sslmode">Mode</label>
      <span className="cx-full">
        <Select id="c-sslmode" className="field" value={sslMode} onChange={(e) => set({ sslMode: e.target.value as SslMode })}>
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
      {panel.kind === "sslMode" && panel.note && <span className="help cx-full cx-under">{panel.note}</span>}
      {panel.kind === "sslMode" && panel.clientKey && (
        <>
          <span className="help cx-full cx-under">CockroachDB Cloud: Verify full, and the CA file can stay empty. A local cluster started with --insecure: Disable.</span>
          <FileField id="c-crcert" label="Client certificate" placeholder="~/.cockroach-certs/client.ops.crt" value={tlsCert} set={setTlsCert} title="Choose the client certificate" />
          <FileField
            id="c-crkey"
            label="Client key"
            placeholder="~/.cockroach-certs/client.ops.key"
            value={draft.tlsKey}
            set={(v) => set({ tlsKey: v })}
            title="Choose the client key"
            help="For a self-hosted cluster that signs users in with certificates. With both set, Password can stay empty."
          />
        </>
      )}
    </div>
  );
}
