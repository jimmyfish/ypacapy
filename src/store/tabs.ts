import { api } from "../lib/api";
import { diagramKey } from "../lib/diagramTab";
import type { Tab } from "../types";
import { tabLoss, tabUnsaved } from "./kit";
import { tabName, tabPinNote, tabSubject } from "./tabKinds";
import type { AskEffect, Ctx, State } from "./types";

/** The tabs bar's actions: focus, close (asking first when something would be lost), pin and move. */
export const tabActions = ({ get, patchSession, sessionOfTab, dropTabs }: Ctx): Pick<State, "setActiveTab" | "closeTab" | "closeTabs" | "pinTab" | "moveTab"> => ({
  setActiveTab(tabId) {
    const hit = sessionOfTab(tabId);
    if (hit) patchSession(hit[0], () => ({ activeTabId: tabId }));
  },

  closeTab(tabId, force) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, , tab] = hit;
    // a pinned tab stays open, ⌘W included, until it is unpinned
    if (tab.pinned) {
      get().showToast("Unpin the tab to close it");
      return;
    }
    const loss = force ? null : tabLoss(tab, { edits: get().edits, colEdits: get().colEdits, diagrams: get().sessions[id]?.diagrams });
    if (loss?.kind === "query" && tab.kind === "query") {
      get().openModal({
        kind: "confirm",
        title: `Close ${tab.title}?`,
        message: tab.savedId ? "You lose its changes since the last save." : "Its text isn't saved anywhere. Close it and it's gone.",
        confirmLabel: "Close",
        icon: "square-code",
        actionIcon: "x",
        subject: tabSubject(tab),
        onConfirm: () => get().closeTab(tabId, true),
      });
      return;
    }
    if (loss?.kind === "diagram" && tab.kind === "diagram") {
      const saved = get().sessions[id]?.diagrams?.[diagramKey(tab)];
      get().openModal({
        kind: "confirm",
        title: `Close ${tabName(tab)}?`,
        message: saved ? "You lose its changes since the last save. Show diagram brings back the saved one." : "Its tables and layout aren't saved anywhere. Close it and they're gone.",
        confirmLabel: "Close",
        icon: "network",
        actionIcon: "x",
        subject: { ...tabSubject(tab), meta: `${get().conns.find((c) => c.id === id)?.name ?? ""} · ${tab.tables.length} table${tab.tables.length === 1 ? "" : "s"} drawn` },
        onConfirm: () => get().closeTab(tabId, true),
        alt: {
          label: "Save and close",
          icon: "save",
          run: () => {
            get().saveDiagram(tabId);
            get().closeTab(tabId, true);
          },
        },
      });
      return;
    }
    if (loss?.kind === "value") {
      get().openModal({
        kind: "confirm",
        title: `Close ${tabName(tab)}?`,
        message: "You lose your unsaved edit to its value.",
        confirmLabel: "Close",
        icon: tabSubject(tab).icon,
        actionIcon: "x",
        subject: { ...tabSubject(tab), meta: "unsaved edit" },
        onConfirm: () => get().closeTab(tabId, true),
      });
      return;
    }
    if (loss?.kind === "changes") {
      const { rows: rowsPending, cols: colsPending } = loss;
      const pending = rowsPending + colsPending;
      get().openModal({
        kind: "confirm",
        title: `Close ${tabName(tab)}?`,
        message: `You lose ${pending} unsaved change${pending === 1 ? "" : "s"}${!colsPending ? " to its rows" : !rowsPending ? " to its columns" : ""}.`,
        confirmLabel: "Close",
        icon: tabSubject(tab).icon,
        actionIcon: "x",
        subject: { ...tabSubject(tab), meta: `${pending} unsaved change${pending === 1 ? "" : "s"}` },
        onConfirm: () => get().closeTab(tabId, true),
      });
      return;
    }
    if (tab.run.status === "running") void api.cancelQuery(tab.run.runId);
    // a plan still running (an ANALYZE times the statement for real) stops with its tab too
    if (tab.kind === "query" && tab.plan?.status === "running") void api.cancelQuery(tab.plan.runId);
    // the tab leaves its session, and what was kept for it (edits, a query's Reads and its pages' row counts) goes
    // with it, in one change
    dropTabs([tabId], (st) => {
      const s = st.sessions[id];
      if (!s) return {};
      const i = s.tabs.findIndex((t) => t.id === tabId);
      const tabs = s.tabs.filter((t) => t.id !== tabId);
      const activeTabId = s.activeTabId === tabId ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? null) : s.activeTabId;
      return { sessions: { ...st.sessions, [id]: { ...s, tabs, activeTabId } } };
    });
  },

  closeTabs(ids, focus) {
    const closing = ids.flatMap((tabId) => {
      const hit = sessionOfTab(tabId);
      return hit && !hit[2].pinned ? [hit] : [];
    });
    if (!closing.length) return;
    const unsaved = closing.filter(([id, , tab]) => tabUnsaved(tab, { edits: get().edits, colEdits: get().colEdits, diagrams: get().sessions[id]?.diagrams }));
    const go = () => {
      const live = closing.flatMap(([, , tab]) => {
        const hit = sessionOfTab(tab.id);
        return hit && !hit[2].pinned ? [hit] : [];
      });
      const dropIds = new Set<string>();
      for (const [, , tab] of live) {
        if (dropIds.has(tab.id)) continue;
        dropIds.add(tab.id);
        if (tab.run.status === "running") void api.cancelQuery(tab.run.runId);
        if (tab.kind === "query" && tab.plan?.status === "running") void api.cancelQuery(tab.plan.runId);
      }
      const bySession = new Set(live.map(([id]) => id));
      if (focus) {
        const f = sessionOfTab(focus);
        if (f) bySession.add(f[0]);
      }
      if (!bySession.size) return;
      dropTabs([...dropIds], (st) => {
        const sessions = { ...st.sessions };
        for (const id of bySession) {
          const s = sessions[id];
          if (!s) continue;
          const tabs = s.tabs.filter((t) => !dropIds.has(t.id));
          let activeTabId = s.activeTabId;
          if (focus && tabs.some((t) => t.id === focus)) {
            activeTabId = focus;
          } else if (activeTabId && dropIds.has(activeTabId)) {
            const i = s.tabs.findIndex((t) => t.id === activeTabId);
            activeTabId = tabs[Math.min(i, tabs.length - 1)]?.id ?? null;
          }
          sessions[id] = { ...s, tabs, activeTabId };
        }
        return { sessions };
      });
    };
    if (!unsaved.length) return go();
    const n = closing.length;
    const m = unsaved.length;
    // one unsaved tab: its card; more: a line each
    const one = m === 1 ? unsaved[0][2] : undefined;
    get().openModal({
      kind: "confirm",
      title: `Close ${n} tab${n === 1 ? "" : "s"}?`,
      message:
        n === 1
          ? "It has unsaved changes. Close it and they're gone."
          : m === 1
            ? "One of them has unsaved changes. Close it and they're gone."
            : `${m === n ? (n === 2 ? "Both" : "All") : m} of them have unsaved changes. Close them and those changes are gone.`,
      confirmLabel: n === 1 ? "Close" : `Close ${n}`,
      icon: one ? tabSubject(one).icon : "x",
      actionIcon: "x",
      ...(one
        ? { subject: { ...tabSubject(one), meta: "Unsaved changes", mono: false } }
        : { effects: unsaved.map(([, , t]): AskEffect => ["off", tabSubject(t).icon ?? "x", tabSubject(t).name, "loses its unsaved changes"]) }),
      onConfirm: go,
    });
  },

  pinTab(tabId, on) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    patchSession(hit[0], (s) => {
      const tab = s.tabs.find((t) => t.id === tabId);
      // a diagram is never pinned: once saved, Show diagram reopens it as saved. Nor are sizes, DDL or compare: Show
      // sizes, Show DDL and Compare with… open them again (tabPinNote)
      if (!tab || tabPinNote(tab) !== undefined) return {};
      const rest = s.tabs.filter((t) => t.id !== tabId);
      const at = rest.filter((t) => t.pinned).length;
      // tabPinNote said it pins, so it is a query, table or key tab (a switch can't narrow the type)
      const moved = { ...tab, pinned: on || undefined } as Tab;
      return { tabs: [...rest.slice(0, at), moved, ...rest.slice(at)] };
    });
  },

  moveTab(tabId, to) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    patchSession(hit[0], (s) => {
      const from = s.tabs.findIndex((t) => t.id === tabId);
      if (from < 0) return {};
      const tab = s.tabs[from];
      const rest = s.tabs.filter((t) => t.id !== tabId);
      const pins = rest.filter((t) => t.pinned).length;
      const at = tab.pinned ? Math.min(Math.max(to, 0), pins) : Math.min(Math.max(to, pins), rest.length);
      if (at === from) return {};
      return { tabs: [...rest.slice(0, at), tab, ...rest.slice(at)] };
    });
  },
});
