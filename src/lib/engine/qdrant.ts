// Qdrant: a REST engine (its tree, tabs and words are lib/qdTab.ts'), signed in with an API key or nothing
import { BASE, ENGINE_FACTS, facts, restConn } from "./kit";
import type { EngineDef } from "./types";

const PORT = ENGINE_FACTS.qdrant.port;

export const qdrant: EngineDef = {
  group: "Vector",
  caps: { ...BASE, ...facts("qdrant"), family: "qd", label: "QD", words: "qdrant vector embeddings similarity", aliases: ["qdrant"], drivers: /qdrant/, lang: "Request" },
  conn: {
    // TLS off for a new one: a local server speaks http, and Qdrant Cloud's https:// URL turns it on
    ...restConn({
      password: false,
      newTls: "off",
      keyHelp: "Qdrant Cloud's database API key, or the api_key in the server's config. ypacapy sends it as the api-key header.",
      tlsHelp: "On uses https. Qdrant Cloud requires it.",
      caHelp: "Only for a server whose certificate a public CA didn't sign.",
      certHelp: "One file with the certificate and its key. Needed only when the server asks for one.",
    }),
    // an http(s) URL on its port or a Qdrant Cloud host is its own
    read: { sniff: (host, port) => port === String(PORT) || /\.cloud\.qdrant\.io$/i.test(host) },
  },
  alter: null,
  color: "var(--tag-amethyst)",
  /** a vector between two points */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M5.8 7.6L11.2 2.2\" style=\"stroke:light-dark(#dc244c, #ff5c7c)\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><path d=\"M8 1.9H11.5V5.4\" style=\"stroke:light-dark(#dc244c, #ff5c7c)\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><circle cx=\"4.5\" cy=\"3.4\" r=\"1.3\" style=\"fill:light-dark(#24386c, #8fa6e0)\"/><circle cx=\"12.6\" cy=\"7\" r=\"1.3\" style=\"fill:light-dark(#24386c, #8fa6e0)\"/></g>",
};
