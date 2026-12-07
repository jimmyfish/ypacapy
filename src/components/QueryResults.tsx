import "./QueryResults.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { homeSchema } from "../lib/sql";
import { family, type FamilySpec } from "../lib/engines";
import type { RestSpec } from "../lib/tabPages";
import { caps } from "../lib/caps";
import { bytes, shortCount } from "../lib/cells";
import { useProgress } from "../lib/progress";
import { docsToSet, shellPretty } from "../lib/bson";
import { duration } from "../lib/time";
import { returnsRows, sourceOf, statements, targetOf, type EditTarget } from "../lib/edit";
import { api, errText } from "../lib/api";
import type { Engine, Note, QueryTab, ResultSet, RunOutcome } from "../types";
import { ResultGrid, type GridEdit } from "./ResultGrid";
import { ShellText } from "./ResultCells";
import { DocsActions } from "./ResultExport";
import { hasNextPage, Pager, Toolbar, ToolbarSlot, useToolbarSlot } from "./ResultTools";
import { Braces, ChevronDown, ChevronUp, CircleCheck, CircleSlash, CircleStop, FileCode, Inbox, MessageSquareText, Play, RotateCcw, Table2, TimerOff, ico } from "./Icon";
import { EmptyState, Keys, Obj } from "./EmptyState";
import { DocCards } from "./DocCards";
import { Elapsed, ErrorState, RunMeta } from "./RunKit";

/*
 * A query tab's results: the Results and Messages strip, and the body for the run's state. Each family's own views
 * (a REST response, a Redis reply, MongoDB's documents) come first; what they leave, the shared table shows.
 */

/**
 * A server's read progress while a run is out: rows read of the rows it expects to read (lib/progress.ts; only
 * ClickHouse sends it, so the classes keep the preview's ch- names). Nothing shows until the first progress event.
 */
function ReadProgress({ runId }: { runId?: string }) {
  const p = useProgress((s) => (runId ? s.byRun[runId] : undefined));
  if (!p || (!p.read && !p.total && p.percent === undefined)) return null;
  // DuckDB: its own estimate of how much is done, which can stall and jump; never a timer
  if (p.percent !== undefined) {
    const pct = Math.max(0, Math.min(100, Math.round(p.percent)));
    return (
      <>
        <span className="chq-read">{pct}% done, by DuckDB's own estimate</span>
        <span className="chq-prog" role="progressbar" aria-label="Done, by DuckDB's estimate" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} style={{ "--p": (pct / 100).toFixed(3) } as React.CSSProperties}>
          <i />
        </span>
      </>
    );
  }
  const share = p.total > 0 ? Math.min(p.read / p.total, 1) : 0;
  return (
    <>
      <span className="chq-read">
        Read {shortCount(p.read)}
        {p.total > 0 ? ` of ${shortCount(p.total)}` : ""} rows, {bytes(p.bytes)}
      </span>
      {p.total > 0 && (
        <span className="chq-prog" role="progressbar" aria-label="Rows read" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} style={{ "--p": share.toFixed(3) } as React.CSSProperties}>
          <i />
        </span>
      )}
    </>
  );
}

/**
 * The table a query result can be edited in: the select that gave it, read for its one table, and that
 * table's columns from the catalog (one lookup per run). A string says why it cannot be edited; null: reading.
 */
function useEditTarget(tab: QueryTab, shown: ResultSet | undefined, index: number): EditTarget | string | null {
  const { conn, session } = useCurrent();
  const o = tab.run.outcome;
  const sets = o?.kind === "done" ? o.sets.length : 0;
  const src = (() => {
    if (!conn || !session || !shown) return "";
    if (!tab.run.sql) return "Run the query again to edit its rows.";
    const rowStmts = statements(tab.run.sql).filter(returnsRows);
    if (rowStmts.length !== sets) return "Could not tell which statement gave these rows.";
    const s = sourceOf(rowStmts[index], conn.engine);
    if (typeof s === "string") return s;
    const schema = s.schema ?? homeSchema(conn.engine, session);
    return { ...s, schema };
  })();
  const lookup = typeof src === "object" ? `${tab.run.runId}|${src.schema}|${src.table}` : "";
  const [cols, setCols] = useState<{ lookup: string; cols?: Awaited<ReturnType<typeof api.tableInfo>>["columns"]; err?: string } | null>(null);
  useEffect(() => {
    if (!lookup || typeof src !== "object" || !conn || !session) return;
    let live = true;
    api.tableInfo(conn.id, session.database, src.schema, src.table).then(
      (info) => live && setCols({ lookup, cols: info.columns }),
      (e) => live && setCols({ lookup, err: errText(e) }),
    );
    return () => {
      live = false;
    };
  }, [lookup]);
  return useMemo(() => {
    if (typeof src === "string") return src || null;
    if (!conn || !shown || cols?.lookup !== lookup) return null;
    if (cols.err) return `Could not read the columns of ${src.table}: ${cols.err}`;
    return targetOf(conn, src.schema, src.table, src.items, shown, cols.cols ?? []);
  }, [typeof src === "string" ? src : lookup, cols, shown, conn?.engine, conn?.readOnly]);
}

export type Fold = NonNullable<QueryTab["fold"]>;

/** The chevron that folds the editor (on its title line) or the results (on their tab strip) away, and opens it again */
export function FoldBtn({ which, fold, onFold }: { which: Fold; fold: QueryTab["fold"]; onFold: (which: Fold) => void }) {
  const shut = fold === which;
  const label = `${shut ? "Show" : "Hide"} ${which}`;
  // the editor folds up and the results fold down; folded, each chevron points the way its pane comes back
  const Icon = (which === "editor") === shut ? ChevronDown : ChevronUp;
  return (
    <button type="button" className="icon-btn fold-btn" data-fold-btn={which} aria-expanded={!shut} title={label} aria-label={label} onClick={() => onFold(which)}>
      <Icon {...ico} />
    </button>
  );
}

/** The result-set picker on a run with more than one: Result 1, Result 2, … in the engine's noun */
function SetPicker({ sets, shown, onPick, noun, label = noun }: { sets: ResultSet[]; shown?: ResultSet; onPick: (i: number) => void; noun: string; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {sets.map((_, i) => (
        <button key={i} type="button" aria-pressed={shown === sets[i]} onClick={() => onPick(i)}>
          {noun} {i + 1}
        </button>
      ))}
    </div>
  );
}

/** A write that says what it did, with the server's reply under it */
function WriteDone({ title, line, says }: { title: ReactNode; line?: ReactNode; says?: string }) {
  return (
    <div className="state">
      <EmptyState tone="done" icon={CircleCheck} title={title} line={line} extra={says !== undefined && <pre className="db-says es-says">{says}</pre>} />
    </div>
  );
}

/** What the Messages tab shows for an outcome. Each line's kind is its class: ypacapy's own notes read quieter,
 *  the server's error in red. An error's own transcript (SQL Server keeps one: PRINT lines, then the error) wins
 *  over the error text, which is all the other engines have. */
function messageLines(o: RunOutcome, name: string): Note[] {
  switch (o.kind) {
    case "done":
      return [...o.messages, { kind: "info", text: `${duration(o.ms).replace(/ /g, " ")} on ${name} (${o.server})` }];
    case "error":
      return o.messages?.length ? o.messages : (o.says ?? o.message).split("\n").map((text) => ({ kind: "info", text }));
    case "cancelled":
      return [{ kind: "info", text: o.timeout ? "Stopped by the statement timeout" : "Cancelled" }];
    default:
      return [];
  }
}

type Done = Extract<RunOutcome, { kind: "done" }>;
type As = "table" | "json" | "raw";

/** What a finished run's view draws on, worked out once in QueryResults */
interface DoneView {
  tab: QueryTab;
  o: Done;
  fam: FamilySpec;
  /** the sets as they came (a REST engine's reply and hits, MongoDB's BSON), and as columns and rows */
  raw: ResultSet[];
  sets: ResultSet[];
  shown?: ResultSet;
  shownIdx: number;
  onPick: (i: number) => void;
  as: As;
  /** the JSON | Table | Response (or Raw) picker; nothing on SQL */
  asSeg: ReactNode;
  pager: ReactNode;
}

/*
 * The bodies below are called, not rendered as components: each gives the `.state` it always gave, so React keeps
 * that div (and an EmptyState in it) from one state to the next, as it did when they were one if-else chain.
 */

function messagesBody(o: RunOutcome | undefined, name: string): ReactNode {
  const lines = o ? messageLines(o, name) : [];
  return (
    <div className="state">
      {lines.length ? (
        <pre className="code messages" aria-label="Messages">
          {lines.map((l, i) => (
            <span className={`l msg-${l.kind}`} key={i}>
              {l.text}
            </span>
          ))}
        </pre>
      ) : (
        <EmptyState icon={MessageSquareText} title="No messages yet" line="Notices and timings land here after a run." />
      )}
    </div>
  );
}

function runningBody(tab: QueryTab, name: string): ReactNode {
  const st = useStore.getState();
  return (
    <div className="state">
      <div className="empty">
        <span className="spinner" />
        <strong>Running on {name}</strong>
        <Elapsed since={tab.run.startedAt} />
        <ReadProgress runId={tab.run.runId} />
        <button type="button" className="btn" onClick={() => st.cancel(tab.id)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function notRunBody(fam: FamilySpec): ReactNode {
  const rest = fam.rest;
  const redis = fam.family === "redis";
  const mongo = fam.family === "mongo";
  return (
    <div className="state">
      <EmptyState
        icon={Play}
        title={rest ? "Send a request to see its response here" : "Run a query to see its rows here"}
        keys={
          rest
            ? [
                ["⌘↵", "the request at the cursor"],
                ["⇧⌘↵", "every request, in order"],
              ]
            : redis
            ? [
                ["⌘↵", "the command on the cursor's line"],
                ["⇧⌘↵", "every line, in order"],
              ]
            : mongo
              ? [["⌘↵", "the selection, or the statement at the cursor"]]
              : [
                  ["⌘↵", "the selection, or the statement at the cursor"],
                  ["⇧⌘↵", "the whole editor"],
                ]
        }
      />
    </div>
  );
}

function cancelledBody(tab: QueryTab, o: Extract<RunOutcome, { kind: "cancelled" }>, fam: FamilySpec, engine: Engine | undefined): ReactNode {
  const st = useStore.getState();
  const rest = fam.rest;
  const run = tab.run;
  return (
    <div className="state">
      <EmptyState
        tone="stop"
        icon={o.timeout ? TimerOff : CircleStop}
        title={o.timeout ? "Stopped by the statement timeout" : "Cancelled"}
        line={
          rest
            ? rest.cancelled
            : o.timeout
              ? (caps(engine).timedOut ?? "Settings › Queries sets how long a statement may run.")
              : (caps(engine).cancelled ?? "Capy asked the database to stop the statement.")
        }
        actions={
          <>
            <button type="button" className="btn" onClick={() => void st.run(tab.id, run.sql ? { sql: run.sql } : undefined)}>
              <RotateCcw {...ico} />
              {rest ? "Send again" : "Run again"}
            </button>
            <span className="es-hint">
              <Keys k="⌘↵" />
            </span>
          </>
        }
      />
    </div>
  );
}

/** Elasticsearch, OpenSearch and Qdrant: a write, the response as the server sent it, or the hits as cards; undefined
 *  leaves the rest to the table */
function restBody({ tab, o, fam, raw, sets, shown, shownIdx, onPick, as, asSeg }: DoneView, rest: RestSpec, restDocs: unknown[] | undefined): ReactNode {
  // Elasticsearch: a write says what it did, with the server's reply under it
  if (!o.lastIsQuery) return <WriteDone title={rest.writeTitle(raw[raw.length - 1]?.raw)} line={rest.writeNote} says={raw[raw.length - 1]?.raw || undefined} />;
  if (shown && as === "raw")
    return (
      <div className="state">
        <Toolbar>
          {sets.length > 1 ? (
            <SetPicker sets={sets} shown={shown} onPick={onPick} noun="Request" />
          ) : (
            <span className="muted">As the server sent it</span>
          )}
          {asSeg}
        </Toolbar>
        <pre className="code docs raw" tabIndex={0} aria-label={`Response to ${tab.title}`}>
          {(raw[shownIdx]?.raw ?? "").split("\n").map((l, i) => (
            <span key={i} className="l">
              {shown.columns.length && !restDocs ? l : <ShellText s={l} />}
            </span>
          ))}
        </pre>
      </div>
    );
  if (shown && fam.docs && as === "json" && restDocs)
    return (
      <div className="state">
        <Toolbar>
          {asSeg}
          {sets.length > 1 && <SetPicker sets={sets} shown={shown} onPick={onPick} noun="Request" />}
          <DocsActions set={shown} exportName={tab.title} formats={fam.docs} />
        </Toolbar>
        {shown.note && <p className="el-from">{shown.note}</p>}
        <DocCards docs={restDocs} label={`${rest.cards} of ${tab.title}`} json extra={rest.noun ? { noun: rest.noun } : undefined} />
      </div>
    );
  return undefined;
}

/** Redis: a write, a nil, or the reply as redis-cli prints it; undefined leaves the rest to the table */
function redisBody({ tab, o, sets, shown, onPick, as, asSeg }: DoneView): ReactNode {
  // Redis: a write says what it did, with the reply as redis-cli prints it
  if (!o.lastIsQuery) return <WriteDone title={[...o.messages].reverse().find((m) => / replied /.test(m.text))?.text ?? "Done"} says={shown?.raw} />;
  // Redis: the reply was nil (the key does not exist)
  if (shown?.raw === "(nil)")
    return (
      <div className="state">
        <EmptyState tone="empty" icon={CircleSlash} title={<Obj>(nil)</Obj>} line="No value: the key does not exist, or it expired." />
      </div>
    );
  if (shown && as === "raw")
    return (
      <div className="state">
        <Toolbar>
          {sets.length > 1 ? (
            <SetPicker sets={sets} shown={shown} onPick={onPick} noun="Reply" />
          ) : (
            <span className="muted">As redis-cli prints it</span>
          )}
          {asSeg}
        </Toolbar>
        <pre className="code docs raw" tabIndex={0} aria-label={`Reply to ${tab.title}`}>
          {(shown.raw ?? "").split("\n").map((l, i) => {
            const m = /^(\s*\d+[)#] )+/.exec(l);
            return (
              <span key={i} className="l">
                {m && <span className="idx">{m[0]}</span>}
                <span className={/^"/.test(l.slice(m?.[0].length ?? 0)) ? "j-str" : /^\((integer|double)\)/.test(l.slice(m?.[0].length ?? 0)) ? "j-num" : undefined}>{l.slice(m?.[0].length ?? 0)}</span>
              </span>
            );
          })}
        </pre>
      </div>
    );
  return undefined;
}

/** MongoDB: a write, or the documents as mongosh prints them; undefined leaves the rest to the table */
function mongoBody({ tab, o, shown, as, asSeg, pager }: DoneView): ReactNode {
  // MongoDB: a write says what it changed, with the server's own reply under it
  if (o.affected !== null) return <WriteDone title={o.messages[0]?.text ?? "Done"} says={shown?.docs?.[0] !== undefined ? shellPretty(shown.docs[0]) : undefined} />;
  if (shown && as === "json")
    return (
      <div className="state">
        <Toolbar>
          {asSeg}
          {shown.truncated ? <span className="muted">First {shown.rows.length} documents; the rest were left unread</span> : <span className="muted">{shown.rows.length} documents</span>}
          {pager}
        </Toolbar>
        <DocCards docs={shown.docs ?? []} label={`Documents of ${tab.title}`} />
      </div>
    );
  return undefined;
}

/** Every family's table: the rows (or an empty page), no rows, or a statement's Done */
function rowsBody({ tab, o, fam, sets, shown, onPick, asSeg, pager }: DoneView, gridSet: ResultSet | undefined, edit: GridEdit | undefined): ReactNode {
  const rest = fam.rest;
  const mongo = fam.family === "mongo";
  const redis = fam.family === "redis";
  if (gridSet)
    return (
      <div className="state">
        {rest && shown?.note && <p className="el-from">{shown.note}</p>}
        <ResultGrid
          set={gridSet}
          formats={fam.docs}
          edit={edit}
          label={`Results of ${tab.title}`}
          exportName={tab.title}
          pager={pager}
          lead={
            sets.length > 1 ? (
              <>
                {(mongo || rest) && asSeg}
                <SetPicker sets={sets} shown={shown} onPick={onPick} noun={redis ? "Reply" : rest ? "Request" : "Result"} label="Result set" />
                {redis && asSeg}
              </>
            ) : gridSet.truncated ? (
              <>
                {mongo && asSeg}
                <span className="muted">First {gridSet.rows.length} rows; the rest were left unread</span>
                {redis && asSeg}
              </>
            ) : (
              asSeg || undefined
            )
          }
        />
      </div>
    );
  if (o.lastIsQuery)
    return (
      <div className="state">
        {rest ? (
          <EmptyState tone="empty" icon={Inbox} title={rest.empty.title} line={rest.empty.line} />
        ) : (
          <EmptyState tone="empty" icon={Inbox} title={mongo ? "The query returned no documents" : "The query returned no rows"} />
        )}
      </div>
    );
  return (
    <div className="state">
      <EmptyState
        tone="done"
        icon={CircleCheck}
        title="Done"
        line={o.affected !== null ? `${o.affected} row${o.affected === 1 ? "" : "s"} affected.` : o.messages.map((m) => m.text).join(", ")}
      />
    </div>
  );
}

/** How a result can show: REST as cards, a table or the response; Redis as a table or raw; MongoDB as JSON or a table */
function asSegOf(fam: FamilySpec, as: As, setAs: (pick: As) => void, restDocs: unknown[] | undefined): ReactNode {
  const rest = fam.rest;
  return rest ? (
    <span className="seg seg--lead" role="group" aria-label="Show the response as">
      {restDocs && (
        <button type="button" aria-pressed={as === "json"} onClick={() => setAs("json")}>
          <Braces {...ico} />
          {rest.seg}
        </button>
      )}
      <button type="button" aria-pressed={as === "table"} onClick={() => setAs("table")}>
        <Table2 {...ico} />
        Table
      </button>
      <button type="button" aria-pressed={as === "raw"} onClick={() => setAs("raw")}>
        <FileCode {...ico} />
        Response
      </button>
    </span>
  ) : fam.family === "redis" ? (
    <span className="seg" role="group" aria-label="Show the reply as">
      <button type="button" aria-pressed={as === "table"} onClick={() => setAs("table")}>
        Table
      </button>
      <button type="button" aria-pressed={as !== "table"} onClick={() => setAs("raw")}>
        Raw
      </button>
    </span>
  ) : (
    fam.family === "mongo" && (
      // JSON first and on the left: the results are documents
      <span className="seg seg--lead" role="group" aria-label="Show documents as">
        <button type="button" aria-pressed={as !== "table"} onClick={() => setAs("json")}>
          <Braces {...ico} />
          JSON
        </button>
        <button type="button" aria-pressed={as === "table"} onClick={() => setAs("table")}>
          <Table2 {...ico} />
          Table
        </button>
      </span>
    )
  );
}

export function QueryResults({ tab, onFold }: { tab: QueryTab; onFold: (which: Fold) => void }) {
  const { conn, session } = useCurrent();
  const [sub, setSub] = useState<"results" | "messages">("results");
  const [setIdx, setSetIdx] = useState<number | null>(null);
  // the results' toolbar (notes, paging | actions) sits on the Results line
  const { slot, at } = useToolbarSlot();
  const st = useStore.getState();
  const run = tab.run;
  const o = run.outcome;
  const fam = family(conn?.engine);
  const mongo = fam.family === "mongo";
  const redis = fam.family === "redis";
  // Elasticsearch, OpenSearch and Qdrant: a request and its JSON response, in the engine's words (its spec's rest)
  const rest = fam.rest;
  // MongoDB: documents become columns and rows here (lib/bson.ts); shown as a table or as mongosh prints them.
  // Redis: a reply as a table, or as redis-cli prints it (raw)
  // MongoDB opens on JSON (documents); Redis and SQL on the table
  // Elasticsearch opens on JSON too (hits are documents), with the whole response a click away
  const [asPick, setAs] = useState<As>(mongo || rest ? "json" : "table");
  const raw = o?.kind === "done" ? o.sets : [];
  // Elasticsearch, Qdrant: Rust flattened the hits or points into columns and rows already; its docs are the hits or
  // points as the server sent them, for the cards and the formats
  // MongoDB's documents are BSON, its grid read from them; a REST engine's set comes with its table
  const sets = useMemo(() => raw.map((x) => (mongo && x.docs ? docsToSet(x.docs, x.truncated) : x)), [raw, mongo]);
  const shownIdx = Math.min(setIdx ?? sets.length - 1, sets.length - 1);
  const shown = sets.length ? sets[shownIdx] : undefined;
  const restDocs = useMemo(() => (rest ? raw[shownIdx]?.docs?.map(rest.doc) : undefined), [rest, raw, shownIdx]);
  // a reply with no documents (_cat's text) has no JSON view
  const as = rest && asPick === "json" && !restDocs ? "table" : asPick;
  // a save replaces a set in place (same run): the picked set stays
  useEffect(() => setSetIdx(null), [run.runId]);
  // Paging, only on a run ypacapy added the row limit to (o.limit): Next is that run again with an offset.
  // Nothing is counted, so the bar says the page number and Next stays on until a page comes back empty.
  const limit = o?.kind === "done" ? o.limit : null;
  const offset = tab.offset ?? 0;
  const pageRows = shown?.rows.length ?? 0;
  // an empty page: the grid keeps the last page's columns (none come with no rows)
  const emptyPage: ResultSet | undefined = limit !== null && offset > 0 && pageRows === 0 ? { columns: tab.pageCols ?? [], rows: [], truncated: false } : undefined;
  const gridSet = emptyPage ?? shown;
  // the hint: without an order the database may hand back rows in a different order on each run
  const ordered = mongo ? /\.sort\s*\(|\$sort\b/.test(run.sql ?? "") : /\border\s+by\b/i.test(run.sql ?? "");
  // the rows on screen as a range; nothing is counted, so there is no "of N". Refresh is beside Run.
  const shift = mongo ? "No sort, so documents can shift between pages" : "No order by, so rows can shift between pages";
  // SQL Server: pages need the query's own order by, so without one there's only the first page
  const noPaging = o?.kind === "done" ? o.noPaging : undefined;
  // paged by state (Cassandra): a partition's rows come in clustering order and the paging state keeps its place, so
  // nothing shifts
  const byState = caps(conn?.engine).paging === "state";
  const pager =
    limit !== null && limit > 0 && run.status !== "running" ? (
      <Pager
        lead={
          noPaging ? (
            <span className="pager-hint" title={noPaging}>
              {noPaging}
            </span>
          ) : (
            !ordered && !byState && (
              <span className="pager-hint" title={shift}>
                {shift}
              </span>
            )
          )
        }
        range={pageRows > 0 ? `${offset + 1} – ${offset + pageRows}` : mongo ? "No more documents" : "No more rows"}
        onPrev={offset === 0 ? undefined : () => void st.page(tab.id, offset - limit)}
        onNext={!hasNextPage(o, pageRows) ? undefined : () => void st.page(tab.id, offset + limit)}
      />
    ) : undefined;
  const target = useEditTarget(tab, mongo || redis || rest ? undefined : shown, shownIdx);
  // no grid editing on MongoDB documents or Redis replies yet
  const edit: GridEdit | undefined = conn && session && shown && !mongo && !redis && !rest ? { target, connId: conn.id, connName: conn.name, database: session.database, key: `${tab.id}:${shownIdx}`, onSaved: (rs) => st.replaceSet(tab.id, shownIdx, rs) } : undefined;
  const asSeg = asSegOf(fam, as, setAs, restDocs);
  const name = conn?.name ?? "";

  let body: ReactNode;
  if (sub === "messages") body = messagesBody(o, name);
  else if (run.status === "running") body = runningBody(tab, name);
  else if (!o) body = notRunBody(fam);
  else if (o.kind === "error")
    body = (
      <ErrorState
        o={o}
        onReconnect={() => conn && void st.reconnect(conn.id).then(() => st.run(tab.id))}
        onRetry={() => void st.run(tab.id, run.sql ? { sql: run.sql } : undefined)}
        // Redis WRONGTYPE: the line that failed becomes the command that reads the key's type, and runs.
        // Elasticsearch "did you mean": the request that failed, with the server's word in place of the typo.
        onFix={(cmd) => {
          const failed = (run.sql ?? "").trim();
          const next = failed && tab.sql.includes(failed) ? tab.sql.replace(failed, cmd.trim()) : tab.sql;
          st.updateTab(tab.id, { sql: next });
          void st.run(tab.id, { sql: cmd });
        }}
      />
    );
  else if (o.kind === "cancelled") body = cancelledBody(tab, o, fam, conn?.engine);
  else if (o.kind === "done") {
    const v: DoneView = { tab, o, fam, raw, sets, shown, shownIdx, onPick: setSetIdx, as, asSeg, pager };
    // a family's own views first (writes, JSON, raw replies); what they leave, the table shows
    body = (rest ? restBody(v, rest, restDocs) : redis ? redisBody(v) : mongo ? mongoBody(v) : undefined) ?? rowsBody(v, gridSet, edit);
  }

  // picking Results or Messages on a folded strip opens the results again
  const pick = (next: "results" | "messages") => {
    setSub(next);
    if (tab.fold === "results") onFold("results");
  };
  const n = o?.kind === "done" && run.status !== "running" ? (shown ? shown.rows.length : o.lastIsQuery ? 0 : null) : null;
  return (
    <section className="response" aria-label="Results">
      <nav className="subtabs" aria-label="Results">
        <button type="button" className="subtab" aria-pressed={sub === "results"} onClick={() => pick("results")}>
          Results{n !== null && <span className="n">{n}</span>}
        </button>
        <button type="button" className="subtab" aria-pressed={sub === "messages"} onClick={() => pick("messages")}>
          Messages
        </button>
        <RunMeta run={run} />
        {sub === "results" && slot}
        <FoldBtn which="results" fold={tab.fold} onFold={onFold} />
      </nav>
      <ToolbarSlot at={at}>{session && body}</ToolbarSlot>
    </section>
  );
}
