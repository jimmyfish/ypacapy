import type { ColType } from "./engine/types";

/**
 * The column editor's Type list (T29). Each suggestion is a name, or the name that goes in with its other spellings
 * (bigint, int8). Typing narrows the list: a type whose name or spelling starts with the text first, then the rest
 * that contain it, each in the engine's order. Either spelling ticks the type a column already has.
 */
export type TypeRow = { name: string; /** the spelling shown greyed beside it: the one typed, else the first */ also?: string; current: boolean };

const names = (t: ColType): readonly string[] => (typeof t === "string" ? [t] : t);

/** the rows for what's typed (q: "" lists them all); cur is the cell's value, ticked under any spelling */
export function typeRows(types: readonly ColType[], q: string, cur: string): TypeRow[] {
  const s = q.trim().toLowerCase();
  const c = cur.trim().toLowerCase();
  const any = (t: ColType, f: (n: string) => boolean) => names(t).some((n) => f(n.toLowerCase()));
  const starts = types.filter((t) => any(t, (n) => n.startsWith(s)));
  const rest = s ? types.filter((t) => !starts.includes(t) && any(t, (n) => n.includes(s))) : [];
  return [...starts, ...rest].map((t) => {
    const [name, ...other] = names(t);
    const hit = s && !name.toLowerCase().includes(s) ? other.find((n) => n.toLowerCase().includes(s)) : undefined;
    return { name, also: hit ?? other[0], current: !!c && any(t, (n) => n === c) };
  });
}
