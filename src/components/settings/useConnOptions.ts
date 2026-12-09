import { useEffect, useRef, useState } from "react";
import { useStore } from "../../store";
import { errText } from "../../lib/api";
import type { Conn } from "../../types";
import { optionsOf, savedOptions, type ConnOptions } from "../../lib/connDraft";

/** Settings › Connection: saves the open connection as its fields change, one save after another. */
function useConnSave(id: string) {
  const chain = useRef(Promise.resolve());
  const [err, setErr] = useState("");
  /** reconnect: a live session reconnects once it's saved, to pick the change up */
  const save = (patch: Partial<Conn>, opts: { reconnect?: boolean; failed?: () => void } = {}) => {
    chain.current = chain.current.then(async () => {
      const st = useStore.getState();
      const cur = st.conns.find((c) => c.id === id);
      if (!cur) return;
      try {
        // null keeps the keychain password as it is
        await st.saveConn({ ...cur, ...patch }, null, { reconnect: opts.reconnect });
        setErr("");
      } catch (e) {
        setErr(errText(e));
        opts.failed?.();
      }
    });
  };
  return [save, err] as const;
}

/** Settings › Connection: the Options rows of the open connection, saved as they change. A number saves once typing
 *  pauses (and when the pane closes); a save that fails (Strict still locked) puts back what is saved. */
export function useConnOptions(conn: Conn) {
  const [save, err] = useConnSave(conn.id);
  const [opts, setOpts] = useState(() => optionsOf(conn, conn.engine, conn.level));
  const now = useRef(opts);
  // what was sent last: a save sends what changed since
  const sent = useRef(opts);
  const send = useRef(() => {});
  send.current = () => {
    const next = now.current;
    const was = savedOptions(sent.current, conn.engine);
    const is = savedOptions(next, conn.engine);
    const patch = Object.fromEntries(Object.entries(is).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof Conn]))) as Partial<Conn>;
    if (!Object.keys(patch).length) return;
    sent.current = next;
    // the heartbeat and the consistency are read when the connection opens: a live one reconnects to pick them up
    save(patch, { reconnect: "heartbeat" in patch || "consistency" in patch, failed: revert });
  };
  const revert = () => {
    const c = useStore.getState().conns.find((x) => x.id === conn.id);
    if (!c) return;
    const o = optionsOf(c, c.engine, c.level);
    now.current = sent.current = o;
    setOpts(o);
  };
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(typing.current);
      send.current();
    },
    [],
  );
  const onChange = (patch: Partial<ConnOptions>) => {
    now.current = { ...now.current, ...patch };
    setOpts(now.current);
    clearTimeout(typing.current);
    if ("rowLimit" in patch || "statementTimeout" in patch) typing.current = setTimeout(() => send.current(), 500);
    else send.current();
  };
  return { opts, onChange, err };
}
