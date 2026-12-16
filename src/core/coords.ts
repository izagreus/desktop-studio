// One coordinate system for the whole app, and every conversion in one place.
//
// CANONICAL: physical screen pixels (integers), as a per-monitor-aware (V2) thread sees them. Every Windows API the
// app reads for geometry is called from such a thread (explorer.rs scan / write), so all of these share that unit:
//   - EnumDisplayMonitors / GetMonitorInfoW rcMonitor, rcWork  -> virtual-screen physical px (can be negative)
//   - GetWindowRect(DefView)                                   -> virtual-screen physical px
//   - IFolderView::GetItemPosition / SelectAndPositionItems    -> DefView client physical px ("view" coordinates)
//   - GetDpiForMonitor(MDT_EFFECTIVE_DPI)                      -> the monitor's current scale (96 = 100 %)
// One exception, measured on a real 4K screen (2026-12-15, 150 % at sign-in, switched to 125 % without signing out):
//   - IFolderView::GetSpacing returned 114x124 while the icons sat on a 95x103 grid. 114 x 120/144 = 95 and
//     124 x 120/144 = 103: the spacing is expressed for EXPLORER's system dpi (GetSystemDpiForProcess, fixed when it started), not
//     the monitor's current dpi. Using it as is put the glass, the hit tests and every move on a grid Explorer does not
//     use. `resolveGrid` turns it into the grid Explorer really uses, and checks that against the icons themselves.
//
// Layers on top of the canonical unit (each converted only at its own boundary):
//   - view px        = virtual px - DefView origin                (viewToVirtual / virtualToView)
//   - monitor px     = virtual px - monitor.bounds origin         (virtualToMonitor / monitorToVirtual)
//   - logical px     = physical px x 96 / dpi                     (toLogical / toPhysical); saved sizes that should look
//                      the same at any scale (the notch, glass padding) are logical
//   - CSS px         = physical px / devicePixelRatio of the page drawing it (physToCss / cssToPhys)
//   - grid cells     = (view px - grid origin) / spacing          (grid.ts cellToPoint / pointToCell)
// Saved layout data (group pins, widget cells, group widths) is in grid cells and is never re-scaled: a display change
// only changes the grid it is drawn on. Conversions round once, at the end, never on a value that is converted again.
import type { DesktopItem, Monitor, Point, Rect } from "./types";

export const BASE_DPI = 96;

/** Scale factor of a dpi (1.25 for 120). Fractional and custom scales (e.g. 110 % = 105.6 dpi) are fine. */
export const scaleOf = (dpi: number) => (dpi > 0 ? dpi / BASE_DPI : 1);
/** Physical -> logical (device independent) px. Not rounded: round only when drawing. */
export const toLogical = (px: number, dpi: number) => px / scaleOf(dpi);
/** Logical -> physical px, rounded once. */
export const toPhysical = (lp: number, dpi: number) => Math.round(lp * scaleOf(dpi));
/** Physical -> CSS px of a page whose devicePixelRatio is `dpr`. */
export const physToCss = (px: number, dpr: number) => px / (dpr > 0 ? dpr : 1);
export const cssToPhys = (css: number, dpr: number) => Math.round(css * (dpr > 0 ? dpr : 1));

export const viewToVirtual = (p: Point, viewOrigin: Point): Point => ({ x: p.x + viewOrigin.x, y: p.y + viewOrigin.y });
export const virtualToView = (p: Point, viewOrigin: Point): Point => ({ x: p.x - viewOrigin.x, y: p.y - viewOrigin.y });
export const virtualToMonitor = (p: Point, m: Pick<Monitor, "bounds">): Point => ({ x: p.x - m.bounds.x, y: p.y - m.bounds.y });
export const monitorToVirtual = (p: Point, m: Pick<Monitor, "bounds">): Point => ({ x: p.x + m.bounds.x, y: p.y + m.bounds.y });

/** The monitor holding a virtual-screen point (edges: left/top inclusive). Works with negative coordinates. */
export function monitorAt(monitors: Monitor[], p: Point): Monitor | undefined {
  return monitors.find((m) => p.x >= m.bounds.x && p.x < m.bounds.x + m.bounds.w && p.y >= m.bounds.y && p.y < m.bounds.y + m.bounds.h);
}

/** A rect in physical px -> logical px of the given dpi (for windows sized in logical units). */
export const rectToLogical = (r: Rect, dpi: number): Rect => ({ x: toLogical(r.x, dpi), y: toLogical(r.y, dpi), w: toLogical(r.w, dpi), h: toLogical(r.h, dpi) });

/** Spacing from GetSpacing (expressed for the system dpi) -> physical px on a view drawn at `viewDpi`. */
export function effectiveSpacing(reported: Point, systemDpi: number | undefined, viewDpi: number): Point {
  if (!systemDpi || !viewDpi || systemDpi === viewDpi) return { ...reported };
  const k = viewDpi / systemDpi;
  return { x: Math.round(reported.x * k), y: Math.round(reported.y * k) };
}

const mod = (v: number, m: number) => ((v % m) + m) % m;

/** Share of values that sit on a grid of `pitch` (±tol px), and that grid's most common offset. */
export function gridFit(values: number[], pitch: number, tol = 1): { fit: number; offset: number } {
  if (!values.length || pitch <= 0) return { fit: 0, offset: 0 };
  const counts = new Map<number, number>();
  for (const v of values) { const r = mod(Math.round(v), pitch); counts.set(r, (counts.get(r) ?? 0) + 1); }
  // Most common remainder; ties go to the smaller one (like inferGridOrigin).
  const [offset] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  let on = 0;
  for (const v of values) {
    const d = Math.abs(mod(Math.round(v) - offset + pitch / 2, pitch) - pitch / 2);
    if (d <= tol) on++;
  }
  return { fit: on / values.length, offset };
}

/** Smallest step between distinct values that most other steps are a multiple of (null with too few values). */
export function measuredPitch(values: number[], lo: number, hi: number): number | null {
  const xs = [...new Set(values.map((v) => Math.round(v)))].sort((a, b) => a - b);
  if (xs.length < 3) return null;
  const steps = xs.slice(1).map((v, i) => v - xs[i]).filter((d) => d >= lo && d <= hi * 8);
  const cands = [...new Set(steps.filter((d) => d >= lo && d <= hi))].sort((a, b) => a - b);
  for (const c of cands) {
    const ok = steps.filter((d) => Math.abs(d / c - Math.round(d / c)) * c <= 1.5).length;
    if (ok / steps.length >= 0.9) return c;
  }
  return null;
}

export type SpacingSource = "reported" | "system-dpi" | "measured";
export interface ResolvedGrid { spacing: Point; source: SpacingSource; /** Share of icons on the chosen grid (1 = all). */ fit: number }

/**
 * The icon grid Explorer really uses. Tries, in order: the spacing converted from the system dpi, the spacing as
 * reported, and a pitch measured from the icons. The first one most icons sit on wins. With "Align icons to grid" off,
 * or too few icons to tell, the converted spacing is used without a check.
 */
export function resolveGrid(items: Pick<DesktopItem, "position">[], reported: Point, systemDpi: number | undefined, viewDpi: number, snapToGrid = true): ResolvedGrid {
  const converted = effectiveSpacing(reported, systemDpi, viewDpi);
  const conv: ResolvedGrid = { spacing: converted, source: converted.x === reported.x && converted.y === reported.y ? "reported" : "system-dpi", fit: 1 };
  if (!snapToGrid || items.length < 4) return conv;
  const xs = items.map((i) => i.position.x), ys = items.map((i) => i.position.y);
  const score = (s: Point) => Math.min(gridFit(xs, s.x).fit, gridFit(ys, s.y).fit);
  const tries: ResolvedGrid[] = [conv];
  if (conv.source !== "reported") tries.push({ spacing: { ...reported }, source: "reported", fit: 1 });
  for (const t of tries) { t.fit = score(t.spacing); if (t.fit >= 0.9) return t; }
  // Neither fits: Explorer re-laid the icons with a spacing it did not report. Measure it from the icons, within
  // half to double the reported spacing so a sparse desktop can't produce a nonsense grid.
  const mx = measuredPitch(xs, Math.floor(reported.x * 0.5), Math.ceil(reported.x * 2));
  const my = measuredPitch(ys, Math.floor(reported.y * 0.5), Math.ceil(reported.y * 2));
  if (mx && my) {
    const m: ResolvedGrid = { spacing: { x: mx, y: my }, source: "measured", fit: 0 };
    m.fit = score(m.spacing);
    if (m.fit >= 0.9) return m;
  }
  return tries.sort((a, b) => b.fit - a.fit)[0];
}
