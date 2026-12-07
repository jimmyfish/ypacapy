import { useState } from "react";

/**
 * What a number field shows: the saved value, or what's being typed (a draft) until the field is left. Leaving it puts
 * the saved value back, so a half-typed or refused number never stays. No copy of the value to keep in step.
 */
export function useNumDraft(value: number) {
  const [draft, setDraft] = useState<string | null>(null);
  return { text: draft ?? String(value), edit: setDraft, done: () => setDraft(null) };
}

/**
 * A number field, saved as it's typed: each draft `accept` takes is committed at once; leaving the field shows the
 * saved value again. `clean` tidies what's typed (digits only); `invalid` marks a refused draft red. With `unit`, its
 * word sits after the field. A parent that words its help by the draft passes its own `draft` (useNumDraft).
 */
export function NumField({
  id,
  value,
  unit,
  className = "field",
  accept,
  clean,
  invalid,
  draft,
  onCommit,
}: {
  id: string;
  value: number;
  unit?: string;
  className?: string;
  accept: (text: string) => boolean;
  clean?: (text: string) => string;
  invalid?: boolean;
  draft?: ReturnType<typeof useNumDraft>;
  onCommit: (n: number) => void;
}) {
  const own = useNumDraft(value);
  const d = draft ?? own;
  const field = (
    <input
      id={id}
      className={className}
      inputMode="numeric"
      value={d.text}
      aria-invalid={invalid ? !accept(d.text) : undefined}
      onChange={(e) => {
        const t = clean ? clean(e.target.value) : e.target.value;
        d.edit(t);
        if (accept(t)) onCommit(Number(t.trim()));
      }}
      onBlur={d.done}
    />
  );
  return unit ? (
    <span className="unit-field">
      {field}
      <span className="unit">{unit}</span>
    </span>
  ) : (
    field
  );
}

/** digits only, for a whole number that can't go below 0 */
export const digits = (t: string) => t.replace(/\D/g, "");

/** a whole number from min to max, as typed */
export const inRange = (min: number, max: number) => (t: string) => t !== "" && Number(t) >= min && Number(t) <= max;
