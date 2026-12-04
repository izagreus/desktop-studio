// Opening files and pages, saving look files (Tauri only). Nothing here moves or changes a file.
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const call = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export const tools = {
  available: isTauri,
  /** Like a double-click in Explorer. */
  open: (path: string) => call<void>("open_item", { path }),
  feedback: (kind: "bug" | "idea") => (isTauri() ? call<void>("open_feedback", { kind }) : Promise.resolve(void window.open("https://github.com/izagreus/desktop-studio/issues/new", "_blank"))),
  /** Saves into Documents\Desktop Studio and shows it in Explorer; returns the path. */
  saveLook: (text: string) => call<string>("save_look", { text }),
  /** Ctrl+Alt+F on or off. */
  searchShortcut: (enabled: boolean) => call<void>("search_shortcut", { enabled }),
  searchToggle: () => call<void>("search_toggle"),
  /** Listen for double-clicks on empty spots of the desktop (physical screen px). */
  desktopClicks: (on: boolean) => call<void>("desktop_clicks", { on }),
  onDesktopDblClick: async (cb: (p: { x: number; y: number }) => void) => (await import("@tauri-apps/api/event")).listen<{ x: number; y: number }>("desktop-dblclick", (e) => cb(e.payload)),
  /** Hides the desktop icons or shows them again; true = now hidden. */
  iconsToggle: () => call<boolean>("desktop_icons_toggle"),
  /** Windows' folder window; null when cancelled. */
  pickFolder: () => call<string | null>("pick_folder"),
  /** Asks the desktop layers which folder-widget row (if any) is at this screen point. */
  probePortal: async (x: number, y: number): Promise<string | null> => {
    const ev = await import("@tauri-apps/api/event");
    const req = Math.floor(Math.random() * 1e9);
    return new Promise((done) => {
      let un: (() => void) | undefined;
      const finish = (path: string | null) => { clearTimeout(timer); un?.(); done(path); };
      const timer = setTimeout(() => finish(null), 300);
      void ev.listen<{ req: number; path: string | null }>("portal-answer", (e) => { if (e.payload.req === req && e.payload.path) finish(e.payload.path); })
        .then((u) => { un = u; void ev.emit("portal-probe", { req, x, y }); });
    });
  },
  iconsHidden: () => call<boolean>("desktop_icons_hidden"),
};
