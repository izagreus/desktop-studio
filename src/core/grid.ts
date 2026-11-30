import type { Cell, DesktopState, Monitor, Point, Rect } from "./types";

/**
 * Explorer (with "Align icons to grid") places items at origin + cell * spacing in view coordinates.
 * The origin is not exposed by any API, so infer it from current positions (most common remainder).
 */
export function inferGridOrigin(state: DesktopState): Point {
  const { spacing } = state.view;
  const mode = (vals: number[], fallback: number) => {
    if (!vals.length) return fallback;
    const counts = new Map<number, number>();
    for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  };
  const mod = (v: number, m: number) => ((v % m) + m) % m;
  return {
    x: mode(state.items.map((i) => mod(i.position.x, spacing.x)), Math.round(spacing.x * 0.25)),
    y: mode(state.items.map((i) => mod(i.position.y, spacing.y)), 2),
  };
}

export interface MonitorGrid {
  monitor: Monitor;
  origin: Point;
  spacing: Point;
  /** Global cell index of this monitor's first usable column/row. */
  colStart: number;
  rowStart: number;
  cols: number;
  rows: number;
  /** Work area in view coordinates. */
  workView: Rect;
}

export function monitorGrid(state: DesktopState, monitor: Monitor, origin = inferGridOrigin(state)): MonitorGrid {
  const { spacing } = state.view;
  const wx = monitor.work.x - state.view.origin.x;
  const wy = monitor.work.y - state.view.origin.y;
  const colStart = Math.ceil((wx - origin.x) / spacing.x);
  const rowStart = Math.ceil((wy - origin.y) / spacing.y);
  const cols = Math.max(0, Math.floor((wx + monitor.work.w - origin.x) / spacing.x) - colStart);
  const rows = Math.max(0, Math.floor((wy + monitor.work.h - origin.y) / spacing.y) - rowStart);
  return { monitor, origin, spacing, colStart, rowStart, cols, rows, workView: { x: wx, y: wy, w: monitor.work.w, h: monitor.work.h } };
}

/** Local (monitor-relative) cell -> view pixel position. */
export function cellToPoint(g: MonitorGrid, c: Cell): Point {
  return { x: g.origin.x + (g.colStart + c.col) * g.spacing.x, y: g.origin.y + (g.rowStart + c.row) * g.spacing.y };
}

/** View pixel -> nearest local cell of this monitor (may be outside 0..cols). */
export function pointToCell(g: MonitorGrid, p: Point): Cell {
  return {
    col: Math.round((p.x - g.origin.x) / g.spacing.x) - g.colStart,
    row: Math.round((p.y - g.origin.y) / g.spacing.y) - g.rowStart,
  };
}

/** Snap like Explorer: nearest global grid point. */
export function snapPoint(origin: Point, spacing: Point, p: Point): Point {
  return {
    x: origin.x + Math.round((p.x - origin.x) / spacing.x) * spacing.x,
    y: origin.y + Math.round((p.y - origin.y) / spacing.y) * spacing.y,
  };
}

export function monitorOfPoint(state: DesktopState, p: Point): Monitor | undefined {
  const vx = p.x + state.view.origin.x;
  const vy = p.y + state.view.origin.y;
  return state.monitors.find((m) => vx >= m.bounds.x && vx < m.bounds.x + m.bounds.w && vy >= m.bounds.y && vy < m.bounds.y + m.bounds.h);
}
