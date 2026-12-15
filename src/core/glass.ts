// Geometry for the glass group panels drawn into the wallpaper behind the real desktop icons.
// Pure and DOM-free so it can be unit-tested; rendering lives in src/ui/glassRenderer.ts.
import { cellToPoint, pointToCell, type MonitorGrid } from "./grid";
import type { Cell, DesktopState, LayoutResult, Rect } from "./types";

export interface GlassPanel {
  groupId: string;
  name: string;
  color: string;
  /** Icon beside the name (groupIcons.ts), or none: the coloured dot. */
  icon?: string | null;
  /** Colour of the icon or dot beside the name; unset = the panel's colour. */
  iconColor?: string;
  /** Panel rectangle in monitor-local physical pixels (0,0 = monitor top-left). */
  rect: Rect;
  /** Name tag rectangle above the panel, or null when the row above is not free (never drawn over icons). */
  label: Rect | null;
  labelAbove: boolean;
  /** Top of the box in the folder look: it fills the free name row above, up to a small gap under what is above. */
  fold?: number;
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
    // Windows starts the icon grid at the left screen edge (the spare pixels all end up on the right), so a group in the
    // first column would hug its icons; its box goes nearer the edge (2 px) to give them a little more room.
    panelLeft: p.x - (m.work.x - m.bounds.x + Math.round(2 * (m.dpi / 96))), panelRight: x1 - p.x - p.w, grow: Math.round(grid.spacing.x * 0.6),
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

export const widgetRect = (state: DesktopState, grid: MonitorGrid, cells: Rect, boxGap?: number): Rect =>
  fitted(innerRect(state, grid, cells, boxGap), edgeFit(screenEdges(state, grid), cells, true));

/** The cell a widget of this size lands on when its box is let go with its top-left corner at this screen point
 *  (physical px): the cell, near the rough guess, whose box (widgetRect) starts closest to it. Used for a widget dragged
 *  onto another screen. The result may be off the grid: clamp it to the screen. */
export function cellAtScreen(state: DesktopState, grid: MonitorGrid, p: { x: number; y: number }, size: { w: number; h: number }, boxGap?: number): Cell {
  const s = grid.monitor.dpi / 96, iconPx = Math.round((state.view.iconSize || 32) * s);
  const guess = pointToCell(grid, { x: p.x - state.view.origin.x - iconPx / 2 + grid.spacing.x / 2, y: p.y - state.view.origin.y + Math.round(4 * s) });
  const lx = p.x - grid.monitor.bounds.x, ly = p.y - grid.monitor.bounds.y;
  let best = guess, far = Infinity;
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const c = { col: guess.col + dx, row: guess.row + dy };
    const r = widgetRect(state, grid, { x: c.col, y: c.row, ...size }, boxGap);
    const d = Math.hypot(r.x - lx, r.y - ly);
    if (d < far) { far = d; best = c; }
  }
  return best;
}

/** The panel behind a group's icons. */
export const groupRect = (state: DesktopState, grid: MonitorGrid, cells: Rect): Rect =>
  fitted(cellsRect(state, grid, cells), edgeFit(screenEdges(state, grid), cells, false));

/** A widget stays inside its cells, with a gap all round, because widgets may sit right next to each other. */
function innerRect(state: DesktopState, grid: MonitorGrid, cells: Rect, boxGap?: number): Rect {
  // With the box gap from Style, two widgets side by side sit exactly that far apart, like two group boxes.
  const s = grid.monitor.dpi / 96, r = cellsRect(state, grid, cells);
  // cellsRect already reaches 7 px past the cells on each side (and 8 px into the next row), so take that back first.
  const ix = boxGap === undefined ? Math.round(12 * s) : Math.round((7 + Math.max(2, boxGap / 2)) * s);
  const iy = boxGap === undefined ? Math.round(9 * s) : Math.round((4 + Math.max(2, boxGap / 2)) * s);
  return { x: r.x + ix, y: r.y + iy, w: r.w - ix * 2, h: r.h - iy * 2 };
}

/**
 * The box drawn for a group. In the folder look it also covers the name row above the icons, and the name is drawn
 * inside it; that needs a free row above the icons, otherwise it is the plain panel.
 */
export function panelBox(p: Pick<GlassPanel, "rect" | "label" | "fold">, st: { folder: boolean }): Rect & { head: number } {
  if (!st.folder || !p.label) return { ...p.rect, head: 0 };
  const top = p.fold ?? p.label.y, head = p.rect.y - top;
  return { x: p.rect.x, y: top, w: p.rect.w, h: p.rect.h + head, head };
}

/**
 * `gapCols`: the empty columns the layout keeps between groups side by side. The boxes grow into that space (and the
 * folder top into the free name row above) until only a small gap is left; the icons stay where they are.
 */
export function glassScene(state: DesktopState, grid: MonitorGrid, layout: LayoutResult, gapCols = 1, boxGap = 8, noNames: boolean | ((groupId: string) => boolean) = false): GlassScene {
  // Groups without a name (the panel shape): no title row, so their boxes reach into it. Folder-shaped groups keep it.
  const bare = (id: string) => (typeof noNames === "function" ? noNames(id) : noNames);
  const m = grid.monitor;
  const s = m.dpi / 96;
  const G = Math.round(boxGap * s); // the gap left between two boxes (px at 100 %, picked in Style)
  const tagH = Math.round(30 * s);
  const tagGap = Math.round(8 * s);
  const occupied = new Set(Object.values(layout.placements).map((c) => `${c.col},${c.row}`));
  // Explorer's item position is the top-left of the ICON IMAGE (measured on a real 150 % desktop), and the
  // label is centred under it, up to one cell wide. So each item's visual box is centred on the icon:
  // [x + icon/2 - spacing/2, x + icon/2 + spacing/2]. Vertically it starts a hair above the icon.
  // Every box gets the same side padding, so groups with the same number of columns are the same width and every
  // pair of neighbours is equally far apart. The padding comes from the tightest pair of side-by-side groups (their
  // name row counts: a folder top beside another box is beside it too). Groups dropped right next to each other
  // (no empty column) make every box a little narrower than its cells, never into the icons.
  const rowsOf = (c: Rect) => [c.y - 1, c.y + c.h - 1];
  let minGap = gapCols;
  for (const a of layout.frames) for (const b of layout.frames) {
    if (a === b || b.cells.x < a.cells.x + a.cells.w) continue;
    const [a0, a1] = rowsOf(a.cells), [b0, b1] = rowsOf(b.cells);
    if (a0 > b1 || b0 > a1) continue; // not side by side
    minGap = Math.min(minGap, b.cells.x - (a.cells.x + a.cells.w));
  }
  // The most a box may be trimmed on each side when groups touch: past this the long icon names reach the box edge
  // (17 px did, checked on a 150 % desktop), so the boxes just stay closer than the slider asks.
  const cut = Math.round(11 * s);
  const panels = layout.frames.map((f) => {
    const r0 = groupRect(state, grid, f.cells);
    // Grow sideways towards the neighbours until only the chosen space is left (at the most space, the box hugs its icons).
    const want = Math.floor((minGap * grid.spacing.x - (r0.w - f.cells.w * grid.spacing.x) - G) / 2);
    const grow = want >= 0 ? want : minGap > 0 ? 0 : -Math.min(cut, -want);
    const pad = Math.round(4 * s); // never flush with the screen edge (unless the icons themselves reach it)
    const x0 = Math.max(Math.min(r0.x, pad), r0.x - grow), x1 = Math.min(Math.max(r0.x + r0.w, m.bounds.w - pad), r0.x + r0.w + grow);
    const rect = { ...r0, x: x0, w: x1 - x0 };
    let rowAboveFree = f.cells.y > 0;
    for (let c = f.cells.x; c < f.cells.x + f.cells.w && rowAboveFree; c++) if (occupied.has(`${c},${f.cells.y - 1}`)) rowAboveFree = false;
    const textW = Math.round((f.name.length * 8.6 + (f.icon ? 40 : 34)) * s); // approximate; renderer measures real text
    const label = rowAboveFree ? { x: rect.x, y: rect.y - tagGap - tagH, w: Math.min(textW, rect.w), h: tagH } : null;
    // What is above a free name row reaches 9 px (at 100 %) into it: the folder top stops a gap below that.
    const fold = rowAboveFree ? Math.max(Math.round(3 * s), Math.min(label!.y, rect.y - grid.spacing.y + Math.round(9 * s) + G)) : undefined;
    // No names shown: the free row above is just empty; the boxes above and below share it (pass below).
    if (bare(f.groupId)) return { groupId: f.groupId, name: f.name, color: f.color, icon: f.icon, ...(f.iconColor ? { iconColor: f.iconColor } : {}), rect, label: null, labelAbove: false, r0 } as { groupId: string; name: string; color: string; icon: typeof f.icon; rect: Rect; label: Rect | null; labelAbove: boolean; fold?: number; r0: Rect };
    return { groupId: f.groupId, name: f.name, color: f.color, icon: f.icon, ...(f.iconColor ? { iconColor: f.iconColor } : {}), rect, label, labelAbove: rowAboveFree, ...(fold !== undefined ? { fold } : {}), r0 };
  });
  // A group at the screen edge widens on its far side too (edgeFit keeps its icons centred). With two columns of groups
  // close together (big icons on a small screen) that reached under the neighbour's box. Boxes side by side are pulled
  // apart: first that extra width goes, then both give way equally, but never closer to the icons than `cut`.
  {
    const keep = minGap > 0 ? G : Math.round(4 * s);
    const inner = new Map(layout.frames.map((f) => [f.groupId, cellsRect(state, grid, f.cells)]));
    for (const fa of layout.frames) for (const fb of layout.frames) {
      if (fa === fb || fb.cells.x < fa.cells.x + fa.cells.w) continue;
      const [a0, a1] = rowsOf(fa.cells), [b0, b1] = rowsOf(fb.cells);
      if (a0 > b1 || b0 > a1) continue; // not side by side
      const a = panels.find((p) => p.groupId === fa.groupId)!, b = panels.find((p) => p.groupId === fb.groupId)!;
      const ia = inner.get(fa.groupId)!, ib = inner.get(fb.groupId)!;
      let over = a.rect.x + a.rect.w + keep - b.rect.x;
      if (over <= 0) continue;
      const trimA = (n: number) => {
        n = Math.max(0, Math.min(n, a.rect.x + a.rect.w - (ia.x + ia.w - cut)));
        // It grew the same on both sides (towards its neighbours), so it gives back the same on the left too: the icons
        // stay in the middle. Not at the screen edge, where the left side reaches the edge on purpose.
        const l = fa.cells.x > 0 ? Math.max(0, Math.min(n, ia.x - a.rect.x)) : 0;
        a.rect = { ...a.rect, x: a.rect.x + l, w: a.rect.w - n - l }; over -= n;
      };
      const trimB = (n: number) => { n = Math.max(0, Math.min(n, ib.x + cut - b.rect.x)); b.rect = { ...b.rect, x: b.rect.x + n, w: b.rect.w - n }; over -= n; };
      trimA(Math.min(over, a.rect.x + a.rect.w - (ia.x + ia.w)));
      trimB(Math.min(over, ib.x - b.rect.x));
      if (over > 0) { const h = Math.ceil(over / 2); trimA(h); trimB(over); trimA(over); }
    }
    for (const p of panels) if (p.label) p.label = { ...p.label, x: p.rect.x, w: Math.min(p.label.w, p.rect.w) };
  }
  // Without names there is no title row to keep apart, so boxes above each other end up exactly as far apart as boxes
  // side by side: the real side gap (smaller than the slider when groups were dropped touching), else the slider's.
  let V = G;
  if (panels.some((p) => bare(p.groupId))) {
    let side = Infinity;
    for (const a of panels) for (const b of panels) {
      if (a === b || b.rect.x < a.rect.x + a.rect.w) continue;
      if (a.r0.y >= b.r0.y + b.r0.h || b.r0.y >= a.r0.y + a.r0.h) continue; // not side by side
      side = Math.min(side, b.rect.x - (a.rect.x + a.rect.w));
    }
    if (side < V) V = Math.max(Math.round(4 * s), side);
  }
  // Without names, boxes stacked one above the other split the empty row between them, leaving only the gap.
  for (const a of panels) for (const b of panels) {
    if (a === b || !bare(b.groupId) || b.rect.y <= a.rect.y || b.rect.x >= a.rect.x + a.rect.w || a.rect.x >= b.rect.x + b.rect.w) continue;
    if (panels.some((c) => c !== a && c !== b && c.rect.y > a.rect.y && c.rect.y < b.rect.y && c.rect.x < b.rect.x + b.rect.w && b.rect.x < c.rect.x + c.rect.w)) continue; // not neighbours
    const spare = b.rect.y - (a.rect.y + a.rect.h) - V;
    if (spare <= 1) continue;
    const cap = Math.floor(grid.spacing.y / 2); // at most half a row each: a wider empty space stays a visible gap
    const down = Math.min(cap, Math.floor(spare / 2)), up = Math.min(cap, spare - Math.floor(spare / 2));
    a.rect = { ...a.rect, h: a.rect.h + down };
    b.rect = { ...b.rect, y: b.rect.y - up, h: b.rect.h + up };
  }
  // Without names, a box with nothing right above it (the top of the screen, or a wide empty space) also grows up into
  // its free row by half a row, so the icons are not pressed against its top edge.
  for (const b of panels) {
    if (!bare(b.groupId) || b.rect.y < b.r0.y || b.fold === undefined && b.r0.y <= Math.round(3 * s)) continue; // already grown, or nothing free above
    const above = panels.filter((c) => c !== b && c.rect.y < b.rect.y && c.rect.x < b.rect.x + b.rect.w && b.rect.x < c.rect.x + c.rect.w);
    const limit = Math.max(Math.round(3 * s), ...above.map((c) => c.rect.y + c.rect.h + V));
    const up = Math.min(Math.floor(grid.spacing.y / 2), b.rect.y - limit);
    if (up > 0) b.rect = { ...b.rect, y: b.rect.y - up, h: b.rect.h + up };
  }
  // A single-icon group would be a thin strip: its box widens to a square around the icon, as far as the boxes beside
  // it and the screen edge allow (the icon stays in the middle). A column of several icons keeps its narrow box.
  for (const p of panels) {
    const f = layout.frames.find((x) => x.groupId === p.groupId);
    if (!f || f.cells.w !== 1 || f.cells.h !== 1) continue;
    const top = (q: typeof p) => q.fold ?? q.rect.y;
    const cx = p.rect.x + p.rect.w / 2;
    let half = Math.max(p.rect.w, p.rect.h + p.rect.y - top(p)) / 2;
    for (const q of panels) {
      if (q === p || top(q) >= p.rect.y + p.rect.h + G || top(p) >= q.rect.y + q.rect.h + G) continue; // not beside it
      if (q.rect.x >= cx) half = Math.min(half, q.rect.x - G - cx);
      else half = Math.min(half, cx - (q.rect.x + q.rect.w + G));
    }
    half = Math.min(half, cx - Math.round(4 * s), m.bounds.w - Math.round(4 * s) - cx);
    // In a column with bigger boxes above or below, stay inside their edges so the column's sides stay straight.
    const col = panels.filter((q) => {
      const g = layout.frames.find((x) => x.groupId === q.groupId);
      return q !== p && !(g && g.cells.w === 1 && g.cells.h === 1) && q.rect.x < p.rect.x + p.rect.w && p.rect.x < q.rect.x + q.rect.w;
    });
    if (col.length) half = Math.min(half, Math.max(...col.map((q) => q.rect.x + q.rect.w)) - cx, cx - Math.min(...col.map((q) => q.rect.x)));
    if (half * 2 <= p.rect.w) continue;
    const x = Math.round(cx - half), w = Math.round(half * 2);
    p.rect = { ...p.rect, x, w };
    if (p.label) p.label = { ...p.label, x, w: Math.min(Math.round((f.name.length * 8.6 + (f.icon ? 40 : 34)) * s), w) };
  }
  return { monitorId: m.id, width: m.bounds.w, height: m.bounds.h, scale: s, panels: panels.map(({ r0: _r0, ...p }) => p) };
}
