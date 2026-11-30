import type { Cell, DesktopItem, Group, GroupFrame, LayoutOptions, LayoutResult, Rect, Workspace } from "./types";
import type { MonitorGrid } from "./grid";

export const UNSORTED: Group = { id: "__unsorted", name: "Unsorted", color: "#7d8590", order: 9999, itemOrder: [] };

export const DEFAULT_LAYOUT: LayoutOptions = {
  kind: "panels",
  monitorId: "",
  sort: "manual",
  groupGap: 1,
  columnsPerGroup: 1,
  panelWidth: 3,
  anchor: "left",
  dockEdge: "bottom",
  includeHidden: true,
};

const KIND_ORDER = ["system", "folder", "application", "shortcut", "internetShortcut", "file"];

/** Items of each group in final order. Groups sorted by `order`; unknown groups fall into Unsorted. */
export function orderedGroups(items: DesktopItem[], ws: Workspace, opts: LayoutOptions): { group: Group; items: DesktopItem[] }[] {
  const byId = new Map(ws.groups.map((g) => [g.id, g]));
  const buckets = new Map<string, DesktopItem[]>();
  for (const it of items) {
    if (it.hidden && !opts.includeHidden) continue;
    const gid = byId.has(ws.assignments[it.id]) ? ws.assignments[it.id] : UNSORTED.id;
    (buckets.get(gid) ?? buckets.set(gid, []).get(gid)!).push(it);
  }
  const groups = [...ws.groups].sort((a, b) => a.order - b.order);
  if (buckets.has(UNSORTED.id)) groups.push(UNSORTED);
  return groups
    .filter((g) => buckets.get(g.id)?.length)
    .map((g) => {
      const list = [...buckets.get(g.id)!];
      const byName = (a: DesktopItem, b: DesktopItem) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
      if (opts.sort === "name") list.sort(byName);
      else if (opts.sort === "kind") list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || byName(a, b));
      else {
        const rank = new Map(g.itemOrder.map((id, i) => [id, i]));
        list.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || byName(a, b));
      }
      return { group: g, items: list };
    });
}

interface Block { group: Group; items: DesktopItem[]; w: number; h: number; colMajor: boolean }

type Ctx = { res: LayoutResult; frameOf: Map<string, number> };

function placeBlock({ res, frameOf }: Ctx, b: Block, x: number, y: number) {
  const fi = res.frames.length;
  b.items.forEach((it, k) => {
    frameOf.set(it.id, fi);
    const cell: Cell = b.colMajor ? { col: x + Math.floor(k / b.h), row: y + (k % b.h) } : { col: x + (k % b.w), row: y + Math.floor(k / b.w) };
    res.placements[it.id] = cell;
  });
  res.frames.push({ groupId: b.group.id, name: b.group.name, color: b.group.color, cells: { x, y, w: b.w, h: b.h } });
}

function overflow(res: LayoutResult, b: Block) {
  res.overflow.push(...b.items.map((i) => i.id));
  res.warnings.push(`“${b.group.name}” (${b.items.length}) does not fit on this monitor and stays where it is.`);
}

/** Vertical bands: each group is a block of columns filled top-to-bottom, blocks left-to-right. */
function columns(groups: ReturnType<typeof orderedGroups>, g: MonitorGrid, o: LayoutOptions, ctx: Ctx) {
  let x = 0;
  for (const { group, items } of groups) {
    const per = Math.max(1, o.columnsPerGroup);
    const h = Math.max(1, Math.min(g.rows, Math.ceil(items.length / per)));
    const w = Math.ceil(items.length / h);
    const b: Block = { group, items, w, h, colMajor: true };
    if (x + w > g.cols) { overflow(ctx.res, b); continue; }
    placeBlock(ctx, b, x, 0);
    x += w + o.groupGap;
  }
}

/** Rectangular zones packed onto shelves (row-major inside a zone). */
function zones(groups: ReturnType<typeof orderedGroups>, g: MonitorGrid, o: LayoutOptions, ctx: Ctx) {
  let x = 0, y = 0, shelfH = 0;
  for (const { group, items } of groups) {
    const w = Math.max(1, Math.min(g.cols, Math.ceil(Math.sqrt(items.length))));
    const h = Math.ceil(items.length / w);
    const b: Block = { group, items, w, h, colMajor: false };
    if (x > 0 && x + w > g.cols) { x = 0; y += shelfH + o.groupGap; shelfH = 0; }
    if (y + h > g.rows || w > g.cols) { overflow(ctx.res, b); continue; }
    placeBlock(ctx, b, x, y);
    x += w + o.groupGap;
    shelfH = Math.max(shelfH, h);
  }
}

/** Dock-style row(s) along the bottom or top edge, centered; groups separated by gap cells. */
function dock(groups: ReturnType<typeof orderedGroups>, g: MonitorGrid, o: LayoutOptions, ctx: Ctx) {
  type Seg = { group: Group; items: DesktopItem[] };
  const rows: Seg[][] = [[]];
  let used = 0;
  for (const { group, items } of groups) {
    let rest = items;
    while (rest.length) {
      const gap = rows[rows.length - 1].length ? o.groupGap : 0;
      const room = g.cols - used - gap;
      if (room <= 0 || (room < rest.length && room < Math.min(rest.length, 3))) { rows.push([]); used = 0; continue; }
      const take = rest.slice(0, room);
      rows[rows.length - 1].push({ group, items: take });
      used += gap + take.length;
      rest = rest.slice(take.length);
    }
  }
  rows.forEach((segs, r) => {
    const row = o.dockEdge === "bottom" ? g.rows - 1 - r : r;
    const len = segs.reduce((n, s, i) => n + s.items.length + (i ? o.groupGap : 0), 0);
    let x = Math.floor((g.cols - len) / 2);
    for (const s of segs) {
      if (row < 0 || row >= g.rows) { overflow(ctx.res, { ...s, w: 0, h: 0, colMajor: false }); continue; }
      placeBlock(ctx, { ...s, w: s.items.length, h: 1, colMajor: false }, x, row);
      x += s.items.length + o.groupGap;
    }
  });
}

/** Footprint of a panel in cells: the label row plus its icon rows. */
export interface Footprint { x: number; y: number; w: number; h: number }

/** Panel footprints overlap, or sit closer than `gap` columns side by side. */
function clash(a: Footprint, b: Footprint, gap: number) {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Fences-style panels: every group is a panel of the same width with one empty grid row above it that holds
 * the group's name (drawn on the glass wallpaper). Groups the user dragged (`group.pin`) are placed first,
 * exactly where dropped (clamped to the screen); the rest fill free space top-to-bottom, left-to-right in
 * reading order. Panels never overlap and keep `groupGap` columns between them.
 */
function panels(groups: ReturnType<typeof orderedGroups>, g: MonitorGrid, o: LayoutOptions, ctx: Ctx) {
  // Explorer's first/last column sits right at the screen edge, so long labels would touch it. Keep an
  // empty column on both sides (when the screen is wide enough).
  const m = g.cols >= 8 ? Math.max(0, o.edgeMargin ?? 1) : 0;
  const lo = m, hi = g.cols - m; // usable columns [lo, hi)
  const w = Math.max(1, Math.min(o.panelWidth, hi - lo));
  const gap = Math.max(1, o.groupGap);
  // Per-group width (user-resized) wins over the default; clamp to the screen and to the item count.
  const blocks = groups.map(({ group, items }) => {
    const bw = group.width ? Math.max(1, Math.min(group.width, hi - lo, items.length)) : w;
    return { group, items, w: bw, h: Math.ceil(items.length / bw), colMajor: false };
  });
  const taken: Footprint[] = [];
  const free = (f: Footprint) => f.x >= lo && f.y >= 0 && f.x + f.w <= hi && f.y + f.h <= g.rows && !taken.some((t) => clash(t, f, gap));
  const place = (b: (typeof blocks)[number], f: Footprint) => {
    taken.push(f);
    placeBlock(ctx, b, f.x, f.y + 1);
  };
  const auto: typeof blocks = [];
  for (const b of blocks) {
    const fh = b.h + 1;
    if (fh > g.rows || b.w > hi - lo) { overflow(ctx.res, b); continue; }
    if (b.group.pin) {
      const f = {
        x: Math.min(Math.max(lo, b.group.pin.col), hi - b.w),
        y: Math.min(Math.max(0, b.group.pin.row), g.rows - fh),
        w: b.w, h: fh,
      };
      if (free(f)) { place(b, f); continue; }
      ctx.res.warnings.push(`“${b.group.name}” overlaps another group where it was dropped, so it was placed automatically.`);
    }
    auto.push(b);
  }
  for (const b of auto) {
    const fh = b.h + 1;
    let done = false;
    for (let x = lo; x + b.w <= hi && !done; x++) {
      for (let y = 0; y + fh <= g.rows && !done; y++) {
        const f = { x, y, w: b.w, h: fh };
        if (free(f)) { place(b, f); done = true; }
      }
    }
    if (!done) overflow(ctx.res, b);
  }
}

export function computeLayout(items: DesktopItem[], ws: Workspace, grid: MonitorGrid, opts: LayoutOptions): LayoutResult {
  const res: LayoutResult = { placements: {}, frames: [], overflow: [], warnings: [] };
  if (grid.cols <= 0 || grid.rows <= 0) {
    res.warnings.push("Monitor work area has no usable grid cells.");
    return res;
  }
  const groups = orderedGroups(items, ws, opts);
  const ctx: Ctx = { res, frameOf: new Map() };
  if (opts.kind === "panels") panels(groups, grid, opts, ctx);
  else if (opts.kind === "columns") columns(groups, grid, opts, ctx);
  else if (opts.kind === "zones") zones(groups, grid, opts, ctx);
  else dock(groups, grid, opts, ctx);

  if (opts.anchor === "right" && (opts.kind === "columns" || opts.kind === "zones")) mirror(res, grid.cols, ctx.frameOf);
  return res;
}

/** Move blocks to grow from the right edge while keeping reading order inside each block. */
function mirror(res: LayoutResult, cols: number, frameOf: Map<string, number>) {
  const shift = res.frames.map((f) => cols - (f.cells.x + f.cells.w) - f.cells.x);
  for (const [id, fi] of frameOf) res.placements[id] = { ...res.placements[id], col: res.placements[id].col + shift[fi] };
  res.frames.forEach((f, i) => (f.cells = { ...f.cells, x: f.cells.x + shift[i] } as Rect));
}

/** Find two items sharing a cell (should never happen; used by tests and plan validation). */
export function cellCollisions(placements: Record<string, Cell>): string[][] {
  const at = new Map<string, string[]>();
  for (const [id, c] of Object.entries(placements)) {
    const k = `${c.col},${c.row}`;
    (at.get(k) ?? at.set(k, []).get(k)!).push(id);
  }
  return [...at.values()].filter((v) => v.length > 1);
}

export type { GroupFrame };
