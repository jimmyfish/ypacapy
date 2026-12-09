// OpenSearch: Elasticsearch's REST engine and form, its own name and glyph
import { ES_FORM } from "./elasticsearch";
import { BASE, facts, restConn } from "./kit";
import type { EngineDef } from "./types";

export const opensearch: EngineDef = {
  group: "Search",
  caps: { ...BASE, ...facts("opensearch"), family: "es", label: "OS", words: "opensearch search os", aliases: ["opensearch"], drivers: /opensearch/, lang: "Query DSL" },
  conn: restConn(ES_FORM),
  alter: null,
  color: "var(--tag-river)",
  /** a ball under an arc */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M3.4 6.6A6.2 6.2 0 0 1 9.6 0.9\" style=\"stroke:light-dark(#005eb8, #5aa2ec)\" stroke-width=\"1.6\" stroke-linecap=\"round\"/><circle cx=\"9.6\" cy=\"5.4\" r=\"2.2\" style=\"fill:light-dark(#0089c7, #3ec0f2)\"/></g>",
};
