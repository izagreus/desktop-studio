// "Arrange Desktop": one click packs groups, icons and widgets into the smallest area against the screen edge, so as
// much of the wallpaper as possible stays free in one piece.
//
// How: a deterministic first-fit packing on the icon grid ("bottom-left" rectangle packing turned on its side: columns
// fill from the edge, top to bottom). Every group may change its icons per row (its height follows), and takes the
// shape that ends nearest the edge; later pieces drop into the gaps the earlier ones left. Two orders are tried (groups
// first in their own order, then widgets largest first; and widgets first) and the one that takes less width wins.
// Locked groups and widgets, the notch / island area and the screen bounds are obstacles. The same desktop always gives
// the same result: nothing depends on where things are now, except locked ones.
//
// The result is written as each group's pinned spot and width and each widget's cell, using the same spacing rules as
// the layout (layout.ts panels): a group is its name row + icon rows (+ the spacing rows below), groups and widgets keep
// the spacing preset's empty columns between them. Unsorted / Duplicates can't be pinned: they are packed last, where
// the layout's own first-free-spot search puts them too.
import type { DesktopItem, LayoutOptions, Rect, Workspace } from "./types";
import type { MonitorGrid } from "./grid";
import { nameRow, orderedGroups, PANEL_SPACING, DUPES, UNSORTED } from "./layout";
import { WIDGET_SIZES, spanOf, usableColumns, type WidgetFrame } from "./widgets";

type Box = Rect & { pad: number }; // pad: extra empty rows below that only count against other pieces
type Piece =
  | { kind: "group"; id: string; n: number; widths: number[]; auto: boolean }
  | { kind: "widget"; id: string; w: number; h: number };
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

export function arrangeDesktop(ws: Workspace, i: ArrangeInput): Workspace {
  const { grid, opts } = i;
  const head = nameRow(ws);
  const sp = PANEL_SPACING[opts.panelSpacing ?? "comfortable"] ?? PANEL_SPACING.comfortable;
  const gap = sp.h, vgap = sp.v + 1 - head;
  const { lo, hi } = usableColumns(grid, opts);
  const rows = grid.rows, right = opts.anchor === "right";
  // Packed in mirrored columns when the groups sit on the right: x counts from the right edge.
  const flip = (r: Rect): Rect => (right ? { ...r, x: grid.cols - r.x - r.w } : r);
  const L = right ? grid.cols - hi : lo, H = right ? grid.cols - lo : hi;

  // Obstacles: the notch / island, locked widgets and locked groups (where they are now).
  const fixed: Box[] = (i.avoid ?? []).map((r) => ({ ...flip(r), pad: 0 }));
  const widgetsHere = i.current.widgets ?? [];
  for (const f of widgetsHere) if (f.widget.locked) fixed.push({ ...flip(f.cells), pad: 1 });
  const groups = orderedGroups(i.items, ws, opts, i.dupes ?? {}, true);
  const lockedIds = new Set(ws.groups.filter((g) => g.locked).map((g) => g.id));
  for (const id of lockedIds) {
    const f = i.current.frames.find((x) => x.groupId === id);
    if (f) fixed.push({ ...flip({ x: f.cells.x, y: f.cells.y - head, w: f.cells.w, h: f.cells.h + head }), pad: vgap });
  }

  // The pieces to pack.
  const def = Math.max(1, Math.min(opts.panelWidth, H - L));
  const pieces: Piece[] = [];
  for (const { group, items } of groups) {
    if (lockedIds.has(group.id)) continue;
    const auto = group.id === UNSORTED.id || group.id === DUPES.id;
    pieces.push({ kind: "group", id: group.id, n: items.length, widths: [], auto });
  }
  const movable = widgetsHere.filter((f) => !f.widget.locked);
  const widgetPieces: Piece[] = movable.map((f, k) => ({ f, k }))
    .sort((a, b) => b.f.cells.w * b.f.cells.h - a.f.cells.w * a.f.cells.h || a.k - b.k)
    .map(({ f }) => { const s = WIDGET_SIZES[f.widget.kind]?.[f.widget.size] ? spanOf(f.widget, f.widget.size) : { w: f.cells.w, h: f.cells.h }; return { kind: "widget", id: f.widget.id, ...s }; });
  const groupPieces = pieces.filter((p) => p.kind === "group" && !p.auto), autoPieces = pieces.filter((p) => p.kind === "group" && p.auto);
  const tall = (n: number, w: number) => Math.max(1, Math.ceil(n / w)) + head;
  /** A group's width in a column of width W: W, or fewer when it has fewer icons; wider only when it would not fit the
   *  screen's height (then it takes the columns it needs). An empty group is a small two-wide drop box. */
  const widthIn = (n: number, W: number) => (n === 0 ? Math.min(2, H - L) : Math.min(H - L, Math.max(Math.min(n, W), Math.ceil(n / Math.max(1, rows - head - vgap)))));

  /** Groups in even columns from the edge, in their own order, each column W icons wide: a group goes below the one
   *  before it while it fits, else a new column starts. Widgets then fill their own zone after it (first free spot,
   *  largest first, filling gaps), or come first when that is narrower. */
  const pack = (W: number, widgetsFirst: boolean) => {
    const taken: Box[] = [...fixed];
    const out = new Map<string, Spot>();
    let reach = L, from = L;
    const put = (id: string, x: number, y: number, w: number, h: number, pad: number) => {
      taken.push({ x, y, w, h, pad });
      out.set(id, { x, y, w, h });
      reach = Math.max(reach, x + w);
    };
    const widgets = () => {
      for (const p of widgetPieces) {
        if (p.kind !== "widget") continue;
        const at = firstFree(p.w, p.h, 1, from, H, rows, taken, gap);
        if (at) put(p.id, at.x, at.y, p.w, p.h, 1);
      }
      from = reach;
    };
    const columns = () => {
      let colX = from, colW = 0, y = 0;
      for (const p of groupPieces) {
        if (p.kind !== "group") continue;
        const w = widthIn(p.n, W), h = tall(p.n, w);
        let placed = false;
        while (!placed && colX + w <= H) {
          const at = firstInColumn(colX, w, h, vgap, y, rows, taken, gap);
          if (at !== null) { put(p.id, colX, at, w, h, vgap); y = at + h + vgap; colW = Math.max(colW, w); placed = true; }
          else { colX = Math.max(colX + Math.max(colW, 1) + gap, from); colW = 0; y = 0; } // next column
        }
      }
      from = reach;
    };
    if (widgetsFirst) { widgets(); columns(); } else { columns(); widgets(); }
    // Unsorted / Duplicates last, at the first free spot (where the layout's own search puts them).
    for (const p of autoPieces) {
      if (p.kind !== "group") continue;
      const w = Math.min(def, Math.max(1, p.n)), h = tall(p.n, w);
      const at = firstFree(w, h, vgap, L, H, rows, taken, gap);
      if (at) put(p.id, at.x, at.y, w, h, vgap);
    }
    return { out, reach, placed: out.size };
  };
  // Column widths from 3 icons (room for the name) to a little over the usual: the narrowest result wins; a tie takes
  // the usual width (or nearest), groups at the edge first. Always the same answer for the same desktop.
  let won: ReturnType<typeof pack> | null = null, wonKey: number[] = [];
  const most = Math.max(3, def + 2);
  for (let W = 3; W <= most; W++) for (const wf of [false, true]) {
    const r = pack(W, wf);
    const key = [-r.placed, r.reach, Math.abs(W - def), wf ? 1 : 0];
    if (!won || less(key, wonKey)) { won = r; wonKey = key; }
  }
  const result = won!;

  const back = (s: Spot) => flip({ x: s.x, y: s.y, w: s.w, h: s.h });
  const nextGroups = ws.groups.map((g) => {
    if (g.locked) {
      if (g.pin) return g;
      const f = i.current.frames.find((x) => x.groupId === g.id);
      return f ? { ...g, pin: { col: f.cells.x, row: f.cells.y - 1 } } : g;
    }
    const s = result.out.get(g.id);
    const { pin: _p, width: _w, ...rest } = g;
    if (!s) return rest;
    const r = back(s);
    // A pin is the row above the icons (see layout.ts panels): the name row when names show.
    return { ...rest, pin: { col: r.x, row: r.y + head - 1 }, width: s.w };
  });
  const nextWidgets = ws.widgets?.map((w) => {
    const s = result.out.get(w.id);
    if (!s || w.locked) return w;
    const r = back(s);
    return { ...w, cell: { col: r.x, row: r.y } };
  });
  return { ...ws, groups: nextGroups, ...(nextWidgets ? { widgets: nextWidgets } : {}) };
}

function less(a: number[], b: number[]) { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k]; return false; }

/** The first free row at or below `from` in one column (x fixed), or null. */
function firstInColumn(x: number, w: number, h: number, pad: number, from: number, rows: number, taken: Box[], gap: number) {
  for (let y = from; y + h <= rows; y++) {
    const hit = taken.find((t) => overlaps({ x, y, w, h, pad }, t, gap));
    if (!hit) return y;
    y = Math.max(y, hit.y + hit.h + hit.pad - 1);
  }
  return null;
}

/** First free spot scanning columns from the edge, each top to bottom. */
function firstFree(w: number, h: number, pad: number, L: number, H: number, rows: number, taken: Box[], gap: number) {
  for (let x = L; x + w <= H; x++) for (let y = 0; y + h <= rows; y++) {
    const r: Box = { x, y, w, h, pad };
    const hit = taken.find((t) => overlaps(r, t, gap));
    if (!hit) return { x, y };
    y = Math.max(y, hit.y + hit.h + hit.pad - 1); // skip past what is in the way
  }
  return null;
}
