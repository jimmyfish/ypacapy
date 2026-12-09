import "./LevelPicker.css";
import { useRef } from "react";
import { LEVELS, type SecurityLevel } from "../types";
import { useStore } from "../store";
import { usePopover } from "../lib/usePopover";
import { MenuList, type MenuItem } from "./MenuList";
import { ChevronDown, Lock, Shield, ShieldOff, icoC, ico } from "./Icon";

export const LEVEL_ICON: Record<SecurityLevel, typeof Shield> = { none: ShieldOff, low: Shield, strict: Lock };

/**
 * The security level menu (the tab bar's and a dialog field's): the three levels with their icon, name and what each
 * does, a tick on the picked one, under an optional note. Strict is greyed out until the app has a passphrase (unless
 * it's Strict already); `passHint` says where to set one.
 */
export function LevelMenu({ label, note, value, onPick, unit = "statement", passHint = "Set a passphrase in Settings first" }: { label: string; note?: string; value: SecurityLevel; onPick: (l: SecurityLevel) => void; unit?: string; passHint?: string }) {
  const passSet = useStore((s) => s.pass.set);
  const items: MenuItem[] = LEVELS.map(([l, text, desc]) => {
    const I = LEVEL_ICON[l];
    const why = l === "strict" && !passSet && value !== "strict" ? passHint : "";
    // the levels say statements; unit is the engine's word (a Redis command, a request)
    return { label: text, icon: <I {...ico} />, checked: l === value, disabled: !!why, desc: why || desc.replace("statement", unit), run: () => onPick(l) };
  });
  return <MenuList className="guard-menu" label={label} items={note ? [{ note }, ...items] : items} />;
}

/** A dialog field for a security level that opens the tab bar's level menu. */
export function LevelSelect({ id, value, onChange, unit, passHint }: { id: string; value: SecurityLevel; onChange: (l: SecurityLevel) => void; unit?: string; passHint?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const pop = usePopover(btn);
  const [, label] = LEVELS.find(([l]) => l === value) ?? LEVELS[0];
  const Icon = LEVEL_ICON[value] ?? ShieldOff;
  return (
    <div className="menu-anchor level-pick" ref={pop.rootRef}>
      <button ref={btn} type="button" id={id} className="field set-choice level-btn" data-level={value} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => (pop.open ? pop.close(false) : pop.show())}>
        <Icon {...icoC("guard-ico")} />
        <span className="env-name">{label}</span>
        <ChevronDown {...icoC("select-chev")} />
      </button>
      {pop.open && (
        <LevelMenu
          label="Security level"
          unit={unit}
          value={value}
          passHint={passHint}
          onPick={(l) => {
            pop.close(false);
            if (l !== value) onChange(l);
          }}
        />
      )}
    </div>
  );
}
