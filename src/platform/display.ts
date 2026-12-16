// Display changes from Windows (src-tauri/src/display_watch.rs) and the layout memory file (layout-memory.json).
// Outside the app (browser preview, tests) there are no events and the memory lives in localStorage.
import { migrateMemory, type LayoutMemory } from "../core/layoutMemory";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
async function core() { return import("@tauri-apps/api/core"); }
async function ev() { return import("@tauri-apps/api/event"); }

const LS_KEY = "desktop-studio.layout-memory";

export type DisplayReason = "display" | "dpi" | "workarea" | "icons" | "resume" | "explorer";

export const displayApi = {
  /** Windows changed the displays (coalesced bursts). Returns the unlisten function. */
  onChange: async (cb: (reasons: DisplayReason[]) => void): Promise<() => void> => {
    if (!isTauri()) return () => {};
    return (await ev()).listen<DisplayReason[]>("display-changed", (e) => cb(e.payload ?? []));
  },
  /** The stored memory, migrated; `writable` is false for a file from a newer version (never overwritten). */
  load: async (): Promise<{ memory: LayoutMemory; writable: boolean }> => {
    try {
      const raw = isTauri() ? await (await core()).invoke<unknown>("load_layout_memory") : JSON.parse(localStorage.getItem(LS_KEY) ?? "null");
      return migrateMemory(raw);
    } catch {
      return { ...migrateMemory(null), writable: false }; // unreadable now: don't write over it this run
    }
  },
  save: async (m: LayoutMemory): Promise<void> => {
    if (isTauri()) { await (await core()).invoke("save_layout_memory", { memory: m }); return; }
    try { localStorage.setItem(LS_KEY, JSON.stringify(m)); } catch { /* session only */ }
  },
};
