import type { Engine } from "../types";
import { writes } from "./engines";

// a write, roughly, from the first word: only for the Task manager's tag and note, never for the guard (that's Rust's)

/** the text without its leading blanks and comments (--, #, block comments) */
export const stripLead = (t: string) => t.replace(/^(\s+|--[^\n]*(\n|$)|#[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)+/, "");

/** whether the text reads as a write on this engine, from its first word */
export const isWrite = (engine: Engine, text: string) => writes(engine, stripLead(text));
