import { resolveGrid } from "./coords";
import { buildItems, type RawItem } from "./identity";
import type { DesktopState, Monitor, Rect } from "./types";

/**
 * Wire format shared by tools/probe-desktop.ps1 and the Rust Explorer adapter (src-tauri/src/explorer.rs).
 * Keep both in sync with this type.
 */
export interface ScanPayload {
  capturedAt: string;
  monitors: { device: string; primary: boolean; bounds: Rect; work: Rect; dpi: number }[];
  virtualScreen: Rect;
  view: {
    windowRect: Rect;
    viewMode: number;
    iconSize: number;
    spacing: { x: number; y: number };
    /** Explorer's system dpi (GetSystemDpiForProcess): the dpi GetSpacing is expressed for. Missing in older probes and builds. */
    systemDpi?: number;
    autoArrange: boolean;
    snapToGrid: boolean;
  };
  items: RawItem[];
}

export function stateFromScan(scan: ScanPayload, source: DesktopState["source"]): DesktopState {
  const { items, warnings } = buildItems(scan.items);
  const monitors: Monitor[] = scan.monitors.map((m, i) => ({
    id: m.device || `monitor-${i + 1}`,
    primary: m.primary,
    bounds: m.bounds,
    work: m.work,
    dpi: m.dpi,
  }));
  if (!monitors.length) warnings.push("No monitors reported.");
  const dpis = new Set(monitors.map((m) => m.dpi));
  if (dpis.size > 1) warnings.push("Monitors use different scaling. Icon spacing is shared, so layouts are computed per monitor in physical pixels.");
  // The one place Explorer's spacing becomes the grid the app uses (coords.ts lists the unit of each API).
  const main = monitors.find((m) => m.primary) ?? monitors[0];
  const viewDpi = main?.dpi ?? 96;
  const g = resolveGrid(items, scan.view.spacing, scan.view.systemDpi, viewDpi, scan.view.snapToGrid);
  if (g.fit < 0.9 && scan.view.snapToGrid && items.length >= 4) warnings.push("Some icons are off Explorer's grid (the display may still be changing).");
  const changed = g.spacing.x !== scan.view.spacing.x || g.spacing.y !== scan.view.spacing.y;
  return {
    capturedAt: scan.capturedAt,
    source,
    monitors,
    view: {
      origin: { x: scan.view.windowRect.x, y: scan.view.windowRect.y },
      autoArrange: scan.view.autoArrange,
      snapToGrid: scan.view.snapToGrid,
      iconSize: scan.view.iconSize,
      spacing: g.spacing,
      viewMode: scan.view.viewMode,
      ...(changed ? { reportedSpacing: { ...scan.view.spacing } } : {}),
      spacingSource: g.source,
      spacingDpi: viewDpi,
      ...(scan.view.systemDpi ? { systemDpi: scan.view.systemDpi } : {}),
    },
    items,
    warnings,
  };
}
