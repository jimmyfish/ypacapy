/**
 * What the REST engine families share. Each family fills one RestSpec in its own file (lib/esTab.ts: Elasticsearch
 * and OpenSearch's indices; lib/qdTab.ts: Qdrant's collections), reached as family(engine).rest: its console's words,
 * its connection form's words, its tree and its slot of the session, one page of hits or points (the request it
 * says it sends, a refusal before anything is sent, the read as a run's outcome), and the tab's Info. The boxes are
 * read in Rust (es_search, qd_points); a page that didn't come is a PageErr there, shown here in the tab's words.
 */

import { errText } from "./api";
import { lostRun, type Approval, type Conn, type PageErr, type ResultSet, type RunOutcome, type Session, type TableOrder, type TableTab, type TlsMode } from "../types";

export type Err = Extract<RunOutcome, { kind: "error" }>;

/** What a read puts on its tab, from the tab as it is when the read lands: a find bar changed while it read stays
 *  as changed */
export type TabUpdate = (t: TableTab) => Partial<TableTab>;

/** where the page starts (a Qdrant Browse page not reached from the one before starts over at 0), what the tab
 *  says it sends (POST orders/_search, the select), and either the read or why it's refused before anything is
 *  sent. sql: what the run keeps once done, when not the text (MongoDB's find(…) without db.collection). toRows:
 *  the tab goes back to its rows (SQL's Columns and Indexes, MongoDB's Fields). A read that runs through the guard
 *  takes its runId (Cancel) and the approval of an ask before it. */
export type PageRead = { offset: number; text: string; sql?: string; toRows?: boolean } & (
  | { early: Err }
  | { read: (runId: string, approval?: Approval) => Promise<{ outcome: RunOutcome; update?: TabUpdate }> }
);

/** What a family's pager reads one page of a table tab with. order: a column head clicked (null: back to the
 *  table's own order; undefined: the order the tab has) */
export interface PageArgs {
  tabId: string;
  conn: Conn;
  s: Session;
  tab: TableTab;
  limit: number;
  offset: number;
  order?: TableOrder | null;
}

/** One page of a table tab, as its family reads it; null: this read stops (another one started meanwhile) */
export type Pager = (a: PageArgs) => Promise<PageRead | null>;

type TreeSlot<T> = { state: "loading" | "loaded" | "error"; data?: T; error?: string };

export type SessionPatch = (f: (s: Session) => Partial<Session>) => void;

/** A tree a REST engine reads in one go into its own slot of the session, in place of the schema tree. patch
 *  changes the connection's session. */
export interface RestTree {
  loaded: (s: Session) => boolean;
  load: (id: string, patch: SessionPatch) => Promise<void>;
  /** a row that reads its own details as it comes into view (Qdrant's collections), once per tree read: a row
   *  that's read or reading is left alone, so a second sighting before the first lands reads nothing. Throws what
   *  failed, after the row says it; the store marks a lost link. */
  readRow?: (id: string, name: string, s: Session, patch: SessionPatch) => Promise<void>;
}

export const restTree = <T,>(read: (id: string) => Promise<T>, slot: (s: Session) => TreeSlot<T> | undefined, put: (s: Session, x: TreeSlot<T>) => Partial<Session>): RestTree => ({
  loaded: (s) => slot(s)?.state === "loaded",
  async load(id, patch) {
    patch((s) => put(s, { state: "loading", error: undefined }));
    try {
      const data = await read(id);
      patch((s) => put(s, { state: "loaded", data }));
    } catch (e) {
      patch((s) => put(s, { state: "error", error: errText(e) }));
    }
  },
});

/** A tab's Info as read: what it puts on the tab, and what it changes in the session (Qdrant's tree row) */
export type InfoRead = { tab: TabUpdate; session?: (s: Session) => Partial<Session> };

/** Where a table tab's Info comes from: the read, and what the tab says when it couldn't be read */
export interface InfoSource {
  read: (connId: string, s: Session, tab: TableTab) => Promise<InfoRead>;
  failed: (error: string) => TabUpdate;
}

/** The connection form's words and choices for a REST engine (its address is http(s)://host:port/prefix) */
export interface RestForm {
  /** it signs in with a user and password too, not only an API key or nothing */
  password: boolean;
  /** TLS for a new connection (a saved one without it is off) */
  newTls: TlsMode;
  keyHelp: string;
  tlsHelp: string;
  caHelp: string;
  certHelp: string;
}

/** A REST family: how the console and the guard's ask speak of its results, its connection form, its tree, its
 *  tab's pages and its Info */
export interface RestSpec {
  /** a result's document as its card shows it: a hit's _id and _source, a point's id, score and payload */
  doc: (raw: unknown) => unknown;
  /** the cards' seg button, and what the cards are, for their label */
  seg: string;
  cards: string;
  /** what one card is called, when not a document */
  noun?: string;
  /** a write's result in words, from its response; a line under it */
  writeTitle: (raw: string | undefined) => string;
  writeNote?: string;
  /** what Cancel or the timeout left running */
  cancelled: string;
  /** a read that found nothing */
  empty: { title: string; line: string };
  /** the guard's ask for one request (its op, as Rust names it), in words: what it does, the button's word */
  ask: (op: string) => { sub: string; label?: string } | null;
  form: RestForm;
  tree: RestTree;
  page: (tabId: string, conn: Conn, tab: TableTab, limit: number, offset: number, s: Session) => PageRead;
  info: InfoSource;
}

const cursors = new Map<string, { key: string; pages: Map<number, unknown> }>();
/** A tab's pages read so far, by the offset each starts at: its cursor (search_after, next_page_offset). Kept
 *  while the key (the boxes and the page size) stays as it was. */
export function cursorPages<T>(tabId: string, key: unknown[]): Map<number, T> {
  const k = JSON.stringify(key);
  const had = cursors.get(tabId);
  if (had?.key === k) return had.pages as Map<number, T>;
  const pages = new Map<number, unknown>();
  cursors.set(tabId, { key: k, pages });
  return pages as Map<number, T>;
}

/** A closed tab's pages go with it */
export const forgetPages = (tabIds: string[]) => {
  for (const id of tabIds) cursors.delete(id);
};

const isPageErr = (e: unknown): e is PageErr => !!e && typeof e === "object" && "kind" in e && "message" in e;
/** A tab's read failed because the server is gone (or couldn't be opened): the session is lost too */
export const isLost = (e: unknown) => isPageErr(e) && e.kind === "lost";

/** The box a failed page names, while the connection is still there: its field goes red */
export const badBox = (o: RunOutcome | undefined): string | undefined => (o?.kind === "error" && !lostRun(o) && o.page?.kind === "box" ? o.page.field : undefined);

/** A page that didn't come, as the tab says it. failed: the title of anything else the server said. */
export function pageError(e: unknown, conn: Conn, t0: number, failed: string): Err {
  const err: PageErr = isPageErr(e) ? e : { kind: "server", message: String(e) };
  const base = { says: err.message, message: err.message, hint: null, ms: Date.now() - t0 };
  switch (err.kind) {
    case "box":
      return { ...base, kind: "error", title: err.title, says: null, hint: `Capy reads it before sending, so nothing was sent to ${conn.name}.`, page: { kind: "box", field: err.field } };
    case "rejected":
      return { ...base, kind: "error", title: err.title, page: { kind: "box", field: err.field } };
    case "lost":
      return { ...base, kind: "error", title: `Lost the connection to ${conn.name}`, recover: { kind: "reconnect" } };
    case "needsIndex":
      return { ...base, kind: "error", title: err.title, hint: err.hint, page: { kind: "needsIndex", field: err.field } };
    case "server":
      return { ...base, kind: "error", title: failed };
  }
}

/** A page read: its set, and the server's own time as a message */
export const done = (set: ResultSet, ms: number, limit: number, took: string | null): RunOutcome => ({
  kind: "done",
  sets: [set],
  messages: took ? [{ kind: "info", text: took }] : [],
  ms,
  limit,
  affected: null,
  ddl: false,
  lastIsQuery: true,
  server: "",
});
