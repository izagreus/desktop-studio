import { groupIconOf } from "./groupIcons";
import type { Cell, DesktopItem, DesktopState, Group, GroupFrame, LayoutOptions, LayoutResult, Rect, Workspace } from "./types";
import type { MonitorGrid } from "./grid";
import { widgetFrames } from "./widgets";

export const UNSORTED: Group = { id: "__unsorted", name: "Unsorted", color: "#7d8590", order: 9999, itemOrder: [] };
/** Copies of icons already on the desktop gather here, so the groups they repeat stay tidy (Windows can't stack them). */
export const DUPES: Group = { id: "__dupes", name: "Duplicates", color: "#d29922", order: 9998, itemOrder: [] };
/** Things programs leave on the desktop while they work (Google Drive's upload and download folders, .tmp files,
 *  unfinished downloads, Office's "~$" files) gather here instead of in the group of their type. */
export const TEMP: Group = { id: "__temp", name: "Temporary files", color: "#8b949e", order: 9997, itemOrder: [] };
/** The groups the app makes itself: no settings, no rules, never kept when empty. */
export const isBuiltInGroup = (id: string) => id === UNSORTED.id || id === DUPES.id || id === TEMP.id;
/** The built-in group with this id, if it is one. */
export const builtInGroup = (id: string): Group | null => (id === UNSORTED.id ? UNSORTED : id === DUPES.id ? DUPES : id === TEMP.id ? TEMP : null);

/** A group the app makes itself, with the place and width the user gave it (Workspace.builtIns). */
export const placedBuiltIn = (g: Group, ws: Pick<Workspace, "builtIns">): Group => ({ ...g, ...ws.builtIns?.[g.id] });

/** Every group as one list, the app's own included with their place: for actions that move or resize any group. */
export const allPlacedGroups = (ws: Workspace): Group[] => [...ws.groups, ...[UNSORTED, DUPES, TEMP].map((g) => placedBuiltIn(g, ws))];

/** The reverse of allPlacedGroups: the user's groups back in `groups`, the app's own place and width in `builtIns`. */
export function splitPlacedGroups(ws: Workspace, list: Group[]): Workspace {
  const builtIns: Record<string, Pick<Group, "pin" | "width">> = {};
  for (const g of list) {
    if (!isBuiltInGroup(g.id)) continue;
    const place: Pick<Group, "pin" | "width"> = {};
    if (g.pin) place.pin = g.pin;
    if (g.width) place.width = g.width;
    if (place.pin || place.width) builtIns[g.id] = place;
  }
  const { builtIns: _old, ...rest } = ws;
  return { ...rest, groups: list.filter((g) => !isBuiltInGroup(g.id)), ...(Object.keys(builtIns).length ? { builtIns } : {}) };
}

export const DEFAULT_LAYOUT: LayoutOptions = {
  kind: "panels",
  monitorId: "",
  sort: "manual",
  groupGap: 1,
  columnsPerGroup: 1,
  panelWidth: 3,
  panelArrange: "stack",
  panelSpacing: "compact",
  anchor: "left",
  dockEdge: "bottom",
  includeHidden: true,
};

/**
 * Files that come and go on their own: Office's owner files ("~$Report.docx", made while the document is open) and
 * hidden temp files. They never join a group (a group would grow and shrink each time Word opens a file); they
 * wait in the bottom-right corner instead.
 */
export function isTransient(it: Pick<DesktopItem, "name" | "parsingPath" | "hidden">): boolean {
  const base = it.parsingPath.split(/[\\/]/).pop() ?? it.name;
  return base.startsWith("~$") || it.name.startsWith("~$") || (it.hidden && /^(~|\.~|\.tmp)|\.(tmp|crdownload|part)$/i.test(base));
}

/** A temporary item that stays a while (it goes to TEMP): Google Drive's hidden ".tmp.driveupload" /
 *  ".tmp.drivedownload" folders, and visible .tmp files and unfinished downloads. Hidden ones that come and go with an
 *  open document (Word's "~WRL0001.tmp") are transient instead and wait in the corner. A visible "~notes.txt" is the user's. */
export function isTemporary(it: Pick<DesktopItem, "name" | "parsingPath" | "hidden">): boolean {
  const base = it.parsingPath.split(/[\\/]/).pop() ?? it.name;
  return /^\.tmp\./i.test(base) || (!it.hidden && /\.(tmp|crdownload|part|partial)$/i.test(base));
}

const KIND_ORDER = ["system", "folder", "application", "shortcut", "internetShortcut", "file"];

/** Items of each group in final order. Groups sorted by `order`; unknown groups fall into Unsorted. */
/** `withEmpty`: the user's groups with no icons are kept too (the panels layout shows them as a small drop box). */
export function orderedGroups(items: DesktopItem[], ws: Workspace, opts: LayoutOptions, dupes: Record<string, string> = {}, withEmpty = false): { group: Group; items: DesktopItem[] }[] {
  const byId = new Map(ws.groups.map((g) => [g.id, g]));
  const buckets = new Map<string, DesktopItem[]>();
  for (const it of items) {
    // Temporary items that stay (Google Drive's hidden .tmp folders) have a group; the ones that come and go don't.
    if ((it.hidden && !opts.includeHidden) || (isTransient(it) && !isTemporary(it))) continue;
    const gid = dupes[it.id] ? DUPES.id : isTemporary(it) ? TEMP.id : byId.has(ws.assignments[it.id]) ? ws.assignments[it.id] : UNSORTED.id;
    (buckets.get(gid) ?? buckets.set(gid, []).get(gid)!).push(it);
  }
  const groups = [...ws.groups].sort((a, b) => a.order - b.order);
  if (buckets.has(TEMP.id)) groups.push(placedBuiltIn(TEMP, ws));
  if (buckets.has(DUPES.id)) groups.push(placedBuiltIn(DUPES, ws));
  if (buckets.has(UNSORTED.id)) groups.push(placedBuiltIn(UNSORTED, ws));
  return groups
    .filter((g) => buckets.get(g.id)?.length || (withEmpty && !isBuiltInGroup(g.id)))
    .map((g) => {
      const list = [...(buckets.get(g.id) ?? [])];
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
  res.frames.push({ groupId: b.group.id, name: b.group.name, color: b.group.color, icon: groupIconOf(b.group), ...(b.group.iconColor ? { iconColor: b.group.iconColor } : {}), cells: { x, y, w: b.w, h: b.h } });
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

/** Gaps for the Panels layout: columns between panels side by side, extra empty rows between stacked panels
 * (each panel already has its own name row above it). */
export const PANEL_SPACING = {
  compact: { h: 1, v: 0 },
  comfortable: { h: 2, v: 0 },
  airy: { h: 3, v: 1 },
} as const;

type PBlock = { group: Group; items: DesktopItem[]; w: number; h: number; colMajor: boolean };
type Pos = { x: number; y: number };

/** Greedy columns top-to-bottom from `lo`; returns the columns (blocks + x + width). */
function stackColumns(blocks: PBlock[], lo: number, rows: number, gap: number, vgap: number, head = 1) {
  const cols: { x: number; w: number; items: { b: PBlock; y: number }[]; height: number }[] = [];
  let cur = { x: lo, w: 0, items: [] as { b: PBlock; y: number }[], height: 0 };
  for (const b of blocks) {
    const fh = b.h + head;
    if (cur.items.length && cur.height + fh > rows) {
      cols.push(cur);
      cur = { x: cur.x + cur.w + gap, w: 0, items: [], height: 0 };
    }
    cur.items.push({ b, y: cur.height });
    cur.w = Math.max(cur.w, b.w);
    cur.height += fh + vgap;
  }
  if (cur.items.length) cols.push(cur);
  return cols;
}

/** Wanted top-left (label row) of every block for an arrangement, ignoring pins; conflicts fall back to a scan. */
function arrange(kind: NonNullable<LayoutOptions["panelArrange"]>, blocks: PBlock[], lo: number, hi: number, rows: number, gap: number, vgap: number, anchor: "left" | "right", head = 1) {
  const out = new Map<PBlock, Pos>();
  const width = hi - lo;
  if (kind === "stack" || kind === "spread") {
    const cols = stackColumns(blocks, lo, rows, gap, vgap, head);
    if (kind === "spread" && cols.length > 1) {
      const used = cols.reduce((n, c) => n + c.w, 0);
      const each = Math.max(gap, Math.floor((width - used) / (cols.length - 1)));
      let x = lo;
      for (const c of cols) { c.x = x; x += c.w + each; }
    }
    for (const c of cols) for (const it of c.items) {
      // Right side: mirror the column and align each panel to the column's outer (right) edge.
      const x = kind === "stack" && anchor === "right" ? lo + hi - c.x - it.b.w : c.x;
      out.set(it.b, { x, y: it.y });
    }
    return out;
  }
  if (kind === "board" || kind === "center") {
    // Rows left to right; each row centred; every row as tall as its tallest panel.
    const lines: { items: PBlock[]; w: number; h: number }[] = [];
    let line = { items: [] as PBlock[], w: 0, h: 0 };
    for (const b of blocks) {
      const need = line.items.length ? line.w + gap + b.w : b.w;
      if (line.items.length && need > width) { lines.push(line); line = { items: [], w: 0, h: 0 }; }
      line.w = line.items.length ? line.w + gap + b.w : b.w;
      line.h = Math.max(line.h, b.h + head);
      line.items.push(b);
    }
    if (line.items.length) lines.push(line);
    const total = lines.reduce((n, l) => n + l.h, 0) + vgap * Math.max(0, lines.length - 1);
    let y = kind === "center" ? Math.max(0, Math.floor((rows - total) / 2)) : 0;
    for (const l of lines) {
      let x = lo + Math.max(0, Math.floor((width - l.w) / 2));
      for (const b of l.items) { out.set(b, { x, y }); x += b.w + gap; }
      y += l.h + vgap;
    }
    return out;
  }
  // edges: two stacks, one from each side, keeping the middle of the screen clear
  const left: PBlock[] = [], right: PBlock[] = [];
  let hl = 0, hr = 0;
  for (const b of blocks) {
    if (hl <= hr) { left.push(b); hl += b.h + head + vgap; } else { right.push(b); hr += b.h + head + vgap; }
  }
  for (const c of stackColumns(left, lo, rows, gap, vgap, head)) for (const it of c.items) out.set(it.b, { x: c.x, y: it.y });
  for (const c of stackColumns(right, lo, rows, gap, vgap, head)) for (const it of c.items) out.set(it.b, { x: lo + hi - c.x - it.b.w, y: it.y });
  return out;
}

/**
 * Fences-style panels: every group is a panel with one empty grid row above it for its name (none when names
 * are hidden, so a group can then sit at the top edge). Groups the user
 * dragged (`group.pin`) are placed first, exactly where dropped (clamped to the screen); the rest follow the
 * chosen arrangement (stack / spread / board / center / edges). Panels never overlap and keep the spacing
 * preset's gaps; anything the arrangement cannot place falls back to the first free spot.
 */
function panels(groups: ReturnType<typeof orderedGroups>, g: MonitorGrid, o: LayoutOptions, ctx: Ctx, head: number, avoid: Rect[]) {
  // Explorer's first/last column sits right at the screen edge, so long labels would touch it. Keep an
  // empty column on both sides (when the screen is wide enough).
  const m = g.cols >= 8 ? Math.max(0, o.edgeMargin ?? 1) : 0;
  const lo = m, hi = g.cols - m; // usable columns [lo, hi)
  const w = Math.max(1, Math.min(o.panelWidth, hi - lo));
  const sp = PANEL_SPACING[o.panelSpacing ?? "comfortable"] ?? PANEL_SPACING.comfortable;
  // Without names the row that held them becomes a gap below each group, so groups stay apart but the top row is free.
  const gap = sp.h, vgap = sp.v + 1 - head;
  // Per-group width (user-resized) wins over the default; clamp to the screen and to the item count.
  const blocks: PBlock[] = groups.map(({ group, items }) => {
    // An empty group: a small box, so it can be seen on the desktop and icons can be dropped into it.
    if (!items.length) return { group, items, w: Math.max(1, Math.min(2, hi - lo)), h: 1, colMajor: false };
    const bw = group.width ? Math.max(1, Math.min(group.width, hi - lo, items.length)) : w;
    return { group, items, w: bw, h: Math.ceil(items.length / bw), colMajor: false };
  });
  // Footprint = name row + icon rows (+ the spacing rows below, which only matter for clashes).
  const taken: (Footprint & { group?: boolean })[] = [...(ctx.res.widgets ?? []).map((f) => ({ ...f.cells })), ...avoid];
  // A group the user dropped may sit right at the screen edge; the empty side columns are for automatic places only.
  const fits = (x: number, y: number, b: PBlock, all = false) => x >= (all ? 0 : lo) && y >= 0 && x + b.w <= (all ? g.cols : hi) && y + b.h + head <= g.rows;
  // A group the user dropped keeps at least one empty column from the next group or widget (so the space slider has
  // room to work between the boxes); automatic places keep the full gap.
  const free = (x: number, y: number, b: PBlock, all = false) =>
    fits(x, y, b, all) && !taken.some((t) => clash(t, { x, y, w: b.w, h: b.h + head + vgap }, all ? Math.min(gap, 1) : gap));
  /** The free spot nearest to where a group was dropped: sideways first, then up or down, a few cells at most. */
  const nearest = (x0: number, y0: number, b: PBlock) => {
    const tries: { x: number; y: number; d: number }[] = [];
    for (let dx = -4; dx <= 4; dx++) for (let dy = -3; dy <= 3; dy++) tries.push({ x: x0 + dx, y: y0 + dy, d: Math.abs(dx) + Math.abs(dy) * 1.5 });
    return tries.sort((a, c) => a.d - c.d).find((p) => free(p.x, p.y, b, true)) ?? null;
  };
  const place = (b: PBlock, x: number, y: number) => {
    taken.push({ x, y, w: b.w, h: b.h + head + vgap, group: true });
    placeBlock(ctx, b, x, y + head);
  };
  // A group with more icons than fit in one screen height gets wider instead of being left behind.
  const widen = (b: PBlock) => {
    if (b.w >= Math.min(b.items.length, hi - lo)) return false;
    b.w++;
    b.h = Math.ceil(b.items.length / b.w);
    return true;
  };
  const auto: PBlock[] = [];
  for (const b of blocks) {
    while (b.h + head > g.rows && widen(b));
    if (b.h + head > g.rows || b.w > hi - lo) { overflow(ctx.res, b); continue; }
    if (b.group.pin) {
      const x = Math.min(Math.max(0, b.group.pin.col), g.cols - b.w);
      // A pin is the row above the icons (where the name goes), so the icons stay put when names are switched off.
      const y = Math.min(Math.max(0, b.group.pin.row + 1 - head), g.rows - b.h - head);
      if (free(x, y, b, true)) { place(b, x, y); continue; }
      const near = nearest(x, y, b);
      if (near) { place(b, near.x, near.y); continue; }
      ctx.res.warnings.push(`“${b.group.name}” overlaps another group where it was dropped, so it was placed automatically.`);
    }
    auto.push(b);
  }
  const want = arrange(o.panelArrange ?? "stack", auto, lo, hi, g.rows, gap, vgap, o.anchor, head);
  for (const b of auto) {
    const p = want.get(b);
    if (p && free(p.x, p.y, b)) { place(b, p.x, p.y); continue; }
    // First free spot; if there is none at this width, try the group wider (and shorter) before giving up.
    let done = false;
    do {
      for (let x = lo; x + b.w <= hi && !done; x++) {
        for (let y = 0; y + b.h + head <= g.rows && !done; y++) {
          if (free(x, y, b)) { place(b, x, y); done = true; }
        }
      }
    } while (!done && widen(b));
    if (!done) overflow(ctx.res, b);
  }
}

/**
 * Cells under the notch / island (closed) at the top centre of the main screen. No extra border: groups already keep
 * their side gap from it like from any other box, and their name row is the gap below it. Null on another monitor.
 * `size`: the closed shape in logical px (notch 290 + its shoulders x 32; island up to ~280 x 38, 10 px from the top).
 */
export const ISLAND_SIZE = { notch: { w: 318, h: 32 }, island: { w: 280, h: 48 } } as const;
export function islandArea(state: DesktopState, grid: MonitorGrid, size: { w: number; h: number } = ISLAND_SIZE.notch, screenId?: string): Rect | null {
  const m = grid.monitor;
  if (screenId ? m.id !== screenId : !m.primary) return null; // the notch is on another screen
  const k = m.dpi / 96, w = size.w * k, h = size.h * k;
  const left = m.bounds.x + (m.bounds.w - w) / 2 - state.view.origin.x, top = m.bounds.y - state.view.origin.y;
  const col0 = Math.floor((left - grid.origin.x) / grid.spacing.x) - grid.colStart;
  const col1 = Math.ceil((left + w - grid.origin.x) / grid.spacing.x) - grid.colStart; // first column past it
  const row1 = Math.ceil((top + h - grid.origin.y) / grid.spacing.y) - grid.rowStart; // first row below it
  const x = Math.max(0, col0), xe = Math.min(grid.cols, col1), ye = Math.min(grid.rows, Math.max(1, row1));
  return ye > 0 && xe > x ? { x, y: 0, w: xe - x, h: ye } : null;
}

/** `avoid`: cells no group may use (the notch / island). */
/** A free row above each group, for its name: names on, or a group in the folder look (its name is inside the box). */
/** The free row above each group (its name, its folder top, or with names off the gap the boxes share). Always kept, so
 *  switching names or the folder look never changes the layout or moves an icon. */
export const nameRow = (_ws?: Pick<Workspace, "style" | "groups">) => 1;

const NONE: ReadonlySet<string> = new Set();

/** `waiting`: new icons not placed in their group (yet, see smart.ts): they wait in the free corner like temporary files. */
export function computeLayout(items: DesktopItem[], ws: Workspace, grid: MonitorGrid, opts: LayoutOptions, avoid: Rect[] = [], dupes: Record<string, string> = {}, waiting: ReadonlySet<string> = NONE): LayoutResult {
  const res: LayoutResult = { placements: {}, frames: [], overflow: [], warnings: [] };
  if (grid.cols <= 0 || grid.rows <= 0) {
    res.warnings.push("Monitor work area has no usable grid cells.");
    return res;
  }
  const groups = orderedGroups(waiting.size ? items.filter((i) => !waiting.has(i.id)) : items, ws, opts, dupes);
  const ctx: Ctx = { res, frameOf: new Map() };
  if (opts.kind === "panels") res.widgets = widgetFrames(ws, grid, opts, avoid);
  if (opts.kind === "panels") panels(groups, grid, opts, ctx, nameRow(ws), avoid);
  else if (opts.kind === "columns") columns(groups, grid, opts, ctx);
  else if (opts.kind === "zones") zones(groups, grid, opts, ctx);
  else dock(groups, grid, opts, ctx);

  if (opts.anchor === "right" && (opts.kind === "columns" || opts.kind === "zones")) mirror(res, grid.cols, ctx.frameOf);
  parkTransient(res, items.filter((it) => (isTransient(it) && !isTemporary(it)) || waiting.has(it.id)), grid, avoid); // Drive's .tmp folders have their group (TEMP)
  return res;
}

/** Temporary files take the free cells from the bottom-right corner upwards, clear of every group and widget. */
function parkTransient(res: LayoutResult, items: DesktopItem[], g: MonitorGrid, avoid: Rect[]) {
  if (!items.length) return;
  const used = new Set<string>();
  const mark = (r: Rect) => { for (let x = r.x; x < r.x + r.w; x++) for (let y = r.y; y < r.y + r.h; y++) used.add(`${x},${y}`); };
  for (const c of Object.values(res.placements)) used.add(`${c.col},${c.row}`);
  for (const fr of res.frames) mark({ x: fr.cells.x, y: fr.cells.y - 1, w: fr.cells.w, h: fr.cells.h + 1 });
  for (const w of res.widgets ?? []) mark(w.cells);
  avoid.forEach(mark);
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  let k = 0;
  for (let x = g.cols - 1; x >= 0 && k < sorted.length; x--) {
    for (let y = g.rows - 1; y >= 0 && k < sorted.length; y--) {
      if (!used.has(`${x},${y}`)) res.placements[sorted[k++].id] = { col: x, row: y };
    }
  }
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
