// "Arrange Desktop": one click puts the groups in clean columns along one screen edge and the widgets in clean columns
// along the other, top to bottom, so the middle of the desktop stays free.
//
// Only positions change: every group and widget is a fixed rectangle of the size it has now (its width, icons per row,
// size preset and look are never touched). When they can't all fit, nothing moves and the caller says so.
//
// How (predictable, not "smallest possible"): two separate regions on the icon grid.
// - Groups: the icons' edge (left, or right when the icons sit on the right), in columns from the edge. A group goes
//   into the first column that is at least as wide and still has room below its last group, else a new column starts:
//   the order is kept and the gaps at the bottom of the columns are filled.
// - Widgets: the other edge, widest first, the same way, aligned to the edge.
// Locked groups and widgets, the notch / island area and the screen bounds are obstacles. Groups with no icons are not
// on the desktop. The same desktop always gives the same result: nothing depends on where things are now, except locked
// ones.
//
// The result is written as each group's pinned spot and width and each widget's cell, using the same spacing rules as
// the layout (layout.ts panels): a group is its name row + icon rows (+ the spacing rows below). Unsorted / Duplicates
// can't be pinned: they go last in the groups' columns, which is where the layout's own first-free-spot search puts them.
import type { DesktopItem, LayoutOptions, Rect, Workspace } from "./types";
import type { MonitorGrid } from "./grid";
import { isBuiltInGroup, nameRow, orderedGroups, PANEL_SPACING } from "./layout";
import { usableColumns, type WidgetFrame } from "./widgets";

type Box = Rect & { pad: number }; // pad: extra empty rows below that only count against other pieces
type Spot = { x: number; y: number; w: number; h: number };

const overlaps = (a: Box, b: Box, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + b.pad && b.y < a.y + a.h + a.pad;

export interface ArrangeInput {
  items: DesktopItem[];
  dupes?: Record<string, string>;
  /** The current layout: where locked groups sit now, and which widgets are on this screen. */
  current: { frames: { groupId: string; cells: Rect }[]; widgets?: WidgetFrame[] };
  grid: MonitorGrid;
  opts: LayoutOptions;
  avoid?: Rect[];
}

export interface ArrangeResult {
  workspace: Workspace;
  /** Groups and widgets that did not fit at their size; when any, `workspace` is the one passed in, unchanged. */
  missing: string[];
}

export function arrangeDesktop(ws: Workspace, i: ArrangeInput): ArrangeResult {
  const { grid, opts } = i;
  const head = nameRow(ws);
  const sp = PANEL_SPACING[opts.panelSpacing ?? "comfortable"] ?? PANEL_SPACING.comfortable;
  const gap = sp.h, vgap = sp.v + 1 - head;
  const { lo, hi } = usableColumns(grid, opts);
  const rows = grid.rows, right = opts.anchor === "right";
  // Each region is packed from x = 0 at its own edge: groups mirrored when they sit on the right, widgets mirrored when
  // the groups sit on the left (the widgets take the other edge).
  const mirror = (r: Rect): Rect => ({ ...r, x: grid.cols - r.x - r.w });
  const toGroups = (r: Rect) => (right ? mirror(r) : r), toWidgets = (r: Rect) => (right ? r : mirror(r));
  const L = lo, H = hi; // the same edge margin on both sides (usableColumns is symmetric)

  // Obstacles, kept as screen rects; each region turns them into its own coordinates.
  const fixedScreen: Box[] = (i.avoid ?? []).map((r) => ({ ...r, pad: 0 }));
  const widgetsHere = i.current.widgets ?? [];
  for (const f of widgetsHere) if (f.widget.locked) fixedScreen.push({ ...f.cells, pad: 0 });
  const groups = orderedGroups(i.items, ws, opts, i.dupes ?? {});
  const lockedIds = new Set(ws.groups.filter((g) => g.locked).map((g) => g.id));
  for (const id of lockedIds) {
    const f = i.current.frames.find((x) => x.groupId === id);
    if (f) fixedScreen.push({ x: f.cells.x, y: f.cells.y - head, w: f.cells.w, h: f.cells.h + head, pad: vgap });
  }
  const taken: Box[] = [...fixedScreen]; // screen coordinates; both regions add to it
  const out = new Map<string, Spot>(); // screen coordinates

  const ctx: PackCtx = { taken, out, L, H, rows };
  // Groups at the size they have now (the current layout's frame: icons per row x rows, plus the name row).
  const groupPieces = groups
    .filter(({ group }) => !lockedIds.has(group.id))
    .sort((a, b) => Number(isAuto(a.group.id)) - Number(isAuto(b.group.id))) // Unsorted / Duplicates last (stable)
    .map(({ group, items }) => {
      const f = i.current.frames.find((x) => x.groupId === group.id);
      const w = f ? f.cells.w : Math.max(1, Math.min(items.length, group.width ?? opts.panelWidth));
      const h = f ? f.cells.h : Math.max(1, Math.ceil(items.length / w));
      return { id: group.id, w, h: h + head, pad: vgap };
    });
  packColumns(groupPieces, toGroups, gap, ctx);

  const widgetPieces = widgetPiecesOf(widgetsHere);
  packColumns(widgetPieces, toWidgets, 0, ctx);

  const missing = [...groupPieces, ...widgetPieces].filter((p) => !out.has(p.id)).map((p) => p.id);
  if (missing.length) return { workspace: ws, missing };

  const nextGroups = ws.groups.map((g) => {
    if (g.locked) {
      if (g.pin) return g;
      const f = i.current.frames.find((x) => x.groupId === g.id);
      return f ? { ...g, pin: { col: f.cells.x, row: f.cells.y - 1 } } : g;
    }
    const r = out.get(g.id);
    if (!r || isAuto(g.id)) return g; // Unsorted / Duplicates: the layout finds their spot (the first free one)
    // A pin is the row above the icons (see layout.ts panels): the name row when names show. Only the pin changes.
    return { ...g, pin: { col: r.x, row: r.y + head - 1 } };
  });
  const nextWidgets = ws.widgets?.map((w) => {
    const r = out.get(w.id);
    if (!r || w.locked) return w;
    return { ...w, cell: { col: r.x, row: r.y } };
  });
  // The app's own groups go back to their automatic spot (their width stays).
  const builtIns = Object.fromEntries(Object.entries(ws.builtIns ?? {}).map(([id, { pin: _p, ...rest }]) => [id, rest]).filter(([, v]) => Object.keys(v).length));
  const { builtIns: _b, ...base } = ws;
  return { workspace: { ...base, groups: nextGroups, ...(Object.keys(builtIns).length ? { builtIns } : {}), ...(nextWidgets ? { widgets: nextWidgets } : {}) }, missing: [] };
}

type PackCtx = { taken: Box[]; out: Map<string, Spot>; L: number; H: number; rows: number };
type Piece = { id: string; w: number; h: number; pad: number; family?: number };

/** Packs pieces into columns from x = L in region coordinates (`to` turns them into screen rects and back). Pieces of one
 *  `family` share columns; the next family starts a column of its own. A piece goes under the first column at least as
 *  wide with room, else a new column starts further in (lower down if something is in the way at the top). */
function packColumns(pieces: Piece[], to: (r: Rect) => Rect, colGap: number, { taken, out, L, H, rows }: PackCtx) {
  const cols: { x: number; w: number; y: number; family: number }[] = [];
  const put = (id: string, r: Rect, pad: number) => { taken.push({ ...r, pad }); out.set(id, r); };
  const free = (x: number, w: number, h: number, pad: number, from: number) => {
    for (let y = from; y + h <= rows; y++) {
      const hit = taken.find((t) => overlaps({ ...to({ x, y, w, h }), pad }, t, colGap));
      if (!hit) return y;
      y = Math.max(y, hit.y + hit.h + hit.pad - 1); // mirroring only changes x: the rows are the same
    }
    return null;
  };
  for (const p of pieces) {
    let done = false;
    for (const c of cols) {
      if (p.w > c.w || c.family !== (p.family ?? 0)) continue;
      const y = free(c.x, p.w, p.h, p.pad, c.y);
      if (y === null) continue;
      put(p.id, to({ x: c.x, y, w: p.w, h: p.h }), p.pad);
      c.y = y + p.h + p.pad;
      done = true;
      break;
    }
    for (let x = cols.length ? cols[cols.length - 1].x + cols[cols.length - 1].w + colGap : L; !done && x + p.w <= H; x++) {
      const y = free(x, p.w, p.h, p.pad, 0);
      if (y === null) continue;
      put(p.id, to({ x, y, w: p.w, h: p.h }), p.pad);
      cols.push({ x, w: p.w, y: y + p.h + p.pad, family: p.family ?? 0 });
      done = true;
    }
  }
}

/** Widgets at the size they have now, in two families: the ones that show information (against the edge), then the
 *  lists (folders, then the mixer: its glass often ends above its cells, so it goes last and that room is at the bottom,
 *  not between widgets). In a family: widest first, then a fixed kind order, then their order. They sit edge to edge like
 *  the layout places them (a widget draws its own margin inside its cells). Locked ones stay out. */
function widgetPiecesOf(frames: WidgetFrame[]): Piece[] {
  return frames
    .filter((f) => !f.widget.locked)
    .map((f, k) => {
      const rank = KIND_ORDER.indexOf(f.widget.kind);
      return { id: f.widget.id, family: LISTS.has(f.widget.kind) ? 1 : 0, rank: rank < 0 ? KIND_ORDER.length : rank, w: f.cells.w, h: f.cells.h, pad: 0, k };
    })
    .sort((a, b) => a.family - b.family || (a.family ? a.rank - b.rank || b.w - a.w : b.w - a.w || a.rank - b.rank) || a.k - b.k);
}

/** After the groups' arrangement changed (Left, Right, Spread...): the widgets move out of the groups' way, packed against
 *  the screen edge with fewer groups on it (the right one on a tie), at their own size. `groupFrames` is where the
 *  groups go in the new arrangement with no widgets on the screen. A widget that finds no room keeps its cell (the layout
 *  then finds it the nearest free spot, as always). Locked widgets stay. */
export function moveWidgetsAside(ws: Workspace, i: { groupFrames: { cells: Rect }[]; widgets: WidgetFrame[]; grid: MonitorGrid; opts: LayoutOptions; avoid?: Rect[] }): Workspace {
  if (!ws.widgets?.length || !i.widgets.length) return ws;
  const head = nameRow(ws);
  const sp = PANEL_SPACING[i.opts.panelSpacing ?? "comfortable"] ?? PANEL_SPACING.comfortable;
  const vgap = sp.v + 1 - head;
  const { lo, hi } = usableColumns(i.grid, i.opts);
  const mid = i.grid.cols / 2;
  let left = 0, right = 0;
  for (const f of i.groupFrames) { const c = f.cells.x + f.cells.w / 2; if (c < mid) left += f.cells.w * f.cells.h; else right += f.cells.w * f.cells.h; }
  const toRight = right <= left;
  const mirror = (r: Rect): Rect => ({ ...r, x: i.grid.cols - r.x - r.w });
  const taken: Box[] = [
    ...(i.avoid ?? []).map((r) => ({ ...r, pad: 0 })),
    ...i.groupFrames.map((f) => ({ x: f.cells.x, y: f.cells.y - head, w: f.cells.w, h: f.cells.h + head, pad: vgap })),
    ...i.widgets.filter((f) => f.widget.locked).map((f) => ({ ...f.cells, pad: 0 })),
  ];
  const out = new Map<string, Spot>();
  packColumns(widgetPiecesOf(i.widgets), toRight ? mirror : (r) => r, 0, { taken, out, L: lo, H: hi, rows: i.grid.rows });
  return { ...ws, widgets: ws.widgets.map((w) => { const r = out.get(w.id); return r && !w.locked ? { ...w, cell: { col: r.x, row: r.y } } : w; }) };
}

const LISTS = new Set<string>(["folder", "mixer"]);
const KIND_ORDER = ["specs", "clock", "calendar", "weather", "usage", "note", "folder", "mixer"];
const isAuto = isBuiltInGroup;

