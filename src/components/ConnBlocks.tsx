import type { ConnDraft } from "../lib/connDraft";
import { AWS_REGIONS, type ConnBlock } from "../lib/connSpec";
import { READ_PREFS } from "../lib/connUrl";
import { supabaseHostHelp } from "../lib/engine/supabase";
import { ORACLE_PRIV_HELP } from "../lib/engine/oracle";
import type { AwsAuth, Conn, OraclePrivilege, ReadPref } from "../types";
import { OptUnit } from "./ConnFields";
import { Select } from "./Select";
import { SegThumb } from "./SegThumb";
import { useDrivers } from "../drivers";

/** The Connect dialog's blocks of an engine's own fields, as its row in lib/connSpec.ts names them. */

export interface BlockProps {
  /** the dialog's fields, and its setter that merges a patch into them */
  draft: ConnDraft;
  set: (patch: Partial<ConnDraft>) => void;
  /** an import's mark on a field it filled, or found missing */
  mark: (f: "instance" | "authSource" | "user" | "password") => Record<string, string>;
  /** what a test said no longer holds: the line goes */
  untest: () => void;
}

/** SQL Server, after Host and Port: a named instance */
function Instance({ draft, set, mark }: BlockProps) {
  return (
    <>
      <label htmlFor="c-inst">Instance</label>
      <input className="field mono cx-full" id="c-inst" placeholder="Default instance" autoComplete="off" spellCheck={false} aria-describedby="c-inst-h" value={draft.instance} {...mark("instance")} onChange={(e) => set({ instance: e.target.value })} />
      <span className="help cx-full cx-under" id="c-inst-h">
        A named instance, like SQLEXPRESS. Leave Port empty and ypacapy asks SQL Server Browser on UDP 1434 for it.
      </span>
    </>
  );
}

/** Cassandra, after the keyspace: the datacenter reads and writes go to */
function Datacenter({ draft, set }: BlockProps) {
  return (
    <>
      <label htmlFor="c-dc">Datacenter</label>
      <input className="field mono cx-full" id="c-dc" autoComplete="off" spellCheck={false} aria-describedby="c-dc-h" value={draft.datacenter} onChange={(e) => set({ datacenter: e.target.value })} />
      <span className="help cx-full cx-under" id="c-dc-h">
        Reads and writes go to this datacenter's nodes. Empty uses the one Host is in.
      </span>
    </>
  );
}

/** MongoDB, after the database: where the user is defined, and the SRV record */
function MongoAuth({ draft, set, mark }: BlockProps) {
  return (
    <>
      <label htmlFor="c-authdb">Auth database</label>
      <input className="field mono cx-full" id="c-authdb" placeholder="admin" aria-describedby="c-authdb-h" autoComplete="off" spellCheck={false} value={draft.authSource} {...mark("authSource")} onChange={(e) => set({ authSource: e.target.value })} />
      <span className="help cx-full cx-under" id="c-authdb-h">
        The database the user is defined in. Empty uses admin.
      </span>
      <span className="cx-label">SRV record</span>
      <label className="check cx-full">
        <input type="checkbox" checked={draft.srv} onChange={(e) => set({ srv: e.target.checked })} />
        Host is a DNS seed list name (mongodb+srv), so there is no port
      </label>
    </>
  );
}

/** DuckDB, after the file: a new file, and opening it read only */
function DuckReadOnly({ draft, set, untest }: BlockProps) {
  // the driver comes on first use: said here only while it isn't installed
  const noDriver = useDrivers((s) => !!s.status && !s.status.dev && !s.status.installed);
  return (
    <>
      <span className="help cx-full cx-under">A file that isn't there yet is made when you connect.</span>
      {noDriver && <span className="help cx-full cx-under">Needs the DuckDB driver, about 20 MB. You can install it when you connect.</span>}
      <span className="cx-label">Read only</span>
      <label className="check cx-full">
        <input
          type="checkbox"
          aria-describedby="c-dkro-h"
          checked={draft.readOnly}
          onChange={(e) => {
            set({ readOnly: e.target.checked });
            untest();
          }}
        />
        Open the file read only
      </label>
      <span className="help cx-full cx-under" id="c-dkro-h">
        DuckDB lets one program at a time open a file to write, and no one else in while it does. Read only shares the file with other programs that only read it.
      </span>
    </>
  );
}

/** DuckDB's Advanced: extensions installed on their own, or never */
function DuckExtensions({ draft, set }: BlockProps) {
  return (
    <div className="cx-grid">
      <span className="cx-label">Extensions</span>
      <label className="check cx-full">
        <input type="checkbox" aria-describedby="c-dkext-h" checked={draft.extensions} onChange={(e) => set({ extensions: e.target.checked })} />
        Install the ones a query needs, from extensions.duckdb.org
      </label>
      <span className="help cx-full cx-under" id="c-dkext-h">
        Off, ypacapy never downloads one on its own: a query that needs httpfs or spatial says so. Parquet and JSON are built in. A typed INSTALL still works, and the guard asks about it.
      </span>
    </div>
  );
}

/** SQL Server's Advanced: ApplicationIntent=ReadOnly */
function ReadIntent({ draft, set }: BlockProps) {
  return (
    <>
      <span className="cx-label">Read-only intent</span>
      <label className="check cx-full">
        <input type="checkbox" aria-describedby="c-ro-h" checked={draft.readIntent} onChange={(e) => set({ readIntent: e.target.checked })} />
        Ask for a readable secondary (ApplicationIntent=ReadOnly)
      </label>
      <span className="help cx-full cx-under" id="c-ro-h">
        An Always On listener sends you to a readable secondary. On any other server it changes nothing.
      </span>
    </>
  );
}

/** Supabase, after Host and Port: which way in they are (a pooler or the direct host), as they're typed */
function SupabaseHost({ draft }: BlockProps) {
  return <span className="help cx-full cx-under">{supabaseHostHelp(draft.host, draft.port)}</span>;
}

/** Oracle, before the service: whether it's a service name or (on an older database) a SID */
function OracleBy({ draft, set, untest }: BlockProps) {
  const by = (sid: boolean) => {
    set({ oracleSid: sid });
    untest();
  };
  return (
    <>
      <span className="cx-label" id="c-orby-l">
        Connect by
      </span>
      <span className="cx-full">
        {/* biome-ignore lint/a11y/useSemanticElements: .seg is a flex row of toggle buttons; a <fieldset> would add UA border, padding and min-width and break it */}
        <span className="seg seg--lg" role="group" aria-labelledby="c-orby-l">
          <button type="button" aria-pressed={!draft.oracleSid} onClick={() => by(false)}>
            Service name
          </button>
          <button type="button" aria-pressed={draft.oracleSid} onClick={() => by(true)}>
            SID
          </button>
          <SegThumb />
        </span>
      </span>
    </>
  );
}

/** Oracle's Advanced: Sign in as a normal user, SYSDBA or SYSOPER */
function OraclePriv({ draft, set, untest }: BlockProps) {
  return (
    <>
      <label htmlFor="c-orpriv">Sign in as</label>
      <span className="cx-full">
        <Select
          id="c-orpriv"
          className="field"
          aria-describedby="c-orpriv-h"
          value={draft.privilege || "normal"}
          onChange={(e) => {
            set({ privilege: e.target.value === "normal" ? "" : (e.target.value as OraclePrivilege) });
            untest();
          }}
        >
          <option value="normal">Normal user</option>
          <option value="sysdba">SYSDBA</option>
          <option value="sysoper">SYSOPER</option>
        </Select>
      </span>
      <span className="help cx-full cx-under" id="c-orpriv-h">
        {ORACLE_PRIV_HELP}
      </span>
    </>
  );
}

/** A REST engine's Advanced: the path prefix every request goes under */
function PathPrefix({ draft, set }: BlockProps) {
  return (
    <>
      <label htmlFor="c-prefix">Path prefix</label>
      <input className="field mono cx-full" id="c-prefix" placeholder="/" aria-describedby="c-prefix-h" autoComplete="off" spellCheck={false} value={draft.pathPrefix} onChange={(e) => set({ pathPrefix: e.target.value })} />
      <span className="help cx-full cx-under" id="c-prefix-h">
        For a cluster behind a proxy on a sub-path, such as /es. Every request goes under it.
      </span>
    </>
  );
}

/** MongoDB's Advanced: the replica set, where reads go, a direct connection and the server check */
function MongoReads({ draft, set }: BlockProps) {
  return (
    <>
      <label htmlFor="c-rs">Replica set</label>
      <input className="field mono cx-full" id="c-rs" placeholder="Read from the server" autoComplete="off" spellCheck={false} value={draft.replicaSet} onChange={(e) => set({ replicaSet: e.target.value })} />
      <label htmlFor="c-readpref">Read from</label>
      <span className="cx-full">
        <Select id="c-readpref" className="field" value={draft.readPref} onChange={(e) => set({ readPref: e.target.value as ReadPref })}>
          {READ_PREFS.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </Select>
      </span>
      <span className="help cx-full cx-under">A secondary keeps your reads off the primary. Writes always go to the primary.</span>
      <span className="cx-label">Direct connection</span>
      <label className="check cx-full">
        <input type="checkbox" checked={draft.direct} onChange={(e) => set({ direct: e.target.checked })} />
        Talk to this host only, not the rest of its replica set
      </label>
      <label htmlFor="c-hb">Server check</label>
      <span className="cx-full">
        <OptUnit id="c-hb" unit="s" placeholder="60" value={draft.serverCheck} onChange={(v) => set({ serverCheck: v })} />
      </span>
      <span className="help cx-full cx-under">While connected, the driver sends hello to each host at this interval to find the primary. It cannot be turned off.</span>
    </>
  );
}

/** Redis's Advanced: the key separator the tree folds on, and SCAN's count */
function RedisKeys({ draft, set }: BlockProps) {
  return (
    <>
      <label htmlFor="c-sep">Key separator</label>
      <input className="field mono cx-full" id="c-sep" autoComplete="off" spellCheck={false} aria-describedby="c-sep-h" value={draft.keySep} onChange={(e) => set({ keySep: e.target.value })} />
      <span className="help cx-full cx-under" id="c-sep-h">
        The tree groups keys into folders on it: user:3107 goes in user. Empty shows every key flat.
      </span>
      <label htmlFor="c-scan">Keys per scan</label>
      <span className="cx-full">
        <OptUnit id="c-scan" unit="keys" placeholder="1000" value={draft.scanCount} onChange={(v) => set({ scanCount: v })} />
      </span>
      <span className="help cx-full cx-under">The tree reads keys with SCAN, about this many per call, and only when you ask for more. It never sends KEYS.</span>
    </>
  );
}

/**
 * DynamoDB's sign-in, in place of Host, User, Password and the database: an AWS profile from ~/.aws (SSO, assume-role
 * and credential_process come with it, and ypacapy keeps no secret) or an access key, whose ID is the user and whose
 * secret is the password (the keychain); then the region and an endpoint for DynamoDB Local or LocalStack. The
 * session token goes to Rust inside the connection on Test and Save, and Save moves it into the keychain.
 */
export function AwsFields({ draft, set, mark, untest, password, setPassword, conn }: BlockProps & { password: string; setPassword: (v: string) => void; conn?: Conn }) {
  const keys = draft.awsAuth === "keys";
  // editing a connection saved with an access key: its secret and token are in the keychain, never shown
  const keptKeys = conn?.awsAuth === "keys";
  const pick = (a: AwsAuth) => {
    // an access key carries no region of its own, so the profile's choice goes
    set({ awsAuth: a, ...(a === "keys" && !draft.region ? { region: AWS_REGIONS[0][0] } : {}) });
    untest();
  };
  const region = draft.region.trim();
  // a region the list doesn't have (typed into connections.toml, or imported) still shows as itself
  const extra = region && !AWS_REGIONS.some(([r]) => r === region) ? region : null;
  return (
    <>
      <span className="cx-label" id="c-dyauth-l">
        Sign in with
      </span>
      <span className="cx-full">
        {/* biome-ignore lint/a11y/useSemanticElements: .seg is a flex row of toggle buttons; a <fieldset> would add UA border, padding and min-width and break it */}
        <span className="seg seg--lg" role="group" aria-labelledby="c-dyauth-l">
          <button type="button" aria-pressed={!keys} onClick={() => pick("profile")}>
            AWS profile
          </button>
          <button type="button" aria-pressed={keys} onClick={() => pick("keys")}>
            Access key
          </button>
          <SegThumb />
        </span>
      </span>
      {keys ? (
        <>
          <label htmlFor="c-dyakid">Access key ID</label>
          <input className="field mono cx-full" id="c-dyakid" placeholder="AKIA…" autoComplete="off" spellCheck={false} value={draft.user} {...mark("user")} onChange={(e) => set({ user: e.target.value })} />
          <label htmlFor="c-dysecret">Secret access key</label>
          <span className="cx-full cx-pw">
            <input className="field" id="c-dysecret" type="password" autoComplete="off" spellCheck={false} aria-describedby="c-pass-h" placeholder={keptKeys ? "Unchanged" : ""} value={password} {...mark("password")} onChange={(e) => setPassword(e.target.value)} />
          </span>
          <label htmlFor="c-dytoken">Session token</label>
          <input
            className="field mono cx-full"
            id="c-dytoken"
            type="password"
            placeholder={keptKeys ? "Unchanged" : "Only for temporary keys"}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="c-dytoken-h"
            value={draft.sessionToken}
            onChange={(e) => set({ sessionToken: e.target.value })}
          />
          <span className="help cx-full cx-under" id="c-dytoken-h">
            Temporary keys (ASIA…) stop working when their session ends. A profile renews itself.
          </span>
        </>
      ) : (
        <>
          <label htmlFor="c-dyprof">Profile</label>
          <input className="field mono cx-full" id="c-dyprof" placeholder="default" autoComplete="off" spellCheck={false} aria-describedby="c-dyprof-h" value={draft.awsProfile} onChange={(e) => set({ awsProfile: e.target.value })} />
          <span className="help cx-full cx-under" id="c-dyprof-h">
            The profiles in ~/.aws/config and credentials. SSO and assume-role profiles work too, and ypacapy keeps no AWS secret for them: it reads the profile each time it connects.
          </span>
        </>
      )}
      <label htmlFor="c-dyregion">Region</label>
      <span className="cx-full">
        <Select id="c-dyregion" className="field" aria-describedby="c-dyregion-h" value={region} onChange={(e) => set({ region: e.target.value })}>
          {/* a profile has a region of its own; an access key needs one picked */}
          {keys ? (
            !region && (
              <option value="" disabled>
                Pick a region
              </option>
            )
          ) : (
            <option value="">The profile's own</option>
          )}
          {extra && <option value={extra}>{extra}</option>}
          {AWS_REGIONS.map(([r, where]) => (
            <option key={r} value={r}>
              {r}, {where}
            </option>
          ))}
        </Select>
      </span>
      <span className="help cx-full cx-under" id="c-dyregion-h">
        A connection shows one region's tables. For another region, add another connection.
      </span>
      <label htmlFor="c-dyend">Endpoint</label>
      <input className="field mono cx-full" id="c-dyend" placeholder="AWS's own, for the region" autoComplete="off" spellCheck={false} aria-describedby="c-dyend-h" value={draft.endpoint} onChange={(e) => set({ endpoint: e.target.value })} />
      <span className="help cx-full cx-under" id="c-dyend-h">
        Only for DynamoDB Local or LocalStack, like http://localhost:8000. Empty talks to AWS.
      </span>
    </>
  );
}

const BLOCKS: Record<ConnBlock, (p: BlockProps) => React.JSX.Element> = {
  instance: Instance,
  datacenter: Datacenter,
  mongoAuth: MongoAuth,
  duckReadOnly: DuckReadOnly,
  duckExtensions: DuckExtensions,
  readIntent: ReadIntent,
  pathPrefix: PathPrefix,
  mongoReads: MongoReads,
  redisKeys: RedisKeys,
  supabaseHost: SupabaseHost,
  oracleBy: OracleBy,
  oraclePriv: OraclePriv,
};

/** an engine's block by its name in lib/connSpec.ts; nothing for none */
export function Block({ name, ...p }: BlockProps & { name?: ConnBlock }) {
  if (!name) return null;
  const B = BLOCKS[name];
  return <B {...p} />;
}
