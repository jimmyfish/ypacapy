// A grid edit target's key, apart from lib/edit.ts: an engine's own edits (lib/engine/dynamodb.ts) read it too, and
// edit.ts reads caps.ts, which reads the engine modules. Imports only types, so anything can import it.

import type { EditTarget } from "./edit";

/** the result columns of a target's key; none when its rows go by rowid */
export const keyCols = (t: EditTarget | null | undefined): number[] => (t?.by.kind === "pk" ? t.by.cols : []);
