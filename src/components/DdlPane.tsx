import "./DdlPane.css";
import { useEffect, useState, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { caps } from "../lib/caps";
import { basename } from "../lib/platform";
import { saveText } from "../lib/saveText";
import { runError, type Ddl, type DdlTab } from "../types";
import { RefreshBtn } from "./RunKit";
import { DdlButtons, DdlListing, type DdlAt } from "./DdlListing";
import { EmptyState, Obj } from "./EmptyState";
import { Info, RotateCcw, TriangleAlert, ico } from "./Icon";
import { SegThumb } from "./SegThumb";

/**
 * A schema's DDL (T28), or the whole database's: the statements that make it again, read from the catalog once when
 * the tab opens (and on Read again, or the switch). The chips jump to a part of the script; Open in a console, Save
 * as .sql… and Copy take the whole text.
 */
export function DdlPane({ tab }: { tab: DdlTab }) {
  const { conn, session } = useCurrent();
  const st = useStore.getState();
  // the line a chip jumped to, in the script it was read from: a new read starts at the top
  const [at, setAt] = useState<(DdlAt & { of: Ddl }) | null>(null);
  const busy = tab.run.status === "running";
  const data = tab.data;
  // a tab with no read yet and none running (never left like this by Show DDL, but nothing else would read it)
  useEffect(() => {
    if (!data && tab.run.status === "idle") void useStore.getState().readDdl(tab.id);
  }, [data, tab.run.status, tab.id]);
  if (!conn || !session) return null;
  const can = caps(conn.engine);
  const error = runError(tab.run);
  // the whole database: its name, where the engine has one
  const name = tab.whole ? tab.database || tab.schema : tab.schema;
  const path = tab.whole ? `${conn.name} / ${name}` : `${conn.name} / ${tab.database ? `${tab.database} / ` : ""}${tab.schema}`;

  const save = async (text: string) => {
    // shop-public.sql, or shop.sql for the whole database
    const file = tab.whole || !tab.database || tab.database === tab.schema ? name : `${tab.database}-${tab.schema}`;
    const saved = await saveText(file, "sql", "Save DDL", text, "SQL");
    if (saved) st.showToast(`Saved ${basename(saved)}`);
  };

  let body: ReactNode;
  if (error) {
    body = (
      <EmptyState
        tone="error"
        icon={TriangleAlert}
        title={
          <>
            Couldn't read the DDL of <Obj>{name}</Obj>
          </>
        }
        extra={<pre className="db-says es-says">{error}</pre>}
        actions={
          <button type="button" className="btn" onClick={() => void st.readDdl(tab.id)}>
            <RotateCcw {...ico} />
            Try again
          </button>
        }
      />
    );
  } else if (busy || !data) {
    body = (
      <div className="empty">
        <span className="spinner" />
        <strong>Reading the DDL</strong>
        <span>
          {conn.name}, {name}
        </span>
      </div>
    );
  } else {
    body = (
      <div className="structure ddl">
        <div className="ddl-tools">
          <nav className="ddl-jump" aria-label="Go to">
            {data.parts.map((p) => (
              <button key={`${p.label}${p.line}`} type="button" className="ddl-chip" title={`Go to ${p.label}`} onClick={() => setAt({ line: p.line, of: data })}>
                {p.label}
                <span className="n">{p.count}</span>
              </button>
            ))}
          </nav>
          <DdlButtons text={data.text} title={`${name} DDL`} onSave={() => void save(data.text)} />
        </div>
        <div className="ddl-card ddl-card--tall">
          <DdlListing text={data.text} engine={conn.engine} label={`DDL of ${name}`} at={at?.of === data ? at : null} />
        </div>
        <p className="sz-note ddl-note">
          <Info {...ico} />
          <span>From the catalog, so no row is read. Grants, owners and the data itself are left out.</span>
        </p>
      </div>
    );
  }

  return (
    <div className="work-body ddl-body">
      <div className="req-title">
        <span className="name name--static">{name}</span>
        <span className="path">{path}</span>
        {/* a database that holds several schemas: the whole of it is read only when asked for */}
        {can.ddl === "schemas" && (
          // biome-ignore lint/a11y/useSemanticElements: a segmented control; a <fieldset> brings its own border, padding and min-width
          <div className="seg ddl-scope" role="group" aria-label="What to write out">
            <button type="button" aria-pressed={!tab.whole} disabled={busy} onClick={() => st.setDdlWhole(tab.id, false)}>
              This schema
            </button>
            <button type="button" aria-pressed={tab.whole} disabled={busy} onClick={() => st.setDdlWhole(tab.id, true)}>
              Whole database
            </button>
            <SegThumb />
          </div>
        )}
        <RefreshBtn title="Read the DDL again" disabled={busy || session.status !== "open"} onClick={() => void st.readDdl(tab.id)} />
      </div>
      <div className="state">{body}</div>
    </div>
  );
}
