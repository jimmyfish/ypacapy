// The Connect dialog's test line. The engines' own words in it (connSpec's test: testing, ok and fail) live with each
// engine: lib/engine/dynamodb.ts, lib/engine/oracle.ts, lib/engine/supabase.ts. Pure: no React, no store; components/ConnTest.tsx runs the
// test and draws the line.

import type { Engine } from "../types";
import type { ConnDraft } from "./connDraft";

// mismatch: connected, but the cluster is the other one of Elasticsearch and OpenSearch. An ok line can offer a swap
// too (MySQL and MariaDB share a driver, so nothing is wrong): `swapped` is the line once it's taken. copy: a command
// to run in a terminal, with a button that copies it (DynamoDB's aws sso login). title: the server's own words, where
// the line says it its own way. fix: a button that changes the fields and tests again (Oracle's Connect by SID).
// install: DuckDB's driver isn't there, with Install DuckDB
export type TestLine = { kind: "testing" | "ok" | "fail" | "stopped" | "mismatch"; text: string; swap?: Engine; swapped?: string; copy?: string; title?: string; fix?: { label: string; patch: Partial<ConnDraft> }; install?: boolean };
