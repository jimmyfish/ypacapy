import { save } from "@tauri-apps/plugin-dialog";
import { useStore } from "../store";
import { api, errText } from "./api";

/**
 * Save as a file on this Mac: the save dialog (name.ext, its title; filter: the file type's name, when the dialog
 * should only offer that one), then the text. The path once it's written; null when the dialog was cancelled or the
 * write failed (a toast says why).
 */
export async function saveText(name: string, ext: string, title: string, text: string, filter?: string): Promise<string | null> {
  const path = await save({ defaultPath: `${name}.${ext}`, title, ...(filter ? { filters: [{ name: filter, extensions: [ext] }] } : {}) }).catch(() => null);
  if (!path) return null;
  try {
    await api.writeTextFile(path, text);
    return path;
  } catch (e) {
    useStore.getState().showToast(errText(e));
    return null;
  }
}
