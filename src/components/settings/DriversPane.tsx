import "./DriversPane.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useStore } from "../../store";
import { useUpdates } from "../../updates";
import { driverDirs, jobPct, tilde, useDrivers } from "../../drivers";
import { errText } from "../../lib/api";
import { mb } from "../../lib/updater";
import { COPY } from "../../lib/platform";
import { glide } from "../../lib/motion";
import { EngineIcon } from "../EngineIcon";
import { ChevronRight, CircleCheck, Download, FolderOpen, ico } from "../Icon";

/**
 * Settings > Drivers (preview .hallmark/preview/driver.html): engines too big to ship in the app, each a download of
 * its own. A list that grows: one row per driver, saying where it stands (not installed, downloading with its bar,
 * installed, an update waiting), its details folded under it in the same card: where it is, Update with ypacapy, and
 * Remove. A driver with nothing installed has nothing to open. A dev build runs a local driver: its path only.
 */
export function DriversPane() {
  const { status, job } = useDrivers();
  const version = useUpdates((s) => s.version);
  const autoUpdate = useStore((s) => s.settings.driverAutoUpdate !== false);
  const setSettings = useStore((s) => s.setSettings);
  const [home, setHome] = useState("");
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void useDrivers.getState().refresh();
    void driverDirs().then((d) => setHome(d.home));
  }, []);
  const d = useDrivers.getState();
  const dev = !!status?.dev;
  const inst = status?.installed;

  let desc: string;
  let ctl: ReactNode = null;
  if (job) {
    const pct = jobPct(job);
    desc = job.phase === "downloading" ? (job.total ? `Downloading, ${mb(job.read)} of ${mb(job.total)} MB` : `Downloading, ${mb(job.read)} MB so far`) : "Checking the signature";
    ctl = (
      <>
        <span className="drv-prog">
          <span className="chq-prog" role="progressbar" aria-label="Downloaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} style={{ "--p": (pct ?? 0) / 100 } as React.CSSProperties}>
            <i />
          </span>
          <span className="drv-pct">{pct !== null ? `${pct}%` : ""}</span>
        </span>
        {job.phase === "downloading" && (
          <button type="button" className="btn" onClick={() => d.cancel()}>
            Cancel
          </button>
        )}
      </>
    );
  } else if (inst) {
    const from = inst.release ? `, from ypacapy ${inst.release}` : "";
    desc = `DuckDB ${inst.duckdb.replace(/^v/, "")}${from}. ${Math.round(inst.bytes / (1024 * 1024))} MB on disk.`;
    ctl = (
      <span className="upd-pill ok">
        <CircleCheck {...ico} />
        Installed
      </span>
    );
  } else if (status && status.outdated !== null) {
    desc = status.outdated ? `From ypacapy ${status.outdated}. ypacapy ${version} needs a newer one.` : `ypacapy ${version} needs a newer one.`;
    ctl = !dev && (
      <button type="button" className="btn btn--primary" onClick={() => void d.install("settings")}>
        <Download {...ico} />
        Update
      </button>
    );
  } else {
    desc = "Not installed. About 20 MB.";
    ctl = !dev && status && (
      <button type="button" className="btn btn--primary" onClick={() => void d.install("settings")}>
        <Download {...ico} />
        Install
      </button>
    );
  }

  // details to open: an installed driver, not while it downloads
  const has = !!inst && !job;
  const shown = has && open;
  const fold = () => glide(listRef.current, () => setOpen((o) => !o), ".drv-body .set-item");

  return (
    <div className="set-pane">
      <h3>Drivers</h3>
      <p className="drv-note">Engines too big to ship in everyone's copy of ypacapy. Each one is a separate download, the first time you ask for it.</p>
      <div className="set-list drv-list" ref={listRef}>
        <section className="drv" aria-label="DuckDB driver">
          <div className="set-item drv-head">
            <button type="button" className={`drv-toggle${has ? "" : " drv-toggle--none"}`} id="drv-duck-t" aria-expanded={shown} aria-controls="drv-duck-body" disabled={!has} onClick={fold}>
              <ChevronRight {...ico} className="ico drv-caret" />
              <EngineIcon engine="duckdb" size={18} />
              <span className="set-text">
                <span className="set-label">DuckDB</span>
                <span className="desc">{desc}</span>
              </span>
            </button>
            <div className="set-ctl">{ctl}</div>
          </div>
          {shown && inst && (
            <div className="drv-body" id="drv-duck-body">
              <div className="set-item set-item--sub">
                <div className="set-text">
                  <span className="set-label">Location</span>
                  <span className="desc">
                    <span className="set-path" title={inst.path}>
                      {tilde(inst.path, home)}
                    </span>
                  </span>
                </div>
                <div className="set-ctl">
                  <button type="button" className="btn" onClick={() => void revealItemInDir(inst.path).catch((e) => useStore.getState().showToast(errText(e)))}>
                    <FolderOpen {...ico} />
                    {COPY.reveal}
                  </button>
                </div>
              </div>
              {!dev && (
                <div className="set-item set-item--sub">
                  <div className="set-text">
                    <label htmlFor="drv-auto">Update with ypacapy</label>
                    <span className="desc">Fetches the matching driver along with each ypacapy update</span>
                  </div>
                  <div className="set-ctl">
                    <input id="drv-auto" className="switch" type="checkbox" role="switch" aria-checked={autoUpdate} checked={autoUpdate} onChange={(e) => void setSettings({ driverAutoUpdate: e.target.checked ? undefined : false })} />
                  </div>
                </div>
              )}
              {!dev && (
                <div className="set-item set-item--sub">
                  <div className="set-text">
                    <span className="set-label">Remove DuckDB</span>
                    <span className="desc">Closes your DuckDB connections. You can reinstall it.</span>
                  </div>
                  <div className="set-ctl">
                    {/* not the shredder: it downloads again anytime */}
                    <button type="button" className="btn" onClick={() => void d.remove()}>
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
