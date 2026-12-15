// Widgets used with the mouse get a small window of their own right on the widget (see pins.rs): the desktop layer
// sits behind the icons, where no click reaches.
import type { Widget, WidgetKind } from "../core/widgets";
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const call = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export const PINNED: ReadonlySet<WidgetKind> = new Set<WidgetKind>(["mixer", "specs", "folder"]);
/** The window label for a widget, as pins.rs makes it. */
export const labelOf = (id: string) => "pin-" + id.replace(/[^A-Za-z0-9_-]/g, "_");
/** `drop`: a folder folded to its bar, where its window goes while open (physical px; `up` = above the bar). */
export interface Spot { id: string; x: number; y: number; w: number; h: number; widget: Widget; drop?: { y: number; h: number; up: boolean; top: number; bottom: number } }

export const pins = {
  /** From a desktop layer page: where its pinned widgets are (physical screen px). */
  report: (spots: Spot[]) => (isTauri() ? call<void>("pin_spots", { spots }) : Promise.resolve()),
  /** From a pinned window: its widget, now and whenever it changes. */
  watch: (cb: (s: Spot) => void) => {
    if (!isTauri()) return () => {};
    let off: (() => void) | undefined, gone = false;
    void call<Spot | null>("pin_spot").then((s) => { if (s && !gone) cb(s); });
    // Every pinned window hears every widget's news: take only this window's own.
    void import("@tauri-apps/api/webviewWindow").then(async ({ getCurrentWebviewWindow }) => {
      const me = getCurrentWebviewWindow().label;
      const ev = await import("@tauri-apps/api/event");
      return ev.listen<Spot>("pin-spot", (e) => { if (labelOf(e.payload.id) === me) cb(e.payload); });
    }).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); };
  },
};
