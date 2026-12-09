import type { Conn } from "../../types";
import { useProtectLock } from "../ConnFields";
import { ConnOptions } from "../ConnOptions";
import { useConnOptions } from "./useConnOptions";

/** Settings › Connection › Security (the level, what it asks about, the SQL warnings) or Queries (the values that
 *  follow Global › Queries while empty). */
function ConnPane({ conn, part }: { conn: Conn; part: "security" | "queries" }) {
  const { opts, onChange, err } = useConnOptions(conn);
  return (
    <div className="set-pane conn-pane">
      <ConnOptions
        id="cn"
        engine={conn.engine}
        conn={conn}
        value={opts}
        onChange={onChange}
        part={part}
        title={
          part === "security" ? (
            <>
              Security <span className="cx-h-note">{conn.name} only</span>
            </>
          ) : (
            <>
              Queries <span className="cx-h-note">{conn.name} only · empty uses Global</span>
            </>
          )
        }
      />
      {err && (
        <p className="help err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

/** Settings › Connection › Security; a Strict connection stays open for lowering only while this pane is open */
export function ConnSecurityPane({ conn }: { conn: Conn }) {
  useProtectLock();
  return <ConnPane conn={conn} part="security" />;
}

/** Settings › Connection › Queries */
export function ConnQueriesPane({ conn }: { conn: Conn }) {
  return <ConnPane conn={conn} part="queries" />;
}
