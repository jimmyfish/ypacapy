/**
 * The document tabs (DocTabPane.tsx: a MongoDB collection, an Elasticsearch index, a Qdrant collection) in each
 * family's words: the subtabs, the find bar's boxes and buttons, the pager's total, and what an empty page says. A
 * pane brings only what's its own (Qdrant's find mode and vectors, MongoDB's skip and Add document, the page past
 * Elasticsearch's max_result_window).
 */

import { MONGO_DOCS } from "./bson";
import { mongoColl } from "./mongosh";
import { ES_DOCS } from "./esreq";
import { QD_DOCS, qdOf } from "./qdreq";
import type { DocFormats, TableTab } from "../types";

/** a box under Options: the tab's field it edits, its label (and the name Rust gives it when it's bad), its hint */
export type OptBox = { field: "project" | "sort"; label: string; placeholder: string; className?: string };

export interface DocTabSpec {
  /** the subtabs' label, and the three views' names (rows, columns, indexes) */
  nav: string;
  views: [string, string, string];
  /** how the documents copy and export; its noun names them on the pager and the empty states */
  formats: DocFormats;
  /** the cards' seg button (JSON, Points), and their icon on the empty states */
  cards: string;
  icon: "braces" | "layers";
  /** the find bar's label, before the tab's name: "Query for orders"; its own class (Qdrant's qd-bar) */
  bar: string;
  barClass?: string;
  /** the filter's box */
  filter: { label: string; placeholder: string };
  /** the two boxes under Options; a pane may draw its own in their place (Qdrant's score) */
  opts: [OptBox, OptBox];
  /** the page size's box: size, limit */
  size: string;
  optsTitle: string;
  resetTitle: string;
  /** Open as a query: the button's words, and its title for the tab's table */
  open: { label: string; title: (table: string) => string };
  /** what a read sends, under Reading: the request it says it sends (REST), else its database and collection */
  sent: boolean;
  /** the pager's total: the estimate's title there and on the subtab (~ when the subtab marks it approximate), the
   *  count's title on a connection, and a count that's an estimate too */
  total: { est: string; tab: string; tilde?: boolean; count: (conn: string) => string; counted?: string };
  /** nothing matched: its line, and the clear link's words (none: the query's chip, with its ×) */
  noMatch: { line?: (tab: TableTab) => string; clear?: string };
  /** an empty collection's line */
  empty?: string;
}

export const MONGO_TAB: DocTabSpec = {
  nav: "Collection",
  views: ["Documents", "Fields", "Indexes"],
  formats: MONGO_DOCS,
  cards: "JSON",
  icon: "braces",
  bar: "Query for",
  filter: { label: "filter", placeholder: "{ field: value }" },
  opts: [
    { field: "project", label: "project", placeholder: "{ field: 0 }" },
    { field: "sort", label: "sort", placeholder: "{ field: -1 }" },
  ],
  size: "limit",
  optsTitle: "Project, sort, skip and limit",
  resetTitle: "Back to the empty filter",
  open: { label: "Open as a query", title: (t) => `Open this query as ${mongoColl(t)}.find(…) in a new query tab` },
  sent: false,
  total: { est: "Estimated from collection metadata, not counted", tab: "Estimated from collection metadata", count: (c) => `Count the documents this filter matches: one countDocuments on ${c}` },
  noMatch: {},
};

export const ES_TAB: DocTabSpec = {
  nav: "Index",
  views: ["Documents", "Mapping", "Settings"],
  formats: ES_DOCS,
  cards: "JSON",
  icon: "braces",
  bar: "Query for",
  filter: { label: "query", placeholder: '{ "match_all": {} }' },
  opts: [
    { field: "sort", label: "sort", placeholder: '[{ "created_at": "desc" }]' },
    { field: "project", label: "_source", placeholder: '["status", "total"]' },
  ],
  size: "size",
  optsTitle: "Sort, _source and size",
  resetTitle: "Back to match_all",
  open: { label: "Open as a query", title: (t) => `Open this search as POST ${t}/_search in a new query tab` },
  sent: true,
  total: { est: "docs.count from _cat/indices, not counted", tab: "docs.count from _cat/indices, the index's own number. Nothing is counted", count: (c) => `Count the documents this query matches: one _count on ${c}` },
  noMatch: { line: () => "The search ran and found nothing. A term on a keyword field has to match it exactly, case too.", clear: "Clear the query" },
  empty: "A document shows here once something writes to it, and the index refreshes (every second, by default).",
};

export const QD_TAB: DocTabSpec = {
  nav: "Collection",
  views: ["Points", "Info", "Payload index"],
  formats: QD_DOCS,
  cards: "Points",
  icon: "layers",
  bar: "Find points in",
  barClass: "qd-bar",
  filter: { label: "filter", placeholder: '{ "must": [ … ] }' },
  opts: [
    { field: "project", label: "payload", placeholder: '["name", "price"]' },
    { field: "sort", label: "order", placeholder: '{ "key": "price", "direction": "asc" }', className: "qd-order" },
  ],
  size: "limit",
  optsTitle: "Payload, vectors, order and limit",
  resetTitle: "Back to Browse with no filter",
  open: { label: "Open as a request", title: () => "Open this as a request in a new query tab" },
  sent: true,
  total: {
    est: "points_count from GET collections, approximate",
    tab: "points_count from GET collections, approximate. Nothing is counted",
    tilde: true,
    count: (c) => `Count the points this filter matches: one points/count on ${c}, exact off`,
    counted: "points/count with exact off: Qdrant's estimate",
  },
  noMatch: { line: (t) => `The ${qdOf(t).find.mode === "browse" ? "scroll" : "search"} ran and found nothing. A match on a keyword has to be exact, case too.`, clear: "Clear the filter" },
  empty: "A point shows here once something upserts it: PUT collections/<name>/points.",
};
