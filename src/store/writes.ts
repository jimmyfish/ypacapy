import { api, errText } from "../lib/api";
import { family } from "../lib/engines";
import { lostRun, type Approval, type RunOutcome } from "../types";
import { askGuard, failed, lostRunLink, uid } from "./kit";
import type { Ctx, State, WriteWhat } from "./types";

/** The writes ypacapy builds for you (a document's, a key's, a REST engine's), each through the write guard. */
export const writeActions = ({ get, patchSession, sessionOfTab, engineOf, loadRestTree }: Ctx): Pick<State, "applyEdits" | "restWrite" | "writeDoc" | "deleteKey" | "writeKey"> => {
  /**
   * A write ypacapy makes for you (a document's or a key's save, a point's delete, a payload index), through the
   * write guard: when it asks, the ask opens and the write runs again with the approval. The run's outcome when it
   * ran; a string saying why not; undefined when the ask was cancelled (what was being edited stays open).
   */
  const guardedWrite = async (connId: string, req: { sql: string; label: string; database?: string; schema?: string }, what: WriteWhat, approval?: Approval): Promise<Extract<RunOutcome, { kind: "done" }> | string | undefined> => {
    const conn = get().conns.find((c) => c.id === connId);
    if (!conn) return "The connection is gone";
    const out = await api.runQuery({ runId: uid(), connId, approval, history: true, ...req }).catch(failed);
    if (out.kind === "ask")
      return new Promise((resolve) =>
        askGuard(get, out, conn.name, (a) => void guardedWrite(connId, req, what, a).then(resolve), { write: { ...what, cmd: req.sql }, onCancel: () => resolve(undefined) }),
      );
    if (out.kind === "error") {
      if (lostRun(out)) patchSession(connId, lostRunLink);
      return [out.title, out.message].filter(Boolean).join(". ");
    }
    if (out.kind === "cancelled") return out.timeout ? `Stopped by the ${family(conn.engine).timeout} timeout` : "Cancelled";
    if (get().side === "history") void get().loadHistory();
    return out;
  };
  return {
    /** a grid's edits, a table's ALTERs, a CSV import (see State.applyEdits) */
    async applyEdits(connId, req) {
      const out = await api
        .applyEdits({ connId, ...req })
        .catch((e): Awaited<ReturnType<typeof api.applyEdits>> => ({ kind: "error", title: errText(e), says: null, message: errText(e), hint: null, ms: 0 }));
      if (out.kind === "error" && lostRun(out)) patchSession(connId, lostRunLink);
      return out;
    },
    async restWrite(connId, cmd, what) {
      const out = await guardedWrite(connId, { sql: cmd, label: what.label }, what);
      if (typeof out !== "object") return out;
      const rest = family(engineOf(connId)).rest;
      if (out.ddl && rest) loadRestTree(connId, rest);
      return null;
    },

    async writeDoc(tabId, cmd, what) {
      const hit = sessionOfTab(tabId);
      if (!hit) return "The tab is gone";
      const [connId, , tab] = hit;
      if (tab.kind !== "table") return "Not a collection";
      const out = await guardedWrite(connId, { sql: cmd, database: tab.schema, label: `${tab.table} · Save` }, what);
      if (typeof out !== "object") return out;
      // an insert lands where the server puts it, often not on this page: say it happened
      if (/\.insertOne\(/.test(cmd)) get().showToast(out.messages[0]?.text ?? "Inserted 1 document");
      const now = sessionOfTab(tabId)?.[2];
      void get().readTable(tabId, { offset: now?.kind === "table" ? now.offset : 0, discard: true });
      return null;
    },

    async deleteKey(key, cmd, approval) {
      const connId = get().currentId;
      const s = connId ? get().sessions[connId] : undefined;
      const conn = get().conns.find((c) => c.id === connId);
      if (!connId || !s || !conn) return;
      const out = await guardedWrite(connId, { sql: cmd, database: s.database, schema: s.schema, label: `${key} · Delete` }, { help: `It deletes ${key} from ${conn.name}.`, label: "Delete" }, approval);
      if (out === undefined) return;
      if (typeof out === "string") return get().showToast(out);
      patchSession(connId, (x) => (x.keys ? { keys: { ...x.keys, keys: x.keys.keys.filter((k) => k.key !== key), total: Math.max(0, x.keys.total - 1) } } : {}));
      for (const t of get().sessions[connId]?.tabs ?? []) if (t.kind === "key" && t.key === key) get().closeTab(t.id, true);
      get().showToast(`Deleted ${key}`);
    },

    async writeKey(tabId, cmd, what) {
      const hit = sessionOfTab(tabId);
      if (!hit) return "The tab is gone";
      const [connId, s, tab] = hit;
      if (tab.kind !== "key") return "Not a key";
      const out = await guardedWrite(connId, { sql: cmd, database: s.database, schema: s.schema, label: `${tab.key} · Save` }, what);
      if (typeof out !== "object") return out;
      await get().readKey(tabId, { page: tab.page, discard: true });
      // the sidebar's timer follows the new TTL
      const now = sessionOfTab(tabId)?.[2];
      const ttlMs = now?.kind === "key" ? now.data?.ttlMs : undefined;
      if (ttlMs !== undefined) patchSession(connId, (x) => (x.keys ? { keys: { ...x.keys, keys: x.keys.keys.map((k) => (k.key === tab.key ? { ...k, ttlMs } : k)) } } : {}));
      return null;
    },
  };
};
