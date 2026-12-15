import { describe, expect, it } from "vitest";
import { singleMonitor4k } from "../fixtures";
import { arrangeDesktop, moveWidgetsAside } from "./arrangeDesktop";
import { suggestWorkspace } from "./categorize";
import { monitorGrid } from "./grid";
import { cellCollisions, computeLayout, DEFAULT_LAYOUT } from "./layout";
import { stateFromScan } from "./scan";
import type { LayoutOptions, Rect, Workspace } from "./types";
import type { Widget } from "./widgets";

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const w = (id: string, kind: Widget["kind"], col: number, row: number, extra: Partial<Widget> = {}): Widget =>
  ({ id, kind, cell: { col, row }, size: "m", color: "#123", lang: "en", ...extra }) as Widget;

function setup() {
  const state = stateFromScan(structuredClone(singleMonitor4k), "fixture");
  const mon = state.monitors.find((m) => m.primary)!;
  const grid = monitorGrid(state, mon);
  const opts: LayoutOptions = { ...DEFAULT_LAYOUT, kind: "panels", monitorId: mon.id };
  const base = suggestWorkspace(state.items);
  // A messy desktop: groups dragged around and resized, widgets piled in the middle.
  const ws: Workspace = { ...base,
    groups: base.groups.map((g, i) => ({ ...g, pin: { col: 5 + i * 3, row: 4 + i }, width: 2 })),
    widgets: [w("clock", "clock", 8, 3), w("cal", "calendar", 9, 4), w("notes", "note", 7, 5), w("kept", "weather", 1, 1, { locked: true })] };
  return { state, grid, opts, ws };
}

/** Every box on the screen after the layout ran: groups (with their name row), widgets, loose icons. */
function boxes(lay: ReturnType<typeof computeLayout>) {
  return [
    ...lay.frames.map((f) => ({ id: f.groupId, x: f.cells.x, y: f.cells.y - 1, w: f.cells.w, h: f.cells.h + 1 })),
    ...(lay.widgets ?? []).map((f) => ({ id: f.widget.id, ...f.cells })),
  ];
}
const arrange = (s: ReturnType<typeof setup>, ws = s.ws, opts = s.opts, avoid: Rect[] = []) => {
  const r = arrangeDesktop(ws, { items: s.state.items, current: computeLayout(s.state.items, ws, s.grid, opts, avoid), grid: s.grid, opts, avoid });
  expect(r.missing).toEqual([]);
  const next = r.workspace;
  return { next, lay: computeLayout(s.state.items, next, s.grid, opts, avoid) };
};

describe("Arrange Desktop", () => {
  it("packs everything with no overlaps, on the screen, widgets keeping their size, and the layout takes every spot", () => {
    const s = setup();
    const before = computeLayout(s.state.items, s.ws, s.grid, s.opts);
    const { next, lay } = arrange(s);
    expect(cellCollisions(lay.placements)).toEqual([]);
    expect(lay.overflow).toEqual([]);
    expect(lay.warnings.filter((w) => w.includes("overlaps"))).toEqual([]); // no pinned group had to be moved
    for (const g of next.groups) if (g.pin) {
      const f = lay.frames.find((x) => x.groupId === g.id)!;
      expect({ col: f.cells.x, row: f.cells.y - 1 }).toEqual(g.pin);
    }
    const bs = boxes(lay);
    for (const a of bs) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= s.grid.cols && a.y + a.h <= s.grid.rows).toBe(true);
      for (const b of bs) if (a !== b) expect(hit(a, b)).toBe(false);
    }
    for (const f of lay.widgets!) {
      const was = before.widgets!.find((b) => b.widget.id === f.widget.id)!;
      expect([f.cells.w, f.cells.h]).toEqual([was.cells.w, was.cells.h]);
    }
  });

  it("puts the groups in clean columns on the left edge, the widgets on the right edge, and leaves the middle free", () => {
    const s = setup();
    const { lay } = arrange(s);
    const groups = lay.frames.map((f) => ({ x: f.cells.x, w: f.cells.w }));
    const widgets = (lay.widgets ?? []).filter((f) => f.widget.id !== "kept").map((f) => f.cells); // the locked one stays
    expect(Math.min(...groups.map((g) => g.x))).toBeLessThanOrEqual(1); // against the left edge (its margin column)
    expect(Math.max(...widgets.map((w) => w.x + w.w))).toBeGreaterThanOrEqual(s.grid.cols - 1); // against the right edge
    // Clean columns: every group starts on one of a few column lines, all the usual width.
    const lines = new Set(groups.map((g) => g.x));
    expect(lines.size).toBeLessThanOrEqual(Math.ceil(groups.length / 2));
    // The middle is free: the groups end before the widgets start, with wallpaper between them.
    const groupsEnd = Math.max(...groups.map((g) => g.x + g.w));
    const widgetsStart = Math.min(...widgets.map((w) => w.x));
    expect(widgetsStart - groupsEnd).toBeGreaterThanOrEqual(s.grid.cols * 0.25);
  });
  it("changes only positions: every size, icons per row, look and setting stays exactly the same", () => {
    const s = setup();
    const before = computeLayout(s.state.items, s.ws, s.grid, s.opts);
    const { next, lay } = arrange(s);
    // The workspace: groups differ only in their pin, widgets only in their cell; nothing else in it changed.
    const noPin = ({ pin: _p, ...g }: Workspace["groups"][number]) => g;
    expect(next.groups.map(noPin)).toEqual(s.ws.groups.map(noPin));
    expect(next.widgets!.map(({ cell: _c, ...w }) => w)).toEqual(s.ws.widgets!.map(({ cell: _c, ...w }) => w));
    expect({ ...next, groups: [], widgets: [] }).toEqual({ ...s.ws, groups: [], widgets: [] });
    // On the screen: every group and widget has the same size (icons per row x rows) as before.
    const size = (l: typeof lay) => Object.fromEntries([...l.frames.map((f) => [f.groupId, [f.cells.w, f.cells.h]]), ...(l.widgets ?? []).map((f) => [f.widget.id, [f.cells.w, f.cells.h]])]);
    expect(size(lay)).toEqual(size(before));
    // Group membership is the same, and every icon is still placed.
    expect(next.assignments).toEqual(s.ws.assignments);
    expect(Object.keys(lay.placements).sort()).toEqual(Object.keys(before.placements).sort());
  });

  it("moves nothing and names what does not fit when there is not enough room", () => {
    const s = setup();
    const tiny = { ...s.grid, rows: 4, cols: 12 };
    const r = arrangeDesktop(s.ws, { items: s.state.items, current: computeLayout(s.state.items, s.ws, s.grid, s.opts), grid: tiny, opts: s.opts });
    expect(r.missing.length).toBeGreaterThan(0);
    expect(r.workspace).toBe(s.ws);
  });

  it("gives the same result when pressed again", () => {
    const s = setup();
    const once = arrange(s).next;
    const twice = arrange(s, once).next;
    expect(twice.groups.map((g) => [g.id, g.pin, g.width])).toEqual(once.groups.map((g) => [g.id, g.pin, g.width]));
    expect(twice.widgets!.map((w) => w.cell)).toEqual(once.widgets!.map((w) => w.cell));
  });

  it("leaves locked groups and widgets exactly where they are", () => {
    const s = setup();
    const lockedId = s.ws.groups[1].id;
    const ws = { ...s.ws, groups: s.ws.groups.map((g) => (g.id === lockedId ? { ...g, locked: true } : g)) };
    const { next, lay } = arrange(s, ws);
    const g = next.groups.find((x) => x.id === lockedId)!;
    expect(g.pin).toEqual(s.ws.groups[1].pin);
    expect(g.width).toBe(2);
    expect(next.widgets!.find((x) => x.id === "kept")!.cell).toEqual({ col: 1, row: 1 });
    expect(cellCollisions(lay.placements)).toEqual([]);
    const bs = boxes(lay);
    for (const a of bs) for (const b of bs) if (a !== b) expect(hit(a, b)).toBe(false);
  });

  it("pins a locked group that was placed automatically where it is now", () => {
    const s = setup();
    const auto = { ...s.ws, groups: s.ws.groups.map(({ pin: _p, width: _w, ...g }, i) => (i === 0 ? { ...g, locked: true } : g)) };
    const before = computeLayout(s.state.items, auto, s.grid, s.opts);
    const f = before.frames.find((x) => x.groupId === auto.groups[0].id)!;
    expect(arrange(s, auto).next.groups[0].pin).toEqual({ col: f.cells.x, row: f.cells.y - 1 });
  });

  it("keeps the notch / island area free", () => {
    const s = setup();
    const avoid = [{ x: 0, y: 0, w: 8, h: 2 }]; // in the corner it would otherwise start from
    const { lay } = arrange(s, s.ws, s.opts, avoid);
    for (const b of boxes(lay)) expect(hit(b, avoid[0])).toBe(false);
  });

  it("packs against the right edge when the groups sit on the right", () => {
    const s = setup();
    const opts = { ...s.opts, anchor: "right" as const };
    const { lay } = arrange(s, s.ws, opts);
    const packed = boxes(lay).filter((b) => b.id !== "kept" && !b.id.startsWith("__"));
    expect(Math.max(...packed.map((b) => b.x + b.w))).toBeGreaterThanOrEqual(s.grid.cols - 1);
    const bs = boxes(lay);
    for (const a of bs) for (const b of bs) if (a !== b) expect(hit(a, b)).toBe(false);
  });

  it("a group with no icons is not shown on the desktop", () => {
    const { state, grid, opts, ws } = setup();
    const empty = { ...ws, groups: [...ws.groups, { id: "new", name: "New", color: "#456", order: 99, itemOrder: [] }] };
    const next = arrangeDesktop(empty, { items: state.items, current: computeLayout(state.items, empty, grid, opts), grid, opts }).workspace;
    expect(computeLayout(state.items, next, grid, opts).frames.some((x) => x.groupId === "new")).toBe(false);
    expect(next.groups.find((g) => g.id === "new")?.pin).toBeUndefined();
  });

  it("a layout option moves the widgets out of the groups' way, so Right, Spread, Board, Center and Edges really differ", () => {
    const s = setup();
    // Widgets on the right, like after Arrange Desktop.
    const ws: Workspace = { ...s.ws, groups: s.ws.groups.map(({ pin: _p, width: _w, ...g }) => g),
      widgets: [w("specs", "specs", s.grid.cols - 5, 0), w("clock", "clock", s.grid.cols - 4, 3), w("cal", "calendar", s.grid.cols - 4, 5), w("mix", "mixer", s.grid.cols - 7, 0, { size: "s" })] };
    const shapes = new Set<string>();
    for (const patch of [{ panelArrange: "stack", anchor: "left" }, { panelArrange: "stack", anchor: "right" }, { panelArrange: "spread" }, { panelArrange: "board" }, { panelArrange: "center" }, { panelArrange: "edges" }] as const) {
      const opts = { ...s.opts, ...patch, panelSpacing: "compact" } as LayoutOptions;
      const before = computeLayout(s.state.items, ws, s.grid, opts);
      const groupsOnly = { ...ws, widgets: [] };
      const planned = computeLayout(s.state.items, groupsOnly, s.grid, opts);
      const next = moveWidgetsAside(ws, { groupFrames: planned.frames, widgets: before.widgets!, grid: s.grid, opts });
      const lay = computeLayout(s.state.items, next, s.grid, opts);
      // The groups land where the arrangement wants them (as with no widgets at all), the widgets keep their size, nothing overlaps.
      expect(lay.frames.map((f) => [f.groupId, f.cells.x, f.cells.y])).toEqual(planned.frames.map((f) => [f.groupId, f.cells.x, f.cells.y]));
      for (const f of lay.widgets!) { const was = before.widgets!.find((b) => b.widget.id === f.widget.id)!; expect([f.cells.w, f.cells.h]).toEqual([was.cells.w, was.cells.h]); }
      const bs = boxes(lay);
      for (const a of bs) for (const b of bs) if (a !== b) expect(hit(a, b)).toBe(false);
      shapes.add(JSON.stringify(lay.frames.map((f) => [f.cells.x, f.cells.y])));
    }
    expect(shapes.size).toBe(6);
  });
});
