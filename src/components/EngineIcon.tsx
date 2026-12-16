import "./EngineIcon.css";
import type { Engine } from "../types";
import { ENGINE_DEFS } from "../lib/engine/registry";
import { ENGINE_LABEL } from "../lib/caps";

/**
 * Connection type icons in capy style: ypacapy's own flat drawings, one animal or object per engine in its brand
 * colours (an elephant for PostgreSQL, a dolphin for MySQL, a duckling for DuckDB). Not vendor logo files. Each is its
 * engine module's glyph (lib/engine/<id>.ts), ported from the Hallmark preview's .hallmark/build/capy-glyphs.mjs, the
 * source of truth: change a glyph there, then copy it to the module. 16x16; every colour is a light-dark() pair, so it
 * follows the color-scheme every theme and scheme sets (tokens.css, schemeTokens() in themes.ts). The markup is fixed
 * strings from those modules, never user data.
 */
export function EngineIcon({ engine, size = 16, className }: { engine: Engine; size?: number; className?: string }) {
  return (
    <svg
      className={`engine-ico${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: each glyph is a fixed SVG string from its engine module (lib/engine/<id>.ts), never user data
      dangerouslySetInnerHTML={{ __html: ENGINE_DEFS[engine].glyph }}
    />
  );
}

/** An engine's short tag (caps' label: PG, MYSQL) in its colour (its module's `color`): coloured text like HTTP
 *  method labels, never a chip. Its size is the shared .e rule's (src/styles.css) */
export function EngineTag({ engine }: { engine: Engine }) {
  return (
    <span className="e" style={{ color: ENGINE_DEFS[engine].color }}>
      {ENGINE_LABEL[engine]}
    </span>
  );
}
