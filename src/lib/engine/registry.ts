// Every engine, one module each (lib/engine/<id>.ts), in list order: the order engines are listed anywhere, and their
// groups as they first come. A new engine is a module and a line here; the compiler asks for the rest (Engine in
// types/wire.ts, Rust's side). Imports only the engine modules, which import only leaves, so lib/caps.ts,
// lib/connSpec.ts, lib/sql.ts and lib/engines.ts read it without a cycle.

import type { Engine } from "../../types";
import { cassandra } from "./cassandra";
import { clickhouse } from "./clickhouse";
import { cockroach } from "./cockroach";
import { duckdb } from "./duckdb";
import { dynamodb } from "./dynamodb";
import { elasticsearch } from "./elasticsearch";
import { mariadb } from "./mariadb";
import { mongo } from "./mongo";
import { mssql } from "./mssql";
import { mysql } from "./mysql";
import { opensearch } from "./opensearch";
import { oracle } from "./oracle";
import { postgres } from "./postgres";
import { qdrant } from "./qdrant";
import { redis } from "./redis";
import { sqlite } from "./sqlite";
import { supabase } from "./supabase";
import type { EngineDef } from "./types";

export const ENGINE_DEFS: Record<Engine, EngineDef> = {
  postgres,
  mysql,
  mariadb,
  sqlite,
  mssql,
  oracle,
  cockroach,
  supabase,
  mongo,
  redis,
  dynamodb,
  elasticsearch,
  opensearch,
  qdrant,
  clickhouse,
  duckdb,
  cassandra,
};
