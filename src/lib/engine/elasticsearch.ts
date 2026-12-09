// Elasticsearch: a REST engine (its tree, tabs and words are lib/esTab.ts'); OpenSearch shares its form
import { OWN, restConn } from "./kit";
import type { EngineDef, RestForm } from "./types";

// TLS on for a new one: security on, as Elasticsearch 8 starts
export const ES_FORM: RestForm = {
  password: true,
  newTls: "on",
  keyHelp: "The encoded key, as Kibana shows it once. ypacapy sends it as ApiKey in the Authorization header.",
  tlsHelp: "On uses https. Elastic Cloud requires it, and so does a cluster with security on.",
  caHelp: "A self-managed Elasticsearch 8 makes its own CA: config/certs/http_ca.crt.",
  certHelp: "For PKI sign-in: one file with the certificate and its key. Needed only when the cluster asks for one.",
};

export const elasticsearch: EngineDef = {
  group: "Search",
  caps: { ...OWN, family: "es", name: "Elasticsearch", label: "ES", words: "elasticsearch elastic search es", aliases: ["elastic", "elasticsearch", "es"], drivers: /elasticsearch|^elastic$/, port: 9200, lang: "Query DSL" },
  // with a Cloud ID (the Connection type's third choice) there's no host:port to say
  conn: {
    ...restConn(ES_FORM),
    draft: (seed) => ({ pathPrefix: seed.pathPrefix ?? "", cloudId: seed.cloudId ?? "" }),
    cloud: true,
    test: { testing: (c, server) => (c.cloudId ? "Connecting to Elastic Cloud" : `Connecting to ${server}`) },
  },
  alter: null,
  /** three index bars */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><rect x=\"4\" y=\"1.2\" width=\"7.8\" height=\"2\" rx=\"1\" style=\"fill:light-dark(#f0b400, #fec514)\"/><rect x=\"4\" y=\"3.6\" width=\"5.6\" height=\"2\" rx=\"1\" style=\"fill:light-dark(#00a69b, #24d0c4)\"/><rect x=\"4\" y=\"6\" width=\"6.8\" height=\"2\" rx=\"1\" style=\"fill:light-dark(#d6337f, #f76aab)\"/></g>",
};
