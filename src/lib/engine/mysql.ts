// MySQL: its own wire, which MariaDB speaks too
import { MY_SQL } from "../dialect";
import { facts, MY_TYPES, ROLLS_BACK, SQL, sqlNet } from "./kit";
import type { EngineDef } from "./types";

export const mysql: EngineDef = {
  group: "SQL",
  caps: { ...SQL, ...facts("mysql"), ddl: "schema", sizes: "tables", explain: "analyze", stop: { via: "KILL QUERY", write: ROLLS_BACK }, label: "MYSQL", words: "mysql", aliases: ["mysql"], drivers: /mysql/, schemes: ["mysql"], dialect: "mysql", sql: MY_SQL, columnTypes: MY_TYPES, scope: "dbSchema" },
  conn: sqlNet("my"),
  alter: "my",
  color: "var(--m-post)",
  // MySQL and MariaDB's REPLACE INTO
  /** a leaping dolphin */
  glyph: "<path d=\"M3.4 11.8C4.6 7.6 7.6 4.8 11.2 4.4C12.3 4.3 13.2 4.6 13.9 5.2L15.2 5.6L14 6.3C13.6 7.5 12.6 8.1 11.4 7.9C8.6 7.6 6.4 9.2 4.8 12.4Z\" style=\"fill:light-dark(#00758f, #2a9bb5)\"/><path d=\"M7.8 5.8L8.4 3.2L10 5.1Z\" style=\"fill:light-dark(#00758f, #2a9bb5)\"/><path d=\"M4.1 12.1L1.6 11.9L2.6 13.4Z\" style=\"fill:light-dark(#00758f, #2a9bb5)\"/><path d=\"M4.1 12.1L3.9 14.6L5.2 13.3Z\" style=\"fill:light-dark(#00758f, #2a9bb5)\"/><circle cx=\"12.5\" cy=\"5.7\" r=\"0.45\" style=\"fill:light-dark(#ffffff, #0d2a33)\"/><path d=\"M9.4 10.4C10.4 11 10.8 12.2 10.4 13.4M12 9.8C13 10.6 13.3 11.8 12.9 12.9\" style=\"stroke:light-dark(#f29111, #f5a742)\" stroke-width=\"1.1\" stroke-linecap=\"round\"/>",
};
