import type { Tab } from "../types";
import type { Family } from "../lib/engines";
import { Braces, Columns3, FileCode, HardDrive, Key, Layers, Network, SquareCode, Table2, type IconProps, type IconType } from "./Icon";

/** a table tab's icon, by what its engine's tables hold: documents, points, or rows */
const TAB_ICONS: Record<Family, IconType> = { sql: Table2, redis: Table2, mongo: Braces, es: Braces, qd: Layers };

/** A tab's icon by its kind (a table's by its engine's family), as the tabs bar and quick open draw it */
export function TabKindIcon({ tab, family, ...props }: IconProps & { tab: Tab; family: Family }) {
  switch (tab.kind) {
    case "query":
      return <SquareCode {...props} />;
    case "key":
      return <Key {...props} />;
    case "diagram":
      return <Network {...props} />;
    case "sizes":
      return <HardDrive {...props} />;
    case "ddl":
      return <FileCode {...props} />;
    case "compare":
      return <Columns3 {...props} />;
    case "table": {
      const I = TAB_ICONS[family];
      return <I {...props} />;
    }
  }
}
