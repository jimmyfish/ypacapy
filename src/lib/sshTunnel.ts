// The SSH tab's words (T29): when an engine can't go through a tunnel, the note under the Tunnel help, how the SSH
// server is named in lines, and a pasted ssh command read into fields. Pure: no React, no store. components/ConnSsh.tsx
// draws them.

import type { Engine, SslMode, TlsMode } from "../types";
import { caps } from "./caps";
import { connSpec } from "./connSpec";
import { COPY } from "./platform";
import { myWire, pgWire } from "./sql";

/** null when the engine can tunnel; else the SSH tab's line. A file has no network, DynamoDB goes to AWS over HTTPS,
 *  and an SRV name stands for several hosts while a tunnel goes to one */
export function sshUnavailable(engine: Engine, srv: boolean): string | null {
  const { addr } = connSpec(engine);
  if (addr === "file") return `${caps(engine).name} opens a file on ${COPY.here}. There's no network to tunnel.`;
  if (addr === "aws") return `${caps(engine).name} goes to AWS over HTTPS, so there's nothing to tunnel. An Endpoint like DynamoDB Local's is reached directly.`;
  if (engine === "mongo" && srv) return "An SRV name stands for several hosts, and a tunnel goes to one. To tunnel, turn off SRV record on General and give one host and port.";
  return null;
}


/** the engines whose TLS is an SSL mode, and the ones with TLS on or off, that still check the real host's name */
const TLS_NAMED = new Set<Engine>(["mssql", "clickhouse", "elasticsearch", "opensearch", "qdrant", "redis"]);

/** the note under the Tunnel help for this engine, or null: Cassandra nodes, MongoDB one host, TLS name lines */
export function sshNote(engine: Engine, o: { tls?: TlsMode; sslMode?: SslMode; host: string }): string | null {
  if (engine === "cassandra") return "Every node ypacapy finds is reached through this server too, at the address the cluster gives for it.";
  // Redis and MongoDB keep the real host name through the tunnel too (MongoDB over SOCKS5); Oracle TCPS dials 127.0.0.1
  // and checks the chain only
  const named = `TLS still checks the certificate against ${o.host || "Host"} on General, not against the tunnel.`;
  if (engine === "mongo") {
    const one = "Through a tunnel ypacapy talks to this one host, like Direct connection on Advanced, not the rest of its replica set.";
    return o.tls === "on" ? `${one} ${named}` : one;
  }
  if (engine === "oracle" && o.tls === "on") return "Through a tunnel, TLS checks the certificate but not its host name.";
  if (((pgWire(engine) || myWire(engine)) && o.sslMode === "verify-full") || (TLS_NAMED.has(engine) && o.tls === "on")) return named;
  return null;
}

/** "ops@bastion.shop.id", ":port" added when port is set and not 22 */
export function sshLabel(s: { user: string; host: string; port?: number }): string {
  return `${s.user ? `${s.user}@` : ""}${s.host}${s.port && s.port !== 22 ? `:${s.port}` : ""}`;
}

/** What a pasted ssh command says about the tunnel: the SSH server, how it signs in, and -L's target (the database as
 *  that server sees it). jump: it goes through another server first (-J, ProxyJump, ProxyCommand) */
export type SshCommand = { host: string; port?: number; user?: string; keyFile?: string; jump: boolean; target?: { local: number; host: string; port: number } };

/** ssh's flags that take a value, attached (-p2222) or the next word (-p 2222) */
const VALUE_FLAGS = "BbcDEeFIiJLlmOoPpQRSWw";

/** the words a shell would split t into: quotes group, a backslash keeps the next character (a backslash and a newline
 *  join lines, as a pasted multi-line command has them) */
function words(t: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = "";
  // a word was started: "" is a word too
  let any = false;
  const ch = [...t.trim()];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (q) {
      if (c === q) q = "";
      else if (q === '"' && c === "\\" && i + 1 < ch.length && '"\\$`'.includes(ch[i + 1])) cur += ch[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      any = true;
    } else if (c === "\\") {
      const next = ch[++i];
      if (next !== undefined && next !== "\n") {
        cur += next;
        any = true;
      }
    } else if (/\s/.test(c)) {
      if (cur || any) out.push(cur);
      cur = "";
      any = false;
    } else cur += c;
  }
  if (cur || any) out.push(cur);
  return out;
}

/** a port as a number, or undefined when it isn't one */
const portOf = (v: string | undefined): number | undefined => {
  if (!v || !/^\d+$/.test(v)) return undefined;
  const n = Number(v);
  return n > 0 && n < 65536 ? n : undefined;
};

/** A pasted ssh command (`ssh -i key -L 5470:db:5432 user@bastion`) read for the SSH tab, or null when there's no ssh
 *  in it or no host to go to. The first -L counts; its local port isn't used (ypacapy makes its own end). -f, -N and
 *  the like only matter to a terminal */
export function sshCommand(text: string): SshCommand | null {
  const w = words(text);
  let i = w.findIndex((x) => x === "ssh" || x.endsWith("/ssh"));
  if (i < 0) return null;
  let local: string | undefined;
  let keyFile: string | undefined;
  let port: string | undefined;
  let user: string | undefined;
  let jump = false;
  let dest: string | undefined;
  for (i++; i < w.length && dest === undefined; i++) {
    const t = w[i];
    if (!t.startsWith("-") || t.length < 2) {
      dest = t;
      continue;
    }
    // a cluster like -fNL: flags without a value pass, the first one with a value takes the rest or the next word
    for (let j = 1; j < t.length; j++) {
      const flag = t[j];
      if (!VALUE_FLAGS.includes(flag)) continue;
      const v = t.slice(j + 1) || w[++i] || "";
      if (flag === "L") local ??= v;
      else if (flag === "i") keyFile = v;
      else if (flag === "p") port = v;
      else if (flag === "l") user = v;
      else if (flag === "J") jump = true;
      else if (flag === "o") {
        // -o Key=value, or "-o Key value" quoted as one word; the value keeps its own spaces and "="
        const [, k = "", val = ""] = /^([^=\s]*)(?:\s*=\s*|\s+)?(.*)$/s.exec(v.trim()) ?? [];
        const key = k.toLowerCase();
        if (key === "port") port = val;
        else if (key === "user") user = val;
        else if (key === "identityfile") keyFile = val;
        else if (key === "proxyjump" || key === "proxycommand") jump = true;
      }
      break;
    }
  }
  if (!dest) return null;
  // user@host, ssh://user@host:port, [v6]; -l (and -o User) go first, as ssh has it
  const url = dest.startsWith("ssh://");
  let d = url ? dest.slice(6) : dest;
  const at = d.lastIndexOf("@");
  if (at >= 0) {
    user ??= d.slice(0, at);
    d = d.slice(at + 1);
  }
  const pm = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(d);
  if (pm && url) {
    d = pm[1];
    port ??= pm[2];
  }
  const host = d.replace(/^\[|\]$/g, "");
  if (!host) return null;
  const out: SshCommand = { host, jump };
  const p = portOf(port);
  if (p !== undefined) out.port = p;
  if (user) out.user = user;
  if (keyFile) out.keyFile = keyFile;
  // -L [bind:]port:host:hostport, the host possibly [v6]
  const m = local === undefined ? null : /^(?:(?:\[[^\]]*\]|[^:]*):)?(\d+):(\[[^\]]+\]|[^:]+):(\d+)$/.exec(local);
  const lp = portOf(m?.[1]);
  const tp = portOf(m?.[3]);
  if (m && lp !== undefined && tp !== undefined) out.target = { local: lp, host: m[2].replace(/^\[|\]$/g, ""), port: tp };
  return out;
}
