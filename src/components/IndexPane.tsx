import { useMemo } from "react";
import { api, errText } from "../lib/api";
import { hitDoc, mappingFields, settingsRows } from "../lib/esreq";
import { ES_TAB } from "../lib/docTab";
import { runIdOf } from "../lib/runState";
import { badBox, cursorPages } from "../lib/tabPages";
import type { TableTab } from "../types";
import { DocCards } from "./DocCards";
import { FieldPath, KvTable } from "./DocPaneKit";
import { DocTabPane, useDocTab } from "./DocTabPane";
import { ArrowDownToLine, ArrowUpDown, ChevronsLeft, ListTree, ico } from "./Icon";
import { EmptyRow, EmptyState, InfoState } from "./EmptyState";

/** index.max_result_window's default: past it a page goes on with search_after (lib/esTab.ts) */
const ES_WINDOW = 10_000;

/** the query box empty, or match_all: nothing to count, the index's own docs.count stands */
const noQuery = (q: string) => /^\s*(\{\s*"match_all"\s*:\s*\{\s*\}\s*\})?\s*$/.test(q);

/**
 * An Elasticsearch or OpenSearch index (or data stream, or alias): its documents under a Query DSL box, its mapping
 * and its settings. A page is one POST _search with from and size, track_total_hits off, so nothing is counted
 * unless asked. Past index.max_result_window (10,000) a sorted search pages on with search_after.
 */
export function IndexPane({ tab }: { tab: TableTab }) {
  // a read shows the documents, from any subtab
  const kit = useDocTab(tab);
  const { conn, session, st, limit, o, last: set, put, read, setOptsOpen } = kit;
  const fields = useMemo(() => mappingFields(tab.es?.mapping), [tab.es?.mapping]);
  const settings = useMemo(() => settingsRows(tab.es?.settings), [tab.es?.settings]);
  const data = session?.es?.data;
  const index = data?.indices.find((i) => i.name === tab.table);
  const stream = data?.streams.find((s) => s.name === tab.table);
  const aliases = data?.aliases.filter((a) => a.indices.includes(tab.table)) ?? [];
  const est = index?.docs ?? stream?.docs ?? null;
  // "1 – 20 of N": with no query N is _cat's docs.count (~), never counted; with one, N waits for "count", one _count
  const queryText = tab.where.trim();

  if (!conn || !session) return null;
  // the hits as the server sent them; a card shows one as _id and _source
  const docs = (set?.docs ?? []).map(hitDoc);
  const n = set?.rows.length ?? 0;

  // Open as a query: the search this page sends, read in Rust as es_search reads it (nothing is sent). Past
  // max_result_window it goes on from the last hit before it (search_after), as the page did; the key is esPage's
  // (lib/esTab.ts), so this only reads the cursors kept for the boxes as they are
  const asRequest = async () => {
    const pages = cursorPages<unknown[]>(tab.id, [tab.where.trim(), tab.sort?.trim() ?? "", tab.project?.trim() ?? "", limit]);
    try {
      const { path, body } = await api.esSearchRequest({ id: conn.id, index: tab.table, query: tab.where, sort: tab.sort, source: tab.project, size: limit, from: tab.offset, after: tab.offset + limit > ES_WINDOW ? pages.get(tab.offset) : undefined });
      st.newQueryTab(`POST ${path}\n${JSON.stringify(body, null, 2)}\n`, tab.table);
    } catch (e) {
      st.showToast(errText(e));
    }
  };
  const addSort = () => {
    // the newest first, on the mapping's first date field; else an empty box to fill
    const date = fields.find((f) => f.type === "date" || f.type === "date_nanos")?.path;
    put({ sort: tab.sort?.trim() || (date ? `[{ "${date}": "desc" }]` : "") });
    setOptsOpen(true);
    setTimeout(() => document.getElementById(`mq-s-${tab.id}`)?.focus(), 0);
  };

  const info = tab.es;
  const setting = (k: string) => settings.find(([key]) => key === k)?.[1];
  const created = setting("index.creation_date");
  const shardKeys = new Set(["index.number_of_shards", "index.number_of_replicas", "index.creation_date", "index.provided_name"]);
  const mapping =
    !info?.mapping ? (
      <InfoState what="mapping" error={info?.error} />
    ) : (
      <div className="structure">
        <h3>Mapping</h3>
        <p className="fields-note">From GET {tab.table}/_mapping: every field the index has, whether or not this page shows it.</p>
        {fields.length ? (
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Type</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f) => (
                  <tr key={f.path}>
                    <td className="fpath">
                      <FieldPath path={f.path} />
                    </td>
                    <td className="mono">{f.type}</td>
                    <td>{f.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyRow icon={ListTree} title="No fields mapped yet." line="Elasticsearch maps a field the first time a document has it." />
        )}
      </div>
    );
  const settingsView =
    !info?.settings ? (
      <InfoState what="settings" error={info?.error} />
    ) : (
      <div className="structure">
        {index && (
          <>
            <h3>Index</h3>
            <KvTable rows={[
              ["Health", index.health ?? "unknown"],
              ["Status", index.status ?? "unknown"],
              ...(index.docs !== null ? [["Documents", `~${index.docs.toLocaleString()}`, "from _cat/indices, nested documents included"] as [string, string, string]] : []),
              ...(index.size ? [["Size", index.size] as [string, string]] : []),
              ...(created ? [["Created", new Date(Number(created)).toLocaleString()] as [string, string]] : []),
            ]} />
          </>
        )}
        <h3>Shards</h3>
        <KvTable rows={[
          ["Primaries", setting("index.number_of_shards") ?? "unknown"],
          ["Replicas", setting("index.number_of_replicas") ?? "unknown", "per primary"],
        ]} />
        {aliases.length > 0 && (
          <>
            <h3>Aliases</h3>
            <KvTable rows={aliases.map((a) => [a.name, a.indices.length === 1 ? "this index only" : `${a.indices.length} indices`])} />
          </>
        )}
        <h3>Settings</h3>
        <KvTable rows={settings.filter(([k]) => !shardKeys.has(k)).map(([k, v]) => [k.replace(/^index\./, ""), v])} />
        <p className="fields-note">
          Read with GET {tab.table}/_settings.{" "}
          <button type="button" className="link" onClick={() => void st.loadTableInfo(tab.id)}>
            Read again
          </button>
        </p>
      </div>
    );

  return (
    <DocTabPane
      tab={tab}
      spec={ES_TAB}
      kit={kit}
      set={set}
      n={n}
      bad={badBox(o)}
      est={est}
      optsSet={[tab.project?.trim(), tab.sort?.trim()]}
      onOpen={() => void asRequest()}
      total={{ text: queryText, narrowed: !noQuery(queryText), count: () => st.tabRead(conn.id, api.esCount(conn.id, tab.table, queryText || undefined)) }}
      hasNext={n >= limit}
      cards={<DocCards key={runIdOf(tab.run)} docs={docs} label={`Documents of ${tab.table}`} json />}
      // a page past max_result_window: nothing was sent; a sort pages on with search_after
      error={(o, shown) =>
        o.page?.kind === "deep" ? (
          <div className="state">
            <EmptyState
              tone="stop"
              icon={ArrowDownToLine}
              title={o.title}
              line={o.message}
              actions={
                tab.sort?.trim() ? (
                  <button type="button" className="btn" onClick={() => read(0)}>
                    <ChevronsLeft {...ico} />
                    Back to the first page
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={addSort}>
                    <ArrowUpDown {...ico} />
                    Add a sort
                  </button>
                )
              }
            />
          </div>
        ) : (
          shown()
        )
      }
      narrowed={noQuery(queryText) ? null : "query"}
      badges={{ columns: info?.mapping !== undefined ? { n: fields.length } : undefined }}
      info={tab.view === "columns" ? mapping : settingsView}
    />
  );
}
