// ClickHouse over its HTTP interface: its own SQL, read only tables, KILL QUERY
import { CH_SQL } from "../dialect";
import { authority, dec, ENGINE_FACTS, facts, genUrl, login, portDb, SQL, TLS_OFF } from "./kit";
import type { EngineDef } from "./types";

/** its HTTP interface's ports, http and https */
const PORT = ENGINE_FACTS.clickhouse.port;
const TLS_PORT = 8443;
/** its native protocol's ports, which ypacapy doesn't talk, plain and with TLS */
const NATIVE = "9000";
const NATIVE_TLS = "9440";
const SCHEMES = ["clickhouse", "clickhouses", "ch"];
/** clickhouse://user:password@host:port/database?secure=1, ClickHouse's native URLs */
const GEN = genUrl(SCHEMES);

export const clickhouse: EngineDef = {
  group: "Columnar",
  caps: {
    ...SQL, ...facts("clickhouse"), stop: { via: "KILL QUERY", write: "A stopped insert may have written part of its rows: ClickHouse has no transactions." },
    label: "CH",
    words: "clickhouse ch olap columnar analytics",
    aliases: ["clickhouse", "ch"],
    drivers: /clickhouse/,
    schemes: SCHEMES,
    dialect: "clickhouse",
    sql: CH_SQL,
    columnTypes: [],
    queries: ["Row limit", "Sent as ClickHouse's limit setting to a select that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes. ClickHouse gets it as max_execution_time and stops the query itself", "Keeps idle connections open with GET /ping"],
    write: /^(optimize|system|detach|attach|exchange)\b/i,
    readOnly: "ClickHouse changes rows by rewriting whole data parts, so its tables are read only here. Write ALTER TABLE … in a query if you mean it.",
    diagram: false,
    scope: "dbTree",
    tlsTab: "TLS",
    help: { db: "Empty uses default. Switch databases from the query line." },
    cancelled: "Capy sent KILL QUERY for this query's id on a second request. A select leaves nothing behind. A stopped insert may have written part of its rows: ClickHouse has no transactions.",
  },
  // ClickHouse: over its HTTP interface, http on 8123 or https on 8443; the database rides as ?database=, as its HTTP
  // interface takes it. TLS on for its HTTPS port or a certificate
  conn: {
    addr: "net",
    tlsDefault: (f) => (f.port === TLS_PORT || f.sslCa || f.tlsCert ? "on" : "off"),
    appName: false,
    url: {
      word: "URL",
      build: (p) => `http${p.tls ? "s" : ""}://${authority(p)}/${p.database ? `?database=${encodeURIComponent(p.database)}` : ""}`,
    },
    read: {
      // its native URLs: ypacapy talks HTTP, so the native ports (9000, 9440 with TLS) read as the HTTP ones
      parse: (t) => {
        const gen = GEN.exec(t);
        if (!gen) return null;
        const q = new URLSearchParams(gen[7] ?? "");
        let tls = gen[1].toLowerCase() === "clickhouses" || /^(1|true)$/i.test(q.get("secure") ?? "");
        let port = gen[5] || "";
        let note: string | undefined;
        if (port === NATIVE || port === NATIVE_TLS) {
          note = `${port} is ClickHouse's native port; ypacapy uses HTTP on ${port === NATIVE_TLS ? TLS_PORT : PORT}`;
          tls = tls || port === NATIVE_TLS;
          port = String(port === NATIVE_TLS ? TLS_PORT : PORT);
        }
        return { engine: "clickhouse", ...login(gen, 2), host: gen[4], tls, port: port || String(tls ? TLS_PORT : PORT), database: q.get("database") ?? dec((gen[6] ?? "").replace(/\/+$/, "")), ...(note ? { note } : {}) };
      },
      // http(s):// too: its HTTP ports or a ClickHouse Cloud host say it's its own, and so does being picked, whatever
      // they say
      http: true,
      sniff: (host, port) => port === String(PORT) || port === String(TLS_PORT) || /\.clickhouse\.cloud$/i.test(host),
      picks: "first",
      hinted: true,
    },
    tail: portDb,
    own: (_, tls) => ({ tls }),
    placeholder: { user: "default" },
    dbField: () => ({ placeholder: "default" }),
    tlsPanel: { kind: "tls", help: "On uses https, on port 8443. ClickHouse Cloud needs it.", ca: "~/certs/clickhouse-ca.pem", caOff: TLS_OFF, ports: [String(PORT), String(TLS_PORT)] },
  },
  // read only here (caps' readOnly says so first): its column editor reads as the plainest, SQLite's without its note
  alter: "plain",
  color: "light-dark(var(--tag-carrot), var(--tag-sunflower))",
  // REPLACE TABLE; OPTIMIZE merges parts; SYSTEM runs the server's own commands
  /** its bar tile */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><rect x=\"4.4\" y=\"0.8\" width=\"7.2\" height=\"7.2\" rx=\"1.3\" style=\"fill:light-dark(#161616, #2b2b2b)\"/><g style=\"fill:#fcff74\"><rect x=\"5.6\" y=\"2\" width=\"0.9\" height=\"4.8\" rx=\"0.1\"/><rect x=\"7.1\" y=\"2\" width=\"0.9\" height=\"4.8\" rx=\"0.1\"/><rect x=\"8.6\" y=\"2\" width=\"0.9\" height=\"4.8\" rx=\"0.1\"/><rect x=\"10.1\" y=\"3.6\" width=\"0.9\" height=\"1.6\" rx=\"0.1\"/></g></g>",
};
