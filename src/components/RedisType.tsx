import "./RedisType.css";

/** Redis: a key's type as a badge, coloured from the connection palette (River, Amethyst, Emerald, Carrot, Sunflower, Turquoise) */
const TYPE_BADGE: Record<string, [string, number]> = { string: ["STR", 1], hash: ["HASH", 4], list: ["LIST", 2], set: ["SET", 3], zset: ["ZSET", 7], stream: ["STREAM", 5] };
export function RedisType({ type }: { type: string }) {
  const [label, n] = TYPE_BADGE[type] ?? [type.replace(/[^A-Za-z]/g, "").slice(0, 6).toUpperCase() || "?", 8];
  return (
    <span className="rtype" style={{ "--fg": `var(--proj-${n}-fg)`, "--bg": `var(--proj-${n}-bg)` } as React.CSSProperties} title={type}>
      {label}
    </span>
  );
}
