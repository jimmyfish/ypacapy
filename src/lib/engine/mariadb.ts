// MariaDB: MySQL's wire protocol, so the same driver and the same SQL; its own name and glyph, so it's found by name
import { MY_SQL } from "../dialect";
import { facts, MY_TYPES, ROLLS_BACK, SQL, sqlNet } from "./kit";
import type { EngineDef } from "./types";

const net = sqlNet("my");

export const mariadb: EngineDef = {
  group: "SQL",
  caps: { ...SQL, ...facts("mariadb"), ddl: "schema", sizes: "tables", explain: "analyze", stop: { via: "KILL QUERY", write: ROLLS_BACK }, label: "MARIA", words: "mariadb maria mysql", aliases: ["mariadb"], drivers: /mariadb/, schemes: ["mariadb"], dialect: "mariadb", sql: MY_SQL, columnTypes: MY_TYPES, scope: "dbSchema" },
  // MariaDB takes mysql:// URLs too: while it's picked one doesn't switch it, nor does an import's MARIADB_URL
  conn: { ...net, read: { picks: "last", hinted: true } },
  alter: "my",
  color: "var(--tag-carrot)",
  /** a sea lion */
  glyph: "<path d=\"M1.2 13C2.6 13.8 5.6 14 8.4 13.6C10.6 13.3 12 12.2 12.4 10.4L12.8 7.4C13 6.5 13.7 6 14.6 6C15.3 6 15.6 5.4 15.2 4.9C14.6 4.2 13.5 3.7 12.3 3.8C10.9 3.9 10 5.1 9.9 6.6L9.6 9.2C9.3 10.6 8 11.4 6.2 11.6C4.4 11.8 2.6 12 1.2 13Z\" style=\"fill:light-dark(#c0765a, #e0a084)\"/><path d=\"M9.6 11.6C10.6 12.4 11.4 13.4 11.7 14.5C10.3 14.6 9 14 8.3 13.1Z\" style=\"fill:light-dark(#9a5a42, #c4866a)\"/><path d=\"M2.2 12.5L0.5 11.4L0.8 13.2ZM2.2 12.9L0.8 14.4L2.8 14.2Z\" style=\"fill:light-dark(#9a5a42, #c4866a)\"/><circle cx=\"12.9\" cy=\"4.9\" r=\"0.5\" style=\"fill:light-dark(#ffffff, #2b1a13)\"/>",
};
