// Bridge to the experimental desktop widget layer and the edit overlay (Tauri only).
import type { GlassPanel, ScreenEdges } from "../core/glass";
import type { PanelStyle } from "../core/style";
import type { Lang } from "../core/i18n";
import type { Rect } from "../core/types";
import type { Wallpaper } from "./../core/wallpapers";
import type { Weather, Widget, WidgetSize } from "../core/widgets";

export interface LayerScene {
  /** Monitor bounds in virtual-screen physical px. */
  monitor: Rect;
  style: PanelStyle;
  panels: GlassPanel[];
  /** Icon-cell rect of each panel (monitor-local cells) and the grid size, for the edit overlay. */
  /** Widgets are in here too, with groupId "w:<id>" and the sizes they can take. */
  frames: { groupId: string; name: string; x: number; y: number; w: number; h: number; sizes?: Record<WidgetSize, { w: number; h: number }> }[];
  /** `fit`: the glass is only this part of the widget's height (0..1), top first: a folder or mixer with little in it
   *  shows no empty glass below (its cells stay reserved, so nothing moves). */
  widgets?: { widget: Widget; rect: Rect; style: PanelStyle; weather?: Weather; fit?: number }[];
  /** The size of the grid, and how things meet the screen edges. */
  edges?: ScreenEdges;
  /** How many screens there are (the edit overlay says widgets can be dragged across). */
  screens?: number;
  /** The app's language, for the edit overlay. */
  lang?: Lang;
  spacing: { x: number; y: number };
  /** DPI scale of the monitor (1 = 100 %). */
  scale?: number;
  /** Icon positions (view px) the panels were drawn for; if icons move elsewhere, the panels are dropped. */
  positions?: Record<string, { x: number; y: number }>;
  /** Wallpaper Engine is drawing the wallpaper: paint panels only, no background. */
  transparent?: boolean;
  /** For live moves in the edit overlay: grid geometry (view px), usable columns and the gap between panels. */
  grid?: { ox: number; oy: number; colStart: number; rowStart: number; cols: number; rows: number; margin: number; gap: number };
  /** Cells nothing may be dropped on (the notch / island and its gap). */
  avoid?: { x: number; y: number; w: number; h: number }[];
  /** Name and path of each placed icon (the edit overlay draws them while their group is dragged). */
  items?: Record<string, { name: string; path: string }>;
  /** Each group's items in layout order (row-major inside the panel). */
  members?: Record<string, string[]>;
  /** Original wallpaper to draw underneath (never our own glass image). */
  wallpaper: { path: string | null; mode: number; color: string };
  /** Picked in the app, drawn over the original. */
  custom?: Wallpaper | null;
  /** How many screens play a moving wallpaper of ours now (they share the graphics card). */
  playing?: number;
  /** Another screen than the main one: on a small PC its wallpaper stands still. */
  side?: boolean;
  /** "Pause while apps are open": a moving wallpaper rests while any app window is open on its screen. */
  pauseAny?: boolean;
}

export type LayerDrag = { groupId: string; x: number; y: number; w: number; h: number } | { groupId: string; reset: true };

/** `at` + `point`: a widget let go over another screen; the top-left of its box and the mouse, in physical screen px. */
export type EditChange = { groupId: string; pin?: { col: number; row: number }; width?: number; size?: WidgetSize; at?: { x: number; y: number }; point?: { x: number; y: number } };

export const widgetKey = (id: string) => `w:${id}`;
/** A screen's key for its own layer window (also used in that window's address, so letters and digits only). */
export const screenKey = (monitorId: string) => monitorId.replace(/[^A-Za-z0-9]/g, "_");

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
async function core() { return import("@tauri-apps/api/core"); }
async function ev() { return import("@tauri-apps/api/event"); }

export const desktopLayer = {
  available: isTauri,
  /** transparent = Wallpaper Engine mode: only the panels are painted, the live wallpaper shows through. */
  show: async (bounds: Rect, transparent = false) => (await core()).invoke<void>("layer_show", { bounds, transparent }),
  hide: async () => (await core()).invoke<void>("layer_hide"),
  active: async () => (await core()).invoke<boolean>("layer_active"),
  update: async (scene: LayerScene) => (await core()).invoke<void>("layer_update", { scene }),
  scene: async () => (await core()).invoke<LayerScene | null>("layer_scene"),
  /** Layers of the other screens (widgets put there), each known by its screen's key. */
  sideShow: async (key: string, bounds: Rect, transparent = false) => (await core()).invoke<void>("side_show", { key, bounds, transparent }),
  sideKeep: async (keep: string[]) => (await core()).invoke<void>("side_keep", { keep }),
  sideUpdate: async (key: string, scene: LayerScene) => (await core()).invoke<void>("side_update", { key, scene }),
  sideScene: async (key: string) => (await core()).invoke<LayerScene | null>("side_scene", { key }),
  onSideScene: async (key: string, cb: (s: LayerScene) => void) => (await ev()).listen<{ key: string; scene: LayerScene }>("side-scene", (e) => { if (e.payload.key === key) cb(e.payload.scene); }),
  openEdit: async (bounds: Rect) => (await core()).invoke<void>("edit_open", { bounds }),
  /** restore=false: leave other windows minimised (the user already switched to one). */
  closeEdit: async (restore = true) => (await core()).invoke<void>("edit_close", { restore }),
  /** Edit overlays on the other screens with widgets (shown only while edit mode is open). */
  editSides: async (sides: { key: string; bounds: Rect }[]) => (await core()).invoke<void>("edit_sides", { sides }),
  /** Where the mouse is (physical screen px). */
  cursor: async () => (await core()).invoke<{ x: number; y: number }>("cursor_point"),
  /** One of the edit overlays (any screen) has the focus. */
  editFocused: async () => (await core()).invoke<boolean>("edit_focused"),
  onScene: async (cb: (s: LayerScene) => void) => (await ev()).listen<LayerScene>("layer-scene", (e) => cb(e.payload)),
  /** Move real icons right away (edit overlay, live while dragging). The final layout is applied on drop. */
  /** `persist: false` for the moves during a drag; the last one (the drop) saves the view. */
  /** Auto arrange / Align icons to grid back as the user had them (Restore my original desktop only). */
  setViewFlags: async (autoArrange?: boolean, snapToGrid?: boolean) => (await core()).invoke<void>("set_desktop_view_flags", { autoArrange, snapToGrid }),
  moveIcons: async (moves: { id: string; to: { x: number; y: number } }[], persist = true) => (await core()).invoke<number>("set_desktop_positions", { moves, persist }),
  /** Edit overlay -> widget layer: where a group is being dragged to (cells), so the glass panel moves along. */
  sendDrag: async (d: LayerDrag) => (await ev()).emit("layer-drag", d),
  onDrag: async (cb: (d: LayerDrag) => void) => (await ev()).listen<LayerDrag>("layer-drag", (e) => cb(e.payload)),
  /** Edit overlay -> main window. */
  sendEdit: async (c: EditChange) => (await ev()).emitTo("main", "edit-change", c),
  onEdit: async (cb: (c: EditChange) => void) => (await ev()).listen<EditChange>("edit-change", (e) => cb(e.payload)),
  /** A game, video or presentation fills the screen. */
  fullscreen: async () => (await core()).invoke<boolean>("fullscreen_app"),
  /** Ctrl+Alt+E, everywhere in Windows. */
  shortcut: async (enabled: boolean) => (await core()).invoke<void>("edit_shortcut", { enabled }),
  /** Profiles in the tray menu; a click there comes back through onProfile. */
  trayProfiles: async (profiles: { id: string; name: string; active: boolean }[], labels?: { open: string; edit: string; quit: string; profiles: string }) => (await core()).invoke<void>("tray_profiles", { profiles, labels }),
  onProfile: async (cb: (id: string) => void) => (await ev()).listen<string>("profile-switch", (e) => cb(e.payload)),
  onEditToggle: async (cb: () => void) => (await ev()).listen("edit-toggle", () => cb()),
  /** Ctrl+Alt+H: hide / show icons, taskbar, groups, widgets and island. */
  cleanShortcut: async (enabled: boolean) => (await core()).invoke<void>("clean_shortcut", { enabled }),
  cleanToggle: async () => (await core()).invoke<void>("clean_toggle"),
  /** Whether the windows draw with the graphics card (render.rs). The browser preview always does. */
  renderGpu: async () => (isTauri() ? (await core()).invoke<boolean>("render_gpu") : true),
  /** Start the app again (with the graphics card, if the wallpaper now moves). */
  restartApp: async () => { if (isTauri()) await (await core()).invoke("render_restart"); },
  onClean: async (cb: (on: boolean) => void) => (await ev()).listen<boolean>("clean-screen", (e) => cb(e.payload)),
  onEditState: async (cb: (open: boolean) => void) => (await ev()).listen<boolean>("edit-state", (e) => cb(e.payload)),
  /** Watcher re-embedded the layer after an Explorer restart / gave up after repeated failures. */
  onRestored: async (cb: () => void) => (await ev()).listen("layer-restored", () => cb()),
  onFailed: async (cb: (reason: string) => void) => (await ev()).listen<string>("layer-failed", (e) => cb(e.payload)),
};
