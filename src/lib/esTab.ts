/**
 * Elasticsearch and OpenSearch as a REST family (family(engine).rest): the console's words for hits, the connection
 * form's words, the tree of indices, data streams and aliases, an index tab's pages of hits and its Info (the
 * mapping and the settings). Shared parts are lib/tabPages.ts'.
 */

import { api } from "./api";
import { esAskWords, esWriteTitle, hitDoc } from "./esreq";
import { ENGINE_NAME } from "./caps";
import { cursorPages, done, pageError, restTree, type PageRead, type RestSpec } from "./tabPages";
import type { Conn, Session, TableTab } from "../types";

/** Elasticsearch refuses from + size past this (index.max_result_window's default) */
const ES_WINDOW = 10_000;

/** One page of hits, from and size. Past max_result_window (10,000), from and size can't page: with a sort, the next
 *  page asks for what comes after the last hit read (search_after), so only Next goes further. Without one, the tab
 *  says to add a sort. */
function esPage(tabId: string, conn: Conn, tab: TableTab, limit: number, offset: number): PageRead {
  const pages = cursorPages<unknown[]>(tabId, [tab.where.trim(), tab.sort?.trim() ?? "", tab.project?.trim() ?? "", limit]);
  const after = offset + limit > ES_WINDOW ? pages.get(offset) : undefined;
  const text = `POST ${tab.table}/_search`;
  if (offset + limit > ES_WINDOW && !after) {
    const message = tab.sort?.trim() ? "Page there with Next from the pages before it, so each one knows where the last ended." : `That's index.max_result_window. Add a sort that ends on a field unique to each document, and Capy pages on past it with search_after.`;
    return { offset, text, early: { kind: "error", title: `${ENGINE_NAME[conn.engine]} pages with from and size up to 10,000 documents`, says: null, message, hint: null, ms: 0, page: { kind: "deep" } } };
  }
  const t0 = Date.now();
  return {
    offset,
    text,
    read: () =>
      api
        .esSearch({ id: conn.id, index: tab.table, query: tab.where, sort: tab.sort, source: tab.project, size: limit, from: offset, after })
        .then((r) => {
          if (r.after) pages.set(offset + r.set.rows.length, r.after);
          return { outcome: done(r.set, r.ms, limit, r.took !== null ? `took ${r.took} ms` : null) };
        })
        .catch((e) => ({ outcome: pageError(e, conn, t0, "The search did not run") })),
  };
}

/** Show hidden on or off (hidden and system indices in the tree), kept in the tree's slot */
export const esHidden =
  (on: boolean) =>
  (s: Session): Partial<Session> => ({ es: { state: s.es?.state ?? "loading", ...s.es, hidden: on } });

export const ES_REST: RestSpec = {
  doc: hitDoc,
  seg: "JSON",
  cards: "Hits",
  writeTitle: esWriteTitle,
  cancelled: "Capy closed the request, and a search stops with it. _delete_by_query and _update_by_query go on as a task.",
  empty: { title: "No hits", line: "The search ran and matched no document." },
  ask: esAskWords,
  // TLS on for a new one: security on, as Elasticsearch 8 starts
  form: {
    password: true,
    newTls: "on",
    keyHelp: "The encoded key, as Kibana shows it once. ypacapy sends it as ApiKey in the Authorization header.",
    tlsHelp: "On uses https. Elastic Cloud requires it, and so does a cluster with security on.",
    caHelp: "A self-managed Elasticsearch 8 makes its own CA: config/certs/http_ca.crt.",
    certHelp: "For PKI sign-in: one file with the certificate and its key. Needed only when the cluster asks for one.",
  },
  // indices, data streams and aliases; Show hidden is kept
  tree: restTree(api.esTree, (s) => s.es, (s, x) => ({ es: { ...s.es, ...x } })),
  page: (tabId, conn, tab, limit, offset) => esPage(tabId, conn, tab, limit, offset),
  // the mapping and the settings, one read each
  info: {
    read: async (connId, _s, tab) => {
      const [mapping, settings] = await Promise.all([api.esIndexInfo(connId, tab.table, "mapping"), api.esIndexInfo(connId, tab.table, "settings")]);
      return { tab: () => ({ es: { mapping, settings } }) };
    },
    failed: (error) => () => ({ es: { error } }),
  },
};
