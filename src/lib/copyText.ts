import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { errText } from "./api";

/** Copies text to the clipboard and says so (Copied the value), or says why it couldn't. true once it's copied. */
export async function copyText(text: string, what: string): Promise<boolean> {
  const st = useStore.getState();
  try {
    if (!navigator.clipboard) throw new Error("The clipboard isn't there");
    await navigator.clipboard.writeText(text);
    st.showToast(`Copied ${what}`);
    return true;
  } catch (e) {
    st.showToast(errText(e));
    return false;
  }
}

/** how long a copy button shows its check (preview .hallmark/preview/copy.html) */
const COPIED_MS = 1200;

/**
 * A copy button's answer: copy(text, what, key) copies as copyText does and, once it's copied, marks key for 1.2 s so
 * the button shows the check (Check for Copy, data-copied, the words say Copied). copied(key) is true meanwhile; key
 * tells apart buttons that share one hook (a card's index). A failed copy marks nothing: the toast says why.
 */
export function useCopied() {
  const [mark, setMark] = useState<string | number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string, what: string, key: string | number = "") => {
    const ok = await copyText(text, what);
    if (ok) {
      clearTimeout(timer.current);
      setMark(key);
      timer.current = setTimeout(() => setMark(null), COPIED_MS);
    }
    return ok;
  }, []);
  const copied = (key: string | number = "") => mark === key;
  return { copied, copy };
}
