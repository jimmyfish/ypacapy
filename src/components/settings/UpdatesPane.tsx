import "./UpdatesPane.css";
import type { CSSProperties, ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useStore } from "../../store";
import { useUpdates } from "../../updates";
import { RELEASES_URL, mb, releaseDate } from "../../lib/updater";
import { ago } from "../../lib/time";
import { DEV_BUILD } from "../../build";
import { SetItem } from "../ConnFields";
import { Onsen } from "../Onsen";
import { CircleArrowDown, CircleCheck, ExternalLink, LoaderCircle, RefreshCw, TriangleAlert, ico } from "../Icon";

const releaseLink = (label: string) => (
  <button type="button" className="upd-link" onClick={() => void openUrl(RELEASES_URL)}>
    {label}
    <ExternalLink {...ico} />
  </button>
);

/**
 * Settings > Updates, drawn as an onsen (preview .hallmark/preview/settings.html, Updates):
 * the capy soaking in the middle as in About, the version under it, the updater's state as a pill, one line of detail,
 * the action below. Then the launch check and release notes. A dev build never checks, so an update never replaces it.
 */
export function UpdatesPane() {
  const auto = useStore((s) => s.settings.autoUpdateCheck !== false);
  const setSettings = useStore((s) => s.setSettings);
  const u = useUpdates();
  const st = u.state;
  const checkAgain = (
    <button type="button" className="btn" disabled={st.kind === "checking"} onClick={() => void u.check()}>
      <RefreshCw {...ico} />
      Check again
    </button>
  );
  const spin = <LoaderCircle {...ico} className="ico upd-spin" />;

  let pill: [string, ReactNode, ReactNode];
  let sub: string;
  let action: ReactNode = checkAgain;
  let progress: number | undefined;
  if (DEV_BUILD) {
    pill = ["dev", null, "dev build"];
    sub = DEV_BUILD.branch ? `Branch ${DEV_BUILD.branch} · updates are off here` : "Updates are off here";
    action = releaseLink("Get the release");
  } else if (st.kind === "checking") {
    pill = ["busy", spin, "Checking"];
    sub = "Asking GitHub what's new…";
  } else if (st.kind === "current") {
    pill = ["ok", <CircleCheck {...ico} />, "Up to date"];
    sub = `Nothing newer out there.${u.checkedAt ? ` Checked ${ago(u.checkedAt)}.` : ""}`;
  } else if (st.kind === "available") {
    const date = releaseDate(st.date);
    pill = ["new", <CircleArrowDown {...ico} />, `${st.version} is out`];
    sub = date ? `Released ${date}. Grab it whenever.` : "Grab it whenever.";
    action = (
      <button type="button" className="btn btn--primary" onClick={() => void u.install()}>
        <CircleArrowDown {...ico} />
        Install update
      </button>
    );
  } else if (st.kind === "downloading") {
    const pct = st.total ? Math.floor((st.received / st.total) * 100) : undefined;
    pill = ["busy", spin, `Downloading ${st.version}${pct !== undefined ? ` · ${pct}%` : "…"}`];
    sub = `${st.total ? `${mb(st.received)} of ${mb(st.total)} MB` : `${mb(st.received)} MB`} · go on, keep working`;
    action = null;
    progress = pct ?? 0;
  } else if (st.kind === "installing") {
    pill = ["busy", spin, `Installing ${st.version}`];
    sub = "Downloaded, signature checks out";
    action = null;
    progress = 100;
  } else if (st.kind === "ready") {
    pill = ["ok", <CircleCheck {...ico} />, `${st.version} is in`];
    sub = "Restart ypacapy to commit it.";
    action = (
      <button type="button" className="btn btn--primary" onClick={() => void u.restart()}>
        <RefreshCw {...ico} />
        Restart now
      </button>
    );
  } else if (st.kind === "error") {
    const install = u.failed === "install";
    pill = ["bad", <TriangleAlert {...ico} />, install ? `Couldn't install ${u.target ?? "the update"}` : "Couldn't check for updates"];
    sub = st.message;
    if (install)
      action = (
        <button type="button" className="btn" onClick={() => void u.install()}>
          Try again
        </button>
      );
  } else {
    pill = ["", null, "Not checked yet"];
    sub = "Hit the button to take a look.";
  }

  return (
    <div className="set-pane">
      <h3>Updates</h3>
      <div className="upd-hero" aria-live="polite">
        {/* a click on the capy drops it back into the water, as in About */}
        <Onsen className="upd-onsen" />
        <div className="upd-hero-name">
          ypa<span>capy</span> <code>{DEV_BUILD?.describe || u.version}</code>
        </div>
        <span className={`upd-pill ${pill[0]}`}>
          {pill[1]}
          {pill[2]}
        </span>
        <p className="upd-hero-sub" title={sub}>
          {sub}
        </p>
        {progress !== undefined && <i className="upd-hero-prog" style={{ "--p": `${progress}%` } as CSSProperties} />}
        {action && <div className="upd-hero-ctl">{action}</div>}
      </div>
      <div className="set-list">
        <div className="set-item" aria-disabled={DEV_BUILD ? "true" : undefined}>
          <div className="set-text">
            <label htmlFor="set-auto-update">Check automatically</label>
            <span className="desc">{DEV_BUILD ? "Off in dev builds, so nothing overwrites this one" : "Peek for a new version every time Capy wakes up"}</span>
          </div>
          <div className="set-ctl">
            {DEV_BUILD ? (
              <input id="set-auto-update" className="switch" type="checkbox" role="switch" checked={false} aria-checked={false} disabled readOnly />
            ) : (
              <input
                id="set-auto-update"
                className="switch"
                type="checkbox"
                role="switch"
                checked={auto}
                aria-checked={auto}
                onChange={(e) => void setSettings({ autoUpdateCheck: e.target.checked ? undefined : false })}
              />
            )}
          </div>
        </div>
        <SetItem label="Release notes" desc="What's new, version by version">
          {releaseLink("Open on GitHub")}
        </SetItem>
      </div>
    </div>
  );
}
