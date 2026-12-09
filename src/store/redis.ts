import { api, errText } from "../lib/api";
import { family } from "../lib/engines";
import { keysToScan, redisType } from "../lib/rediscli";
import type { Ask, Engine, KeyTab } from "../types";
import { failed, isKind, readDone, uid } from "./kit";
import type { TreeReads } from "./families";
import type { AskAlt, Ctx, State } from "./types";

/** Redis: the tree's keys (SCAN), a key in its own tab read a page at a time, and SCAN in place of KEYS. */

/** the latest SCAN read per connection; an answer to an older one is dropped */
const scanTokens = new Map<string, string>();

/** A closed connection's SCAN token goes: an answer still out is dropped, as one to an older read is */
export const forgetScan = (connId: string) => scanTokens.delete(connId);

/** Redis' tree: its keys, read again from the start with the pattern it had */
export const redisTree = ({ get }: Ctx): TreeReads => ({
  loaded: (s) => !!s.keys && s.keys.state !== "error",
  load: (id) => void get().scanKeys({ connId: id }),
});

/** The guard asked about a run with KEYS: SCAN reads the same keys a batch at a time and never holds the server.
 *  The ask's second way on, which runs the SCAN text; undefined when there's no KEYS to change. */
export function scanInstead(engine: Engine | undefined, ask: Ask, sql: string, run: (scan: string) => void): AskAlt | undefined {
  const scan = family(engine).family === "redis" && ask.ops?.includes("KEYS") ? keysToScan(sql) : null;
  return scan ? { label: "Use SCAN instead", icon: "search", run: () => run(scan) } : undefined;
}

export const redisActions = ({ get, patchSession, sessionOfTab, tabOf, patchTab, askDiscard, dropEdits, markLost }: Ctx): Pick<State, "scanKeys" | "openKey" | "readKey"> => ({
  async scanKeys(opts = {}) {
    const id = opts.connId ?? get().currentId;
    if (!id) return;
    const s = get().sessions[id];
    if (!s) return;
    const more = !!opts.more && !!s.keys && s.keys.cursor !== "0";
    const pattern = opts.pattern ?? s.keys?.pattern ?? "";
    const prev = more && s.keys ? s.keys : { keys: [], cursor: "0", total: s.keys?.total ?? 0, readAt: 0 };
    const token = uid();
    scanTokens.set(id, token);
    patchSession(id, () => ({ keys: { ...prev, pattern, state: "loading", error: undefined } }));
    try {
      const page = await api.redisScan(id, more ? prev.cursor : "0", pattern || undefined);
      // a newer read (Refresh, another pattern) started meanwhile: that one wins
      if (scanTokens.get(id) !== token || !get().sessions[id]) return;
      const seen = new Set(prev.keys.map((k) => k.key));
      const keys = [...prev.keys, ...page.keys.filter((k) => !seen.has(k.key))];
      patchSession(id, () => ({ keys: { state: "loaded", keys, cursor: page.cursor, total: page.total, pattern, readAt: Date.now() } }));
    } catch (e) {
      markLost(id, e);
      if (scanTokens.get(id) !== token) return;
      patchSession(id, () => ({ keys: { ...prev, pattern, state: "error", error: errText(e) } }));
    }
  },

  openKey(key) {
    const id = get().currentId;
    if (!id) return;
    const s = get().sessions[id];
    const hit = s.tabs.find((t) => t.kind === "key" && t.key === key);
    if (hit) {
      patchSession(id, () => ({ activeTabId: hit.id }));
      return;
    }
    const t: KeyTab = { id: uid(), kind: "key", key, pattern: "", starts: [""], page: 0, run: { status: "idle" } };
    patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
    void get().readKey(t.id);
  },

  async readKey(tabId, opts = {}) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [connId, , tab] = hit;
    if (!isKind(tab, "key") || tab.run.status === "running") return;
    // a hash's unsaved changes are on this page's rows: ask before reading over them
    if (!opts.discard && askDiscard(tabId, () => void get().readKey(tabId, { ...opts, discard: true }))) return;
    dropEdits(tabId);
    const page = Math.max(0, Math.min(opts.page ?? 0, tab.starts.length - 1));
    const start = tab.starts[page] ?? "";
    const runId = uid();
    patchTab(tabId, "key", { page, run: { status: "running", runId, startedAt: Date.now(), text: tab.key } });
    // where the page starts, in the terms of the key's type (the type the page before had)
    const how = redisType(tab.data?.type)?.start ?? "cursor";
    const at = !start ? {} : how === "offset" ? { offset: Number(start) } : how === "after" ? { after: start } : { cursor: start };
    try {
      const data = await api.redisKey({ runId, connId, key: tab.key, pattern: tab.pattern || undefined, ascending: !!tab.ascending, ...at });
      const now = tabOf(tabId, "key");
      if (now?.run.runId !== runId) return;
      // the next page's start, kept so Previous can go back
      const starts = [...now.starts.slice(0, page + 1), ...(data.next !== null ? [data.next] : [])];
      patchTab(tabId, "key", { data, starts, run: { status: "done", runId, outcome: readDone(data.ms) } });
    } catch (e) {
      markLost(connId, e);
      if (tabOf(tabId, "key")?.run.runId === runId) patchTab(tabId, "key", { run: { status: "done", runId, outcome: failed(e) } });
    }
  },
});
