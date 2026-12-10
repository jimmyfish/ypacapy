// MongoDB: mongodb:// and mongodb+srv://, collections and documents, its own sidebar
import type { ReadPref } from "../../types";
import { authority, BASE, certTls, dec, ENGINE_FACTS, facts, LOGIN, login, optNum, optStr, portDb, schemeAlt } from "./kit";
import type { EngineDef } from "./types";

const SCHEMES = ["mongodb", "mongodb+srv"];
const PORT = ENGINE_FACTS.mongo.port;

export const READ_PREFS: [ReadPref, string][] = [
  ["primary", "Primary"],
  ["primaryPreferred", "Primary, or a secondary if it is down"],
  ["secondary", "Secondary"],
  ["secondaryPreferred", "Secondary, or the primary if none is up"],
  ["nearest", "Nearest"],
];

/** mongodb:// and mongodb+srv://: the host part holds a seed list, ports and all */
const MONGO_URL = new RegExp(String.raw`^(${schemeAlt(SCHEMES)}):\/\/${LOGIN}([^/?]*)(?:\/([^?]*))?(?:\?(.*))?$`, "i");

export const mongo: EngineDef = {
  group: "Document",
  caps: { ...BASE, ...facts("mongo"), sizes: "schema", stop: { write: "MongoDB may still finish this write after you stop it." }, family: "mongo", label: "MDB", words: "mongodb mongo atlas", aliases: ["mongo", "mongodb"], drivers: /mongo/, schemes: SCHEMES, lang: "mongosh", scope: "docTree", schemaTree: { leaf: "collection", words: { objects: "collections and views", names: "collection and view names" }, system: ["admin", "config", "local"] } },
  // MongoDB: mongodb:// or mongodb+srv:// (no port); a seed list stays as typed; the rest rides in the query string
  conn: {
    addr: "net",
    tlsDefault: certTls,
    portless: (f) => !!f.srv,
    appName: true,
    url: {
      word: "URL",
      build: (p) => {
        const enc = encodeURIComponent;
        const qs = [["authSource", p.authSource], ["replicaSet", p.replicaSet], ["readPreference", p.readPref === "primary" ? "" : p.readPref]].filter(([, v]) => v).map(([k, v]) => `${k}=${enc(v)}`).join("&");
        const port = p.srv || p.host.includes(",") ? "" : p.port;
        return `mongodb${p.srv ? "+srv" : ""}://${authority({ ...p, port })}/${p.database ? enc(p.database) : ""}${qs ? `?${qs}` : ""}`;
      },
      fields: (p) => ({ srv: !!p.srv, authSource: p.authSource ?? "", replicaSet: p.replicaSet ?? "", readPref: p.readPref ?? "primary" }),
    },
    read: {
      parse: (t) => {
        const mg = t.match(MONGO_URL);
        if (!mg) return null;
        const hosts = mg[4] ?? "";
        // one host with its port splits into Host and Port; a seed list stays whole in Host
        const one = !hosts.includes(",") ? /^(.*?)(?::(\d+))?$/.exec(hosts) : null;
        const q = new URLSearchParams(mg[6] ?? "");
        const rp = q.get("readPreference");
        const srv = /\+srv$/i.test(mg[1]);
        return {
          engine: "mongo",
          srv,
          ...login(mg, 2),
          host: one ? one[1] : hosts,
          port: one?.[2] ?? (srv ? "" : String(PORT)),
          database: dec(mg[5]),
          authSource: q.get("authSource") ?? "",
          replicaSet: q.get("replicaSet") ?? "",
          readPref: READ_PREFS.some(([v]) => v === rp) ? (rp as ReadPref) : "primary",
        };
      },
    },
    // an SRV name or a seed list: the host alone
    noPort: (c) => {
      const host = c.host || "localhost";
      return c.srv || host.includes(",") ? host : null;
    },
    tail: portDb,
    draft: (seed) => ({
      srv: !!seed.srv,
      authSource: seed.authSource ?? "",
      replicaSet: seed.replicaSet ?? "",
      readPref: seed.readPref ?? "primary",
      direct: !!seed.direct,
      serverCheck: seed.serverCheck ? String(seed.serverCheck) : "",
    }),
    own: (d) => ({
      // no SSL mode: TLS says it
      sslMode: undefined,
      srv: d.srv || undefined,
      authSource: optStr(d.authSource),
      tls: d.tls || undefined,
      tlsCert: optStr(d.tlsCert),
      replicaSet: optStr(d.replicaSet),
      readPref: d.readPref === "primary" ? undefined : d.readPref,
      direct: d.direct || undefined,
      serverCheck: optNum(d.serverCheck),
    }),
    srv: true,
    blocks: { db: "mongoAuth", advanced: "mongoReads" },
    tlsPanel: {
      kind: "tls",
      help: "An SRV record turns TLS on. Atlas requires it.",
      ca: "~/certs/ca.pem",
      cert: "For X.509 sign-in: one file with the certificate and its key. Leave the user and password empty.",
    },
  },
  alter: null,
  color: "var(--m-get)",
  /** a leaf */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M8 0.8C8 0.8 5 3.2 5 5.9C5 7.4 6.3 8.2 8 8.2C9.7 8.2 11 7.4 11 5.9C11 3.2 8 0.8 8 0.8Z\" style=\"fill:light-dark(#00684a, #00a35c)\"/><path d=\"M8 2.6V8.2\" style=\"stroke:light-dark(#c1f2d6, #0b3b2a)\" stroke-width=\"0.6\" stroke-linecap=\"round\"/></g>",
};
