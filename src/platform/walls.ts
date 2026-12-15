// Wallpaper files (Tauri only). The app remembers where they are; it never copies, changes or deletes them.
import type { WallLibrary } from "../core/wallpapers";

export interface WeVideo { path: string; title: string; preview: string | null }

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const call = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export const walls = {
  available: isTauri,
  list: () => (isTauri() ? call<WallLibrary>("walls_list") : Promise.resolve<WallLibrary>({ folder: null, files: [] })),
  /** Open a file / folder window. Nothing changes when the user cancels. */
  addFiles: () => call<WallLibrary>("walls_add_files"),
  pickFolder: () => call<WallLibrary>("walls_pick_folder"),
  forgetFolder: () => call<WallLibrary>("walls_forget_folder"),
  /** Takes it off the list; the file itself stays. */
  forget: (path: string) => call<WallLibrary>("walls_forget", { path }),
  /** Video wallpapers in the user's Wallpaper Engine library (read only, played from where they are). */
  weVideos: () => (isTauri() ? call<WeVideo[]>("we_videos") : Promise.resolve<WeVideo[]>([])),
  openSite: (id: string) => call<void>("walls_open_site", { id }),
  /** A game or a maximised window hides the desktop on the layer's screen. */
  /** Nobody can see this screen's desktop now (a full-screen app, or a maximised window on it). */
  /** any: an open app window counts too, not only a maximised or full-screen one. */
  covered: (at?: { x: number; y: number; w: number; h: number }, any = false) => (isTauri() ? call<boolean>("desktop_covered", { at: at ?? null, any }) : Promise.resolve(false)),
};

/** Same as Tauri's convertFileSrc on Windows; the app allows only files on the list. */
export const fileUrl = (path: string) => `http://asset.localhost/${encodeURIComponent(path)}`;
