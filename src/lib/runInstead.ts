import { useStore } from "../store";
import type { QueryTab } from "../types";

/**
 * A command offered under a run (a fix for the failed line, DynamoDB's Query on an index) takes the place of what ran,
 * in the editor too, and runs. `swaps` are [text, with] in the order they're tried: the first text the editor holds is
 * replaced; none, and the editor stays as it is. The person pressed it; nothing runs on its own.
 */
export function runInstead(tab: QueryTab, cmd: string, swaps: (readonly [string, string])[]) {
  const st = useStore.getState();
  const hit = swaps.find(([text]) => text && tab.sql.includes(text));
  st.updateTab(tab.id, "query", { sql: hit ? tab.sql.replace(hit[0], hit[1]) : tab.sql });
  void st.run(tab.id, { sql: cmd });
}
