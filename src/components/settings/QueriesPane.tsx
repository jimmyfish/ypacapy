import { useStore } from "../../store";
import { DEFAULT_ROW_LIMIT, DEFAULT_STATEMENT_TIMEOUT } from "../../lib/connDefaults";
import { DEFAULT_HEARTBEAT_EVERY, heartbeatOn } from "../../lib/heartbeat";
import { SetItem } from "../ConnFields";
import { NumField, digits, inRange } from "../NumField";

/** Settings › Queries: the app-wide row limit, statement timeout, history and heartbeat */
export function QueriesPane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  return (
    <div className="set-pane">
      <h3>Queries</h3>
      <div className="set-list">
        <SetItem label="Row limit" desc="Added to a select that has no limit of its own" htmlFor="set-limit">
          <NumField id="set-limit" value={s.rowLimit ?? DEFAULT_ROW_LIMIT} unit="rows" clean={digits} accept={inRange(1, 100000)} onCommit={(n) => void set({ rowLimit: n === DEFAULT_ROW_LIMIT ? undefined : n })} />
        </SetItem>
        <SetItem label="Statement timeout" htmlFor="set-timeout" desc="0 lets a statement run as long as it takes">
          <NumField id="set-timeout" value={s.statementTimeout ?? DEFAULT_STATEMENT_TIMEOUT} unit="s" clean={digits} accept={inRange(0, 86400)} onCommit={(n) => void set({ statementTimeout: n === DEFAULT_STATEMENT_TIMEOUT ? undefined : n })} />
        </SetItem>
        <SetItem label="Keep query history" desc="Every statement you run, in the History rail" htmlFor="set-hist">
          <input id="set-hist" className="switch" type="checkbox" role="switch" checked={s.keepHistory !== false} aria-checked={s.keepHistory !== false} onChange={(e) => void set({ keepHistory: e.target.checked ? undefined : false })} />
        </SetItem>
        <SetItem label="Connection heartbeat" desc="Keeps idle connections open, for servers that drop them" htmlFor="set-beat">
          <input id="set-beat" className="switch" type="checkbox" role="switch" checked={heartbeatOn(s)} aria-checked={heartbeatOn(s)} onChange={(e) => void set({ heartbeat: e.target.checked ? undefined : false })} />
        </SetItem>
        {heartbeatOn(s) && (
          <SetItem label="Every" desc="Below the server idle timeout" htmlFor="set-beat-every" sub>
            <NumField id="set-beat-every" value={s.heartbeatEvery ?? DEFAULT_HEARTBEAT_EVERY} unit="s" clean={digits} accept={inRange(5, 3600)} onCommit={(n) => void set({ heartbeatEvery: n === DEFAULT_HEARTBEAT_EVERY ? undefined : n })} />
          </SetItem>
        )}
      </div>
    </div>
  );
}
