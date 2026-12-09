import "./QueryResults.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { homeSchema } from "../lib/sql";
import { family, type Family, type FamilySpec, type ResultView } from "../lib/engines";
import { outcomeOf, pagesOn, runIdOf, unitWords } from "../lib/runState";
import { caps } from "../lib/caps";
import { bytes, shortCount } from "../lib/cells";
import { useProgress } from "../lib/progress";
import { shellPretty } from "../lib/bson";
import { duration } from "../lib/time";
import { returnsRows, sourceOf, statements, targetOf, type EditTarget } from "../lib/edit";
import { api, errText } from "../lib/api";
import type { Engine, Note, QueryTab, ResultSet, RunOutcome } from "../types";
import { ResultGrid, type GridEdit } from "./ResultGrid";
import { ShellText } from "./ResultCells";
import { DocsActions } from "./ResultExport";
import { hasNextPage, Pager, Toolbar, ToolbarSlot, useToolbarSlot } from "./ResultTools";
import { ChevronDown, ChevronUp, CircleCheck, CircleSlash, Inbox, MessageSquareText, Play, ico } from "./Icon";
import { EmptyState, Keys, Obj } from "./EmptyState";
import { DocCards } from "./DocCards";
import { ShowAs } from "./DocPaneKit";
import { RunBody } from "./RunBody";
import { Elapsed, RunMeta } from "./RunKit";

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
  const o = outcomeOf(tab.run);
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
function messageLines(o: RunOutcome, name: string, fam: FamilySpec, engine: Engine | undefined): Note[] {
  switch (o.kind) {
    case "done":
      // DynamoDB's own first line says the time, the connection and the region already: its notes go as Rust wrote them
      if (engine === "dynamodb") return o.messages;
      return [...o.messages, { kind: "info", text: `${duration(o.ms).replace(/ /g, " ")} on ${name} (${o.at ? `${o.server}, ${o.at}` : o.server})` }];
    case "error":
      return o.messages?.length ? o.messages : (o.says ?? o.message).split("\n").map((text) => ({ kind: "info", text }));
    case "cancelled":
      return [{ kind: "info", text: o.timeout ? `Stopped by the ${fam.timeout} timeout` : "Cancelled" }];
    default:
      return [];
  }
}

type Done = Extract<RunOutcome, { kind: "done" }>;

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
  as: ResultView;
  /** the JSON | Table | Response (or Raw) picker; nothing on SQL */
  asSeg: ReactNode;
  pager: ReactNode;
  /** a REST engine's hits or points as their cards show them; none when the reply has no documents */
  restDocs: unknown[] | undefined;
  /** a line above the rows (DynamoDB: the scan it was, what it read, and the index a Query could use) */
  above?: ReactNode;
  /** a write's own Done, in its engine's words (DynamoDB: Updated 1 item in orders); none: the shared one */
  written?: ReactNode;
}

/*
 * The bodies below are called, not rendered as components: each gives the `.state` it always gave, so React keeps
 * that div (and an EmptyState in it) from one state to the next, as it did when they were one if-else chain.
 */

function messagesBody(o: RunOutcome | undefined, name: string, fam: FamilySpec, engine: Engine | undefined): ReactNode {
  const lines = o ? messageLines(o, name, fam, engine) : [];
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

function notRunBody(fam: FamilySpec): ReactNode {
  return (
    <div className="state">
      <EmptyState icon={Play} title={fam.results.idle} keys={fam.results.keys} />
    </div>
  );
}

/** Elasticsearch, OpenSearch and Qdrant: a write, the response as the server sent it, or the hits as cards; undefined
 *  leaves the rest to the table */
function restBody({ tab, o, fam, raw, sets, shown, shownIdx, onPick, as, asSeg, restDocs }: DoneView): ReactNode {
  const rest = fam.rest;
  if (!rest) return undefined;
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
        <DocCards key={`${runIdOf(tab.run)}:${shownIdx}`} docs={restDocs} label={`${rest.cards} of ${tab.title}`} json extra={rest.noun ? { noun: rest.noun } : undefined} />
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
function mongoBody({ tab, o, shown, shownIdx, as, asSeg, pager }: DoneView): ReactNode {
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
        <DocCards key={`${runIdOf(tab.run)}:${shownIdx}`} docs={shown.docs ?? []} label={`Documents of ${tab.title}`} />
      </div>
    );
  return undefined;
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
                <SetPicker sets={sets} shown={shown} onPick={onPick} noun={fam.results.set} label="Result set" />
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

/** A family's own view of a done run, before the table: a REST response, a Redis reply, MongoDB's documents;
 *  undefined leaves the rest to the table */
const OWN_BODY: Record<Family, ((v: DoneView) => ReactNode) | null> = {
  sql: null,
  mongo: mongoBody,
  redis: redisBody,
  es: restBody,
  qd: restBody,
};

/** "a", "a and b", "a, b and c" */
const listAnd = (w: string[]) => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`);

/**
 * DynamoDB: the line above a select's rows when it read the table with a scan: why (what the where filters on isn't a
 * key), how much it read to find these (the row limit is items read per page, not found), the read units, and the
 * index a Query could use, offered as a button that's never pressed for you. A later page says where it read on from.
 */
function scanLine(o: Done, n: number, offset: number, limit: number, onIndex: (cmd: string) => void): ReactNode {
  const s = o.scan;
  if (!s) return undefined;
  const page = limit > 0 ? Math.floor(offset / limit) + 1 : 1;
  const next = o.more ? " Next page reads on." : "";
  if (offset > 0)
    return (
      <p className="el-from">
        Page {page}: DynamoDB read {s.readFull && s.limit ? `the next ${s.limit} items` : "on"} from where page {page - 1} stopped and found {n === 0 ? "none" : n}.
        {o.more ? next : ` That was the last of ${s.table}, so there's no Next page.`}
      </p>
    );
  const why = s.filtered.length ? `${listAnd(s.filtered)} ${s.filtered.length === 1 ? "isn't a key" : "aren't keys"} of ${s.table}` : `the where doesn't give the partition key of ${s.table}`;
  // a page stops at the row limit, at the end of the table, or at DynamoDB's 1 MB a page, whichever comes first
  const read = s.readFull && s.limit ? `${s.limit} items` : o.more ? `a page (1 MB) of ${s.table}` : `all of ${s.table}`;
  const found = n === 0 ? " and found none" : ` to find ${n === 1 ? "this one" : `these ${n}`}`;
  const units = o.capacity?.read ? `, for ${unitWords(o.capacity.read, "read")}` : "";
  const cmd = s.command;
  const ix = s.index && cmd ? (s.filtered.length === 1 ? `${s.index} has ${s.filtered[0]} as its key` : `${s.index} is keyed on what the where gives`) : null;
  return (
    <p className="el-from">
      A scan: {why}, so DynamoDB read {read}
      {found}
      {units}.{next}
      {ix && cmd && (
        <>
          {` ${ix}, so a Query on it reads only the items that match. `}
          <button type="button" className="link" onClick={() => onIndex(cmd)}>
            Query {s.index} instead
          </button>
        </>
      )}
    </p>
  );
}

const DY_VERB = { insert: ["Inserted", "into"], update: ["Updated", "in"], delete: ["Deleted", "from"] } as const;

/** DynamoDB: a PartiQL write's Done, in its words: what it did to which table, and the write units it took */
function dyWritten(o: Done, sql: string): ReactNode {
  const all = [...sql.matchAll(/(?:^|;)\s*(insert\s+into|update|delete\s+from)\s+("(?:[^"]|"")+"|[\w.-]+)/gi)];
  const m = all[all.length - 1];
  if (!m) return undefined;
  const verb = m[1].split(/\s+/)[0].toLowerCase() as keyof typeof DY_VERB;
  const table = m[2].startsWith('"') ? m[2].slice(1, -1).replace(/""/g, '"') : m[2];
  const n = o.affected ?? 0;
  const w = o.capacity?.write ?? 0;
  const line =
    verb === "insert"
      ? `A PartiQL insert never overwrites: had an item with this key been there, DynamoDB would have refused it.${w ? ` ${unitWords(w, "write")}.` : ""}`
      : `A PartiQL ${verb} ${verb === "update" ? "changes" : "takes"} the one item its key names${w ? `, for ${unitWords(w, "write")}` : ""}.`;
  return (
    <div className="state">
      <EmptyState
        tone="done"
        icon={CircleCheck}
        title={
          <>
            {DY_VERB[verb][0]} {n} item{n === 1 ? "" : "s"} {DY_VERB[verb][1]} <Obj>{table}</Obj>
          </>
        }
        line={line}
      />
    </div>
  );
}

export function QueryResults({ tab, onFold }: { tab: QueryTab; onFold: (which: Fold) => void }) {
  const { conn, session } = useCurrent();
  const [sub, setSub] = useState<"results" | "messages">("results");
  const run = tab.run;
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
  const pageRows = shown?.rows.length ?? 0;
  // an empty page: the grid keeps the last page's columns (none come with no rows)
  const emptyPage: ResultSet | undefined = limit !== null && offset > 0 && pageRows === 0 ? { columns: tab.pageCols ?? [], rows: [], truncated: false } : undefined;
  const gridSet = emptyPage ?? shown;
  // the hint: without an order the database may hand back rows in a different order on each run
  const ordered = words.ordered.test(run.sql ?? "");
  // SQL Server: pages need the query's own order by, so without one there's only the first page
  const noPaging = o?.kind === "done" ? o.noPaging : undefined;
  // paged by state (Cassandra, DynamoDB): a partition's rows come in clustering order and the paging state keeps its
  // place, so nothing shifts
  const byState = caps(conn?.engine).paging === "state";
  const dy = conn?.engine === "dynamodb";
  // by state, a page can come back short (DynamoDB's limit counts items read, not found): the rows before this page
  // are what the pages before it came back with, as the store kept them; offset when one of them isn't known
  const seen = useStore((s) => s.pageRows[tab.id]);
  const before = (() => {
    if (!byState || !limit || !seen) return offset;
    let sum = 0;
    for (let at = 0; at < offset; at += limit) {
      if (seen[at] === undefined) return offset;
      sum += seen[at];
    }
    return sum;
  })();
  // DynamoDB: how many items were read to get here, when it's known (a page that came full: NextToken came back)
  const readHint = dy && limit && o?.kind === "done" && o.more ? `${offset + limit} read` : null;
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
            <span className="pager-hint" title="DynamoDB's limit counts the items it reads, not the ones it finds">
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
  const target = useEditTarget(tab, words.editable ? shown : undefined, shownIdx);
  // grid editing on one table's rows only, not on documents, replies or responses
  const edit: GridEdit | undefined = conn && session && shown && words.editable ? { target, connId: conn.id, connName: conn.name, database: session.database, tabId: tab.id, setIdx: shownIdx, onSaved: (rs) => st.replaceSet(tab.id, shownIdx, rs) } : undefined;
  const views = words.views;
  // the JSON | Table | Response (or Raw) picker; nothing on SQL. A reply with no documents has no JSON view
  const asSeg = views && <ShowAs as={as} onAs={setAs} label={views.label} lead={views.lead} views={views.items.filter((x) => x.as !== "json" || !rest || restDocs)} />;
  const name = conn?.name ?? "";
  const again = () => void st.run(tab.id, run.sql ? { sql: run.sql } : undefined);
  // DynamoDB's Query <index> instead: the statement that scanned becomes the same one on the index, in the editor
  // too, and runs. The person pressed it; ypacapy never switches to an index on its own
  const onIndex = (cmd: string) => {
    const sc = o?.kind === "done" ? o.scan : undefined;
    const ran = (run.sql ?? "").trim();
    // the statement as typed: the command with the index taken back out of it (Rust only adds ."index" after the table)
    const typed = sc?.index ? cmd.replace(`"${sc.table}"."${sc.index}"`, `"${sc.table}"`) : "";
    const next = typed && tab.sql.includes(typed) ? tab.sql.replace(typed, cmd) : ran && tab.sql.includes(ran) ? tab.sql.replace(ran, cmd.trim()) : tab.sql;
    st.updateTab(tab.id, "query", { sql: next });
    void st.run(tab.id, { sql: cmd });
  };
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
          above: dy ? scanLine(o, pageRows, offset, limit ?? 0, onIndex) : undefined,
          written: dy && !o.lastIsQuery ? dyWritten(o, run.sql ?? "") : undefined,
        }
      : null;
  // DynamoDB: what a run reads with, under Running: the region and the query line's Reads
  const strong = useStore((s) => s.strongReads[tab.id]) ?? conn?.strongReads;

  let body: ReactNode;
  if (sub === "messages") body = messagesBody(o, name, fam, conn?.engine);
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
              {dy && session && (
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
        reconnected={() => void st.run(tab.id)}
        again={words.again}
        againHint={
          <span className="es-hint">
            <Keys k="⌘↵" />
          </span>
        }
        cancelledLine={
          o?.kind === "cancelled" && (rest ? rest.cancelled : o.closed ? (caps(conn.engine).closed ?? "ypacapy closed the query's connection to stop it. The next run opens a new connection.") : o.timeout ? (caps(conn.engine).timedOut ?? "Settings › Queries sets how long a statement may run.") : (caps(conn.engine).cancelled ?? "Capy asked the database to stop the statement."))
        }
        onRetry={again}
        // Redis WRONGTYPE: the line that failed becomes the command that reads the key's type, and runs.
        // Elasticsearch "did you mean": the request that failed, with the server's word in place of the typo.
        onFix={(cmd) => {
          const failed = (run.sql ?? "").trim();
          const next = failed && tab.sql.includes(failed) ? tab.sql.replace(failed, cmd.trim()) : tab.sql;
          st.updateTab(tab.id, "query", { sql: next });
          void st.run(tab.id, { sql: cmd });
        }}
      >
        {/* a family's own views first (writes, JSON, raw replies); what they leave, the table shows */}
        {v ? (OWN_BODY[fam.family]?.(v) ?? rowsBody(v, gridSet, edit)) : notRunBody(fam)}
      </RunBody>
    );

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
        <RunMeta run={run} engine={conn?.engine} />
        {sub === "results" && slot}
        <FoldBtn which="results" fold={tab.fold} onFold={onFold} />
      </nav>
      <ToolbarSlot at={at}>{session && body}</ToolbarSlot>
    </section>
  );
}
