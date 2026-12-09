// Cassandra and ScyllaDB over CQL's native protocol: keyspaces, paging state, a consistency level
import { CQL } from "../dialect";
import { dec, ENGINE_FACTS, facts, genUrl, login, optStr, portDb, relational, SQL, sqlTree, TLS_OFF } from "./kit";
import type { EngineDef } from "./types";

const SCHEMES = ["cassandra", "scylla"];
const PORT = ENGINE_FACTS.cassandra.port;
/** cassandra://user:password@host:port/keyspace, as other clients write it */
const GEN = genUrl(SCHEMES);

export const cassandra: EngineDef = {
  group: "Wide-column",
  caps: {
    ...SQL, ...facts("cassandra"), stop: { write: "Cassandra can't stop a request it started, so this write may still land after you stop it." },
    fullName: "Cassandra / ScyllaDB",
    label: "CA",
    words: "cassandra cql scylla scylladb wide column",
    aliases: ["cassandra", "scylla"],
    drivers: /cassandra|scylla/,
    schemes: SCHEMES,
    dialect: "sql",
    lang: "CQL",
    sql: CQL,
    columnTypes: [],
    queries: ["Row limit", "Added to a select that has no limit of its own. On Cassandra it's the page size: Next page sends the paging state", "Statement timeout", "0 lets a statement run as long as it takes. ypacapy stops waiting then. Cassandra's own read and write timeouts apply first", "Keeps idle connections open with select release_version from system.local"],
    readOnly: "Cassandra tables are read only here: an update is an upsert, so an edit could bring a deleted row back. Write the UPDATE or INSERT in a query, where the guard reads it.",
    diagram: false,
    scope: "dbTree",
    db: "Keyspace",
    schemaTree: sqlTree({ system: ["system", "system_auth", "system_distributed", "system_schema", "system_traces", "system_views", "system_virtual_schema"] }),
    paging: "state",
    tlsTab: "TLS",
    help: {
      host: "One node is enough. ypacapy finds the rest of the cluster from it.",
      password: "User and Password are a Cassandra role. Leave both empty when the cluster has no sign-in.",
      db: "Where the query line starts. Empty starts in the first keyspace that isn't Cassandra's own. Switch keyspaces from the query line.",
    },
    relational: relational({ matview: "materialized view", matviewsIn: "views" }),
    cancelled: "Cassandra has no way to stop a request it started, so Capy stopped waiting for this one. The coordinator may still finish it. A select leaves nothing behind, but a write you stop can still land.",
    timedOut: "Cassandra has no way to stop a request it started, so Capy stopped waiting at the statement timeout. A write may still land.",
  },
  // Cassandra: TLS off until picked (a CA file doesn't turn it on); CQL's native protocol has no URL, though the import
  // reads the ones other clients write
  conn: {
    addr: "net",
    tlsDefault: () => "off",
    appName: false,
    url: null,
    read: {
      parse: (t) => {
        const gen = GEN.exec(t);
        return gen ? { engine: "cassandra", ...login(gen, 2), host: gen[4], port: gen[5] || String(PORT), database: dec(gen[6]) } : null;
      },
    },
    tail: portDb,
    draft: (seed) => ({ datacenter: seed.datacenter ?? "" }),
    own: (d, tls) => ({
      tls: tls === "off" ? undefined : tls,
      tlsCert: optStr(d.tlsCert),
      datacenter: optStr(d.datacenter),
    }),
    consistency: true,
    blocks: { db: "datacenter" },
    tlsPanel: {
      kind: "tls",
      help: "On when the cluster has client_encryption_options enabled. Same port, 9042. Astra DB's secure connect bundle isn't in yet.",
      ca: "~/certs/cassandra-ca.pem",
      caOff: TLS_OFF,
      cert: "A file with the certificate and its key. Needed only when the cluster asks for one.",
    },
  },
  // read only here (caps' readOnly says so first): its column editor reads as the plainest, SQLite's without its note
  alter: "plain",
  color: "var(--tag-river)",
  /** the eye with three rays */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M3.6 6.4C4.8 4.6 6.3 3.8 8 3.8C9.7 3.8 11.2 4.6 12.4 6.4C11.2 8.2 9.7 9 8 9C6.3 9 4.8 8.2 3.6 6.4Z\" style=\"fill:light-dark(#ffffff, #10222b);stroke:light-dark(#1287b1, #5bb8dc)\" stroke-width=\"1\" stroke-linejoin=\"round\"/><circle cx=\"8\" cy=\"6.4\" r=\"1.5\" style=\"fill:light-dark(#1287b1, #5bb8dc)\"/><path d=\"M8 0.8V2.4M5 1.4L5.7 2.8M11 1.4L10.3 2.8\" style=\"stroke:light-dark(#1287b1, #5bb8dc)\" stroke-width=\"1.1\" stroke-linecap=\"round\"/></g>",
};
