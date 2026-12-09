// Redis and Valkey: keys, numbered databases, its own sidebar
import { authority, AUTHORITY, BASE, ENGINE_FACTS, facts, login, optNum, optStr, schemeAlt } from "./kit";
import type { EngineDef } from "./types";

const SCHEMES = ["redis", "rediss", "valkey", "valkeys"];
const PORT = ENGINE_FACTS.redis.port;
const REDIS_STOP = "Redis can't stop a command once it starts. Capy gave up waiting and grabs a fresh connection for the next one.";

/** redis://, rediss://, and Valkey's own */
const REDIS_URL = new RegExp(String.raw`^(${schemeAlt(SCHEMES)}):\/\/${AUTHORITY}(?:\/(\d*))?`, "i");

export const redis: EngineDef = {
  group: "Key-value",
  caps: { ...BASE, ...facts("redis"), family: "redis", label: "REDIS", words: "redis valkey cache", aliases: ["redis", "valkey"], drivers: /redis|valkey/, schemes: SCHEMES, lang: "Redis", cancelled: REDIS_STOP, timedOut: REDIS_STOP, help: { db: "A number, 0 to 15. Empty uses 0. Capy only peeks at this one." } },
  // Redis: redis:// or rediss:// (TLS on, off until picked); the database is the number after the slash
  conn: {
    addr: "net",
    tlsDefault: () => "off",
    appName: true,
    url: { word: "URL", build: (p) => `redis${p.tls ? "s" : ""}://${authority(p)}${p.database ? `/${p.database}` : ""}` },
    read: {
      parse: (t) => {
        const rd = t.match(REDIS_URL);
        return rd ? { engine: "redis", tls: /s$/i.test(rd[1]), ...login(rd, 2), host: rd[4], port: rd[5] || String(PORT), database: rd[6] ?? "" } : null;
      },
    },
    // the database is a number, shown as db0
    tail: (c, port) => `${port} / db${c.database?.trim() || "0"}`,
    draft: (seed) => ({ keySep: seed.keySep ?? ":", scanCount: seed.scanCount ? String(seed.scanCount) : "" }),
    own: (d) => ({
      tls: d.tls && d.tls !== "off" ? d.tls : undefined,
      tlsCert: optStr(d.tlsCert),
      keySep: d.keySep === ":" ? undefined : d.keySep,
      scanCount: optNum(d.scanCount),
    }),
    dbField: () => ({ placeholder: "0" }),
    dbDigits: true,
    blocks: { advanced: "redisKeys" },
    tlsPanel: {
      kind: "tls",
      help: "On uses rediss://. ElastiCache with encryption in transit requires it.",
      ca: "~/certs/ca.pem",
      cert: "A file with the certificate and its key. Needed only when the server asks for one.",
    },
  },
  alter: null,
  color: "var(--tag-alizarin)",
  /** three stacked layers */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M8 1.2L12.2 2.9L8 4.6L3.8 2.9Z\" style=\"fill:light-dark(#d82c20, #ff5a4e)\"/><path d=\"M3.8 4.1L8 5.8L12.2 4.1V5.2L8 6.9L3.8 5.2Z\" style=\"fill:light-dark(#a41e11, #e8443a)\"/><path d=\"M3.8 6.1L8 7.8L12.2 6.1V7.2L8 8.9L3.8 7.2Z\" style=\"fill:light-dark(#a41e11, #e8443a)\"/></g>",
};
