// Glue between the layout, the renderer and the wallpaper API.
import { glassScene } from "../core/glass";
import type { MonitorGrid } from "../core/grid";
import type { PanelStyle } from "../core/style";
import type { DesktopState, LayoutResult } from "../core/types";
import { wallpaperApi, type WallInfo } from "../platform/api";
import { placeholderBackground, renderGlassWallpaper, type Background } from "./glassRenderer";

const colorref = (c: number) => `rgb(${c & 255}, ${(c >> 8) & 255}, ${(c >> 16) & 255})`;

/** Wallpaper record for our monitor, matched by physical rect. */
export function wallMonitorFor(info: WallInfo, grid: MonitorGrid) {
  const b = grid.monitor.bounds;
  return info.monitors.find((m) => m.rect.x === b.x && m.rect.y === b.y && m.rect.w === b.w && m.rect.h === b.h);
}

export function glassWarnings(info: WallInfo | null): string[] {
  if (!info) return [];
  const w: string[] = [];
  if (info.wallpaperEngine) w.push("Wallpaper Engine is running and draws over the Windows wallpaper, so the glass panels stay hidden while it runs.");
  if (info.slideshow) w.push("A wallpaper slideshow is on; its next picture will replace the glass panels.");
  return w;
}

/**
 * Draws the glass wallpaper for one monitor. When the glass wallpaper is already active, it is drawn over the
 * ORIGINAL wallpaper from the backup (never glass-on-glass): `originalPath` comes from the caller.
 */
export async function renderForMonitor(state: DesktopState, grid: MonitorGrid, layout: LayoutResult, info: WallInfo | null, style: PanelStyle, styleFor?: (groupId: string) => PanelStyle, originalPath?: string, gapCols = 1, boxGap = 8) {
  const noNames = (id: string) => !(styleFor?.(id) ?? style).folder; // only the folder shape has a name
  const raw = glassScene(state, grid, layout, gapCols, boxGap, noNames);
  const scene = { ...raw, panels: raw.panels.map((p) => ({ ...p, style: styleFor?.(p.groupId) })) };
  const xs = state.monitors.flatMap((m) => [m.bounds.x, m.bounds.x + m.bounds.w]);
  const ys = state.monitors.flatMap((m) => [m.bounds.y, m.bounds.y + m.bounds.h]);
  const union = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  let image: ImageBitmap | null = null;
  // Always draw over the ORIGINAL wallpaper (from the backup when our glass image is active), never glass-on-glass.
  const original = info?.glassActive ? info.originals.find((m) => m.devicePath === (info && wallMonitorFor(info, grid)?.devicePath)) : undefined;
  const path = originalPath ?? original?.wallpaper ?? (info && !info.glassActive ? wallMonitorFor(info, grid)?.wallpaper : undefined);
  if (info && path) {
    try {
      image = await createImageBitmap(new Blob([await wallpaperApi.image(path)]));
    } catch {
      image = null;
    }
  }
  if (!info) image = await placeholderBackground(scene.width, scene.height);
  const bg: Background = { image, color: info ? colorref(info.background) : "#101418", mode: info?.position ?? 4, monitor: grid.monitor.bounds, union };
  return renderGlassWallpaper(scene, bg, style);
}

/** The user's ORIGINAL wallpaper for a monitor (from the backup while our glass image is active). */
export function originalWallpaper(info: WallInfo | null, grid: MonitorGrid): { path: string | null; mode: number; color: string } {
  if (!info) return { path: null, mode: 4, color: "#101418" };
  const slot = wallMonitorFor(info, grid);
  const orig = info.glassActive ? info.originals.find((m) => m.devicePath === slot?.devicePath) : slot;
  return { path: orig?.wallpaper || null, mode: info.position, color: colorref(info.background) };
}
