import "./QueryResults.css";
import { useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { homeSchema } from "../lib/sql";
import { family, type FamilySpec, type ResultView } from "../lib/engines";
import { outcomeOf, pagesOn, pageView, readsStrong, runIdOf } from "../lib/runState";
import { caps } from "../lib/caps";
import { bytes, shortCount } from "../lib/cells";
import { useProgress } from "../lib/progress";
import { duration } from "../lib/time";
import { sourceOf, targetOf, type EditTarget } from "../lib/edit";
import { api, errText } from "../lib/api";
import { runInstead } from "../lib/runInstead";
import type { Engine, Note, QueryTab, ResultSet, RunOutcome } from "../types";
import { ResultGrid, type GridEdit } from "./ResultGrid";
import { hasNextPage, Pager, ToolbarSlot, useToolbarSlot } from "./ResultTools";
import { ChevronDown, ChevronUp, CircleCheck, Inbox, MessageSquareText, Play, ico } from "./Icon";
import { EmptyState, Keys, Obj } from "./EmptyState";
import { ShowAs } from "./DocPaneKit";
import { RunBody } from "./RunBody";
import { Elapsed, RunMeta } from "./RunKit";
import { ResultSetSeg, WriteDone, type DoneView } from "./QueryBodies";
import { FAMILY_UI } from "./familyUi";
import { SubtabInk } from "./SubtabInk";
import { PlanMeta, PlanView } from "./PlanView";

/*
 * A query tab's results: the Results, Plan (Explain's, PlanView.tsx) and Messages strip, and the body for the run's
 * state. Each family's own views (a REST response, a Redis reply, MongoDB's documents: QueryBodies.tsx, picked in
 * familyUi.tsx) come first; what they leave, the shared table shows.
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
function useEditTarget(tab: QueryTab, shown: ResultSet | undefined): EditTarget | string | null {
  const { conn, session } = useCurrent();
  // where the run was sent, not where the session is now: an unqualified table is the one the rows came from
  const on = { database: tab.run.database ?? session?.database ?? "", schema: tab.run.schema ?? session?.schema ?? "" };
  const src = (() => {
    if (!conn || !session || !shown) return "";
    if (!tab.run.sql) return "Run the query again to edit its rows.";
    // the statement behind these rows, as Rust's guard cut the run; none when the sets don't line up with it
    if (!shown.statement) return "Could not tell which statement gave these rows.";
    const s = sourceOf(shown.statement, conn.engine);
    if (typeof s === "string") return s;
    const schema = s.schema ?? homeSchema(conn.engine, { ...session, ...on });
    return { ...s, schema };
  })();
  const lookup = typeof src === "object" ? `${tab.run.runId}|${src.schema}|${src.table}` : "";
  const [cols, setCols] = useState<{ lookup: string; cols?: Awaited<ReturnType<typeof api.tableInfo>>["columns"]; err?: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on lookup (run, schema, table): src is a new object each render, and the columns are read once per run and table
  useEffect(() => {
    if (!lookup || typeof src !== "object" || !conn || !session) return;
    let live = true;
    api.tableInfo(conn.id, on.database, src.schema, src.table).then(
      (info) => live && setCols({ lookup, cols: info.columns }),
      (e) => live && setCols({ lookup, err: errText(e) }),
    );
    return () => {
      live = false;
    };
  }, [lookup]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the reason or lookup, not on src (a new object each render); only the engine and read-only flag of conn matter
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
  // the editor folds up and the results fold down; folded, the chevron turns over (QueryPane.css, aria-expanded) and
  // points the way its pane comes back
  const Icon = which === "editor" ? ChevronUp : ChevronDown;
  return (
    <button type="button" className="icon-btn fold-btn" data-fold-btn={which} aria-expanded={!shut} title={label} aria-label={label} onClick={() => onFold(which)}>
      <Icon {...ico} />
    </button>
  );
}

/** What the Messages tab shows for an outcome. Each line's kind is its class: ypacapy's own notes read quieter,
 *  the server's error in red. An error's own transcript (SQL Server keeps one: PRINT lines, then the error) wins
 *  over the error text, which is all the other engines have. */
function messageLines(o: RunOutcome, name: string, fam: FamilySpec, engine: Engine | undefined): Note[] {
  switch (o.kind) {
    case "done":
      // an engine whose first note says the time, the connection and where already (DynamoDB's region): its notes go
      // as Rust wrote them
      if (caps(engine).itemReads?.notesTimed) return o.messages;
      return [...o.messages, { kind: "info", text: `${duration(o.ms).replace(/ /g, " ")} on ${name} (${o.at ? `${o.server}, ${o.at}` : o.server})` }];
    case "error":
      return o.messages?.length ? o.messages : (o.says ?? o.message).split("\n").map((text) => ({ kind: "info", text }));
    case "cancelled":
      return [{ kind: "info", text: o.timeout ? `Stopped by the ${fam.timeout} timeout` : "Cancelled" }];
    default:
      return [];
  }
}

/*
 * The bodies below are called, not rendered as components, as QueryBodies.tsx's are: each gives the `.state` it always
 * gave, so React keeps that div (and an EmptyState in it) from one state to the next.
 */

function messagesBody(o: RunOutcome | undefined, name: string, fam: FamilySpec, engine: Engine | undefined): ReactNode {
  const lines = o ? messageLines(o, name, fam, engine) : [];
  return (
    <div className="state">
      {lines.length ? (
        <pre className="code messages" role="document" aria-label="Messages">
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

function notRunBody(fam: FamilySpec): ReactNode {
  return (
    <div className="state">
      <EmptyState icon={Play} title={fam.results.idle} keys={fam.results.keys} />
    </div>
  );
}

/** Every family's table: the rows (or an empty page), no rows, or a statement's Done */
function rowsBody({ tab, o, fam, sets, shown, onPick, asSeg, pager, above, written }: DoneView, gridSet: ResultSet | undefined, edit: GridEdit | undefined): ReactNode {
  const rest = fam.rest;
  // the view picker before the set's own words, or after them (Redis)
  const lead = !!fam.results.views?.lead;
  if (gridSet)
    return (
      <div className="state">
        {rest && shown?.note && <p className="el-from">{shown.note}</p>}
        {above}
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
                {lead && asSeg}
                <ResultSetSeg sets={sets} shown={shown} onPick={onPick} noun={fam.results.set} label="Result set" />
                {!lead && asSeg}
              </>
            ) : gridSet.truncated ? (
              <>
                {lead && asSeg}
                <span className="muted">First {gridSet.rows.length} rows; the rest were left unread</span>
                {!lead && asSeg}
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
        {above}
        {rest ? (
          <EmptyState tone="empty" icon={Inbox} title={rest.empty.title} line={rest.empty.line} />
        ) : (
          <EmptyState tone="empty" icon={Inbox} title={`The query returned no ${fam.results.rows}`} />
        )}
      </div>
    );
  if (written) return written;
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

/** onExplain: Explain at the cursor again (the Plan tab's stale banner); undefined where the engine has no Explain */
export function QueryResults({ tab, onFold, onExplain }: { tab: QueryTab; onFold: (which: Fold) => void; onExplain?: () => void }) {
  const { conn, session } = useCurrent();
  const [sub, setSub] = useState<"results" | "plan" | "messages">("results");
  const run = tab.run;
  // Explain (T30): a plan starting shows on the Plan tab; a run starting from there shows on Results. The Plan tab is
  // there only while the tab has a plan
  const plan = tab.plan;
  const planning = plan?.status === "running" ? plan.runId : null;
  useLayoutEffect(() => {
    if (planning) setSub("plan");
  }, [planning]);
  const running = run.status === "running" ? run.runId : null;
  useLayoutEffect(() => {
    if (running) setSub((s) => (s === "plan" ? "results" : s));
  }, [running]);
  const view = sub === "plan" && !plan ? "results" : sub;
  const o = outcomeOf(run);
  const runId = runIdOf(run);
  // the set picked, for the run it was picked on: a new run shows its last set; a save replaces a set in place (same
  // run), so the picked set stays
  const [pick_, setPick] = useState<{ run?: string; idx: number } | null>(null);
  const setIdx = pick_ && pick_.run === runId ? pick_.idx : null;
  // the results' toolbar (notes, paging | actions) sits on the Results line
  const { slot, at } = useToolbarSlot();
  const st = useStore.getState();
  // the family's words for its results (a REST response, a Redis reply, MongoDB's documents): its spec's results
  const fam = family(conn?.engine);
  const words = fam.results;
  // Elasticsearch, OpenSearch and Qdrant: a request and its JSON response, in the engine's words (its spec's rest)
  const rest = fam.rest;
  // MongoDB and the REST engines open on their documents (JSON), Redis and SQL on the table
  const [asPick, setAs] = useState<ResultView>(words.views?.first ?? "table");
  const raw = o?.kind === "done" ? o.sets : [];
  // Elasticsearch, Qdrant: Rust flattened the hits or points into columns and rows already; its docs are the hits or
  // points as the server sent them, for the cards and the formats. MongoDB's documents are BSON, its grid read from them
  const sets = useMemo(() => raw.map((x) => words.grid?.(x) ?? x), [raw, words]);
  const shownIdx = Math.min(setIdx ?? sets.length - 1, sets.length - 1);
  const shown = sets.length ? sets[shownIdx] : undefined;
  const restDocs = useMemo(() => (rest ? raw[shownIdx]?.docs?.map(rest.doc) : undefined), [rest, raw, shownIdx]);
  // a reply with no documents (_cat's text) has no JSON view
  const as = rest && asPick === "json" && !restDocs ? "table" : asPick;
  // Paging, only on a run ypacapy added the row limit to (o.limit): Next is that run again with an offset.
  // Nothing is counted, so the bar says the page number and Next stays on until a page comes back empty.
  const limit = o?.kind === "done" ? o.limit : null;
  const offset = tab.offset ?? 0;
  const can = caps(conn?.engine);
  // the page's place and range (lib/runState.ts): by state (Cassandra, DynamoDB) a page can come back short (DynamoDB's
  // limit counts items read, not found), so the rows before it are what the pages before it came back with, as the
  // tab kept them; an empty page keeps the last page's columns (none come with no rows); a limit that counts items
  // read says how many were read to get here (readHint)
  const page = pageView(tab, o, { engine: conn?.engine, limit, rows: shown?.rows.length ?? 0 });
  const pageRows = page.rows;
  const gridSet = page.empty ?? shown;
  // the hint: without an order the database may hand back rows in a different order on each run
  const ordered = words.ordered.test(run.sql ?? "");
  // SQL Server: pages need the query's own order by, so without one there's only the first page
  const noPaging = o?.kind === "done" ? o.noPaging : undefined;
  // paged by state (Cassandra, DynamoDB): a partition's rows come in clustering order and the paging state keeps its
  // place, so nothing shifts
  const { byState, before, readHint } = page;
  // the rows on screen as a range; nothing is counted, so there is no "of N". Refresh is beside Run.
  const pager =
    limit !== null && limit > 0 && pagesOn(o, offset, conn?.engine) && run.status !== "running" ? (
      <Pager
        lead={
          noPaging ? (
            <span className="pager-hint" title={noPaging}>
              {noPaging}
            </span>
          ) : readHint ? (
            <span className="pager-hint" title={`${can.name}'s limit counts the items it reads, not the ones it finds`}>
              {readHint}
            </span>
          ) : (
            !ordered && !byState && (
              <span className="pager-hint" title={words.shift}>
                {words.shift}
              </span>
            )
          )
        }
        range={pageRows > 0 ? `${before + 1} – ${before + pageRows}` : o?.kind === "done" && o.more ? "None on this page" : `No more ${words.rows}`}
        onPrev={offset === 0 ? undefined : () => void st.page(tab.id, offset - limit)}
        onNext={!hasNextPage(o, pageRows) ? undefined : () => void st.page(tab.id, offset + limit)}
      />
    ) : undefined;
  const target = useEditTarget(tab, words.editable ? shown : undefined);
  // grid editing on one table's rows only, not on documents, replies or responses
  const edit: GridEdit | undefined = conn && session && shown && words.editable ? { target, connId: conn.id, connName: conn.name, database: tab.run.database ?? session.database, tabId: tab.id, setIdx: shownIdx, onSaved: (rs) => st.replaceSet(tab.id, shownIdx, rs) } : undefined;
  const views = words.views;
  // the JSON | Table | Response (or Raw) picker; nothing on SQL. A reply with no documents has no JSON view
  const asSeg = views && <ShowAs as={as} onAs={setAs} label={views.label} lead={views.lead} views={views.items.filter((x) => x.as !== "json" || !rest || restDocs)} />;
  const name = conn?.name ?? "";
  const again = () => void st.run(tab.id, run.sql ? { sql: run.sql } : undefined);
  // DynamoDB's Query <index> instead: the statement that scanned becomes the same one on the index, in the editor
  // too, and runs. The person pressed it; ypacapy never switches to an index on its own
  const onIndex = (cmd: string) => {
    // the statement as typed: the command with the index taken back out of it, in the engine's words
    const typed = o?.kind === "done" ? (can.itemReads?.scans.typed(o, cmd) ?? "") : "";
    runInstead(tab, cmd, [
      [typed, cmd],
      [(run.sql ?? "").trim(), cmd.trim()],
    ]);
  };
  // the line above the rows, where the engine says how it read them (DynamoDB's scan) and a Done in its own words
  const scan = o?.kind === "done" ? can.itemReads?.scans.note(o, pageRows, offset, limit ?? 0) : null;
  const wrote = o?.kind === "done" && !o.lastIsQuery ? can.itemReads?.writeDone(run.sql ?? "", o) : null;
  const v: DoneView | null =
    o?.kind === "done"
      ? {
          tab,
          o,
          fam,
          raw,
          sets,
          shown,
          shownIdx,
          onPick: (idx) => setPick({ run: runId, idx }),
          as,
          asSeg,
          pager,
          restDocs,
          above: scan ? (
            <p className="el-from">
              {scan.text}
              {scan.index && (
                <>
                  {scan.index.offer}
                  <button type="button" className="link" onClick={() => onIndex(scan.index!.command)}>
                    Query {scan.index.name} instead
                  </button>
                </>
              )}
            </p>
          ) : undefined,
          written: wrote ? (
            <WriteDone
              title={
                <>
                  {wrote.title} <Obj>{wrote.table}</Obj>
                </>
              }
              line={wrote.line}
            />
          ) : undefined,
        }
      : null;
  // what a run reads with, under Running, where reads pick their consistency (DynamoDB): the region and the query
  // line's Reads
  const strong = readsStrong(tab, conn);

  let body: ReactNode;
  if (view === "messages") body = messagesBody(o, name, fam, conn?.engine);
  else if (view === "plan" && conn) body = <PlanView tab={tab} conn={conn} onExplain={onExplain} />;
  else if (conn)
    body = (
      <RunBody
        conn={conn}
        busy={run.status === "running"}
        o={o}
        reading={{
          title: `Running on ${name}`,
          children: (
            <>
              {can.itemReads?.consistent && session && (
                <span>
                  {session.schema || session.info?.defaultSchema}, {strong ? "strongly" : "eventually"} consistent
                </span>
              )}
              <Elapsed since={run.startedAt} />
              <ReadProgress runId={runId} />
              <button type="button" className="btn" onClick={() => st.cancel(tab.id)}>
                Cancel
              </button>
            </>
          ),
        }}
        reread={again}
        again={words.again}
        againHint={
          <span className="es-hint">
            <Keys k="⌘↵" />
          </span>
        }
        onRetry={again}
        // Redis WRONGTYPE: the line that failed becomes the command that reads the key's type, and runs.
        // Elasticsearch "did you mean": the request that failed, with the server's word in place of the typo.
        onFix={(cmd) => runInstead(tab, cmd, [[(run.sql ?? "").trim(), cmd.trim()]])}
      >
        {/* a family's own views first (writes, JSON, raw replies); what they leave, the table shows */}
        {v ? (FAMILY_UI[fam.family].ownBody?.(v) ?? rowsBody(v, gridSet, edit)) : notRunBody(fam)}
      </RunBody>
    );

  // picking Results or Messages on a folded strip opens the results again
  const pick = (next: "results" | "plan" | "messages") => {
    setSub(next);
    if (tab.fold === "results") onFold("results");
  };
  const n = o?.kind === "done" && run.status !== "running" ? (shown ? shown.rows.length : o.lastIsQuery ? 0 : null) : null;
  return (
    <section className="response" aria-label="Results">
      <nav className="subtabs" aria-label="Results">
        <button type="button" className="subtab" aria-pressed={view === "results"} onClick={() => pick("results")}>
          Results{n !== null && <span className="n">{n}</span>}
        </button>
        {plan && (
          <button type="button" className="subtab" aria-pressed={view === "plan"} onClick={() => pick("plan")}>
            Plan
          </button>
        )}
        <button type="button" className="subtab" aria-pressed={view === "messages"} onClick={() => pick("messages")}>
          Messages
        </button>
        {view === "plan" && plan ? <PlanMeta plan={plan} /> : <RunMeta run={run} engine={conn?.engine} />}
        {view !== "messages" && slot}
        <FoldBtn which="results" fold={tab.fold} onFold={onFold} />
        <SubtabInk />
      </nav>
      <ToolbarSlot at={at}>{session && body}</ToolbarSlot>
    </section>
  );
}
