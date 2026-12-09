import type { ReactNode } from "react";
import type { Family } from "../lib/engines";
import type { TableTab } from "../types";
import { SchemaSide } from "./SchemaSide";
import { RedisSide } from "./RedisSide";
import { EsSide, QdSide } from "./RestSide";
import { TablePane } from "./TablePane";
import { CollectionPane } from "./CollectionPane";
import { IndexPane } from "./IndexPane";
import { QCollectionPane } from "./QCollectionPane";
import { mongoBody, redisBody, restBody, type DoneView } from "./QueryBodies";

/** What an engine family draws its own way: its screens, where lib/engines.ts's FamilySpec holds its words. */
export interface FamilyUi {
  /** its sidebar tree: the schema, Redis's keys, Elasticsearch's indices, Qdrant's collections */
  Side: () => React.JSX.Element | null;
  /** its table-like tab: a table, a collection, an index, a Qdrant collection */
  Pane: (p: { tab: TableTab }) => React.JSX.Element | null;
  /** its own view of a done query run, before the shared table (a REST response, a Redis reply, MongoDB's
   *  documents), which gives undefined to leave the rest to the table; null: the table alone */
  ownBody: ((v: DoneView) => ReactNode) | null;
}

/**
 * Each family's screens, one row per family. Sidebar picks its tree here (each tree is its own file, so nothing here
 * reads Sidebar.tsx back), App its table tab, QueryResults its run's own view.
 */
export const FAMILY_UI: Record<Family, FamilyUi> = {
  sql: { Side: SchemaSide, Pane: TablePane, ownBody: null },
  mongo: { Side: SchemaSide, Pane: CollectionPane, ownBody: mongoBody },
  redis: { Side: RedisSide, Pane: TablePane, ownBody: redisBody },
  es: { Side: EsSide, Pane: IndexPane, ownBody: restBody },
  qd: { Side: QdSide, Pane: QCollectionPane, ownBody: restBody },
};
