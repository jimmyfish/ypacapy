import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useStore } from "../store";
import { useUpdates } from "../updates";
import { homeDirCached, jobPct, tilde, useDrivers, type DriverJob } from "../drivers";
import { BAD_SIGNATURE } from "../lib/driverApi";
import { mb } from "../lib/updater";
import { EmptyState, Obj } from "./EmptyState";
import { Download, Package, RefreshCw, Settings2, ico } from "./Icon";

/** the download's line and bar: "42%, 8.4 of 20 MB." and what follows it */
function Progress({ job, tail }: { job: DriverJob; tail: string }) {
  const pct = jobPct(job);
  return (
    <>
      <span className="chq-read">{pct !== null && job.total ? `${pct}%, ${mb(job.read)} of ${mb(job.total)} MB. ${tail}` : `${mb(job.read)} MB so far. ${tail}`}</span>
      {pct !== null && (
        <span className="chq-prog" role="progressbar" aria-label="Downloaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} style={{ "--p": (pct / 100).toFixed(3) } as CSSProperties}>
          <i />
        </span>
      )}
    </>
  );
}

/**
 * A DuckDB connection without its driver (preview .hallmark/preview/driver.html): what the driver is and Install, then
 * downloading, the signature check, and a failed download or signature. need "outdated": an older driver is there, so
 * it updates on sight. Once it's installed (from here, from Settings, from another connection) onInstalled retries
 * what failed (a connection that couldn't open opens again on its own: src/drivers.ts).
 */
export function DriverInstall({ need, onInstalled }: { need: "missing" | "outdated"; onInstalled?: () => void }) {
  const job = useDrivers((s) => s.job);
  const failed = useDrivers((s) => s.failed);
  const installed = useDrivers((s) => !!s.status?.installed);
  const version = useUpdates((s) => s.version);
  const status = useDrivers((s) => s.status);
  const [home, setHome] = useState("");
  useEffect(() => {
    void homeDirCached().then(setHome);
  }, []);
  const install = () => void useDrivers.getState().install("conn");

  // out of date: the matching driver comes on its own, once, unless the last try failed
  const auto = useRef(false);
  useEffect(() => {
    if (need !== "outdated" || auto.current || useDrivers.getState().failed) return;
    auto.current = true;
    void useDrivers.getState().install("conn");
  }, [need]);

  // retried once it's in, whoever installed it
  const was = useRef(installed);
  const again = useRef(onInstalled);
  again.current = onInstalled;
  useEffect(() => {
    if (installed && !was.current) again.current?.();
    was.current = installed;
  }, [installed]);

  const busy = (title: string, children?: ReactNode) => (
    <div className="state">
      <div className="empty">
        <span className="spinner" />
        <strong>{title}</strong>
        {children}
      </div>
    </div>
  );
  const box = (title: string, hint: string, says?: string) => (
    <div className="state">
      <div className="error-box">
        <strong>{title}</strong>
        <span className="hint-line">{hint}</span>
        {says && (
          <pre className="db-says">
            <span className="bad">{says}</span>
          </pre>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={install}>
            <RefreshCw {...ico} />
            Try again
          </button>
        </div>
      </div>
    </div>
  );

  if (job && job.phase !== "downloading") return busy("Checking DuckDB's signature", <span>Downloaded. Unpacking once the signature checks out.</span>);
  // an update keeps the old driver until the new one's in; it has no Cancel
  const updating = job ? job.updating : need === "outdated" && !failed ? "" : null;
  if (updating !== null)
    return busy(`Updating DuckDB to match ypacapy ${version}`, job && <Progress job={job} tail={updating ? `The driver from ${updating} stays until this one's in.` : "The old driver stays until this one's in."} />);
  if (job)
    return busy(
      "Downloading DuckDB",
      <>
        <Progress job={job} tail="Other connections keep working." />
        <button type="button" className="btn" onClick={() => useDrivers.getState().cancel()}>
          Cancel
        </button>
      </>,
    );
  if (failed === BAD_SIGNATURE)
    return box("The download didn't pass the signature check", "ypacapy deleted it and installed nothing. It may have been cut short or changed on the way. Try again; if it fails twice, tell us on GitHub.");
  if (failed) return box("Couldn't download DuckDB", "Nothing was installed. Check the connection to GitHub and try again.", failed);
  return (
    <div className="state">
      <EmptyState
        icon={Package}
        title="DuckDB isn't installed yet"
        line={
          <>
            DuckDB comes as a separate download, so ypacapy stays small if you never open <Obj>.duckdb</Obj> files. Install it once and every DuckDB connection uses it.
          </>
        }
        extra={
          <dl className="es-keys">
            <div>
              <dt>Download</dt>
              <dd>About 20 MB</dd>
            </div>
            <div>
              <dt>Checked</dt>
              <dd>With ypacapy's signing key, before it's unpacked</dd>
            </div>
            <div>
              <dt>Goes to</dt>
              <dd>
                <span className="set-path">{status ? tilde(status.dir, home) : ""}</span>
              </dd>
            </div>
          </dl>
        }
        actions={
          <>
            <button type="button" className="btn btn--primary" onClick={install}>
              <Download {...ico} />
              Install DuckDB
            </button>
            <button type="button" className="btn" onClick={() => useStore.getState().openModal({ kind: "settings", section: "drivers" })}>
              <Settings2 {...ico} />
              Open Drivers settings
            </button>
          </>
        }
      />
    </div>
  );
}
