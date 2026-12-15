// Widget actions: add, remove, change, and place widgets (clock, calendar, weather, notes, ...) on free cells. Widgets
// only take free cells, so no icon has to move; each change is one Undo step.
import { useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { pointToCell } from "../../core/grid";
import { getLang, t } from "../../core/i18n";
import type { Features } from "../../core/profiles";
import { newId } from "../../core/snapshots";
import type { DesktopState, LayoutOptions, LayoutResult, Workspace } from "../../core/types";
import { clampCell, freeWidgetCell, spanOf, widgetFits, type Widget, type WidgetKind, type WidgetSize } from "../../core/widgets";
import { desktopLayer, widgetKey } from "../../platform/desktopLayer";
import { SWATCHES } from "./useGroupActions";

type Grid = NonNullable<Parameters<typeof pointToCell>[0]>;

export interface WidgetDeps {
  layout: LayoutResult | null; grid: Grid | null; state: DesktopState | null; opts: LayoutOptions;
  /** Areas nothing may cover (the notch). */
  avoid: Parameters<typeof freeWidgetCell>[5];
  /** The groups are on the desktop now. */
  panelsOn: boolean; consent: boolean;
  mark: (key?: string) => void; changed: (key?: string | false) => void;
  setWorkspace: Dispatch<SetStateAction<Workspace | null>>; setFeatures: Dispatch<SetStateAction<Features>>;
  onError: (m: string) => void;
}

export function useWidgetActions({ layout, grid, state, opts, avoid, panelsOn, consent, mark, changed, setWorkspace, setFeatures, onError }: WidgetDeps) {
  const updateWidgets = (fn: (w: Widget[]) => Widget[], key = "") => {
    mark(key); // an Undo step; widgets only take free cells, so no icon has to move
    setWorkspace((ws) => (ws ? { ...ws, widgets: fn(ws.widgets ?? []) } : ws));
    if (consent) changed(false);
  };
  const lastAdded = useRef<Widget | null>(null);
  const addWidget = (kind: WidgetKind): string | null => {
    if (!layout || !grid) return null;
    const free = blockers() ?? layout;
    const size = (["m", "s"] as const).find((z) => freeWidgetCell(kind, z, free, grid, opts, avoid));
    const cell = size && freeWidgetCell(kind, size, free, grid, opts, avoid);
    if (!size || !cell) { onError(t("There is no free space on the desktop for another widget.")); return null; }
    const lang = getLang();
    const w: Widget = { id: newId("widget"), kind, cell, size, color: SWATCHES[0], lang, ...(kind === "clock" ? { face: "digital" } : kind === "calendar" ? { hijri: lang === "ar" } : kind === "note" ? { color: "#f5c84c", note: "" } : kind === "folder" ? { collapsed: true } : {}) };
    setFeatures((f) => (f.widgets ? f : { ...f, widgets: true })); // adding one means they should show
    updateWidgets((ws) => [...ws, w]);
    lastAdded.current = w;
    return w.id;
  };
  const removeWidget = (id: string) => updateWidgets((ws) => ws.filter((w) => w.id !== id));
  /** Look and content only; place and size go through placeWidget, which checks for free cells. */
  const setWidget = (id: string, patch: Partial<Omit<Widget, "id" | "kind" | "cell" | "size">>) => {
    const fn = (ws: Widget[]) => ws.map((w) => (w.id === id ? { ...w, ...patch } : w));
    // Colours come in as a stream while the picker is dragged: no Undo step each, same as group colours.
    updateWidgets(fn, `widget:${id}:${Object.keys(patch).sort().join()}`);
  };
  const planned = layout;
  /** What a widget must keep clear of. While icons are not arranged (or groups are off), the planned groups are not on
   *  the desktop: only the icons where they really are block a widget (just their own cells). */
  const blockers = (): LayoutResult | null => {
    if (!planned || !grid || !state) return planned;
    if (panelsOn) return planned;
    const frames = state.items.flatMap((it) => {
      const c = pointToCell(grid, it.position);
      return c.col >= 0 && c.col < grid.cols && c.row >= 0 && c.row < grid.rows ? [{ groupId: `icon:${it.id}`, name: "", color: "", cells: { x: c.col, y: c.row + 1, w: 1, h: 0 } }] : []; // checks take a group's name row too: this is just the icon's own cell
    });
    return { ...planned, frames };
  };
  /** `patch`: other changes that alter the widget's cells (a folder unfolded from its bar), placed the same way. */
  const placeWidget = (id: string, to: { cell?: { col: number; row: number }; size?: WidgetSize; patch?: Partial<Widget> }): boolean => {
    const found0 = planned?.widgets?.find((x) => x.widget.id === id);
    if (!found0 || !planned || !grid) return false;
    const f = to.patch ? { ...found0, widget: { ...found0.widget, ...to.patch } } : found0;
    // While icons are not arranged, the planned groups are not on the desktop: they must not block a widget.
    const layout = blockers()!;
    const size = to.size ?? f.widget.size, now = { col: f.cells.x, row: f.cells.y };
    const span = spanOf(f.widget, size);
    let cell = to.cell ? clampCell(to.cell, span, grid) : now;
    if (!widgetFits(f.widget, cell, size, layout, grid, opts, avoid)) {
      if (to.cell) return false;
      // Growing next to the screen edge or a group: try the spots that still cover the old one, then any free one.
      const s = spanOf(f.widget, size);
      const near = [];
      for (let dx = 0; dx < s.w; dx++) for (let dy = 0; dy < s.h; dy++) near.push({ col: now.col - dx, row: now.row - dy });
      const others = { ...layout, widgets: layout.widgets!.filter((x) => x.widget.id !== id) };
      const found = near.find((c) => widgetFits(f.widget, c, size, layout, grid, opts, avoid)) ?? freeWidgetCell(f.widget.kind, size, others, grid, opts, avoid, spanOf(f.widget, size));
      if (!found) { onError(t("There is no free space for that size.")); return false; }
      cell = found;
    }
    updateWidgets((ws) => ws.map((w) => (w.id === id ? { ...w, ...to.patch, cell, size } : w)));
    return true;
  };

  /** Edit mode: a widget dragged to another screen, or moved on one that is not the main screen. `display` unset = the
   *  main screen; there it must land on free cells (or the nearest free spot). The other screens have no groups, and
   *  their layout finds a free spot for a widget that would overlap another. */
  /** `keep`: other widgets' cells to save as they are drawn now (on the other screens a widget whose saved cells
   *  overlap another is laid out somewhere free, so it would jump as soon as its neighbour moves). */
  const moveWidget = (w: Widget, to: { display: Widget["display"]; cell: { col: number; row: number }; size?: WidgetSize }, main: boolean, keep?: Map<string, { col: number; row: number }>): boolean => {
    const id = w.id;
    const size = to.size ?? w.size;
    let cell = to.cell;
    if (main && planned && grid) {
      const layout = blockers()!;
      const others = { ...layout, widgets: (layout.widgets ?? []).filter((x) => x.widget.id !== id) };
      cell = clampCell(cell, spanOf(w, size), grid);
      if (!widgetFits(w, cell, size, others, grid, opts, avoid)) {
        // The free spot nearest to where it was let go (a group may be there).
        const span = spanOf(w, size), want = cell;
        let near: { col: number; row: number } | null = null, far = Infinity;
        for (let col = 0; col + span.w <= grid.cols; col++) for (let row = 0; row + span.h <= grid.rows; row++) {
          const d = (col - want.col) ** 2 + (row - want.row) ** 2;
          if (d < far && widgetFits(w, { col, row }, size, others, grid, opts, avoid)) { far = d; near = { col, row }; }
        }
        const found = near;
        if (!found) { onError(t("There is no free space on the desktop for another widget.")); return false; }
        cell = found;
      }
    }
    updateWidgets((ws) => ws.map((x) => (x.id === id ? { ...x, display: to.display, cell, size } : keep?.has(x.id) ? { ...x, cell: keep.get(x.id)! } : x)));
    return true;
  };

  /** The note box was moved and/or resized on the desktop: land the note on the nearest free spot to where it was let go. */
  const moveNote = (p: { id: string; dx: number; dy: number; size?: WidgetSize }) => {
    const f = planned?.widgets?.find((x) => x.widget.id === p.id);
    if (!f || !grid) return;
    const size = p.size ?? f.widget.size;
    const dc = Math.round(p.dx / grid.spacing.x), dr = Math.round(p.dy / grid.spacing.y);
    if (!dc && !dr) { if (size !== f.widget.size) placeWidget(p.id, { size }); else void desktopLayer.sendDrag({ groupId: widgetKey(p.id), reset: true }); return; }
    const spot = noteSpot(p);
    if (spot && placeWidget(p.id, { cell: spot.cell, size })) return;
    void desktopLayer.sendDrag({ groupId: widgetKey(p.id), reset: true });
    onError(t("There is no free space for that size."));
  };
  /** Where a note let go at this offset (physical px) would land: the nearest free spot, without moving it. */
  const noteSpot = (p: { id: string; dx: number; dy: number; size?: WidgetSize }) => {
    const f = planned?.widgets?.find((x) => x.widget.id === p.id);
    if (!f || !planned || !grid) return null;
    const layout = blockers()!;
    const size = p.size ?? f.widget.size, span = spanOf(f.widget, size);
    const base = { col: f.cells.x + Math.round(p.dx / grid.spacing.x), row: f.cells.y + Math.round(p.dy / grid.spacing.y) };
    for (let d = 0; d <= 8; d++) for (let a = -d; a <= d; a++) for (let b = -d; b <= d; b++) {
      if (Math.max(Math.abs(a), Math.abs(b)) !== d) continue;
      let cell = clampCell({ col: base.col + a, row: base.row + b }, span, grid);
      if (widgetFits(f.widget, cell, size, layout, grid, opts, avoid)) return { cell, span };
    }
    return null;
  };
  /** While the note box is dragged, the desktop shows the note where it would land, at its real size. */
  const noteDrag = (p: { id: string; dx: number; dy: number; size?: WidgetSize }) => {
    const s = noteSpot(p);
    void desktopLayer.sendDrag(s ? { groupId: widgetKey(p.id), x: s.cell.col, y: s.cell.row, w: s.span.w, h: s.span.h } : { groupId: widgetKey(p.id), reset: true });
  };
  return { updateWidgets, lastAdded: lastAdded as MutableRefObject<Widget | null>, addWidget, removeWidget, setWidget, placeWidget, moveWidget, moveNote, noteSpot, noteDrag };
}
