// Geometry for the glass group panels drawn into the wallpaper behind the real desktop icons.
// Pure and DOM-free so it can be unit-tested; rendering lives in src/ui/glassRenderer.ts.
import { cellToPoint, type MonitorGrid } from "./grid";
import type { DesktopState, LayoutResult, Rect } from "./types";

export interface GlassPanel {
  groupId: string;
  name: string;
  color: string;
  /** Icon beside the name (groupIcons.ts), or none: the coloured dot. */
  icon?: string | null;
  /** Panel rectangle in monitor-local physical pixels (0,0 = monitor top-left). */
  rect: Rect;
  /** Name tag rectangle above the panel, or null when the row above is not free (never drawn over icons). */
  label: Rect | null;
  labelAbove: boolean;
  /** Effective look of this group (shared style + the group's own overrides). Filled in by the caller. */
  style?: import("./style").PanelStyle;
}

export interface GlassScene {
  monitorId: string;
  width: number;
  height: number;
  /** DPI scale (1 = 100 %). Sizes for radius, blur and text scale with it. */
  scale: number;
  panels: GlassPanel[];
}

/** Pixel box around a block of icon cells (monitor-local). */
export function cellsRect(state: DesktopState, grid: MonitorGrid, cells: Rect): Rect {
  const m = grid.monitor, s = m.dpi / 96, pad = Math.round(7 * s);
  const iconPx = Math.round((state.view.iconSize || 32) * s);
  const p = cellToPoint(grid, { col: cells.x, row: cells.y });
  const x = p.x + state.view.origin.x - m.bounds.x + iconPx / 2 - grid.spacing.x / 2;
  const y = p.y + state.view.origin.y - m.bounds.y - Math.round(4 * s);
  const left = Math.round(x - pad);
  // Keep the whole panel on screen: first-row panels would otherwise start a few px above the top edge.
  const top = Math.max(Math.round(3 * s), Math.round(y - pad));
  const bottom = Math.round(y - pad + cells.h * grid.spacing.y - 6 * s + pad * 2);
  return { x: left, y: top, w: Math.round(x + cells.w * grid.spacing.x + pad) - left, h: bottom - top };
}

/**
 * How things in the first and last column or row meet the screen edge (physical px). The icon grid rarely ends exactly
 * at the edge; without this a strip of up to one icon stays empty there.
 */
export interface ScreenEdges {
  cols: number; rows: number;
  /** Widgets move by this much. */
  left: number; top: number; right: number; bottom: number;
  /** Groups hold real icons, which can't leave the grid: their panel grows outwards by this much (negative = is cut),
   *  and by the same amount (at most `grow`) on the other side, so the icons stay in the middle. */
  panelLeft: number; panelRight: number; grow: number;
}

export function screenEdges(state: DesktopState, grid: MonitorGrid): ScreenEdges {
  const m = grid.monitor, gap = Math.round((8 * m.dpi) / 96), all = { x: 0, y: 0, w: grid.cols, h: grid.rows };
  const r = innerRect(state, grid, all), p = cellsRect(state, grid, all);
  const x0 = m.work.x - m.bounds.x + gap, y0 = m.work.y - m.bounds.y + gap, x1 = x0 + m.work.w - gap * 2, y1 = y0 + m.work.h - gap * 2;
  return {
    cols: grid.cols, rows: grid.rows, left: x0 - r.x, top: y0 - r.y, right: x1 - r.x - r.w, bottom: y1 - r.y - r.h,
    panelLeft: p.x - x0, panelRight: x1 - p.x - p.w, grow: Math.round(grid.spacing.x * 0.6),
  };
}

/** What the screen edge changes for a widget or group in these cells. */
export function edgeFit(e: ScreenEdges | undefined, c: Rect, widget: boolean): { x: number; y: number; w: number } {
  if (!e) return { x: 0, y: 0, w: 0 };
  const first = c.x === 0, last = c.x + c.w === e.cols;
  if (widget) {
    const at = (start: boolean, end: boolean, a: number, b: number) => (start === end ? 0 : start ? a : b);
    return { x: at(first, last, e.left, e.right), y: at(c.y === 0, c.y + c.h === e.rows, e.top, e.bottom), w: 0 };
  }
  const other = (v: number) => Math.min(e.grow, Math.max(0, v));
  const l = first ? e.panelLeft : last ? other(e.panelRight) : 0, r = last ? e.panelRight : first ? other(e.panelLeft) : 0;
  return { x: -l, y: 0, w: l + r };
}

const fitted = (r: Rect, n: { x: number; y: number; w: number }): Rect => ({ x: r.x + n.x, y: r.y + n.y, w: r.w + n.w, h: r.h });

export const widgetRect = (state: DesktopState, grid: MonitorGrid, cells: Rect): Rect =>
  fitted(innerRect(state, grid, cells), edgeFit(screenEdges(state, grid), cells, true));

/** The panel behind a group's icons. */
export const groupRect = (state: DesktopState, grid: MonitorGrid, cells: Rect): Rect =>
  fitted(cellsRect(state, grid, cells), edgeFit(screenEdges(state, grid), cells, false));

/** A widget stays inside its cells, with a gap all round, because widgets may sit right next to each other. */
function innerRect(state: DesktopState, grid: MonitorGrid, cells: Rect): Rect {
  const s = grid.monitor.dpi / 96, inset = Math.round(12 * s), r = cellsRect(state, grid, cells);
  return { x: r.x + inset, y: r.y + Math.round(9 * s), w: r.w - inset * 2, h: r.h - Math.round(18 * s) };
}

export function glassScene(state: DesktopState, grid: MonitorGrid, layout: LayoutResult): GlassScene {
  const m = grid.monitor;
  const s = m.dpi / 96;
  const tagH = Math.round(30 * s);
  const tagGap = Math.round(8 * s);
  const occupied = new Set(Object.values(layout.placements).map((c) => `${c.col},${c.row}`));
  // Explorer's item position is the top-left of the ICON IMAGE (measured on a real 150 % desktop), and the
  // label is centred under it, up to one cell wide. So each item's visual box is centred on the icon:
  // [x + icon/2 - spacing/2, x + icon/2 + spacing/2]. Vertically it starts a hair above the icon.
  const panels = layout.frames.map((f) => {
    const rect = groupRect(state, grid, f.cells);
    let rowAboveFree = f.cells.y > 0;
    for (let c = f.cells.x; c < f.cells.x + f.cells.w && rowAboveFree; c++) if (occupied.has(`${c},${f.cells.y - 1}`)) rowAboveFree = false;
    const textW = Math.round((f.name.length * 8.6 + (f.icon ? 40 : 34)) * s); // approximate; renderer measures real text
    const label = rowAboveFree ? { x: rect.x, y: rect.y - tagGap - tagH, w: Math.min(textW, rect.w), h: tagH } : null;
    return { groupId: f.groupId, name: f.name, color: f.color, icon: f.icon, rect, label, labelAbove: rowAboveFree };
  });
  return { monitorId: m.id, width: m.bounds.w, height: m.bounds.h, scale: s, panels };
}
