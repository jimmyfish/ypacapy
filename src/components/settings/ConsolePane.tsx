import "./ConsolePane.css";
import { useStore } from "../../store";
import { CONSOLE_KEEP, validKeep } from "../../lib/consoleLog";
import { SetItem } from "../ConnFields";
import { NumField, useNumDraft } from "../NumField";
import { Info, ico } from "../Icon";
import { SegThumb } from "../SegThumb";

// Settings > Console history: how many statements each connection keeps, and whether rows open one at a time (an
// accordion) or as many as you like. The log lives in memory only, so quitting clears it whatever the number says.
const KEEP_RE = /^(-1|0|[1-9]\d*)$/;
export function ConsolePane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  const saved = s.consoleKeep !== undefined && validKeep(s.consoleKeep) ? s.consoleKeep : CONSOLE_KEEP;
  const keep = useNumDraft(saved);
  const t = keep.text.trim();
  const ok = KEEP_RE.test(t);
  const one = s.consoleOpenRows === "one";
  const keepDesc = !ok
    ? "Use -1, 0 or a whole number above 0"
    : t === "0"
      ? "Per connection. 0 keeps none, so nothing is logged"
      : t === "-1"
        ? "Per connection. -1 keeps all of them, until ypacapy quits"
        : "Per connection. -1 keeps all of them, 0 keeps none";
  return (
    <div className="set-pane">
      <h3>Console history</h3>
      <div className="set-list">
        <SetItem label="Statements to keep" desc={keepDesc} htmlFor="set-ch-keep">
          {/* a value that is not -1, 0 or above 0 is refused: the field turns red and the last good number stays */}
          <NumField
            id="set-ch-keep"
            className="field set-num"
            value={saved}
            draft={keep}
            accept={(x) => KEEP_RE.test(x.trim())}
            invalid
            onCommit={(n) => void set({ consoleKeep: n === CONSOLE_KEEP ? undefined : n })}
          />
        </SetItem>
        <SetItem label="Open rows" desc={one ? "Opening a row closes the one that's open" : "Open as many as you like; Collapse all closes them"}>
          {/* biome-ignore lint/a11y/useSemanticElements: .seg is a flex row of toggle buttons; a <fieldset> would add UA border, padding and min-width and break it */}
          <div className="seg seg--lg" role="group" aria-label="Open rows">
            <button type="button" aria-pressed={one} onClick={() => void set({ consoleOpenRows: "one" })}>
              One at a time
            </button>
            <button type="button" aria-pressed={!one} onClick={() => void set({ consoleOpenRows: undefined })}>
              Many at once
            </button>
            <SegThumb />
          </div>
        </SetItem>
      </div>
      <p className="set-note">
        <Info {...ico} />
        <span>Console history lives in memory only. Quitting ypacapy always clears it, whatever you keep here.</span>
      </p>
    </div>
  );
}
