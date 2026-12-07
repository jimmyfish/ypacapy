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
