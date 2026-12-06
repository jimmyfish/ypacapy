import { api } from "../lib/api";
import { changeCount } from "../lib/alter";
import { forgetPages } from "../lib/tabPages";
import { diagramChanged, diagramKey } from "../lib/diagramTab";
import type { Tab } from "../types";
import { isDirty, tabSubject } from "./kit";
import type { AskEffect, Ctx, State } from "./types";

/** The tabs bar's actions: focus, close (asking first when something would be lost), pin and move. */
export const tabActions = ({ get, patchSession, sessionOfTab, pendingIn, dropEdits }: Ctx): Pick<State, "setActiveTab" | "closeTab" | "closeTabs" | "pinTab" | "moveTab"> => ({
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
    if (!force && tab.kind === "query" && isDirty(tab)) {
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
    if (!force && tab.kind === "diagram" && diagramChanged(tab, get().sessions[id]?.diagrams?.[diagramKey(tab)])) {
      const saved = get().sessions[id]?.diagrams?.[diagramKey(tab)];
      get().openModal({
        kind: "confirm",
        title: `Close ${tab.origin ?? tab.schema}?`,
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
    const rowsPending = pendingIn(tabId);
    const colsPending = changeCount(get().colEdits[tabId] ?? []);
    const pending = rowsPending + colsPending;
    if (!force && pending) {
      get().openModal({
        kind: "confirm",
        title: `Close ${tab.kind === "query" ? tab.title : tab.kind === "key" ? tab.key : tab.kind === "table" ? tab.table : (tab.origin ?? tab.schema)}?`,
        message: `You lose ${pending} unsaved change${pending === 1 ? "" : "s"}${!colsPending ? " to its rows" : !rowsPending ? " to its columns" : ""}.`,
        confirmLabel: "Close",
        icon: tabSubject(tab).icon,
        actionIcon: "x",
        subject: { ...tabSubject(tab), meta: `${pending} unsaved change${pending === 1 ? "" : "s"}` },
        onConfirm: () => get().closeTab(tabId, true),
      });
      return;
    }
    dropEdits(tabId);
    get().setColEdits(tabId, null);
    if (tab.run.status === "running" && tab.run.runId) void api.cancelQuery(tab.run.runId);
    forgetPages([tabId]);
    patchSession(id, (s) => {
      const i = s.tabs.findIndex((t) => t.id === tabId);
      const tabs = s.tabs.filter((t) => t.id !== tabId);
      const activeTabId = s.activeTabId === tabId ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? null) : s.activeTabId;
      return { tabs, activeTabId };
    });
  },

  closeTabs(ids, focus) {
    const closing = ids.flatMap((tabId) => {
      const hit = sessionOfTab(tabId);
      return hit && !hit[2].pinned ? [hit] : [];
    });
    if (!closing.length) return;
    const unsaved = closing.filter(([id, , tab]) =>
      (tab.kind === "query" && isDirty(tab)) ||
      (tab.kind === "diagram" && diagramChanged(tab, get().sessions[id]?.diagrams?.[diagramKey(tab)])) ||
      pendingIn(tab.id) + changeCount(get().colEdits[tab.id] ?? []) > 0,
    );
    const go = () => {
      for (const [, , tab] of closing) get().closeTab(tab.id, true);
      if (focus) get().setActiveTab(focus);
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
      if (!tab) return {};
      const rest = s.tabs.filter((t) => t.id !== tabId);
      const at = rest.filter((t) => t.pinned).length;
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
