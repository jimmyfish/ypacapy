import { useRestartClass } from "../lib/useRestartClass";

/**
 * The capybara soaking in its onsen: water rings under it, steam above (styles.css, .about-onsen). About and Settings ›
 * Updates let a click drop it back into the water, so the rings start over from the middle; an empty state's capy only
 * greets (`still`). Drawn for the eye only.
 */
export function Onsen({ className, still }: { className?: string; still?: boolean }) {
  const [ref, ping] = useRestartClass("ping");
  const inner = (
    <>
      <span className="steam">
        <b />
        <b />
        <b />
      </span>
      <i />
      <i />
      <i />
      <img src="/app-icon.png" alt="" />
    </>
  );
  const cls = `${className ? `${className} ` : ""}about-onsen ping`;
  // the empty states' is a span, inside their own block; the clickable one a block of its own
  return still ? (
    <span className={cls} aria-hidden="true">
      {inner}
    </span>
  ) : (
    <div className={cls} ref={ref} aria-hidden="true" onClick={ping}>
      {inner}
    </div>
  );
}
