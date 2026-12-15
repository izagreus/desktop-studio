// Opening files and pages, saving look files (Tauri only). Nothing here moves or changes a file.
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const call = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export type Portal = { path: string; rect?: { x: number; y: number; w: number; h: number } };

export const tools = {
  available: isTauri,
  /** Like a double-click in Explorer. */
  open: (path: string) => call<void>("open_item", { path }),
  feedback: (kind: "bug" | "idea") => (isTauri() ? call<void>("open_feedback", { kind }) : Promise.resolve(void window.open("https://github.com/izagreus/desktop-studio/issues/new", "_blank"))),
  /** Saves into Documents\Desktop Studio and shows it in Explorer; returns the path. */
  saveLook: (text: string) => call<string>("save_look", { text }),
  /** Saves a problem report (with the app and Windows version and the desktop window tree added) the same way. */
  saveReport: (text: string) => call<string>("save_report", { text }),
  /** Ctrl+Alt+F on or off. */
  searchShortcut: (enabled: boolean) => call<void>("search_shortcut", { enabled }),
  /** Ctrl+Alt+N: a new note from anywhere, without opening the app. */
  noteShortcut: (enabled: boolean) => call<void>("note_shortcut", { enabled }),
  searchToggle: () => call<void>("search_toggle"),
  /** A key per desktop file that copies of it share (path -> key); folders and unreadable files are left out. */
  dupKeys: (paths: string[]) => call<Record<string, string>>("dup_keys", { paths }),
  /** Moves copies to the Recycle Bin, only those that still have a file like them left on the desktop. */
  recycleCopies: (paths: string[]) => call<number>("recycle_copies", { paths }),
  /** Listen for double-clicks on empty spots of the desktop (physical screen px), for folder widgets. */
  desktopClicks: (on: boolean) => call<void>("desktop_clicks", { on }),
  /** Windows' "Show desktop icons" is on. */
  iconsShown: () => call<boolean>("desktop_icons_shown"),
  /** Listen for drags that end on the desktop: icons dragged in Explorer onto a group's panel join that group. */
  desktopDrops: (on: boolean) => call<void>("desktop_drops", { on }),
  onDesktopDrop: async (cb: () => void) => (await import("@tauri-apps/api/event")).listen("desktop-drop", () => cb()),
  onDesktopDblClick: async (cb: (p: { x: number; y: number }) => void) => (await import("@tauri-apps/api/event")).listen<{ x: number; y: number }>("desktop-dblclick", (e) => cb(e.payload)),
  /** Windows' folder window; null when cancelled. */
  pickFolder: () => call<string | null>("pick_folder"),
  /** The note edit box, over the note on the desktop (physical screen px). */
  noteOpen: (r: { x: number; y: number; w: number; h: number }) => call<void>("note_open", r),
  noteHide: () => call<void>("note_hide"),
  /** Puts text on the clipboard. */
  copyText: (text: string) => call<void>("copy_text", { text }),
  /** Asks the desktop layers which folder-widget row or note (if any) is at this screen point. */
  probePortal: async (x: number, y: number): Promise<Portal | null> => {
    const ev = await import("@tauri-apps/api/event");
    const req = Math.floor(Math.random() * 1e9);
    return new Promise((done) => {
      let un: (() => void) | undefined;
      const finish = (hit: Portal | null) => { clearTimeout(timer); un?.(); done(hit); };
      const timer = setTimeout(() => finish(null), 300);
      void ev.listen<{ req: number; path: string | null; rect?: Portal["rect"] }>("portal-answer", (e) => { if (e.payload.req === req && e.payload.path) finish({ path: e.payload.path, rect: e.payload.rect }); })
        .then((u) => { un = u; void ev.emit("portal-probe", { req, x, y }); });
    });
  },
};
