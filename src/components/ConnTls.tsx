import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ENGINE_NAME, isFile } from "../lib/caps";
import { family } from "../lib/engines";
import { COPY } from "../lib/platform";
import type { Engine, SslMode, TlsMode } from "../types";
import type { ConnDraft } from "./ConnectModal";
import { Select } from "./Select";
import { FolderOpen, ico } from "./Icon";

/** The Connect dialog's TLS (or SSL) tab: TLS off and on, or an SSL mode, with the CA file and client certificate. */

const SSL_MODES: [SslMode, string][] = [["disable", "Disable"], ["prefer", "Prefer"], ["require", "Require"], ["verify-ca", "Verify CA"], ["verify-full", "Verify full"]];

const TLS_CHOICES: [TlsMode, string][] = [["off", "Off"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

/** SQL Server's Encrypt: off still encrypts the sign-in, as SQL Server's own clients do */
const MS_ENCRYPT: [TlsMode, string][] = [["off", "Off, only the sign-in is encrypted"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

/** A REST engine's form; null for any other */
export const restForm = (e: Engine | undefined) => family(e).rest?.form ?? null;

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
  /** the URL is built from the fields again */
  dropUrl: () => void;
}) {
  const { draft, set, tlsNow, cloudOn, dropUrl } = p;
  const { engine, sslMode, sslCa, tlsCert } = draft;
  const rest = restForm(engine);
  const setTls = (v: TlsMode) => set({ tls: v });
  const setSslCa = (v: string) => set({ sslCa: v });
  const setTlsCert = (v: string) => set({ tlsCert: v });

  // ClickHouse: TLS picks the port too, while the port is one of its two (or empty)
  const chTls = (v: TlsMode) => {
    setTls(v);
    dropUrl();
    if (!draft.port || draft.port === "8123" || draft.port === "8443") set({ port: v === "off" ? "8123" : "8443" });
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

  return isFile(engine) ? (
    <p className="cx-none">{`${ENGINE_NAME[engine]} opens a file on ${COPY.here}. There is no network to secure.`}</p>
  ) : rest ? (
    tlsGrid({
      value: cloudOn ? "on" : tlsNow,
      disabled: cloudOn,
      onChange: (v) => (setTls(v), dropUrl()),
      help: rest.tlsHelp,
      ca: { placeholder: "~/certs/http_ca.crt", help: rest.caHelp },
      cert: { help: rest.certHelp },
    })
  ) : engine === "redis" ? (
    tlsGrid({
      onChange: (v) => (setTls(v), dropUrl()),
      help: "On uses rediss://. ElastiCache with encryption in transit requires it.",
      ca: { placeholder: "~/certs/ca.pem" },
      cert: { help: "A file with the certificate and its key. Needed only when the server asks for one." },
    })
  ) : engine === "mssql" ? (
    tlsGrid({
      label: "Encrypt",
      options: MS_ENCRYPT,
      onChange: (v) => (setTls(v), dropUrl()),
      help: "Azure SQL needs On. A server with its own self-signed certificate needs its CA file, or the last choice.",
      ca: { placeholder: "~/certs/sqlserver-ca.pem", disabled: tlsNow !== "on" },
    })
  ) : engine === "mongo" ? (
    tlsGrid({
      onChange: setTls,
      help: "An SRV record turns TLS on. Atlas requires it.",
      ca: { placeholder: "~/certs/ca.pem" },
      cert: { help: "For X.509 sign-in: one file with the certificate and its key. Leave the user and password empty." },
    })
  ) : engine === "cassandra" ? (
    tlsGrid({
      onChange: (v) => setTls(v),
      help: "On when the cluster has client_encryption_options enabled. Same port, 9042. Astra DB's secure connect bundle isn't in yet.",
      ca: { placeholder: "~/certs/cassandra-ca.pem", disabled: tlsNow === "off" },
      cert: { help: "A file with the certificate and its key. Needed only when the cluster asks for one." },
    })
  ) : engine === "clickhouse" ? (
    tlsGrid({
      onChange: chTls,
      help: "On uses https, on port 8443. ClickHouse Cloud needs it.",
      ca: { placeholder: "~/certs/clickhouse-ca.pem", disabled: tlsNow === "off" },
    })
  ) : (
    <div className="cx-grid">
      <label htmlFor="c-sslmode">Mode</label>
      <span className="cx-full">
        <Select id="c-sslmode" className="field" value={sslMode} onChange={(e) => (set({ sslMode: e.target.value as SslMode }), dropUrl())}>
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
      {engine === "cockroach" && (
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
