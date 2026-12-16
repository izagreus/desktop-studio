// Widgets and notes on more than one screen. A widget remembers the screen it was put on (its Windows name and size);
// while that screen is away it is drawn on the main screen instead, and it goes back when the screen returns.
import { monitorGrid, type MonitorGrid } from "./grid";
import type { DesktopState, Monitor } from "./types";

export interface DisplayRef { id: string; w: number; h: number }

export const displayRef = (m: Monitor): DisplayRef => ({ id: m.id, w: m.bounds.w, h: m.bounds.h });

/** Short name for a screen in lists: "Screen 2 · 1920×1080", the main one marked. */
export const screenNumber = (monitors: Monitor[], m: Monitor) => monitors.indexOf(m) + 1;

/**
 * Where a widget is drawn. Its own screen when that is connected (same name; or, after a re-plug gave the screens new
 * names, the only other screen of the same size); otherwise the main screen.
 */
export function screenOf(display: DisplayRef | undefined, monitors: Monitor[], mainId: string): string {
  if (!display || display.id === mainId) return mainId;
  const exact = monitors.find((m) => m.id === display.id);
  if (exact) return exact.id;
  const same = monitors.filter((m) => m.id !== mainId && m.bounds.w === display.w && m.bounds.h === display.h);
  return same.length === 1 ? same[0].id : mainId;
}

/**
 * The icon grid of another screen, for placing widgets there. Explorer uses the main screen's icon spacing everywhere,
 * so it is scaled to this screen's own DPI (a widget then looks the same size on both), and the grid starts at the top
 * left of the screen's work area.
 */
export function sideGrid(state: DesktopState, m: Monitor, mainDpi: number): { state: DesktopState; grid: MonitorGrid } {
  // The shared spacing is drawn at the main screen's dpi (scan.ts spacingDpi), which is not always the dpi of the
  // screen the layout was picked for.
  const k = m.dpi / (state.view.spacingDpi || mainDpi || 96);
  const view = { ...state.view, spacing: { x: Math.round(state.view.spacing.x * k), y: Math.round(state.view.spacing.y * k) } };
  const side = { ...state, view };
  const origin = { x: m.work.x - view.origin.x, y: m.work.y - view.origin.y };
  return { state: side, grid: monitorGrid(side, m, origin) };
}
