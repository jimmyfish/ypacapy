import "./RedisSide.css";
import { useMemo, useState, type ReactNode } from "react";
import { useCurrent, useStore, type AskEffect } from "../store";
import { clockOf } from "../lib/time";
import { ttlLeft } from "../lib/time";
import type { ScanKey } from "../types";
import { copyText } from "../lib/copyText";
import { readWhole, redisArg } from "../lib/rediscli";
import { RedisType } from "./RedisType";
import { FolderRow, Row, SEP, type MenuItem } from "./SideRow";
import { SideFrame } from "./SideFrame";
import { CircleAlert, CircleStop, Copy, Folder, Info, Key, KeyRound, RefreshCw, SearchX, Shredder, SquareCode, Timer, TimerOff, icoC, ico } from "./Icon";
import { EmptyState, Keys, Obj, QueryChip } from "./EmptyState";

/** Redis: the keys read so far, put into folders on the key separator. A folder's count is of the keys read. */
interface KeyFolder {
  name: string;
  path: string;
  folders: KeyFolder[];
  keys: ScanKey[];
  count: number;
}
function foldKeys(keys: ScanKey[], sep: string): KeyFolder {
  const root: KeyFolder = { name: "", path: "", folders: [], keys: [], count: 0 };
  for (const k of keys) {
    const parts = sep ? k.key.split(sep) : [k.key];
    let at = root;
    at.count++;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join(sep) + sep;
      let f = at.folders.find((x) => x.path === path);
      if (!f) {
        f = { name: parts[i] + sep, path, folders: [], keys: [], count: 0 };
        at.folders.push(f);
      }
      f.count++;
      at = f;
    }
    at.keys.push(k);
  }
  const sort = (f: KeyFolder) => {
    f.folders.sort((a, b) => a.name.localeCompare(b.name));
    f.keys.sort((a, b) => a.key.localeCompare(b.key));
    f.folders.forEach(sort);
  };
  sort(root);
  return root;
}

/**
 * Redis: the connection's database, its keys read with SCAN (never KEYS), about Keys per scan at a time and more
 * only on Scan more. TYPE and PTTL come with each read, so the badges and timers cost nothing more. The filter
 * narrows the keys read so far; Enter scans the database for keys that match it.
 */
export function RedisSide() {
  const { id, conn, session } = useCurrent();
  const [filter, setFilter] = useState("");
  const [ttlOnly, setTtlOnly] = useState(false);
  const st = useStore.getState();
  const keys = session?.keys;
  const sep = conn?.keySep ?? ":";
  const q = filter.trim().toLowerCase();
  const shown = useMemo(() => (keys?.keys ?? []).filter((k) => (!ttlOnly || k.ttlMs >= 0) && (!q || k.key.toLowerCase().includes(q))), [keys, ttlOnly, q]);
  const tree = useMemo(() => foldKeys(shown, sep), [shown, sep]);
  if (!id || !conn || !session) return null;
  const activeTab = session.tabs.find((t) => t.id === session.activeTabId);
  const db = `db${session.database || "0"}`;
  const copy = (text: string) => void copyText(text, text);
  // folders open on a click; a filter or Expiring only opens every one that holds a match
  const opened = (path: string) => !!q || ttlOnly || !!session.expanded[`k/${path}`];
  const read = keys?.readAt ? clockOf(keys.readAt) : "";
  const scanFor = () => {
    const t = filter.trim();
    // a pattern of its own, or the text anywhere in the key
    const pattern = !t ? "" : /[*?[]/.test(t) ? t : `*${t}*`;
    setFilter("");
    void st.scanKeys({ pattern });
  };
  const keyMenu = (k: ScanKey): MenuItem[] => [
    { label: "Open key", icon: <Key {...ico} />, run: () => st.openKey(k.key) },
    { label: "New command on this key", icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`${readWhole(k.type, redisArg(k.key))}\n`, k.key) },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(k.key) },
    { label: "Info", icon: <Info {...ico} />, run: () => st.openModal({ kind: "keyInfo", connId: id, key: k.key }) },
    SEP,
    // asked first, then DEL runs behind the write guard (which asks again on Low and Strict)
    {
      label: "Delete key",
      danger: true,
      icon: <Shredder {...ico} />,
      run: () =>
        st.openModal({
          kind: "confirm",
          title: `Delete ${k.key}?`,
          message: `Capy runs DEL on ${conn.name}, ${db}.`,
          final: true,
          icon: "key",
          subject: { icon: "key", name: k.key, meta: `DEL ${redisArg(k.key)}`, mono: true },
          onConfirm: () => void st.deleteKey(k.key, `DEL ${redisArg(k.key)}`),
        }),
    },
  ];
  // inside a folder a key shows the part after the folder's path; the full key is on hover
  const leaf = (k: ScanKey, indent: number, folder = "") => {
    return (
      <Row key={k.key} indent={indent} current={activeTab?.kind === "key" && activeTab.key === k.key} name={k.key} items={keyMenu(k)}>
        <button type="button" className="row-main" title={k.key} onClick={() => st.openKey(k.key)}>
          <RedisType type={k.type} />
          <span className="name">{folder && k.key.startsWith(folder) ? k.key.slice(folder.length) || k.key : k.key}</span>
          {k.ttlMs >= 0 && (
            <span className="rttl" title={`Expires in ${ttlLeft(k.ttlMs)}, as of the scan at ${read}`}>
              <span className="visually-hidden">Expires in {ttlLeft(k.ttlMs)}</span>
              <Timer {...ico} />
            </span>
          )}
        </button>
      </Row>
    );
  };
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  // asked first, then SCAN MATCH <prefix>* and UNLINK in batches behind the write guard (deletePrefix runs it)
  const askDeletePrefix = (f: KeyFolder) => {
    const all = (keys?.keys ?? []).filter((k) => k.key.startsWith(f.path));
    const n = all.length;
    const subs = new Set<string>();
    for (const k of all) {
      const parts = sep ? k.key.slice(f.path.length).split(sep) : [];
      for (let i = 1; i < parts.length; i++) subs.add(parts.slice(0, i).join(sep));
    }
    const folders = subs.size;
    const partial = !!keys && (keys.cursor !== "0" || !!keys.pattern);
    const count = conn.scanCount && conn.scanCount > 0 ? conn.scanCount : 1000;
    const effects: AskEffect[] = [
      [
        "off",
        "key",
        partial ? `The ${plural(n, "key", "keys")} read so far` : n === 1 ? "The 1 key" : `All ${n.toLocaleString()} keys`,
        `${n === 1 ? "goes" : "go"}${folders ? `, in ${plural(folders, "folder", "folders")}` : ""}`,
      ],
    ];
    if (partial && keys)
      effects.push(["off", "scan-search", `Any other key starting ${f.path}`, `goes too. The tree has read ${keys.keys.length.toLocaleString()} of ${keys.total.toLocaleString()} keys`]);
    effects.push(["keep", "folder", `Keys outside ${f.path}`, "stay"]);
    st.openModal({
      kind: "confirm",
      tone: "danger",
      icon: "folder-minus",
      title: `Delete every key under ${f.path}?`,
      message: `Capy scans ${db} on ${conn.name} for ${f.path}* and deletes what it finds, ${count.toLocaleString()} at a time.`,
      subject: { icon: "folder", name: f.path, meta: `SCAN MATCH ${f.path}*, then UNLINK`, mono: true },
      effects,
      final: true,
      confirmLabel: "Delete all keys",
      onConfirm: () => void st.deletePrefix(f.path),
    });
  };
  const folderMenu = (f: KeyFolder): MenuItem[] => [
    { label: "Copy prefix", icon: <Copy {...ico} />, run: () => copy(f.path) },
    SEP,
    {
      label: "Delete all keys",
      danger: true,
      icon: <Shredder {...ico} />,
      disabled: !!keys?.deleting,
      title: keys?.deleting ? `Wait for ${keys.deleting.prefix} to finish` : undefined,
      run: () => askDeletePrefix(f),
    },
  ];
  const folder = (f: KeyFolder, indent: number): ReactNode => {
    const open = opened(f.path);
    return (
      <div key={f.path}>
        <FolderRow
          indent={indent}
          open={open}
          onToggle={() => st.toggle(`k/${f.path}`)}
          label={f.name}
          icon={<Folder {...icoC("folder")} />}
          count={f.count}
          name={f.path}
          items={folderMenu(f)}
          loading={keys?.deleting?.prefix === f.path}
        />
        {open && (
          <>
            {f.folders.map((x) => folder(x, indent + 16))}
            {f.keys.map((k) => leaf(k, indent + 24, f.path))}
          </>
        )}
      </div>
    );
  };
  const dbOpen = !session.expanded["k/~db"];
  const n = keys?.keys.length ?? 0;
  const expiring = (keys?.keys ?? []).filter((k) => k.ttlMs >= 0).length;
  const more = keys && keys.cursor !== "0";

  return (
    <SideFrame
      title="Keys"
      filter={filter}
      onFilter={setFilter}
      filterPlaceholder="Filter keys"
      filterAria="Filter keys"
      filterHint={{ id: "key-filter-h", text: "Narrows the keys read so far. Enter scans the database for keys that match." }}
      onFilterKeyDown={(e) => e.key === "Enter" && scanFor()}
      tools={
        <button type="button" className="icon-btn icon-btn--outline ttl-only" aria-pressed={ttlOnly} title={ttlOnly ? "Show every key" : "Show only keys that expire"} aria-label="Expiring keys only" onClick={() => setTtlOnly(!ttlOnly)}>
          <Timer {...ico} />
        </button>
      }
      refresh={{ title: "Scan again from the start", label: "Scan keys again", onClick: () => void st.scanKeys() }}
      connecting={session.status === "opening"}
      foot={
        /* what the scan has read, at the sidebar's foot whatever the tree's length */
        keys && (
          <>
            {keys.pattern && (
              <div className="scan-more">
                <span>
                  Keys matching <code>{keys.pattern}</code>
                </span>
                <button type="button" className="link" onClick={() => void st.scanKeys({ pattern: "" })}>
                  Show all
                </button>
              </div>
            )}
            {keys.deleting && (
              <div className="scan-more rd-run">
                <span className="spinner" role="img" aria-label="Deleting" />
                <span>
                  Deleting <code>{keys.deleting.prefix}*</code>: <strong>{keys.deleting.gone.toLocaleString()}</strong> gone, about {Math.round(keys.deleting.pct)}% of {db} scanned
                </span>
                <button type="button" className="link" onClick={() => st.stopDeletePrefix()}>
                  Stop
                </button>
              </div>
            )}
            {keys.deleted?.how === "stopped" && (
              <div className="scan-more rd-end">
                <CircleStop {...ico} />
                <span>
                  Stopped. {plural(keys.deleted.gone, "key", "keys")} under <code>{keys.deleted.prefix}</code> {keys.deleted.gone === 1 ? "is" : "are"} gone; the rest stay.
                </span>
              </div>
            )}
            {keys.deleted?.how === "error" && (
              <div className="rd-err" role="alert">
                <strong>
                  <CircleAlert {...ico} />
                  Stopped at an error after {plural(keys.deleted.gone, "key", "keys")}
                </strong>
                <pre className="db-says">
                  <span className="bad">{keys.deleted.error}</span>
                </pre>
                <span className="rd-err-hint">
                  The keys deleted before it stay deleted. The rest of <code>{keys.deleted.prefix}</code> is as it was.
                </span>
              </div>
            )}
            {keys.state !== "error" && (
              <div className="scan-more">
                <span>
                  {ttlOnly
                    ? `${expiring} of the ${n} keys read expire`
                    : more
                      ? `${n.toLocaleString()} of ${keys.total.toLocaleString()} keys read`
                      : keys.pattern
                        ? `${n.toLocaleString()} key${n === 1 ? "" : "s"} match`
                        : `All ${n.toLocaleString()} key${n === 1 ? "" : "s"} read`}
                </span>
                {more && (
                  <button type="button" className="link" disabled={keys.state === "loading"} title="SCAN from where the last call stopped" onClick={() => void st.scanKeys({ more: true })}>
                    Scan more
                  </button>
                )}
              </div>
            )}
          </>
        )
      }
    >
      {session.status === "open" && (
        <FolderRow
          className="collection"
          name={db}
          items={[{ label: "Scan again", icon: <RefreshCw {...ico} />, run: () => void st.scanKeys() }, { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(db) }]}
          open={dbOpen}
          onToggle={() => st.toggle("k/~db")}
          label={db}
          count={keys?.total.toLocaleString()}
          countTitle="DBSIZE"
          loading={keys?.state === "loading"}
        />
      )}
      {dbOpen && keys?.state === "error" && (
        <div className="tree-note err" style={{ "--indent": "16px" } as React.CSSProperties}>
          {keys.error}
        </div>
      )}
      {dbOpen && keys && (
        <>
          {tree.folders.map((f) => folder(f, 16))}
          {tree.keys.map((k) => leaf(k, 24))}
          {keys.state === "loaded" && !keys.total && (
            <EmptyState
              size="sm"
              tone="empty"
              icon={KeyRound}
              title={
                <>
                  <Obj>{db}</Obj> has no keys
                </>
              }
            />
          )}
        </>
      )}
      {(q || ttlOnly) && keys?.state === "loaded" && n > 0 && !shown.length && (
        <EmptyState
          size="sm"
          tone="match"
          icon={q ? SearchX : TimerOff}
          title={
            q ? (
              <>
                Nothing matches <QueryChip q={filter.trim()} onClear={() => setFilter("")} />
              </>
            ) : (
              "No key read so far expires"
            )
          }
          line={
            q ? (
              <>
                Searches the keys read so far. <Keys k="↵" /> scans <Obj>{db}</Obj> for keys that match.
              </>
            ) : more ? (
              "Scan more to read more keys."
            ) : (
              "None of the keys has a TTL."
            )
          }
        />
      )}
    </SideFrame>
  );
}
