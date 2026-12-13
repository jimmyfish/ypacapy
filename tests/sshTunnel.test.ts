// Tests for the SSH tab's rules (src/lib/sshTunnel.ts, T29), written against the contract: which engines can't
// tunnel and the line the tab shows instead, the note under the Tunnel help, the user@host label, and the pasted ssh
// command read into the SSH fields (round 2).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { COPY } from "../src/lib/platform";
import { sshCommand, sshLabel, sshNote, sshUnavailable } from "../src/lib/sshTunnel";
import type { Engine, SslMode, TlsMode } from "../src/types";

const BOTH = [false, true];

// the preview's "this Mac", named for the OS the app runs on (COPY.here), like the app's other "on this Mac" lines
const SQLITE = `SQLite opens a file on ${COPY.here}. There's no network to tunnel.`;
const DUCKDB = `DuckDB opens a file on ${COPY.here}. There's no network to tunnel.`;
const DYNAMODB = "DynamoDB goes to AWS over HTTPS, so there's nothing to tunnel. An Endpoint like DynamoDB Local's is reached directly.";
const SRV =
  "An SRV name stands for several hosts, and a tunnel goes to one. To tunnel, turn off SRV record on General and give one host and port.";

const NODES = "Every node ypacapy finds is reached through this server too, at the address the cluster gives for it.";
const ONE_HOST = "Through a tunnel ypacapy talks to this one host, like Direct connection on Advanced, not the rest of its replica set.";
const NAME_NOT_CHECKED = "Through a tunnel, TLS checks the certificate but not its host name.";
const realName = (host: string) => `TLS still checks the certificate against ${host} on General, not against the tunnel.`;

/** Every engine that can go through a tunnel (all but files, DynamoDB, and MongoDB with SRV) */
const CAN: Engine[] = [
  "postgres",
  "mysql",
  "mariadb",
  "mongo",
  "redis",
  "elasticsearch",
  "opensearch",
  "mssql",
  "qdrant",
  "cockroach",
  "clickhouse",
  "cassandra",
  "supabase",
  "oracle",
];

const SSL_ENGINES: Engine[] = ["postgres", "supabase", "cockroach", "mysql", "mariadb"];
const TLS_NAME_ENGINES: Engine[] = ["mssql", "clickhouse", "elasticsearch", "opensearch", "qdrant"];
const NOT_VERIFY_FULL: SslMode[] = ["disable", "prefer", "require", "verify-ca"];
const NOT_ON: TlsMode[] = ["off", "insecure"];

// ---------- sshUnavailable ----------

describe("sshUnavailable: engines with nothing to tunnel", () => {
  test.each(BOTH)("SQLite and DuckDB open a file (srv: %p)", (srv) => {
    expect(sshUnavailable("sqlite", srv)).toBe(SQLITE);
    expect(sshUnavailable("duckdb", srv)).toBe(DUCKDB);
  });

  test.each(BOTH)("DynamoDB goes to AWS (srv: %p)", (srv) => {
    expect(sshUnavailable("dynamodb", srv)).toBe(DYNAMODB);
  });

  test("MongoDB with SRV on can't tunnel", () => {
    expect(sshUnavailable("mongo", true)).toBe(SRV);
  });

  test("MongoDB with SRV off can", () => {
    expect(sshUnavailable("mongo", false)).toBeNull();
  });
});

describe("sshUnavailable: network engines can tunnel", () => {
  // srv only means something for MongoDB; for the rest a stray true changes nothing
  test.each(CAN.filter((e) => e !== "mongo"))("%s", (engine) => {
    expect(sshUnavailable(engine, false)).toBeNull();
    expect(sshUnavailable(engine, true)).toBeNull();
  });
});

// ---------- sshNote ----------

describe("sshNote: Cassandra", () => {
  test("every node goes through the tunnel", () => {
    expect(sshNote("cassandra", { host: "cass-1.internal" })).toBe(NODES);
  });

  test.each(["off", "on", "insecure"] as TlsMode[])("the nodes line whatever the TLS (%s)", (tls) => {
    expect(sshNote("cassandra", { tls, host: "cass-1.internal" })).toBe(NODES);
  });
});

describe("sshNote: MongoDB", () => {
  test("one host, not the replica set", () => {
    expect(sshNote("mongo", { host: "mongo-1.internal" })).toBe(ONE_HOST);
  });

  test.each(NOT_ON)("TLS %s: just the one-host line", (tls) => {
    expect(sshNote("mongo", { tls, host: "mongo-1.internal" })).toBe(ONE_HOST);
  });

  // round 2: MongoDB goes through the tunnel's SOCKS5 door with the real name, so TLS checks that name
  test("TLS on: the one-host line, then that TLS checks Host's real name, joined by one space", () => {
    expect(sshNote("mongo", { tls: "on", host: "mongo-1.internal" })).toBe(`${ONE_HOST} ${realName("mongo-1.internal")}`);
  });

  test("TLS on with Host empty: says Host", () => {
    expect(sshNote("mongo", { tls: "on", host: "" })).toBe(`${ONE_HOST} ${realName("Host")}`);
  });

  test("TLS on: no longer says the name isn't checked", () => {
    expect(sshNote("mongo", { tls: "on", host: "mongo-1.internal" })).not.toContain("not its host name");
  });
});

describe("sshNote: Redis checks the real name, Oracle the chain only", () => {
  // round 2: Redis now keeps the real name through the tunnel; Oracle TCPS checks the chain, not the name (unchanged)
  test("redis with TLS on: names Host", () => {
    expect(sshNote("redis", { tls: "on", host: "cache.internal" })).toBe(realName("cache.internal"));
  });

  test("redis with TLS on and Host empty: says Host", () => {
    expect(sshNote("redis", { tls: "on", host: "" })).toBe(realName("Host"));
  });

  test("oracle with TLS on: the name isn't checked", () => {
    expect(sshNote("oracle", { tls: "on", host: "ora.internal" })).toBe(NAME_NOT_CHECKED);
    expect(sshNote("oracle", { tls: "on", host: "" })).toBe(NAME_NOT_CHECKED);
  });

  test.each(["redis", "oracle"] as Engine[])("%s with TLS off, insecure or unset: no note", (engine) => {
    for (const tls of NOT_ON) expect(sshNote(engine, { tls, host: "cache.internal" })).toBeNull();
    expect(sshNote(engine, { host: "cache.internal" })).toBeNull();
  });

  test("their sslMode is no reason for a note", () => {
    expect(sshNote("redis", { sslMode: "verify-full", host: "cache.internal" })).toBeNull();
    expect(sshNote("oracle", { sslMode: "verify-full", host: "ora.internal" })).toBeNull();
  });
});

describe("sshNote: PostgreSQL family and MySQL family check the real name with verify-full", () => {
  test.each(SSL_ENGINES)("%s, verify-full: names Host", (engine) => {
    expect(sshNote(engine, { sslMode: "verify-full", host: "db.internal" })).toBe(realName("db.internal"));
  });

  test.each(SSL_ENGINES)("%s, verify-full with Host empty: says Host", (engine) => {
    expect(sshNote(engine, { sslMode: "verify-full", host: "" })).toBe(realName("Host"));
  });

  test.each(SSL_ENGINES)("%s, any other SSL mode or none: no note", (engine) => {
    for (const sslMode of NOT_VERIFY_FULL) expect(sshNote(engine, { sslMode, host: "db.internal" })).toBeNull();
    expect(sshNote(engine, { host: "db.internal" })).toBeNull();
  });

  test.each(SSL_ENGINES)("%s: tls is no reason for a note", (engine) => {
    expect(sshNote(engine, { tls: "on", host: "db.internal" })).toBeNull();
  });
});

describe("sshNote: TLS engines that keep checking the real name", () => {
  test.each(TLS_NAME_ENGINES)("%s, TLS on: names Host", (engine) => {
    expect(sshNote(engine, { tls: "on", host: "search.internal" })).toBe(realName("search.internal"));
  });

  test.each(TLS_NAME_ENGINES)("%s, TLS on with Host empty: says Host", (engine) => {
    expect(sshNote(engine, { tls: "on", host: "" })).toBe(realName("Host"));
  });

  test.each(TLS_NAME_ENGINES)("%s, TLS off, insecure or unset: no note", (engine) => {
    for (const tls of NOT_ON) expect(sshNote(engine, { tls, host: "search.internal" })).toBeNull();
    expect(sshNote(engine, { host: "search.internal" })).toBeNull();
  });

  test.each(TLS_NAME_ENGINES)("%s: sslMode verify-full is no reason for a note", (engine) => {
    expect(sshNote(engine, { sslMode: "verify-full", host: "search.internal" })).toBeNull();
  });
});

describe("sshNote: engines that can't tunnel have no note", () => {
  test.each(["sqlite", "duckdb", "dynamodb"] as Engine[])("%s", (engine) => {
    expect(sshNote(engine, { tls: "on", sslMode: "verify-full", host: "x" })).toBeNull();
    expect(sshNote(engine, { host: "" })).toBeNull();
  });
});

// ---------- sshLabel ----------

describe("sshLabel", () => {
  test("no port: user@host", () => {
    expect(sshLabel({ user: "ops", host: "bastion.shop.id" })).toBe("ops@bastion.shop.id");
  });

  test("port 22 isn't shown", () => {
    expect(sshLabel({ user: "ops", host: "bastion.shop.id", port: 22 })).toBe("ops@bastion.shop.id");
  });

  test("another port is", () => {
    expect(sshLabel({ user: "ops", host: "bastion.shop.id", port: 2222 })).toBe("ops@bastion.shop.id:2222");
    expect(sshLabel({ user: "deploy", host: "10.0.0.5", port: 2200 })).toBe("deploy@10.0.0.5:2200");
  });
});

// ---------- sshCommand (round 2, R5) ----------

describe("sshCommand: the owner's real command", () => {
  test("ssh -i ~/.ssh/roamin -fN -L 5470:<rds>:5432 ubuntu@54.179.150.191", () => {
    const rds = "postgres-development.cpsewiama6bu.ap-southeast-1.rds.amazonaws.com";
    // toEqual ignores undefined fields, so port may be absent or undefined: no -p, no :port
    expect(sshCommand(`ssh -i ~/.ssh/roamin -fN -L 5470:${rds}:5432 ubuntu@54.179.150.191`)).toEqual({
      host: "54.179.150.191",
      user: "ubuntu",
      keyFile: "~/.ssh/roamin",
      jump: false,
      target: { local: 5470, host: rds, port: 5432 },
    });
  });

  test("no port in it: port is undefined, not 22 or NaN", () => {
    expect(sshCommand("ssh -L 5470:db:5432 ubuntu@54.179.150.191")!.port).toBeUndefined();
  });
});

describe("sshCommand: port", () => {
  test("-p 2222", () => {
    expect(sshCommand("ssh -p 2222 ops@bastion")!.port).toBe(2222);
  });

  test("-p2222 attached", () => {
    expect(sshCommand("ssh -p2222 ops@bastion")!.port).toBe(2222);
  });

  test("-o Port=2222", () => {
    expect(sshCommand("ssh -o Port=2222 ops@bastion")!.port).toBe(2222);
  });

  test('-o "Port 2222", the key-space-value form', () => {
    expect(sshCommand('ssh -o "Port 2222" ops@bastion')!.port).toBe(2222);
  });

  test("ssh://user@host:2200", () => {
    const c = sshCommand("ssh ssh://ops@bastion.shop.id:2200")!;
    expect(c.host).toBe("bastion.shop.id");
    expect(c.user).toBe("ops");
    expect(c.port).toBe(2200);
  });

  test("a non-number -p: port undefined, never NaN", () => {
    const c = sshCommand("ssh -p abc ops@bastion")!;
    expect(c).not.toBeNull();
    expect(c.port).toBeUndefined();
    expect(c.host).toBe("bastion");
  });
});

describe("sshCommand: user", () => {
  test("user@host", () => {
    const c = sshCommand("ssh ops@bastion.shop.id")!;
    expect(c.user).toBe("ops");
    expect(c.host).toBe("bastion.shop.id");
  });

  test("-l user", () => {
    const c = sshCommand("ssh -l ops bastion.shop.id")!;
    expect(c.user).toBe("ops");
    expect(c.host).toBe("bastion.shop.id");
  });

  test("-o User=ops", () => {
    expect(sshCommand("ssh -o User=ops bastion.shop.id")!.user).toBe("ops");
  });

  test("no user anywhere: undefined", () => {
    const c = sshCommand("ssh bastion.shop.id")!;
    expect(c.host).toBe("bastion.shop.id");
    expect(c.user).toBeUndefined();
  });

  test("-l and user@host both: -l wins, as the preview's parser has it", () => {
    expect(sshCommand("ssh -l deploy ops@bastion")!.user).toBe("deploy");
  });
});

describe("sshCommand: key file", () => {
  test("-i~/.ssh/k attached", () => {
    expect(sshCommand("ssh -i~/.ssh/k ops@bastion")!.keyFile).toBe("~/.ssh/k");
  });

  test("-o IdentityFile=", () => {
    expect(sshCommand("ssh -o IdentityFile=~/.ssh/k ops@bastion")!.keyFile).toBe("~/.ssh/k");
  });

  test('quoted -i "~/my keys/id" keeps the space', () => {
    expect(sshCommand('ssh -i "~/my keys/id" ops@bastion')!.keyFile).toBe("~/my keys/id");
    expect(sshCommand("ssh -i '~/my keys/id' ops@bastion")!.keyFile).toBe("~/my keys/id");
  });

  test("a backslash-escaped space", () => {
    expect(sshCommand("ssh -i ~/my\\ keys/id ops@bastion")!.keyFile).toBe("~/my keys/id");
  });

  test("no -i: undefined", () => {
    expect(sshCommand("ssh ops@bastion")!.keyFile).toBeUndefined();
  });
});

describe("sshCommand: -L", () => {
  test("flag clusters: -fNL 5470:db:5432", () => {
    const c = sshCommand("ssh -fNL 5470:db:5432 ops@bastion")!;
    expect(c.target).toEqual({ local: 5470, host: "db", port: 5432 });
    expect(c.host).toBe("bastion");
  });

  test("-L attached: -L5470:db:5432", () => {
    expect(sshCommand("ssh -L5470:db:5432 ops@bastion")!.target).toEqual({ local: 5470, host: "db", port: 5432 });
  });

  test("a bind address: 127.0.0.1:5470:db:5432", () => {
    expect(sshCommand("ssh -L 127.0.0.1:5470:db:5432 ops@bastion")!.target).toEqual({
      local: 5470,
      host: "db",
      port: 5432,
    });
  });

  test("an IPv6 target: 5470:[fd00::5]:5432 gives the address without brackets", () => {
    expect(sshCommand("ssh -L 5470:[fd00::5]:5432 ops@bastion")!.target).toEqual({
      local: 5470,
      host: "fd00::5",
      port: 5432,
    });
  });

  test("the first -L wins when there are two", () => {
    expect(sshCommand("ssh -L 5470:db:5432 -L 6380:cache:6379 ops@bastion")!.target).toEqual({
      local: 5470,
      host: "db",
      port: 5432,
    });
  });

  test("no -L: target undefined", () => {
    const c = sshCommand("ssh -i ~/.ssh/k ops@bastion")!;
    expect(c).not.toBeNull();
    expect(c.target).toBeUndefined();
  });

  test("target ports are numbers", () => {
    const t = sshCommand("ssh -L 5470:db:5432 ops@bastion")!.target!;
    expect(typeof t.local).toBe("number");
    expect(typeof t.port).toBe("number");
  });
});

describe("sshCommand: jump hosts", () => {
  test("-J sets jump", () => {
    const c = sshCommand("ssh -J jump@hop -L 5470:db:5432 ops@bastion")!;
    expect(c.jump).toBe(true);
    // the -J value isn't taken for the destination
    expect(c.host).toBe("bastion");
  });

  test("-o ProxyJump=x sets jump", () => {
    expect(sshCommand("ssh -o ProxyJump=hop ops@bastion")!.jump).toBe(true);
  });

  test("-o ProxyCommand sets jump", () => {
    expect(sshCommand('ssh -o "ProxyCommand=ssh -W %h:%p hop" ops@bastion')!.jump).toBe(true);
  });

  test("none: jump false", () => {
    expect(sshCommand("ssh -L 5470:db:5432 ops@bastion")!.jump).toBe(false);
  });
});

describe("sshCommand: the program and the destination", () => {
  test("/usr/bin/ssh as the program", () => {
    const c = sshCommand("/usr/bin/ssh -p 2222 ops@bastion")!;
    expect(c).not.toBeNull();
    expect(c.host).toBe("bastion");
    expect(c.port).toBe(2222);
  });

  test("an IPv6 destination in brackets loses them", () => {
    expect(sshCommand("ssh ops@[fd00::1]")!.host).toBe("fd00::1");
  });

  test("leading and trailing spaces are fine", () => {
    expect(sshCommand("   ssh ops@bastion  \n")!.host).toBe("bastion");
  });

  test("no ssh word: null", () => {
    expect(sshCommand("psql -h db -p 5432 -U app")).toBeNull();
    expect(sshCommand("ops@bastion")).toBeNull();
    expect(sshCommand("")).toBeNull();
    expect(sshCommand("   ")).toBeNull();
  });

  test("ssh with flags but no destination: null", () => {
    expect(sshCommand("ssh")).toBeNull();
    expect(sshCommand("ssh -fN -L 5470:db:5432")).toBeNull();
    expect(sshCommand("ssh -i ~/.ssh/k -p 2222")).toBeNull();
  });
});
