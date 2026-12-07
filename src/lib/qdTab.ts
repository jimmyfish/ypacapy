/**
 * Qdrant as a REST family (family(engine).rest): the console's words for points, the connection form's words, the
 * tree of collections and aliases (a collection's row reads its own info as it comes into view), a collection tab's
 * pages of points and its Info. Shared parts are lib/tabPages.ts'; points, vectors and the guard's words are
 * lib/qdreq.ts'.
 */

import { api, errText } from "./api";
import { pointDoc, qdAskWords, qdOf, qdWriteTitle, searchVector, tabVectors, treeCollection } from "./qdreq";
import { cursorPages, done, pageError, restTree, type PageRead, type RestSpec } from "./tabPages";
import type { Conn, QdCollection, Session, TableTab } from "../types";

/** A collection's tree row isn't read or reading yet (an alias's row reads nothing) */
export const qdRowWaits = (s: Session, name: string) => !!s.qd?.data?.collections.some((c) => c.name === name) && !s.qd.rows?.[name];

/** The tree row for a collection (its name, not an alias's): read or reading, and its collection as read */
function withQdRow(s: Session, name: string, state: "loading" | "read", coll?: (c: QdCollection) => QdCollection): Partial<Session> {
  const q = s.qd;
  if (!q?.data) return {};
  return { qd: { ...q, rows: { ...q.rows, [name]: state }, data: coll ? { ...q.data, collections: q.data.collections.map((c) => (c.name === name ? coll(c) : c)) } : q.data } };
}

/** A collection tab's page as Rust takes it (qd_points, and qd_points_request for Open as a request) */
export function qdPointsReq(conn: Conn, tab: TableTab, limit: number, offset: number, s: Session | undefined, cursor?: unknown) {
  const { find } = qdOf(tab);
  const browse = find.mode === "browse";
  // the named vector to search by; a collection's one unnamed vector takes none
  const using = searchVector(tabVectors(tab, s?.qd?.data), find.using);
  const threshold = find.threshold?.trim() ? Number(find.threshold) : undefined;
  return {
    id: conn.id,
    collection: tab.table,
    mode: find.mode,
    filter: tab.where,
    payload: tab.project,
    order: browse ? tab.sort : undefined,
    point: find.point,
    vector: find.vector,
    using: using?.name || undefined,
    threshold: threshold !== undefined && Number.isFinite(threshold) ? threshold : undefined,
    vectors: !!find.vectors,
    limit,
    offset: browse ? 0 : offset,
    cursor,
  };
}

/** One page of points, a scroll (Browse, paged on next_page_offset) or a query (Similar to, Vector, paged by
 *  offset). A pasted vector of the wrong size is Qdrant's to refuse: its error names both sizes. */
function qdPage(tabId: string, conn: Conn, tab: TableTab, limit: number, offset: number, s: Session): PageRead {
  const { find } = qdOf(tab);
  const browse = find.mode === "browse";
  const pages = cursorPages<unknown>(tabId, [tab.where.trim(), tab.project?.trim() ?? "", tab.sort?.trim() ?? "", find.vectors ?? false, limit]);
  // Browse pages with next_page_offset: a page not reached from the one before starts over
  const at = browse && offset > 0 && !pages.has(offset) ? 0 : offset;
  const text = `POST collections/${tab.table}/points/${browse ? "scroll" : "query"}`;
  const t0 = Date.now();
  return {
    offset: at,
    text,
    read: () =>
      api
        .qdPoints(qdPointsReq(conn, tab, limit, at, s, browse ? pages.get(at) : undefined))
        .then((r) => {
          const got = r.set.docs?.length ?? r.set.rows.length;
          const next = r.next !== null && r.next !== undefined;
          if (browse) {
            if (next) pages.set(at + got, r.next);
            else for (const k of [...pages.keys()]) if (k > at) pages.delete(k);
          }
          const more = browse ? next : got >= limit;
          return {
            outcome: done(r.set, r.ms, limit, r.time !== null ? `Qdrant's own time ${Math.round(r.time * 1000)} ms` : null),
            update: (t: TableTab) => ({ qd: { ...qdOf(t), more, sent: { path: r.path, body: r.body } } }),
          };
        })
        .catch((e) => ({ outcome: pageError(e, conn, t0, browse ? "The scroll did not run" : "The search did not run") })),
  };
}

export const QD_REST: RestSpec = {
  doc: pointDoc,
  seg: "Points",
  cards: "Points",
  noun: "point",
  writeTitle: qdWriteTitle,
  writeNote: "Qdrant doesn't say how many points changed. Count with the same filter to check.",
  cancelled: "Capy closed the request, and a search stops with it. A write Qdrant already took goes on.",
  empty: { title: "No points", line: "The request ran and nothing passed the filter." },
  ask: qdAskWords,
  // TLS off for a new one: a local server speaks http, and Qdrant Cloud's https:// URL turns it on
  form: {
    password: false,
    newTls: "off",
    keyHelp: "Qdrant Cloud's database API key, or the api_key in the server's config. ypacapy sends it as the api-key header.",
    tlsHelp: "On uses https. Qdrant Cloud requires it.",
    caHelp: "Only for a server whose certificate a public CA didn't sign.",
    certHelp: "One file with the certificate and its key. Needed only when the server asks for one.",
  },
  tree: {
    // collections and aliases by name; a new tree reads its rows again
    ...restTree(api.qdTree, (s) => s.qd, (s, x) => ({ qd: { ...s.qd, ...x, ...(x.state === "loaded" ? { rows: {} } : {}) } })),
    // GET collections/<name>: its status, points_count and vectors
    async readRow(id, name, s, patch) {
      if (!qdRowWaits(s, name)) return;
      patch((x) => withQdRow(x, name, "loading"));
      try {
        const got = await api.qdCollection(id, name);
        patch((x) => withQdRow(x, name, "read", () => got));
      } catch (e) {
        patch((x) => withQdRow(x, name, "read", (c) => ({ ...c, error: errText(e) })));
        throw e;
      }
    },
  },
  page: qdPage,
  // GET collections/<name> and its aliases, read in Rust. Its status, points and vectors are the tree row's too, so
  // an open tab's row never reads them again.
  info: {
    read: async (connId, _s, tab) => {
      const info = await api.qdInfo(connId, tab.table);
      return {
        tab: (t) => ({ qd: { ...qdOf(t), info, infoError: undefined } }),
        session: (s) => {
          const coll = treeCollection(s.qd?.data, tab.table);
          return coll ? withQdRow(s, coll.name, "read", (c) => ({ ...c, status: info.status, points: info.points, vectors: info.vectors, error: null })) : {};
        },
      };
    },
    failed: (infoError) => (t) => ({ qd: { ...qdOf(t), infoError } }),
  },
};
