import { create } from "zustand";

/**
 * The Task manager's own state (TaskManager.tsx): the runs Stop was pressed on, until their tab leaves running, so the
 * title strip's popover and the dialog both say "stopping" for them. Apart from the app store: nothing else reads it.
 */
export const useStopping = create<{ ids: Record<string, true>; add: (id: string) => void }>()((set) => ({
  ids: {},
  add: (id) => set((s) => ({ ids: { ...s.ids, [id]: true } })),
}));
