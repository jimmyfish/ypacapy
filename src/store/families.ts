import { api, errText } from "../lib/api";
import { tableKey, tableSelect } from "../lib/sql";
import { caps } from "../lib/caps";
import { pageLimit } from "../lib/connDefaults";
import { ES_REST } from "../lib/esTab";
import { QD_REST } from "../lib/qdTab";
import { family, type Family } from "../lib/engines";
import { fkSelect, fkWhere } from "../lib/fk";
import type { InfoSource, Pager, RestSpec, TabUpdate } from "../lib/tabPages";
import type { ColMeta, ResultSet, Session } from "../types";
import { askGuard, docCols, failed, isKind, landRun, uid } from "./kit";
import { redisTree } from "./redis";
import type { Ctx, State, TreeRead } from "./types";

/**
 * How each engine family reads, in one place: its tree, a table tab's pages and its Info. A Record over every
 * family, so a new one doesn't compile until it says how it reads. The store asks `readsOf(connId)` instead of
 * asking which engine it is; Elasticsearch and Qdrant fill theirs from their RestSpec (lib/tabPages.ts).
 */

/** A family's tree: whether what a `back` read needs is there already (SQL and MongoDB: never), and the read */
export interface TreeReads {
  loaded: (s: Session) => boolean;
  load: (id: string, how: TreeRead, schemas: string[]) => void;
}

/** A family's table tabs (a table, a collection, an index): one page, the Info, and a page's columns as the grid
 *  shows them (missing: the set's own) */
export interface TableReads {
  page: Pager;
  info: InfoSource;
  columns?: (set: ResultSet) => ColMeta[];
}

export interface FamilyReads {
  /** a session with no tabs opens on a console; false: on the empty state, nothing read until a pick (MongoDB) */
  console: boolean;
  tree: TreeReads;
  /** null: the family has no table tabs (Redis: a key opens a key tab) */
  table: TableReads | null;
}

/** A table tab's Info, for SQL and MongoDB: the table's columns, keys and indexes (a collection's the same way) */
const COLUMNS_INFO: InfoSource = {
  read: async (connId, s, tab) => {
    const info = await api.tableInfo(connId, s.database, tab.schema, tab.table);
    return { tab: () => ({ info, infoError: undefined }) };
  },
  failed: (infoError) => () => ({ infoError }),
};

/** SQL and MongoDB read `schemas` (MongoDB's are its databases); one already loaded reads again and merges, so the
 *  tree stays on screen. Their tree is kept through a drop, so a `back` read always reads it again. refresh: the
 *  databases and schemas too (one catalog read), so one made or dropped elsewhere shows up; a loaded schema that
 *  fails to read again keeps what it had, and one toast says so */
const schemaTree = ({ get, patchSession }: Ctx): TreeReads => ({
  loaded: () => false,
  load(id, how, schemas) {
    const s = get().sessions[id];
    if (how === "refresh" && s?.status === "open")
      void api.openConnection(id, s.database || undefined).then(
        // switched to another database meanwhile: that one's schemas aren't these
        (info) => patchSession(id, (x) => (x.database === s.database ? { info } : {})),
        () => {},
      );
    const reads = schemas.map((schema) => get().loadSchema(schema, id).then((ok) => (ok || s?.tree[schema]?.state !== "loaded" ? null : schema)));
    if (how !== "refresh") return;
    void Promise.all(reads).then((all) => {
      const kept = all.filter((x) => x !== null);
      if (kept.length) get().showToast(`Couldn't refresh ${kept[0]}${kept.length > 1 ? ` and ${kept.length - 1} more` : ""}. The tree keeps what it had.`);
    });
  },
});

/** SQL: a select of one page, with the tab's where, order and the page's limit and offset in its text */
const sqlPager =
  ({ get, patchTab, tabOf }: Ctx): Pager =>
  async ({ tabId, conn, s, tab: asked, limit, offset, order: picked }) => {
    const dialect = caps(conn.engine).sql;
    let tab = asked;
    const want = () => (picked === undefined ? tab.order : (picked ?? undefined));
    // a page that can't be written without the table's info waits for it: SQL Server pages with offset … fetch, which
    // needs an order (with no column picked it's the primary key), so a later page with no order; an engine that reads
    // rowids (Oracle) reads them for a table only, and a tab opened where the tree didn't say what it is (a pinned tab
    // from before, the diagram's Open rows on an unread schema) has only the info to say. An info that failed isn't
    // waited on again: the page goes in any order, or without its rowids
    if (!tab.info && !tab.infoError && ((dialect?.ordersPages && offset > 0 && !want()) || (dialect?.rowid && !tab.treeKind))) {
      const prev = tab.run;
      const waitId = uid();
      // the tab shows it's reading while it waits (no text yet: Cancel ends the wait, store.ts); Enter again meanwhile
      // does nothing, as it does while a page reads
      patchTab(tabId, "table", { run: { status: "running", runId: waitId, startedAt: Date.now() } });
      await get().loadTableInfo(tabId);
      const now = tabOf(tabId, "table");
      // closed or cancelled meanwhile, or the run is someone else's now
      if (now?.run.status !== "running" || now.run.runId !== waitId) return null;
      patchTab(tabId, "table", { run: prev });
      // the where and order as they are now: one typed while the info loaded is the one that reads
      tab = { ...now, run: prev };
    }
    // an order kept from before on a column the table no longer has (dropped, renamed) is dropped, not sent
    const wanted = want();
    const order = wanted && tab.info && !tab.info.columns.some((c) => c.name === wanted.col) ? undefined : wanted;
    if (order !== tab.order) patchTab(tabId, "table", { order });
    const key = tableKey(tab.info);
    // a table's rowids, whatever its key (an edit goes by the key when there is one); never a view's, which may have
    // no rowid to read
    const rowid = !!dialect?.rowid && (tab.treeKind ?? tab.info?.kind) === "table";
    const sql = tableSelect(conn.engine, tab.schema, tab.table, { where: tab.where, limit, offset, order, key, rowid });
    return {
      offset,
      text: sql,
      toRows: true,
      read: (runId, approval) =>
        api
          .runQuery({
            runId,
            connId: conn.id,
            database: s.database,
            schema: s.schema,
            sql,
            // paged by state (Cassandra): the text has no limit, so Rust reads a page of the tab's size at this offset;
            // every other engine's text carries its own
            rows: caps(conn.engine).paging === "state" ? { kind: "page", offset, size: limit } : undefined,
            approval,
            history: false,
            label: `${tab.table} · Rows`,
            // the select's first column is the hidden ROWID, which Rust moves into the set's rowids
            rowids: rowid || undefined,
          })
          .catch(failed)
          .then((outcome) => ({ outcome })),
    };
  };

/** MongoDB: find on the collection (its "schema" is its database); the boxes are read in Rust before anything is sent */
const mongoPage: Pager = async ({ conn, tab, limit, offset }) => {
  const sql = `find(${tab.where.trim() || "{}"})`;
  return {
    offset,
    text: `db.${tab.table}.${sql}`,
    sql,
    toRows: true,
    read: (runId) =>
      api
        .mongoFind({ runId, connId: conn.id, database: tab.schema, collection: tab.table, filter: tab.where, projection: tab.project ?? "", sort: tab.sort ?? "", skip: offset, limit })
        .catch(failed)
        .then((outcome) => ({ outcome })),
  };
};

/** Elasticsearch, OpenSearch and Qdrant: their server stands in for a schema and has none, so the tree is read in one
 *  go into its own slot; a page is one of hits or points, its boxes read in Rust before anything is sent */
const restReads = ({ loadRestTree }: Ctx, rest: RestSpec): FamilyReads => ({
  console: true,
  tree: { loaded: rest.tree.loaded, load: (id) => loadRestTree(id, rest) },
  table: { page: async (a) => rest.page(a.tabId, a.conn, a.tab, a.limit, a.offset, a.s), info: rest.info },
});

export const familyReads = (ctx: Ctx): Record<Family, FamilyReads> => {
  const tree = schemaTree(ctx);
  return {
    sql: { console: true, tree, table: { page: sqlPager(ctx), info: COLUMNS_INFO } },
    // MongoDB's grid is read from the documents (lib/bson.ts)
    mongo: { console: false, tree, table: { page: mongoPage, info: COLUMNS_INFO, columns: docCols } },
    redis: { console: true, tree: redisTree(ctx), table: null },
    es: restReads(ctx, ES_REST),
    qd: restReads(ctx, QD_REST),
  };
};

/** each table tab's Info read while it's out, by tab id */
const infoReads = new Map<string, Promise<void>>();

/** Closed tabs' Info reads are let go: one landing after is dropped (its tab is gone), and a tab of the same id that
 *  comes back with the workspace reads its own */
export const forgetInfoReads = (tabIds: string[]) => {
  for (const id of tabIds) infoReads.delete(id);
};

/** A table tab's reads, the same for every family: its page (through the guard where the family's read asks), its
 *  Info, and a read it makes on its own. */
export const tableActions = (ctx: Ctx): Pick<State, "readTable" | "loadTableInfo" | "tabRead" | "peekRow"> => {
  const { get, sessionOfTab, tabOf, patchTab, patchSession, readsOf, askDiscard, markLost } = ctx;
  /** a read's update, made from the tab as it is when the read lands (each spec keeps what changed meanwhile) */
  const landOnTab = (tabId: string, update: TabUpdate) => {
    const t = tabOf(tabId, "table");
    if (t) patchTab(tabId, "table", update(t));
  };
  return {
    async readTable(tabId, opts = {}) {
      const hit = sessionOfTab(tabId);
      if (!hit) return;
      const [connId, s, tab] = hit;
      if (!isKind(tab, "table") || tab.run.status === "running") return;
      const conn = get().conns.find((c) => c.id === connId);
      const table = readsOf(connId).table;
      if (!conn || !table) return;
      if (!opts.discard && askDiscard(tabId, () => void get().readTable(tabId, { ...opts, discard: true }))) return;
      // the tab's rows per page (MongoDB: also the query bar's Limit), when set, is the page size
      const limit = pageLimit(conn, get().settings, tab);
      const page = await table.page({ tabId, conn, s, tab, limit, offset: opts.offset ?? 0, order: opts.order });
      // a read that started meanwhile goes on alone; this one stops
      const now = tabOf(tabId, "table");
      if (!page || !now || now.run.status === "running") return;
      const runId = uid();
      if ("early" in page) {
        patchTab(tabId, "table", { offset: page.offset, run: { status: "done", runId, sql: "", outcome: page.early } });
        return;
      }
      const prev = now.run;
      patchTab(tabId, "table", { offset: page.offset, ...(page.toRows && !opts.keepView ? { view: "rows" as const } : {}), run: { status: "running", runId, startedAt: Date.now(), text: page.text } });
      const { outcome, update } = await page.read(runId, opts.approval);
      const landed = landRun(ctx, {
        tabId,
        kind: "table",
        runId,
        outcome,
        prev,
        sql: page.sql ?? page.text,
        on: s,
        offset: page.offset,
        // the first page starts the rows per page over
        first: !page.offset,
        byState: caps(conn.engine).paging === "state",
        columns: table.columns ?? ((set) => set.columns),
        patch: update,
      });
      if (!landed) return;
      if (outcome.kind === "ask") {
        // the where clause carried a statement that changes data
        askGuard(get, outcome, conn.name, (approval) => void get().readTable(tabId, { offset: page.offset, approval, discard: true }));
        return;
      }
      markLost(connId, outcome);
    },

    loadTableInfo(tabId) {
      // one read per tab at a time: a call while one is out (a tab's open and its first page, side by side) waits on
      // that one, never a second
      const out = infoReads.get(tabId);
      if (out) return out;
      const hit = sessionOfTab(tabId);
      if (!hit) return Promise.resolve();
      const [connId, s, tab] = hit;
      const info = readsOf(connId).table?.info;
      if (!isKind(tab, "table") || !info) return Promise.resolve();
      // the table's sizes beside its Info, never holding it up (loadTableSize asks whether the engine reads them)
      void get().loadTableSize(tabId);
      // let: the finally asks whether it's still this tab's read, so one forgotten with its tab (forgetInfoReads) never
      // lets go of a newer one under the same id
      let read: Promise<void> | undefined;
      read = (async () => {
        try {
          const got = await info.read(connId, s, tab);
          if (got.session) patchSession(connId, got.session);
          landOnTab(tabId, (t) => ({ ...got.tab(t), infoDatabase: s.database }));
        } catch (e) {
          markLost(connId, e);
          landOnTab(tabId, info.failed(errText(e)));
        } finally {
          if (infoReads.get(tabId) === read) infoReads.delete(tabId);
        }
      })();
      infoReads.set(tabId, read);
      return read;
    },

    async peekRow(tabId, link, values, types) {
      const hit = sessionOfTab(tabId);
      const conn = hit && get().conns.find((c) => c.id === hit[0]);
      if (!hit || !conn) return { kind: "error", sql: "", message: "The tab's connection is gone.", says: null };
      const [connId, s] = hit;
      const { schema, table } = link.key.target;
      const sql = fkSelect(conn.engine, link, fkWhere(conn.engine, link, values, types));
      try {
        // side by side: the row, and the referenced table's Info for its own keys (one that fails just has none)
        const [outcome, info] = await Promise.all([
          api.runQuery({ runId: uid(), connId, database: s.database, schema: s.schema, sql, history: false, label: `${table} · Peek` }).catch(failed),
          api.tableInfo(connId, s.database, schema, table).catch(() => null),
        ]);
        markLost(connId, outcome);
        switch (outcome.kind) {
          case "done": {
            const set = outcome.sets[0];
            return set?.rows.length ? { kind: "row", sql, set: { ...set, rows: [set.rows[0]], rowids: set.rowids?.slice(0, 1) }, info } : { kind: "none", sql };
          }
          case "error":
            return { kind: "error", sql, message: outcome.message || outcome.title, says: outcome.says };
          case "cancelled":
            return { kind: "error", sql, message: `Stopped by the ${family(conn.engine).timeout} timeout`, says: null };
          case "ask":
            // a select never asks; said rather than run
            return { kind: "error", sql, message: "The guard stopped the read.", says: null };
        }
      } catch (e) {
        markLost(connId, e);
        return { kind: "error", sql, message: errText(e), says: null };
      }
    },

    async tabRead(connId, read) {
      try {
        return await read;
      } catch (e) {
        markLost(connId, e);
        throw e;
      }
    },
  };
};
