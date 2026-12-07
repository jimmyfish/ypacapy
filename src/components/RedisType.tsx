import "./RedisType.css";
import { redisType } from "../lib/rediscli";

/** Redis: a key's type as a badge, coloured from the connection palette (REDIS_TYPES' badge and color); a module's type in grey */
export function RedisType({ type }: { type: string }) {
  const t = redisType(type);
  const [label, n] = t ? [t.badge, t.color] : [type.replace(/[^A-Za-z]/g, "").slice(0, 6).toUpperCase() || "?", 8];
  return (
    <span className="rtype" style={{ "--fg": `var(--proj-${n}-fg)`, "--bg": `var(--proj-${n}-bg)` } as React.CSSProperties} title={type}>
      {label}
    </span>
  );
}
