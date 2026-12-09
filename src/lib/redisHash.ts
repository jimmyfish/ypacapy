import { useStore } from "../store";
import type { Conn, KeyTab } from "../types";
import type { GridEdit } from "./edit";
import { hashWrites, looksBinary } from "./rediscli";

/**
 * A Redis hash's grid edits: its rows are [field, value], and only the value changes. Save writes HSET for the changed
 * values and HDEL for the deleted fields, behind the write guard (the store's writeKey), not SQL in a transaction. A
 * field or value that may hold raw bytes (\xHH) is left to a query tab, where the text can't change them.
 */
export function redisHashEdit(tab: KeyTab, conn: Conn, database: string): GridEdit {
  return {
    target: { engine: "redis", from: tab.key, table: tab.key, cols: [null, "value"], by: { kind: "pk", cols: [0] } },
    connId: conn.id,
    connName: conn.name,
    database,
    tabId: tab.id,
    setIdx: 0,
    onSaved: () => {},
    way: {
      row: "field",
      nulls: false,
      items: false,
      saveTitle: "Write the changes with HSET and HDEL",
      lock: (_, set, r) => (looksBinary(set.rows[r][0]) || looksBinary(set.rows[r][1]) ? "This field may hold raw bytes (shown as \\xHH), so edit it in a query tab." : null),
      save: (base, e) => {
        const w = hashWrites(tab.key, base.rows, e);
        if (typeof w === "string") return Promise.resolve(w);
        return useStore.getState().writeKey(tab.id, w.lines.join("\n"), { help: `It ${w.what} of ${tab.key}, on ${conn.name}.`, label: "Save" });
      },
    },
  };
}
