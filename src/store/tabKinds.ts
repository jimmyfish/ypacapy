import type { DdlTab, Tab } from "../types";
import type { AskSubject } from "./types";

/**
 * What each tab kind says about itself: its name, tooltip, where it lives, why it can't be pinned, and how an ask
 * shows it. Each function is a switch with one case per kind and no default, so a new TabKind fails typecheck until
 * every one of them handles it.
 */

/** A DDL tab's name: its schema's, or its database's when whole (a database with no name of its own: the schema's) */
export const ddlName = (t: DdlTab): string => `${(t.whole && t.database) || t.schema} DDL`;

/** A tab's name on its tab and in its asks */
export function tabName(t: Tab): string {
  switch (t.kind) {
    case "query":
      return t.title;
    case "key":
      return t.key;
    case "table":
      return t.table;
    case "sizes":
      return `${t.schema} sizes`;
    case "ddl":
      return ddlName(t);
    case "compare":
      return `Compare ${t.to.schema}`;
    case "diagram":
      return t.origin ?? t.schema;
  }
}

/** A tab's tooltip on the tabs bar, and its label in the task manager */
export function tabTitle(t: Tab): string {
  switch (t.kind) {
    case "query":
    case "key":
      return tabName(t);
    case "table":
      return t.schema ? `${t.schema}.${t.table}` : t.table;
    case "diagram":
      return `Diagram of ${t.origin ? `${t.schema}.${t.origin}` : t.schema}`;
    case "sizes":
      return `Sizes of ${t.schema}`;
    case "ddl":
      return `DDL of ${t.whole ? t.database || t.schema : t.schema}`;
    case "compare":
      return `Compare ${t.to.schema}`;
  }
}

/** a saved query's folder, "Not saved", or the schema a table, diagram, sizes or DDL tab is in (a whole database's
 *  DDL: the database) */
export function tabWhere(t: Tab): string {
  switch (t.kind) {
    case "query":
      return t.savedId ? `Saved queries${t.savedFolder ? ` / ${t.savedFolder}` : ""}` : "Not saved";
    case "table":
    case "diagram":
    case "sizes":
      return t.schema;
    case "ddl":
      return t.whole ? t.database || t.schema : t.schema;
    case "compare":
      return t.to.schema;
    case "key":
      return "";
  }
}

/** Why the tab can't be pinned; undefined: it can. A diagram, once saved, reopens as saved; sizes, DDL and compare open again. */
export function tabPinNote(t: Tab): string | undefined {
  switch (t.kind) {
    case "query":
    case "table":
    case "key":
      return undefined;
    case "diagram":
      return "Diagrams are not pinned. Once saved, Show diagram reopens this one as saved.";
    case "sizes":
      return "Sizes tabs aren't pinned. Show sizes reads them again.";
    case "ddl":
      return "DDL tabs aren't pinned. Show DDL reads them again.";
    case "compare":
      return "Compare tabs aren't pinned.";
  }
}

/** A tab as an ask shows it: its icon, its name, and where it lives (a query's first line, a saved query's folder) */
export function tabSubject(tab: Tab): AskSubject {
  switch (tab.kind) {
    case "query": {
      if (tab.savedId) return { icon: "square-code", name: tab.title, meta: `Saved queries${tab.savedFolder ? ` / ${tab.savedFolder}` : ""}` };
      const first = tab.sql
        .split("\n")
        .map((l) => l.trim())
        .find(Boolean);
      return { icon: "square-code", name: tab.title, ...(first ? { meta: first, mono: true } : {}) };
    }
    case "table":
      return { icon: "table-2", name: tab.schema ? `${tab.schema}.${tab.table}` : tab.table };
    case "key":
      return { icon: "key", name: tab.key };
    case "sizes":
      return { icon: "hard-drive", name: `${tab.schema} sizes` };
    // nothing unsaved, so no ask names it on its own; the asks' icons have no file-code
    case "ddl":
      return { icon: "square-code", name: ddlName(tab) };
    case "compare":
      return { icon: "square-code", name: `Compare ${tab.to.schema}` };
    case "diagram":
      return { icon: "network", name: tab.origin ?? tab.schema };
  }
}
