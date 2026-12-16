import "./ColumnEditor.css";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import { api, errText } from "../lib/api";
import { alterDialect, alterLock, atomicLine, landsPartly, alterStatements, alterText, alterWarnings, changeCount, changed, draftsOf, locked, newDraft, noDrop, problems, type ColDraft, type ColField } from "../lib/alter";
import { ENGINE_NAME, caps } from "../lib/caps";
import { family } from "../lib/engines";
import { outcomeOf } from "../lib/runState";
import { qualified } from "../lib/sql";
import { useModKey } from "../lib/useRunKey";
import { lostRun, type Approval, type Ask, type Conn, type RunOutcome, type TableTab } from "../types";
import { Info, Key, Link, Plus, Shredder, Undo2, X, ico } from "./Icon";
import { keyLabel } from "../lib/platform";
import { TypeField } from "./TypeField";

const LABEL: Record<Exclude<ColField, "nullable">, string> = { name: "Name", type: "Type", def: "Default" };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * A table's columns, edited in place. Every cell is a quiet field: a changed cell turns green, the shredder marks a
 * column to drop (red and struck through until undone), Add column adds a green row. Nothing reaches the server
 * until Review SQL › Apply. The drafts live in the store (colEdits), so they stay while the tab is away.
 */
export function ColumnEditor({ tab, conn }: { tab: TableTab; conn: Conn }) {
  const engine = conn.engine;
  // one statement (MySQL), one transaction, or each ALTER on its own (Oracle, CockroachDB): a failed one leaves those
  // before it done. How the statements land, in words (atomicLine). null: no column editor (alterLock says why)
  const dialect = alterDialect(engine);
  const info = tab.info!;
  const saved = useStore((s) => s.colEdits[tab.id]);
  const base = useMemo(() => draftsOf(info.columns), [info]);
  const ds = saved ?? base;
  const st = useStore.getState();
  const put = (next: ColDraft[] | null) => st.setColEdits(tab.id, next);
  const edit = (i: number, patch: Partial<ColDraft>) => put(ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const bad = useMemo(() => problems(engine, ds), [engine, ds]);
  const n = changeCount(ds);
  // an engine whose columns don't change here (ClickHouse; DynamoDB, which has no column editor), or a file opened
  // read only: every cell locked (alter.ts), nothing to add
  const ro = alterLock(conn);
  const body = useRef<HTMLTableSectionElement>(null);
  const focusName = useRef<number | null>(null);

  // a new row's name takes the focus once it's drawn
  useEffect(() => {
    if (focusName.current === null) return;
    body.current?.querySelector<HTMLInputElement>(`[data-row="${focusName.current}"][data-f="name"]`)?.focus();
    focusName.current = null;
  });

  // Apply sent and not back yet: Review waits
  const [applying, setApplying] = useState(false);

  /**
   * Review SQL: the exact statements and what may go wrong, in the write guard's ask (on Strict, the passphrase well).
   * Apply sends them with apply_edits (ddl), behind the guard; an error keeps the edits.
   */
  const review = async () => {
    if (!dialect || !n || bad.length || applying) return;
    const statements = alterStatements(engine, tab.schema, tab.table, ds);
    if (!statements.length) return;
    const text = alterText(engine, statements);
    const dropped = ds.filter((d) => d.drop && d.from).map((d) => d.from!.name);
    const lands = (when: Parameters<typeof atomicLine>[3]) => atomicLine(dialect, statements.length, ENGINE_NAME[engine], when);
    const help = [
      `${plural(n, "change")} to ${qualified(engine, tab.schema, tab.table)}. ${lands("help")}`,
      ...alterWarnings(engine, tab.table, ds, info),
      dropped.length ? `Dropping ${dropped.join(" and ")} deletes ${dropped.length > 1 ? "their values" : "its value"} in every row.` : "",
    ].filter(Boolean).join(" ");
    const open = (a: Omit<Ask, "kind"> | null) =>
      st.openModal({
        kind: "guard",
        // nothing the guard would ask (or it couldn't say): Review still confirms
        ask: { kinds: [], level: "low", touchId: false, unreadable: false, error: null, ...a, kind: "ask", ops: ["ALTER"], final: dropped.length > 0 },
        connName: conn.name,
        write: { cmd: text, help, label: "Apply" },
        alt: { label: "Open in a console instead", icon: "square-code", run: () => st.newQueryTab(`${text}\n`, tab.table) },
        onApprove: (approval) => void apply(approval),
      });
    const apply = async (approval: Approval) => {
      setApplying(true);
      const session = useStore.getState().sessions[conn.id];
      const out: RunOutcome = await api
        .applyEdits({ connId: conn.id, database: session?.database, statements, approval, ddl: true, table: tab.table })
        .catch((e) => ({ kind: "error", title: errText(e), says: null, message: errText(e), hint: null, ms: 0 }));
      setApplying(false);
      // Strict and locked (or a wrong passphrase): the ask opens again, with the reason
      if (out.kind === "ask") return open(out);
      const now = useStore.getState();
      /** the table changed: the drafts go, its columns, the tree and the rows read before (with the old columns, so
       *  row edits on them can't go anywhere now) are read again */
      const reread = () => {
        now.setColEdits(tab.id, null);
        void now.loadTableInfo(tab.id);
        now.refreshTree(conn.id);
        const cur = now.sessions[conn.id]?.tabs.find((t) => t.id === tab.id);
        if (cur?.kind === "table" && outcomeOf(cur.run)) void now.readTable(tab.id, { discard: true });
      };
      if (out.kind === "done") {
        reread();
        now.showToast(`${plural(n, "change")} applied to ${tab.table}`);
        return;
      }
      // several ALTERs that each land on their own, failed or stopped part way: the drafts no longer match the table
      // (Apply again would replay a rename that ran), so they go and the columns are read again (atomicLine says so)
      const partly = (out.kind === "cancelled" || out.kind === "error") && landsPartly(dialect, statements.length);
      if (partly) reread();
      const stop = `Stopped by the ${family(engine).timeout} timeout`;
      if (out.kind === "cancelled") now.showToast(`${stop}. ${lands("cancelled")}`);
      else if (out.kind === "error")
        now.showToast(
          lostRun(out)
            ? `${out.title}. ${partly ? "Some ALTERs may have run, so your edits are cleared. " : ""}Refresh the columns to see what's there now.`
            : `${out.title}. ${lands("failed")}`,
        );
    };
    open(await api.guardAsk(conn.id, text).catch(() => null));
  };
  // ⌘S opens Review while the Columns view is up
  useModKey("s", () => void review(), true);

  const field = (d: ColDraft, i: number, f: Exclude<ColField, "nullable">) => {
    const lock = locked(conn, d, f, info);
    const err = bad.find((p) => p.index === i && p.field === f);
    const mark = changed(d, f) || (!d.from && !!d[f].trim());
    const cls = [mark && "cell-edit", lock && "col-lock", f === "type" && "tf-cell"].filter(Boolean).join(" ");
    const props = {
      className: f === "name" ? "col-in" : "col-in mono",
      "data-row": i,
      "data-f": f,
      disabled: d.drop || !!lock,
      placeholder: f === "def" ? "none" : f === "name" && !d.from ? "new_column" : undefined,
      "aria-label": `${LABEL[f]} of ${d.from?.name ?? "the new column"}`,
      "aria-invalid": err ? true : undefined,
      spellCheck: false,
      autoComplete: "off",
      autoCorrect: "off",
      autoCapitalize: "off",
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Escape" && d.from) {
          // back to what the catalog says, for this cell only
          e.preventDefault();
          edit(i, { [f]: f === "def" ? (d.from.default ?? "") : d.from[f] });
        } else if (e.key === "Enter") e.currentTarget.blur();
      },
    };
    return (
      <td className={cls || undefined} title={err?.message ?? lock ?? undefined}>
        {f === "type" ? (
          // T29: its own list, since WKWebView shows nothing for a <datalist>
          <TypeField {...props} value={d.type} onValue={(v) => edit(i, { type: v })} types={caps(engine).columnTypes} label={`${ENGINE_NAME[engine]} types`} />
        ) : (
          <input {...props} value={d[f]} onChange={(e) => edit(i, { [f]: e.target.value })} />
        )}
      </td>
    );
  };

  return (
    <div className="structure col-ed">
      <div className="res-tools col-tools">
        <span className="muted">{ro ? "Read only" : "Click a cell to change it"}</span>
        {/* T29: the bar is always there, out of sight while there's nothing to apply, so the first change doesn't
            push the grid down (visibility: hidden also keeps it from clicks, Tab and screen readers) */}
        {!ro && (
          // biome-ignore lint/a11y/useSemanticElements: a toolbar row; a <fieldset> brings its own border, padding and min-width
          <div className={n > 0 ? "edit-bar" : "edit-bar col-bar-idle"} role="group" aria-label="Unsaved changes" aria-hidden={n > 0 ? undefined : true}>
            <span className="edit-n">{plural(n, "change")}</span>
            <button type="button" className="btn btn--primary" disabled={!n || !!bad.length || applying} title={`See the SQL, then apply it  ${keyLabel("⌘S")}`} onClick={() => void review()}>
              {applying ? "Applying" : "Review SQL"}
            </button>
            <button type="button" className="btn" disabled={!n} title="Drop the changes" onClick={() => put(null)}>
              Discard
            </button>
          </div>
        )}
      </div>
      {/* what the editor can't do that the fields offer (SQLite's), in the dialect's words */}
      {dialect?.note && (
        <p className="col-note">
          <Info {...ico} />
          <span>{dialect.note}</span>
        </p>
      )}
      {ro && (
        <p className="col-note">
          <Info {...ico} />
          <span>{ro}</span>
        </p>
      )}
      <div className="grid-wrap">
        <table className="grid col-grid">
          <colgroup>
            <col className="cg-name" />
            <col className="cg-type" />
            <col className="cg-null" />
            <col className="cg-def" />
            <col className="cg-key" />
            <col className="cg-act" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Type</th>
              <th scope="col">Nullable</th>
              <th scope="col">Default</th>
              <th scope="col">Key</th>
              <th scope="col">
                <span className="sr-only">Drop</span>
              </th>
            </tr>
          </thead>
          <tbody ref={body}>
            {ds.map((d, i) => {
              const nullLock = locked(conn, d, "nullable", info);
              const why = noDrop(conn, d, info);
              return (
                <tr key={d.from ? `c:${d.from.name}` : `n:${i}`} className={d.drop ? "row-del" : !d.from ? "row-edit row-new" : undefined}>
                  {field(d, i, "name")}
                  {field(d, i, "type")}
                  <td className={[changed(d, "nullable") && "cell-edit", nullLock && "col-lock"].filter(Boolean).join(" ") || undefined} title={nullLock ?? undefined}>
                    <label className="col-chk">
                      <input type="checkbox" checked={d.nullable} disabled={d.drop || !!nullLock} aria-label={`${d.name.trim() || "The new column"} can be null`} onChange={(e) => edit(i, { nullable: e.target.checked })} />
                      <span>{d.nullable ? "yes" : "no"}</span>
                    </label>
                  </td>
                  {field(d, i, "def")}
                  <td>
                    {d.from?.primary ? (
                      <span className="key">
                        <Key {...ico} />
                        Primary
                      </span>
                    ) : d.from?.references ? (
                      <span className="key">
                        <Link {...ico} />
                        {d.from.references}
                      </span>
                    ) : null}
                  </td>
                  <td className="col-act">
                    {!d.from ? (
                      <button type="button" className="icon-btn" title="Remove this new column" aria-label="Remove this new column" onClick={() => put(ds.filter((_, j) => j !== i))}>
                        <X {...ico} />
                      </button>
                    ) : d.drop ? (
                      <button type="button" className="icon-btn" title="Keep this column" aria-label={`Keep ${d.from.name}`} onClick={() => edit(i, { drop: false })}>
                        <Undo2 {...ico} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn col-shred"
                        title={why ?? "Drop this column"}
                        aria-label={why ?? `Drop ${d.from.name}`}
                        disabled={!!why}
                        // a dropped column goes as the catalog has it: its edits are dropped with it
                        onClick={() => put(ds.map((x, j) => (j === i ? { ...draftsOf([d.from!])[0], drop: true } : x)))}
                      >
                        <Shredder {...ico} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="grid-foot col-foot">
        {!ro && (
          <button
            type="button"
            className="btn btn--quiet grid-add"
            onClick={() => {
              focusName.current = ds.length;
              put([...ds, newDraft()]);
            }}
          >
            <Plus {...ico} />
            Add column
          </button>
        )}
        {/* only what's wrong: the cells already show what changed */}
        {bad.length > 0 && <span className="edit-what err">{bad[0].message}</span>}
      </div>
    </div>
  );
}
