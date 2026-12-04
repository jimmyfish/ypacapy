import "./IndexPane.css";
import { useMemo, useState } from "react";
import { DEFAULT_ROW_LIMIT, useCurrent, useStore } from "../store";
import { api } from "../lib/api";
import { estimate } from "../lib/cells";
import { ES_DOCS, hitDoc, mappingFields, settingsRows } from "../lib/esreq";
import { duration } from "../lib/time";
import type { TableTab } from "../types";
import { RefreshBtn, RunGroup } from "./QueryPane";
import { RowPick } from "./TablePane";
import { Pager } from "./ResultTools";
import { DocCards } from "./DocCards";
import { Box, DocResults, InfoState, KvTable, PagerTotal, ShowAs, usePagerCount, useRunKey } from "./DocPaneKit";
import { badBox } from "../lib/tabPages";
import { Braces, ChevronRight, Funnel, ListTree, RotateCcw, SearchX, SlidersHorizontal, SquareCode, ico, icoC } from "./Icon";
import { EmptyRow, EmptyState, Obj } from "./EmptyState";

/** the query box empty, or match_all: nothing to count, the index's own docs.count stands */
const noQuery = (q: string) => /^\s*(\{\s*"match_all"\s*:\s*\{\s*\}\s*\})?\s*$/.test(q);

/**
 * An Elasticsearch or OpenSearch index (or data stream, or alias): its documents under a Query DSL box, its mapping
 * and its settings. A page is one _search with from and size, track_total_hits off, so nothing is counted unless
 * asked. Past index.max_result_window (10,000) a sorted search pages on with search_after.
 */
export function IndexPane({ tab }: { tab: TableTab }) {
  const { conn, session } = useCurrent();
  const appLimit = useStore((s) => s.settings.rowLimit);
  const rowLimit = conn?.rowLimit || appLimit || DEFAULT_ROW_LIMIT;
  const limit = Number(tab.limit) > 0 ? Number(tab.limit) : rowLimit;
  const st = useStore.getState();
  const busy = tab.run.status === "running";
  const o = tab.run.outcome;
  const set = o?.kind === "done" ? o.sets[o.sets.length - 1] : undefined;
  const fields = useMemo(() => mappingFields(tab.es?.mapping), [tab.es?.mapping]);
  const settings = useMemo(() => settingsRows(tab.es?.settings), [tab.es?.settings]);
  const data = session?.es?.data;
  const index = data?.indices.find((i) => i.name === tab.table);
  const stream = data?.streams.find((s) => s.name === tab.table);
  const aliases = data?.aliases.filter((a) => a.indices.includes(tab.table)) ?? [];
  const est = index?.docs ?? stream?.docs ?? null;
  // JSON first: an index holds documents
  const as = tab.as ?? "json";
  const [optsOpen, setOptsOpen] = useState(false);
  // a read shows the documents, from any subtab
  const read = (offset = tab.offset) => {
    if (tab.view !== "rows") st.updateTab(tab.id, { view: "rows" });
    void st.readTable(tab.id, { offset });
  };
  useRunKey(() => read(0));
  // "1 – 20 of N": with no query N is _cat's docs.count (~), never counted; with one, N waits for "count", one _count
  const queryText = tab.where.trim();
  const pagerCount = usePagerCount(tab.run.runId);

  if (!conn || !session) return null;
  const put = (patch: Partial<TableTab>) => st.updateTab(tab.id, patch);
  const bad = badBox(o);
  const showOpts = optsOpen || bad === "sort" || bad === "_source";
  // the hits as the server sent them; a card shows one as _id and _source
  const docs = (set?.docs ?? []).map(hitDoc);
  const n = set?.rows.length ?? 0;
  const view = tab.view;
  const setView = (v: TableTab["view"]) => put({ view: v });

  const asRequest = () => {
    const body: Record<string, unknown> = {};
    const parse = (t: string | undefined) => {
      try {
        return t?.trim() ? JSON.parse(t) : undefined;
      } catch {
        return undefined;
      }
    };
    body.query = parse(tab.where) ?? { match_all: {} };
    if (parse(tab.sort) !== undefined) body.sort = parse(tab.sort);
    if (parse(tab.project) !== undefined) body._source = parse(tab.project);
    if (tab.offset) body.from = tab.offset;
    body.size = limit;
    st.newQueryTab(`GET ${tab.table}/_search\n${JSON.stringify(body, null, 2)}\n`, tab.table);
  };
  // updateTab is synchronous: the read that follows sees the cleared boxes
  const reset = () => {
    put({ where: "", project: "", sort: "", limit: "" });
    void st.readTable(tab.id, { offset: 0 });
  };
  const addSort = () => {
    // the newest first, on the mapping's first date field; else an empty box to fill
    const date = fields.find((f) => f.type === "date" || f.type === "date_nanos")?.path;
    put({ sort: tab.sort?.trim() || (date ? `[{ "${date}": "desc" }]` : "") });
    setOptsOpen(true);
    setTimeout(() => document.getElementById(`mq-s-${tab.id}`)?.focus(), 0);
  };

  const optsSet = [tab.project?.trim(), tab.sort?.trim(), tab.limit && Number(tab.limit) !== rowLimit].filter(Boolean).length;
  const seg = <ShowAs as={as} onAs={(a) => put({ as: a })} />;
  const pager = (
    <Pager
      lead={<RowPick tab={tab} rowLimit={rowLimit} label="Documents" />}
      range={
        <>
          {n ? `${tab.offset + 1} – ${tab.offset + n}` : "No documents"}
          {n > 0 && (
            <PagerTotal
              state={pagerCount}
              text={queryText}
              narrowed={!noQuery(queryText)}
              est={est}
              estTitle="docs.count from _cat/indices, not counted"
              countTitle={`Count the documents this query matches: one _count on ${conn.name}`}
              count={() => st.tabRead(conn.id, api.esCount(conn.id, tab.table, queryText || undefined))}
            />
          )}
        </>
      }
      onPrev={tab.offset === 0 ? undefined : () => read(Math.max(0, tab.offset - limit))}
      onNext={n < limit ? undefined : () => read(tab.offset + limit)}
    />
  );

  const docsBody = (
    <DocResults
      tab={tab}
      conn={conn}
      reading={`GET ${tab.table}/_search, size ${limit}`}
      set={set}
      shown={n > 0}
      table={as === "table"}
      lead={seg}
      pager={pager}
      label={`Documents of ${tab.table}`}
      formats={ES_DOCS}
      cards={<DocCards docs={docs} label={`Documents of ${tab.table}`} json />}
      // a page past max_result_window: nothing was sent; a sort pages on with search_after
      error={(o, shown) =>
        o.page?.kind === "deep" ? (
          <div className="state">
            <div className="empty">
              <strong>{o.title}</strong>
              <span>{o.message}</span>
              {tab.sort?.trim() ? (
                <button type="button" className="btn" onClick={() => read(0)}>
                  Back to the first page
                </button>
              ) : (
                <button type="button" className="btn" onClick={addSort}>
                  Add a sort
                </button>
              )}
            </div>
          </div>
        ) : (
          shown()
        )
      }
      empty={
        tab.offset > 0 ? (
          <EmptyState tone="empty" icon={Braces} title="No more documents" line="The page before this one was the last." actions={<button type="button" className="btn" onClick={() => read(0)}>Back to the first page</button>} />
        ) : !noQuery(queryText) ? (
          <EmptyState
            tone="match"
            icon={SearchX}
            title={
              <>
                No document in <Obj>{tab.table}</Obj> matches this query
              </>
            }
            line="The search ran and found nothing. A term on a keyword field has to match it exactly, case too."
            actions={
              <button type="button" className="link" onClick={reset}>
                Clear the query
              </button>
            }
          />
        ) : (
          <EmptyState
            tone="empty"
            icon={Braces}
            title={
              <>
                <Obj>{tab.table}</Obj> has no documents
              </>
            }
            line="A document shows here once something writes to it, and the index refreshes (every second, by default)."
          />
        )
      }
    />
  );

  const info = tab.es;
  const fpath = (p: string) => {
    const parts = p.split(".");
    return (
      <>
        {parts.slice(0, -1).map((x, i) => (
          <span key={i} className="fp-parent">
            {x}.
          </span>
        ))}
        {parts[parts.length - 1]}
      </>
    );
  };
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
                    <td className="fpath">{fpath(f.path)}</td>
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

  const ms = o && "ms" in o ? o.ms : null;
  return (
    <div className="work-body">
      <div className="mq-bar" role="group" aria-label={`Query for ${tab.table}`}>
        <div className="mq-row">
          <Box id={`mq-f-${tab.id}`} label="query" icon={<Funnel {...icoC("mq-k-ico")} />} className="mq-filter" placeholder='{ "match_all": {} }' value={tab.where} invalid={bad === "query"} onChange={(v) => put({ where: v })} />
        </div>
        <div className="mq-actions">
          <button type="button" className="btn btn--quiet mq-more mq-ico-btn" aria-label="Options" aria-expanded={showOpts} aria-controls={`mq-opts-${tab.id} mq-paging-${tab.id}`} title="Sort, _source and size" onClick={() => setOptsOpen(!showOpts)}>
            <ChevronRight {...icoC("mq-more-ico")} />
            <SlidersHorizontal {...icoC("mq-narrow-ico")} />
            <span className="btn-label">Options</span>
            {!showOpts && optsSet > 0 && (
              <span className="mq-set" title={`${optsSet} option${optsSet > 1 ? "s" : ""} set`}>
                {optsSet}
              </span>
            )}
          </button>
          <button type="button" className="btn btn--quiet mq-ico-btn" title="Back to match_all" aria-label="Reset" onClick={reset}>
            <RotateCcw {...icoC("mq-narrow-ico")} />
            <span className="btn-label">Reset</span>
          </button>
          <button type="button" className="btn btn--quiet mq-ico-btn" title={`Open this search as GET ${tab.table}/_search in a new query tab`} aria-label="Open as a query" onClick={asRequest}>
            <SquareCode {...ico} />
            <span className="btn-label">Open as a query</span>
          </button>
          <RefreshBtn title="Read this page again" disabled={busy || session.status !== "open"} onClick={() => read()} />
          <RunGroup busy={busy} disabled={session.status !== "open"} onRun={() => read(0)} kbd="⌘↵" />
        </div>
        <div className="mq-row mq-opts" id={`mq-opts-${tab.id}`} hidden={!showOpts}>
          <Box id={`mq-s-${tab.id}`} label="sort" placeholder='[{ "created_at": "desc" }]' value={tab.sort ?? ""} invalid={bad === "sort"} onChange={(v) => put({ sort: v })} />
          <Box id={`mq-p-${tab.id}`} label="_source" placeholder='["status", "total"]' value={tab.project ?? ""} invalid={bad === "_source"} onChange={(v) => put({ project: v })} />
        </div>
        <div className="mq-paging" id={`mq-paging-${tab.id}`} hidden={!showOpts}>
          <label className="mq-field mq-num">
            <span className="mq-k">size</span>
            <input
              className="mq-in"
              inputMode="numeric"
              placeholder={String(rowLimit)}
              spellCheck={false}
              autoComplete="off"
              value={tab.limit ?? ""}
              onChange={(e) => put({ limit: e.target.value.replace(/\D/g, "") })}
              onKeyDown={(e) => e.key === "Enter" && read(0)}
            />
          </label>
        </div>
      </div>
      <div className="req-title">
        <span className="name name--static">{tab.table}</span>
        <span className="path">
          {conn.name} / {tab.table}
        </span>
      </div>
      <section className="response" aria-label={tab.table}>
        <nav className="subtabs" aria-label="Index">
          <button type="button" className="subtab" aria-pressed={view === "rows"} onClick={() => setView("rows")}>
            Documents
            {est !== null && (
              <span className="n" title="docs.count from _cat/indices, the index's own number. Nothing is counted">
                {estimate(est)}
              </span>
            )}
          </button>
          <button type="button" className="subtab" aria-pressed={view === "columns"} onClick={() => setView("columns")}>
            Mapping{info?.mapping !== undefined && <span className="n">{fields.length}</span>}
          </button>
          <button type="button" className="subtab" aria-pressed={view === "indexes"} onClick={() => setView("indexes")}>
            Settings
          </button>
          <span className="push meta">
            <span className="dim">{busy ? "reading" : ms !== null ? duration(ms) : ""}</span>
          </span>
        </nav>
        {view === "rows" ? docsBody : view === "columns" ? mapping : settingsView}
      </section>
    </div>
  );
}
