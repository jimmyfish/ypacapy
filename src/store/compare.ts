import { api, errText } from "../lib/api";
import { dbIsSchema } from "../lib/caps";
import { compareSnapshots, defaultTicks, setObjTick, setTick } from "../lib/compare";
import type { CompareSide, CompareTab, RunOutcome, SchemaSnapshot } from "../types";
import { failed, isKind, runTabTask, uid } from "./kit";
import type { Ctx, State } from "./types";

/** "conn / db / schema" of a side, for the script's head (no database part where the engine has none) */
const sideName = (connName: string, s: CompareSide): string => [connName, s.database, s.schema].filter(Boolean).join(" / ");

/** a compare that failed, as its run's error */
const cmpFailed = (e: unknown): RunOutcome => {
  const o = failed(e);
  return o.kind === "error" ? { ...o, title: "Couldn't compare" } : o;
};

/** Schema compare (T34): a Compare tab on the current session, its two catalog reads (only on Compare and Refresh),
 *  the ticks, and the script into a console. Nothing here runs the script. */
export const compareActions = ({ get, set, patchSession, tabOf, patchTab, markLost, engineOf }: Ctx): Pick<
  State,
  "openCompare" | "setCompareSide" | "swapCompare" | "runCompare" | "setCompareTick" | "setCompareObjTick" | "pickCompare" | "compareToConsole" | "compareOptions"
> => {
  const connName = (id: string) => get().conns.find((c) => c.id === id)?.name ?? "the connection";

  /** a side's connection that no session has open, and no other compare is reading from: its pools go, so a read of
   *  a connection that wasn't open leaves nothing open behind it */
  const closeUnopened = (tabId: string, ids: string[]) => {
    const st = get();
    for (const id of new Set(ids)) {
      if (st.sessions[id]) continue;
      const busy = Object.values(st.sessions).some((s) =>
        s.tabs.some((t) => t.id !== tabId && isKind(t, "compare") && t.run.status === "running" && (t.to.connId === id || t.from?.connId === id)),
      );
      if (!busy) void api.closeConnection(id).catch(() => {});
    }
  };

  /** a side changed: the compare before it doesn't hold, and a read under way drops its answer when it lands */
  const cleared: Partial<CompareTab> = { result: undefined, ticked: undefined, picked: undefined, names: undefined, run: { status: "idle" } };

  return {
    openCompare(schema) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const database = s.database;
      // the open one comes forward as it is, From and all
      const hit = s.tabs.find((t) => t.kind === "compare" && t.to.connId === id && t.to.database === database && t.to.schema === schema);
      if (hit) {
        patchSession(id, () => ({ activeTabId: hit.id }));
        return;
      }
      // nothing reads until From is picked and Compare is pressed
      const t: CompareTab = { id: uid(), kind: "compare", to: { connId: id, database, schema }, from: null, run: { status: "idle" } };
      patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
    },

    setCompareSide(tabId, side, v) {
      const tab = tabOf(tabId, "compare");
      if (!tab || (side === "to" && !v)) return;
      if (side === "to") patchTab(tabId, "compare", { ...cleared, to: v! });
      else patchTab(tabId, "compare", { ...cleared, from: v });
    },

    swapCompare(tabId) {
      const tab = tabOf(tabId, "compare");
      if (!tab?.from) return;
      patchTab(tabId, "compare", { ...cleared, to: tab.from, from: tab.to });
    },

    async runCompare(tabId) {
      const tab = tabOf(tabId, "compare");
      if (!tab?.from) return;
      const { from, to } = tab;
      await runTabTask(
        { tabOf, patchTab, markLost },
        {
          tabId,
          kind: "compare",
          text: `Compare ${to.schema}`,
          onError: cmpFailed,
          async run() {
            const read = (s: CompareSide) => api.schemaSnapshot(s.connId, s.database, s.schema);
            const [f, t] = await Promise.allSettled([read(from), read(to)]);
            closeUnopened(tabId, [from.connId, to.connId]);
            // each side's error says whose it is
            const errs: string[] = [];
            const fail = (r: PromiseSettledResult<SchemaSnapshot>, s: CompareSide, which: string) => {
              if (r.status === "fulfilled") return;
              markLost(s.connId, r.reason);
              errs.push(`${which} (${connName(s.connId)}): ${errText(r.reason)}`);
            };
            fail(f, from, "From");
            fail(t, to, "To");
            if (f.status !== "fulfilled" || t.status !== "fulfilled") throw errs.join("\n");
            const names = { from: sideName(connName(from.connId), from), to: sideName(connName(to.connId), to) };
            const engine = engineOf(to.connId) ?? engineOf(from.connId);
            if (!engine) throw new Error("The connection is gone.");
            // the script changes To, so it names To's schema, in From's DDL too
            const result = compareSnapshots(engine, to.schema, f.value, t.value, names, from.schema);
            const first = result.objects[0];
            return { result, names, ticked: [...defaultTicks(result)], picked: first && `${first.kind}:${first.name}` };
          },
          apply: (patch) => patch,
        },
      );
    },

    setCompareTick(tabId, id, on) {
      const tab = tabOf(tabId, "compare");
      if (!tab?.result) return;
      patchTab(tabId, "compare", { ticked: [...setTick(tab.result, new Set(tab.ticked ?? []), id, on)] });
    },

    setCompareObjTick(tabId, ids, on) {
      const tab = tabOf(tabId, "compare");
      if (!tab?.result) return;
      patchTab(tabId, "compare", { ticked: [...setObjTick(tab.result, new Set(tab.ticked ?? []), ids, on)] });
    },

    pickCompare(tabId, key) {
      if (tabOf(tabId, "compare")) patchTab(tabId, "compare", { picked: key });
    },

    async compareToConsole(tabId, text) {
      const tab = tabOf(tabId, "compare");
      if (!tab) return;
      const { connId, schema } = tab.to;
      // where a database is the schema (MySQL-likes), the schema compared is the one
      const database = dbIsSchema(engineOf(connId)) ? schema : tab.to.database;
      // To's session comes forward, opened first when it isn't; one already open just comes forward
      await get().openConn(connId);
      const s = get().sessions[connId];
      if (!s) return;
      set({ view: "conn", currentId: connId });
      // the script is for To's database: a session on another one switches to it. MySQL's too: SHOW CREATE names no
      // database, so a new table would go to the session's
      if (s.status === "open" && database && s.database !== database) await get().setDatabase(database);
      // a new query tab with the script in it; nothing runs
      get().newQueryTab(text);
    },

    async compareOptions(connId, database) {
      const s = get().sessions[connId];
      // the open session's own word when it's on that database; else open_connection's (a pool per connection and
      // database: an open session's stays as it is)
      if (s?.status === "open" && s.info && (database === undefined || database === s.database)) return { databases: s.info.databases, schemas: s.info.schemas };
      try {
        const info = await api.openConnection(connId, database);
        return { databases: info.databases, schemas: info.schemas };
      } finally {
        closeUnopened("", [connId]);
      }
    },
  };
};
