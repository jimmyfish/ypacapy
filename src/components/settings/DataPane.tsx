import "./DataPane.css";
import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useStore } from "../../store";
import { api, errText } from "../../lib/api";
import { COPY } from "../../lib/platform";
import { SetItem } from "../ConnFields";
import { FolderOpen, ico } from "../Icon";

/** Settings › Data on this Mac: where ypacapy keeps what, and a button to show the folder */
export function DataPane() {
  const [dir, setDir] = useState("");
  useEffect(() => {
    void api.configPath().then(setDir, () => {});
  }, []);
  const show = (p: string) => <span className="set-path">{p}</span>;
  return (
    <div className="set-pane">
      <h3>{COPY.dataNav}</h3>
      <div className="set-list">
        <SetItem label="Settings">{show(COPY.dataFile("settings.toml"))}</SetItem>
        <SetItem label="Connections" desc="No passwords">
          {show(COPY.dataFile("connections.toml"))}
        </SetItem>
        <SetItem label="History and saved queries">{show(COPY.dataFile("ypacapy.db"))}</SetItem>
        <SetItem label="Console history" desc="Cleared when ypacapy quits">
          Memory only
        </SetItem>
        <SetItem label="Passwords" desc={COPY.storeNote}>
          {COPY.storeValue}
        </SetItem>
        <SetItem label="Network">The databases you add, GitHub for updates, and the DuckDB driver</SetItem>
      </div>
      <button type="button" className="btn" disabled={!dir} onClick={() => void revealItemInDir(dir).catch((e) => useStore.getState().showToast(errText(e)))}>
        <FolderOpen {...ico} />
        {COPY.reveal}
      </button>
    </div>
  );
}
