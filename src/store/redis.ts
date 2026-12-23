import { api, errText, listenPrefixProgress } from "../lib/api";
import { family } from "../lib/engines";
import { keysToScan, redisType } from "../lib/rediscli";
import type { Ask, Engine, KeyTab, PrefixOutcome, RedisKeys } from "../types";
import { askGuard, failed, isKind, lostLink, readDone, uid } from "./kit";
import type { TreeReads } from "./families";
import type { AskAlt, Ctx, State } from "./types";

/** Redis: the tree's keys (SCAN), a key in its own tab read a page at a time, and SCAN in place of KEYS. */

/** the latest SCAN read per connection; an answer to an older one is dropped */
const scanTokens = new Map<string, string>();

/** A closed connection's SCAN token goes: an answer still out is dropped, as one to an older read is */
export const forgetScan = (connId: string) => scanTokens.delete(connId);

/** What a SCAN's answer keeps of the keys before it: a folder delete still running, and, reading on, the foot line
 *  of the last one (a read from the start clears that) */
const carried = (k: RedisKeys | undefined, more: boolean): Pick<RedisKeys, "deleting" | "deleted"> => ({ deleting: k?.deleting, deleted: more ? k?.deleted : undefined });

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

export const redisActions = ({ get, patchSession, sessionOfTab, tabOf, patchTab, askDiscard, dropEdits, markLost }: Ctx): Pick<State, "scanKeys" | "openKey" | "readKey" | "deletePrefix" | "stopDeletePrefix"> => ({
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
    patchSession(id, (x) => ({ keys: { ...prev, ...carried(x.keys, more), pattern, state: "loading", error: undefined } }));
    try {
      const page = await api.redisScan(id, more ? prev.cursor : "0", pattern || undefined);
      // a newer read (Refresh, another pattern) started meanwhile: that one wins
      if (scanTokens.get(id) !== token || !get().sessions[id]) return;
      // the keys as they are now, not as they were when it asked: some may have been deleted meanwhile
      const had = get().sessions[id].keys?.keys ?? [];
      const seen = new Set(had.map((k) => k.key));
      const keys = [...had, ...page.keys.filter((k) => !seen.has(k.key))];
      patchSession(id, (x) => ({ keys: { state: "loaded", keys, cursor: page.cursor, total: page.total, pattern, readAt: Date.now(), ...carried(x.keys, more) } }));
    } catch (e) {
      markLost(id, e);
      if (scanTokens.get(id) !== token) return;
      patchSession(id, (x) => ({ keys: { ...prev, keys: x.keys?.keys ?? [], ...carried(x.keys, more), pattern, state: "error", error: errText(e) } }));
    }
  },

  async deletePrefix(prefix, approval, connId = get().currentId) {
    const s = connId ? get().sessions[connId] : undefined;
    const conn = get().conns.find((c) => c.id === connId);
    if (!connId || !s?.keys || !conn || s.keys.deleting) return;
    const known = s.keys.keys.filter((k) => k.key.startsWith(prefix)).map((k) => k.key);
    const runId = uid();
    const setKeys = (f: (k: RedisKeys) => Partial<Pick<RedisKeys, "keys" | "total" | "deleting" | "deleted">>) => patchSession(connId, (x) => (x.keys ? { keys: { ...x.keys, ...f(x.keys) } } : {}));
    // only this run's: a later one's state is left alone
    const ours = (k: RedisKeys) => k.deleting?.runId === runId;
    setKeys(() => ({ deleting: { prefix, runId, gone: 0, pct: 0 }, deleted: undefined }));
    const off = await listenPrefixProgress((p) => {
      if (p.runId !== runId) return;
      // how far through the db's SCAN: never 100 until it's done
      const pct = p.total > 0 ? Math.min(99, Math.round(((p.steps * p.count) / p.total) * 100)) : 0;
      setKeys((k) => (ours(k) ? { deleting: { prefix, runId, gone: p.gone, pct } } : {}));
    });
    let out: PrefixOutcome;
    try {
      out = await api.redisDeletePrefix({ connId, runId, prefix, known, approval: approval ?? null });
    } catch (e) {
      markLost(connId, e);
      setKeys((k) => (ours(k) ? { deleting: undefined, deleted: { prefix, gone: k.deleting?.gone ?? 0, how: "error", error: errText(e) } } : {}));
      return;
    } finally {
      off();
    }
    if (out.kind === "ask") {
      setKeys((k) => (ours(k) ? { deleting: undefined } : {}));
      askGuard(get, out, conn.name, (a) => void get().deletePrefix(prefix, a, connId), {
        write: { help: `It deletes every key under ${prefix} on ${conn.name}.`, label: "Delete all keys", cmd: `UNLINK ${prefix}*` },
      });
      return;
    }
    const done = out;
    const complete = !done.stopped && !done.error;
    if (done.lost) patchSession(connId, (x) => lostLink(x));
    // a complete run took every key under the prefix, read or not; a cut-short one only those it lists
    const listed = new Set(done.deleted);
    const went = (key: string) => (complete ? key.startsWith(prefix) : listed.has(key));
    const before = get().sessions[connId]?.keys?.keys ?? [];
    const removed = before.filter((k) => went(k.key)).length;
    setKeys((k) => ({
      keys: k.keys.filter((x) => !went(x.key)),
      ...(done.total >= 0 ? { total: done.total } : {}),
      deleting: undefined,
      deleted: complete ? undefined : { prefix, gone: done.gone, how: done.error ? "error" : "stopped", ...(done.error ? { error: done.error } : {}) },
    }));
    for (const t of get().sessions[connId]?.tabs ?? []) if (t.kind === "key" && went(t.key)) get().closeTab(t.id, true);
    if (complete) {
      const unread = done.gone - removed;
      get().showToast(`Deleted ${done.gone.toLocaleString()} key${done.gone === 1 ? "" : "s"} under ${prefix}${unread > 0 ? ` (${unread.toLocaleString()} of them the tree hadn't read)` : ""}`);
    }
    if (get().side === "history") void get().loadHistory();
  },

  stopDeletePrefix(id = get().currentId) {
    const run = id ? get().sessions[id]?.keys?.deleting : undefined;
    if (run) void api.cancelQuery(run.runId);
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
