// Drivers' state, for the connection's install states, the schema tree and Settings > Drivers (preview
// .hallmark/preview/driver.html). One install at a time; its progress comes from Rust's driver:progress.
import { create } from "zustand";
import { homeDir, localDataDir } from "@tauri-apps/api/path";
import { BAD_SIGNATURE, CANCELLED, driverApi, driverNeed, listenDriverProgress, type DriverName, type DriverProgress, type DriverStatus } from "./lib/driverApi";
import { errText } from "./lib/api";
import { useStore } from "./store";

/** where an install was asked for: what it says when it's done or fails. conn: from a connection (its toast names
 *  every .duckdb connection); settings: Settings > Drivers; auto: in the background after a ypacapy update (quiet
 *  unless it fails) */
export type InstallFrom = "conn" | "settings" | "auto";

export interface DriverJob {
  phase: DriverProgress["phase"];
  read: number;
  total: number | null;
  /** the older driver this one replaces, when it's an update */
  updating: string | null;
}

interface Drivers {
  status: DriverStatus | null;
  /** the install running now */
  job: DriverJob | null;
  /** why the last install failed (never a cancel), for the connection's failed and bad-signature states */
  failed: string | null;
  refresh(): Promise<DriverStatus | null>;
  /** true once it's installed; a second call while one runs waits for that one */
  install(from: InstallFrom): Promise<boolean>;
  cancel(): void;
  remove(): Promise<void>;
}

const NAME: DriverName = "duckdb";
let running: Promise<boolean> | null = null;

/** the open DuckDB connections, by id */
const duckSessions = () => {
  const s = useStore.getState();
  return Object.keys(s.sessions).filter((id) => s.conns.find((c) => c.id === id)?.engine === "duckdb");
};

export const useDrivers = create<Drivers>((set, get) => ({
  status: null,
  job: null,
  failed: null,

  async refresh() {
    const status = await driverApi.status(NAME).catch(() => null);
    if (status) set({ status });
    return status;
  },

  install(from) {
    if (running) return running;
    running = (async () => {
      const before = get().status ?? (await get().refresh());
      set({ job: { phase: "downloading", read: 0, total: null, updating: before?.installed ? null : (before?.outdated ?? null) }, failed: null });
      try {
        const status = await driverApi.install(NAME);
        set({ status, job: null, failed: null });
        const st = useStore.getState();
        if (from === "conn") st.showToast("DuckDB is installed. Every .duckdb connection uses it now.");
        else if (from === "settings") st.showToast("DuckDB is installed.");
        // the connections that couldn't open without it open now; an open one's tree reads what it couldn't. A
        // run that failed runs again from its own tab (DriverInstall's onInstalled)
        for (const id of duckSessions()) {
          const s = st.sessions[id];
          if (s?.status === "error" && driverNeed(s.error)) void st.reconnect(id);
          else if (s?.status === "open")
            for (const [schema, node] of Object.entries(s.tree)) if (node.state === "error" && driverNeed(node.error)) void st.loadSchema(schema, id);
        }
        return true;
      } catch (e) {
        const text = errText(e);
        // a cancel goes back to where it was; one already running is that one's to report
        const quiet = text === CANCELLED || text.startsWith("Already installing");
        set({ job: null, failed: quiet ? null : text });
        if (!quiet && from !== "conn") useStore.getState().showToast(from === "auto" ? `Couldn't update DuckDB. ${text}` : text === BAD_SIGNATURE ? text : `Couldn't download DuckDB. ${text}`);
        void get().refresh();
        return false;
      } finally {
        running = null;
      }
    })();
    return running;
  },

  cancel() {
    void driverApi.cancel(NAME).catch(() => {});
  },

  async remove() {
    try {
      set({ status: await driverApi.remove(NAME), failed: null });
    } catch (e) {
      useStore.getState().showToast(errText(e));
      return;
    }
    // Rust closed them; opened again, each says DuckDB isn't installed, with its Install button
    const st = useStore.getState();
    for (const id of duckSessions()) void st.reconnect(id);
  },
}));

/** Starts listening for install progress and reads the driver's status; returns the stop */
export function listenDrivers(): () => void {
  void useDrivers.getState().refresh();
  return listenDriverProgress((p) => {
    if (p.name !== NAME) return;
    const job = useDrivers.getState().job;
    // a late event after the install finished
    if (!job) return;
    // one store write per whole percent while it downloads, not one per network chunk
    if (job && job.phase === p.phase && p.total && job.total === p.total && Math.floor((job.read / p.total) * 100) === Math.floor((p.read / p.total) * 100)) return;
    useDrivers.setState({ job: { phase: p.phase, read: p.read, total: p.total, updating: job.updating } });
  });
}

/** At launch (and so after ypacapy updates itself and restarts): the driver matching this version, fetched in the
 *  background when Update with ypacapy is on and an older one is installed */
export async function updateDriverQuietly() {
  if (useStore.getState().settings.driverAutoUpdate === false) return;
  const status = await useDrivers.getState().refresh();
  if (status && !status.dev && !status.installed && status.outdated !== null) void useDrivers.getState().install("auto");
}

/** percent done of a download, when its size is known */
export const jobPct = (j: DriverJob) => (j.total ? Math.min(100, Math.floor((j.read / j.total) * 100)) : null);

/** a path with the home folder as ~ */
export const tilde = (p: string, home: string) => (home && (p === home || p.startsWith(`${home}/`)) ? `~${p.slice(home.length)}` : p);

let dirs: Promise<{ home: string; drivers: string }> | null = null;
/** the home folder, and where drivers go before one is installed (the local data folder, as Rust picks it: ypacapy/drivers/duckdb) */
export function driverDirs() {
  dirs ??= Promise.all([homeDir(), localDataDir()]).then(
    ([h, d]) => {
      const home = h.replace(/[\\/]$/, "");
      return { home, drivers: tilde(`${d.replace(/[\\/]$/, "")}/ypacapy/drivers/duckdb`, home) };
    },
    () => ({ home: "", drivers: "~/Library/Application Support/ypacapy/drivers/duckdb" }),
  );
  return dirs;
}
