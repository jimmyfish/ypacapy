import { invoke } from "@tauri-apps/api/core";

export interface FontList {
  /** Every installed family, sorted. */
  all: string[];
  /** Families with a monospaced face, sorted. */
  mono: string[];
}

let cached: Promise<FontList> | undefined;

/** Installed font families from the OS, scanned once per app run. Empty lists outside Tauri or on failure. */
export function systemFonts(): Promise<FontList> {
  cached ??= invoke<FontList>("list_fonts").catch(() => {
    cached = undefined; // allow a retry next time
    return { all: [], mono: [] };
  });
  return cached;
}

/** The system stacks: after a chosen family, and alone for the default. */
export const UI_FALLBACK = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const MONO_FALLBACK = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

/** A family picked in Settings ("JetBrains Mono") becomes a quoted stack with system fallbacks; a full stack is used as is. */
export function stack(font: string | undefined, fallback: string): string | undefined {
  const f = font?.trim();
  if (!f) return undefined;
  return f.includes(",") ? f : `"${f.replace(/"/g, "")}", ${fallback}`;
}
