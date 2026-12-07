import "./CollectionPane.css";
import { useMemo, useState } from "react";
import { useStore } from "../store";
import { api } from "../lib/api";
import { docsToSet, fieldsOf } from "../lib/bson";
import { MONGO_TAB } from "../lib/docTab";
import { mongoColl } from "../lib/mongosh";
import { runIdOf } from "../lib/runState";
import { lostRun, type TableTab } from "../types";
import { DocCards } from "./DocCards";
import { FieldPath } from "./DocPaneKit";
import { DocTabPane, useDocTab } from "./DocTabPane";
import { Braces, Key, KeyRound, Link, Plus, ico } from "./Icon";
import { EmptyRow, InfoState } from "./EmptyState";

/**
 * A MongoDB collection: its documents under the query bar (find(filter, project).sort().skip().limit(), no sort
 * it was not given), the fields seen on this page, and its indexes. Enter in a box adds a line; ⌘↵ runs.
 */
export function CollectionPane({ tab }: { tab: TableTab }) {
  // Project, Sort, Skip and Limit start folded under Options; the count says how many are set while folded.
  // ⌘↵ reads the documents again, from any box, at the skip the box says
  const kit = useDocTab(tab, { toRows: false, keepOffset: true });
  const { conn, session, st, o, last: raw, put, read } = kit;
  const set = useMemo(() => (raw?.docs ? docsToSet(raw.docs, raw.truncated) : undefined), [raw]);
  const fields = useMemo(() => (set?.docs ? fieldsOf(set.docs) : []), [set]);
  const est = session?.tree[tab.schema]?.data?.tables.find((t) => t.name === tab.table)?.estimate;
  // JSON first: a MongoDB collection holds documents
  const as = tab.as ?? "json";
  // Add document: the JSON view opens an empty new document at the top, for the read on screen (a new read closes it)
  const [adding, setAdding] = useState<string | undefined>();
  const runId = runIdOf(tab.run);
  // The pager, as Compass has it: "1 – 20 of N". No filter: N is the estimate from collection metadata (~), never
  // counted. A filter: N waits for "count", one countDocuments(filter) the user asks for, kept until the filter changes.
  const filterText = tab.where.trim();

  if (!conn || !session) return null;
  // which box Rust could not read, from its title ("The sort is not valid")
  const bad = o?.kind === "error" && !lostRun(o) ? /^The (filter|project|sort) is not valid/.exec(o.title)?.[1] : undefined;
  const docs = set?.docs ?? [];
  const n = docs.length;
  const emptyPage = o?.kind === "done" && tab.offset > 0 && n === 0;
  const isAdding = !!runId && adding === runId;

  const console_ = () => {
    const parts = [`${mongoColl(tab.table)}.find(${tab.where.trim() || "{}"}${tab.project?.trim() ? `, ${tab.project.trim()}` : ""})`];
    if (tab.sort?.trim()) parts.push(`.sort(${tab.sort.trim()})`);
    if (tab.offset) parts.push(`.skip(${tab.offset})`);
    parts.push(`.limit(${kit.limit})`);
    const text = `${parts.join("")}\n`;
    if (tab.schema !== session.database) void st.setDatabase(tab.schema).then(() => useStore.getState().newQueryTab(text, tab.table));
    else st.newQueryTab(text, tab.table);
  };

  const add = () => {
    if (as !== "json") put({ as: "json" });
    setAdding(runId);
  };

  const info = tab.info;
  const structure =
    tab.view === "columns" ? (
      <div className="structure">
        <h3>Fields</h3>
        <p className="fields-note">
          From the {n} document{n === 1 ? "" : "s"} on this page. Capy doesn't dig through the whole collection, so a field that lives only on other documents isn't here.
        </p>
        {fields.length ? (
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Types seen</th>
                  <th scope="col">In documents</th>
                  <th scope="col">Index</th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f) => {
                  const ix = info?.indexes.find((i) => new RegExp(`^\\{ "?${f.path.replace(/[.$]/g, "\\$&")}"?:`).test(i.columns));
                  return (
                    <tr key={f.path}>
                      <td className="fpath">
                        <FieldPath path={f.path} />
                      </td>
                      <td>{f.types}</td>
                      <td className="num">{f.count === n ? `all ${n}` : `${f.count} of ${n}`}</td>
                      <td>
                        {ix && (
                          <span className="key">
                            {ix.primary ? <Key {...ico} /> : <Link {...ico} />}
                            {ix.name}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyRow icon={Braces} title="Read some documents first." line="Fields come from the page." />
        )}
      </div>
    ) : !info ? (
      <InfoState what="indexes" error={tab.infoError} />
    ) : (
      <div className="structure">
        <h3>Indexes</h3>
        {info.indexes.length ? (
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Keys</th>
                  <th scope="col">Unique</th>
                  <th scope="col">Options</th>
                </tr>
              </thead>
              <tbody>
                {info.indexes.map((i) => (
                  <tr key={i.name}>
                    <td>{i.name}</td>
                    <td className="mono">{i.columns}</td>
                    <td>{i.unique ? "yes" : "no"}</td>
                    <td className="mono">{i.method}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyRow icon={KeyRound} title="No indexes." line="A view has none of its own." />
        )}
      </div>
    );

  return (
    <DocTabPane
      tab={tab}
      spec={MONGO_TAB}
      kit={kit}
      // an empty page keeps the columns of the last page that had documents, so the table keeps its head
      set={set && (n > 0 ? set : { ...set, columns: tab.pageCols ?? [] })}
      n={n}
      bad={bad}
      est={est}
      paging={
        <label className="mq-field mq-num">
          <span className="mq-k">skip</span>
          <input
            className="mq-in"
            inputMode="numeric"
            placeholder="0"
            spellCheck={false}
            autoComplete="off"
            value={tab.offset ? String(tab.offset) : ""}
            onChange={(e) => put({ offset: Number(e.target.value.replace(/\D/g, "")) || 0 })}
            onKeyDown={(e) => e.key === "Enter" && read()}
          />
        </label>
      }
      optsSet={[tab.project?.trim(), tab.sort?.trim(), tab.offset > 0]}
      onOpen={console_}
      total={{ text: filterText, narrowed: !!filterText && !/^\{\s*\}$/.test(filterText), count: () => st.tabRead(conn.id, api.mongoCount(conn.id, tab.schema, tab.table, filterText)) }}
      hasNext={n > 0}
      shown={n > 0 || isAdding || emptyPage}
      table={as === "table" && (n > 0 || emptyPage)}
      lead={
        <button type="button" className="btn btn--quiet res-add" title="Add a document" aria-label="Add a document" onClick={add}>
          <Plus {...ico} />
          <span className="btn-label">Add document</span>
        </button>
      }
      cards={
        <DocCards
          key={runId}
          docs={docs}
          label={`Documents of ${tab.table}`}
          edit={{ tabId: tab.id, collection: tab.table, projected: !!tab.project?.trim() }}
          adding={isAdding}
          onAdding={(on) => setAdding(on ? runId : undefined)}
        />
      }
      narrowed={filterText && filterText !== "{}" ? "filter" : null}
      emptyActions={
        <button type="button" className="btn" onClick={add}>
          <Plus {...ico} />
          Add a document
        </button>
      }
      badges={{ columns: set ? { n: fields.length, title: "Seen on this page" } : undefined, indexes: info ? { n: info.indexes.length } : undefined }}
      info={structure}
    />
  );
}
