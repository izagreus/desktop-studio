import { AdapterError, FixtureAdapter, type DesktopAdapter } from "../core/adapter";
import { SaveQueue } from "./saveQueue";
import { log } from "./log";
import { stateFromScan, type ScanPayload } from "../core/scan";
import { LocalStorageSnapshotStore, type SnapshotStore } from "../core/snapshots";
import type { DesktopState, LayoutOptions, Snapshot, Workspace } from "../core/types";
import { FIXTURES } from "../fixtures";
import { isLang, type Lang } from "../core/i18n";

/** opts: layout choice. Kept in the file too: WebView localStorage can lose recent writes when the app is closed hard. */
export interface Persisted {
  workspace: Workspace | null;
  baseline: Snapshot | null;
  opts?: Partial<LayoutOptions> | null;
  /** Permission to arrange and the pause switch, kept in the file for the same reason as opts. */
  prefs?: { consent: boolean; paused: boolean; island?: "off" | "notch" | "island"; islandLook?: { color: string; text: string; opacity: number; glass?: boolean }; islandTop?: { on: boolean; skip: string[]; hide?: boolean; deskHide?: number }; wallpaper?: unknown; wallScreens?: unknown; profiles?: unknown; features?: unknown; shortcut?: boolean; lang?: string; theme?: string; cleanShortcut?: boolean; searchShortcut?: boolean; searchApps?: boolean; noteShortcut?: boolean } | null;
  /** Set by the Rust store when workspace.json was damaged: restored from the backup copy, or started over. */
  recovered?: "backup" | "reset";
}

export interface Source { id: string; label: string; live: boolean }

export interface Platform {
  kind: "tauri" | "browser";
  sources: Source[];
  adapterFor(sourceId: string): DesktopAdapter;
  snapshots: SnapshotStore;
  load(): Promise<Persisted>;
  /** `seq` grows with every save; the Rust side skips one older than the last it wrote. */
  save(p: Persisted, seq?: number): Promise<void>;
}

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export interface WallInfo {
  monitors: { devicePath: string; rect: { x: number; y: number; w: number; h: number }; wallpaper: string }[];
  position: number;
  slideshow: boolean;
  background: number;
  wallpaperEngine: boolean;
  glassActive: boolean;
  originals: WallInfo["monitors"];
}

/** "Start with Windows" (Tauri only). The app then starts hidden in the tray and brings the widgets back. */
export const autostartApi = {
  available: () => isTauri(),
  get: () => invoke<boolean>("autostart_get"),
  set: (enabled: boolean) => invoke<boolean>("autostart_set", { enabled }),
};

/** Updates from GitHub releases (Tauri only). Downloaded in the background, installed only when the user asks. */
/** The language picked in the installer, if any. */
export const installerLanguage = async (): Promise<Lang | null> => {
  if (!isTauri()) return null;
  const l = await invoke<string | null>("installer_language");
  return isLang(l) ? l : null;
};

/** The installed version (About). Null in the browser preview. */
export const appVersion = async (): Promise<string | null> => {
  if (!isTauri()) return null;
  const { getVersion } = await import("@tauri-apps/api/app");
  return getVersion();
};

export const updateApi = {
  /** False in the browser and in the Microsoft Store version (the Store updates that one). */
  supported: async () => isTauri() && (await invoke<boolean>("update_supported")),
  download: () => invoke<{ current: string; ready: string | null }>("update_download"),
  // Settings still waiting and log lines are written before the installer takes over.
  install: async () => { await settingsSaver.flush(); await log.flush(); return invoke<void>("update_install"); },
};

/** Glass panels on the real desktop = a generated wallpaper (Tauri only). Originals are backed up first. */
export const wallpaperApi = {
  available: () => isTauri(),
  info: () => invoke<WallInfo>("wallpaper_info"),
  image: (path: string) => invoke<ArrayBuffer>("wallpaper_image", { path }),
  async set(devicePath: string, png: Blob): Promise<string> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("set_glass_wallpaper", new Uint8Array(await png.arrayBuffer()), { headers: { "x-device": devicePath } });
  },
  restore: () => invoke<void>("restore_wallpaper"),
  /** Wallpaper Engine's current wallpaper on screen `monitor`: its preview picture, or the video itself; null when none. */
  weBackdrop: (monitor = 0) => invoke<{ path: string; video: boolean } | null>("we_backdrop", { monitor }),
};

/**
 * Real Explorer desktop. Reads via IFolderView2; writes via SelectAndPositionItems (Stage 3).
 * Only ever driven by applyPlan/History, which snapshot first and verify/roll back after.
 */
class ExplorerAdapter implements DesktopAdapter {
  capabilities() {
    return { canWrite: true, label: "Explorer desktop" };
  }
  async read(): Promise<DesktopState> {
    try {
      return stateFromScan(await invoke<ScanPayload>("scan_desktop"), "explorer");
    } catch (e) {
      const msg = String(e);
      throw new AdapterError(msg.startsWith("disconnected") ? "disconnected" : "not-available", msg);
    }
  }
  async setPositions(moves: { id: string; to: { x: number; y: number } }[]): Promise<void> {
    try {
      await invoke<number>("set_desktop_positions", { moves: moves.map((m) => ({ id: m.id, to: { x: m.to.x, y: m.to.y } })) });
    } catch (e) {
      const msg = String(e);
      throw new AdapterError(msg.startsWith("disconnected") ? "disconnected" : "write-failed", msg);
    }
  }
}

class TauriSnapshotStore implements SnapshotStore {
  list = () => invoke<Snapshot[]>("list_snapshots");
  get = async (id: string) => (await this.list()).find((s) => s.id === id);
  save = (snapshot: Snapshot) => invoke<void>("save_snapshot", { snapshot });
  remove = (id: string) => invoke<void>("delete_snapshot", { id });
}

const imported = new Map<string, DesktopState>();

/** Register a scan JSON produced by tools/probe-desktop.ps1 (browser dev mode). */
export function importScan(label: string, scan: ScanPayload): Source {
  const id = `import-${imported.size + 1}`;
  imported.set(id, stateFromScan(scan, "fixture"));
  const src = { id, label: `Imported · ${label}`, live: false };
  platform.sources.push(src);
  return src;
}

function fixtureAdapter(id: string): DesktopAdapter {
  const imp = imported.get(id);
  if (imp) return new FixtureAdapter(imp, "Imported scan");
  const f = FIXTURES.find((x) => x.id === id) ?? FIXTURES[0];
  return new FixtureAdapter(stateFromScan(structuredClone(f.scan), "fixture"), f.label);
}

const LS_KEY = "desktop-studio.persisted";

function makePlatform(): Platform {
  const fixtureSources: Source[] = FIXTURES.map((f) => ({ id: f.id, label: f.label, live: false }));
  if (isTauri()) {
    return {
      kind: "tauri",
      sources: [{ id: "explorer", label: "This PC · Explorer desktop", live: true }, ...fixtureSources],
      adapterFor: (id) => (id === "explorer" ? new ExplorerAdapter() : fixtureAdapter(id)),
      snapshots: new TauriSnapshotStore(),
      load: async () => {
        const v = await invoke<Persisted | null>("load_workspace");
        return { workspace: v?.workspace ?? null, baseline: v?.baseline ?? null, opts: v?.opts ?? null, prefs: v?.prefs ?? null, recovered: v?.recovered };
      },
      save: async (p, seq) => { await invoke("save_workspace", { workspace: p, seq }); },
    };
  }
  return {
    kind: "browser",
    sources: fixtureSources,
    adapterFor: fixtureAdapter,
    snapshots: new LocalStorageSnapshotStore(),
    load: async () => {
      try {
        const v = JSON.parse(localStorage.getItem(LS_KEY) ?? "null");
        return { workspace: v?.workspace ?? null, baseline: v?.baseline ?? null };
      } catch {
        return { workspace: null, baseline: null };
      }
    },
    save: async (p) => {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(p));
      } catch {
        /* session only */
      }
    },
  };
}

export const platform: Platform = makePlatform();

let onSaveError: (e: unknown) => void = () => {};
/** The one place settings are saved from: bursts coalesced, one write at a time, newest wins (see saveQueue.ts). */
export const settingsSaver = new SaveQueue<Persisted>((p, seq) => platform.save(p, seq), (e) => onSaveError(e));
export const onSettingsSaveError = (f: (e: unknown) => void) => { onSaveError = f; };

/** Tray Quit asks the studio window first (Rust event app-quit). Outside the app (browser preview, tests): nothing to listen to. */
export async function onQuitRequest(f: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen("app-quit", () => f());
}

/** Quit from the tray: write what is waiting, then let the app end (Rust quits anyway after 3 s). */
export async function quitWhenSaved() {
  try { await settingsSaver.flush(); await log.flush(); } finally { if (isTauri()) await invoke("app_quit"); }
}
