import type { ReactNode } from "react";
import { estimate } from "../lib/cells";
import { family } from "../lib/engines";
import { runIdOf, runMs } from "../lib/runState";
import { duration } from "../lib/time";
import type { DocTabSpec } from "../lib/docTab";
import type { ResultSet, RunOutcome, TableTab } from "../types";
import { RowPick, useTablePage } from "./TablePane";
import { Pager } from "./ResultTools";
import { ResultGrid } from "./ResultGrid";
import { DocsActions } from "./ResultExport";
import { RunBody } from "./RunBody";
import { Box, FindBar, PagerTotal, ShowAs, SizeInput, docViews, useDocPage, usePagerCount } from "./DocPaneKit";
import { Braces, Funnel, Layers, SearchX, icoC } from "./Icon";
import { EmptyState, Obj, QueryChip } from "./EmptyState";

type View = TableTab["view"];
const VIEWS: View[] = ["rows", "columns", "indexes"];

/** A subtab: its name, and the count beside it with what it counts */
export type SubTab = { label: string; n?: ReactNode; title?: string };

/**
 * A table-like tab's title, then its subtabs (Rows, Columns, Indexes; Documents, Mapping, Settings) with the last
 * run's time on the right, then the view picked. trail: more on the subtabs line (the grid's toolbar slot).
 */
export function TabFrame({ name, path, nav, tabs, view, onView, busy, ms, trail, children }: { name: string; path: string; nav: string; tabs: [SubTab, SubTab, SubTab]; view: View; onView: (v: View) => void; busy: boolean; ms: number | null; trail?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="req-title">
        <span className="name name--static">{name}</span>
        <span className="path">{path}</span>
      </div>
      <section className="response" aria-label={name}>
        <nav className="subtabs" aria-label={nav}>
          {VIEWS.map((v, i) => (
            <button key={v} type="button" className="subtab" aria-pressed={view === v} onClick={() => onView(v)}>
              {tabs[i].label}
              {tabs[i].n !== undefined && tabs[i].n !== null && (
                <span className="n" title={tabs[i].title}>
                  {tabs[i].n}
                </span>
              )}
            </button>
          ))}
          <span className="push meta">
            <span className="dim">{busy ? "reading" : ms !== null ? duration(ms) : ""}</span>
          </span>
          {trail}
        </nav>
        {children}
      </section>
    </>
  );
}

/** What a document tab's pane reads first (useTablePage) and does with its boxes (useDocPage), together */
export function useDocTab(tab: TableTab, opts?: Parameters<typeof useDocPage>[1]) {
  return { ...useTablePage(tab), ...useDocPage(tab, opts) };
}

type Err = Extract<RunOutcome, { kind: "error" }>;

/**
 * A document tab (a MongoDB collection, an Elasticsearch index, a Qdrant collection), in its family's words (spec,
 * lib/docTab.ts): the find bar, the title and subtabs, and the documents: reading, an error, stopped, the cards or
 * the table under the pager, or what an empty page says. The pane brings its own parts: its cards, its Info views,
 * the boxes only it has, and how its pages and its count go.
 */
export function DocTabPane({
  tab,
  spec,
  kit,
  set,
  n,
  bad,
  est,
  filterLead,
  target,
  opts,
  paging,
  optsSet,
  onOpen,
  total,
  hasNext,
  shown = n > 0,
  table,
  lead,
  cards,
  error,
  narrowed,
  emptyActions,
  badges = {},
  info,
}: {
  tab: TableTab;
  spec: DocTabSpec;
  kit: ReturnType<typeof useDocTab>;
  /** the page as the grid and the formats read it, and how many documents it has */
  set: ResultSet | undefined;
  n: number;
  /** the box the server or Rust couldn't read: its field goes red, and Options opens when it's folded there */
  bad: string | undefined;
  /** the documents' estimate, never counted: the subtab's and the pager's ~N */
  est: number | null | undefined;
  /** before the filter (Qdrant's find mode) */
  filterLead?: ReactNode;
  /** a line between the buttons and the options (Qdrant's point or vector) */
  target?: ReactNode;
  /** the boxes under Options, in place of the spec's two */
  opts?: ReactNode;
  /** under Options before the page size (MongoDB's skip, Qdrant's vectors) */
  paging?: ReactNode;
  /** the options set beyond the page size, counted on the Options button while folded */
  optsSet: unknown[];
  onOpen: () => void;
  /** the pager's total: what it counts for, whether anything narrows it (else the estimate), and the count; none: no
   *  total (a Qdrant search is its best matches) */
  total?: { text: string; narrowed: boolean; count: () => Promise<number> };
  hasNext: boolean;
  /** the results show (by default, a page with documents) */
  shown?: boolean;
  /** as the table, not the cards (by default, as the tab says) */
  table?: boolean;
  /** after the JSON or Table switch (MongoDB's Add document) */
  lead?: ReactNode;
  cards: ReactNode;
  error?: (o: Err, shown: (actions?: ReactNode) => ReactNode) => ReactNode;
  /** what narrowed a read that found nothing (the query, the filter, the score); null: nothing did */
  narrowed: string | null;
  /** an empty collection's buttons */
  emptyActions?: ReactNode;
  /** the other subtabs' counts */
  badges?: { columns?: Omit<SubTab, "label">; indexes?: Omit<SubTab, "label"> };
  /** the Info views, shown on their subtabs */
  info: ReactNode;
}) {
  const { conn, session, st, rowLimit, limit, busy, o, put, read, run, reset, optsOpen, setOptsOpen } = kit;
  const pagerCount = usePagerCount(runIdOf(tab.run));
  if (!conn || !session) return null;
  const as = tab.as ?? "json";
  const noun = spec.formats.noun;
  const plural = `${noun}s`;
  const Plural = plural[0].toUpperCase() + plural.slice(1);
  const label = `${Plural} of ${tab.table}`;
  const Icon = spec.icon === "layers" ? Layers : Braces;
  // a box Rust could not read opens the options, so its red outline shows
  const showOpts = optsOpen || spec.opts.some((b) => b.label === bad);
  const setN = [...optsSet, tab.limit && Number(tab.limit) !== rowLimit].filter(Boolean).length;
  // what the read sends, under Reading: the request the tab says it sends, or MongoDB's database and collection
  const sent = tab.run.status === "running" ? tab.run.text : undefined;
  const reading = spec.sent ? `${sent ?? tab.table}, ${spec.size} ${limit}` : `${tab.schema}.${tab.table}`;

  const seg = <ShowAs as={as} onAs={(a) => put({ as: a })} label={`Show ${plural} as`} views={docViews(spec.cards)} />;
  const pager = (
    <Pager
      lead={<RowPick tab={tab} rowLimit={rowLimit} label={Plural} />}
      range={
        <>
          {n ? `${tab.offset + 1} – ${tab.offset + n}` : `No ${plural}`}
          {n > 0 && total && (
            <PagerTotal
              state={pagerCount}
              text={total.text}
              narrowed={total.narrowed}
              est={est}
              estTitle={spec.total.est}
              countTitle={spec.total.count(conn.name)}
              countedTitle={spec.total.counted}
              count={total.count}
            />
          )}
        </>
      }
      onPrev={tab.offset === 0 ? undefined : () => read(Math.max(0, tab.offset - limit))}
      onNext={hasNext ? () => read(tab.offset + limit) : undefined}
    />
  );

  const empty =
    tab.offset > 0 ? (
      <EmptyState
        tone="empty"
        icon={Icon}
        title={`No more ${plural}`}
        line="The page before this one was the last."
        actions={
          <button type="button" className="btn" onClick={() => read(0)}>
            Back to the first page
          </button>
        }
      />
    ) : narrowed ? (
      <EmptyState
        tone="match"
        icon={SearchX}
        title={
          <>
            No {noun} in <Obj>{tab.table}</Obj> matches this {narrowed}
          </>
        }
        line={spec.noMatch.line?.(tab)}
        actions={
          spec.noMatch.clear ? (
            <button type="button" className="link" onClick={reset}>
              {spec.noMatch.clear}
            </button>
          ) : (
            <QueryChip q={tab.where.trim()} onClear={reset} />
          )
        }
      />
    ) : (
      <EmptyState
        tone="empty"
        icon={Icon}
        title={
          <>
            <Obj>{tab.table}</Obj> has no {plural}
          </>
        }
        line={spec.empty}
        actions={emptyActions}
      />
    );

  const docsBody = (
    <RunBody
      conn={conn}
      busy={busy}
      o={o}
      reading={{
        title: `Reading ${tab.table}`,
        children: (
          <span>
            {conn.name}, {reading}
          </span>
        ),
      }}
      reread={() => void st.readTable(tab.id)}
      cancelledLine={family(conn.engine).rest?.cancelled}
      error={error}
    >
      {set && shown ? (
        (table ?? as === "table") ? (
          <div className="state">
            <ResultGrid
              set={set}
              formats={spec.formats}
              label={label}
              exportName={tab.table}
              lead={
                <>
                  {seg}
                  {lead}
                </>
              }
              pager={pager}
            />
          </div>
        ) : (
          <div className="state">
            <div className="res-tools">
              {seg}
              {lead}
              {pager}
              <DocsActions set={set} exportName={tab.table} formats={spec.formats} />
            </div>
            {cards}
          </div>
        )
      ) : (
        o?.kind === "done" && <div className="state">{empty}</div>
      )}
    </RunBody>
  );

  return (
    <div className="work-body">
      <FindBar
        id={tab.id}
        label={`${spec.bar} ${tab.table}`}
        className={spec.barClass}
        filter={
          <>
            {filterLead}
            <Box id={`mq-f-${tab.id}`} label={spec.filter.label} icon={<Funnel {...icoC("mq-k-ico")} />} className="mq-filter" placeholder={spec.filter.placeholder} value={tab.where} invalid={bad === spec.filter.label} onChange={(v) => put({ where: v })} />
          </>
        }
        target={target}
        opts={
          opts ??
          spec.opts.map((b) => (
            <Box key={b.field} id={`mq-${b.field === "project" ? "p" : "s"}-${tab.id}`} label={b.label} className={b.className} placeholder={b.placeholder} value={tab[b.field] ?? ""} invalid={bad === b.label} onChange={(v) => put(b.field === "project" ? { project: v } : { sort: v })} />
          ))
        }
        paging={
          <>
            {paging}
            <SizeInput tab={tab} label={spec.size} rowLimit={rowLimit} onEnter={() => read(0)} />
          </>
        }
        showOpts={showOpts}
        optsSet={setN}
        optsTitle={spec.optsTitle}
        onOpts={setOptsOpen}
        resetTitle={spec.resetTitle}
        onReset={reset}
        openLabel={spec.open.label}
        openTitle={spec.open.title(tab.table)}
        onOpen={onOpen}
        busy={busy}
        live={session.status === "open"}
        onRefresh={() => read()}
        onRun={run}
      />
      <TabFrame
        name={tab.table}
        path={`${conn.name} / ${tab.schema || tab.table}`}
        nav={spec.nav}
        tabs={[
          { label: spec.views[0], n: est !== null && est !== undefined ? `${spec.total.tilde ? "~" : ""}${estimate(est)}` : undefined, title: spec.total.tab },
          { label: spec.views[1], ...badges.columns },
          { label: spec.views[2], ...badges.indexes },
        ]}
        view={tab.view}
        onView={(view) => put({ view })}
        busy={busy}
        ms={runMs(o)}
      >
        {tab.view === "rows" ? docsBody : info}
      </TabFrame>
    </div>
  );
}
