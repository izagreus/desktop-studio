import { describe, expect, it } from "vitest";
import { singleMonitor4k } from "../fixtures";
import { arrangeDesktop } from "./arrangeDesktop";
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
const extent = (bs: Rect[]) => Math.max(...bs.map((b) => b.x + b.w)) - Math.min(...bs.map((b) => b.x));
const arrange = (s: ReturnType<typeof setup>, ws = s.ws, opts = s.opts, avoid: Rect[] = []) => {
  const next = arrangeDesktop(ws, { items: s.state.items, current: computeLayout(s.state.items, ws, s.grid, opts, avoid), grid: s.grid, opts, avoid });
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

  it("takes less of the screen than the usual layout and keeps it at the edge, leaving one free area", () => {
    const s = setup();
    const plain = computeLayout(s.state.items, { ...s.ws, groups: s.ws.groups.map(({ pin: _p, width: _w, ...g }) => g) }, s.grid, s.opts);
    const { lay } = arrange(s);
    const packed = boxes(lay).filter((b) => b.id !== "kept"); // the locked weather widget stays where it was
    expect(Math.min(...packed.map((b) => b.x))).toBeLessThanOrEqual(1); // against the left edge (its margin column)
    expect(extent(packed)).toBeLessThanOrEqual(extent(boxes(plain).filter((b) => b.id !== "kept")));
    // Everything right of the packed area is empty wallpaper.
    const edge = Math.max(...packed.map((b) => b.x + b.w));
    expect(packed.every((b) => b.x + b.w <= edge)).toBe(true);
    expect(edge).toBeLessThan(s.grid.cols * 0.75);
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

  it("an empty group gets a small drop box in the panels layout, and an icon dropped on the desktop lands in it", async () => {
    const { desktopDrops } = await import("./desktopDrop");
    const { cellToPoint } = await import("./grid");
    const { state, grid, opts, ws } = setup();
    const empty = { ...ws, groups: [...ws.groups.map(({ pin: _p, width: _w, ...g }) => g), { id: "new", name: "New", color: "#456", order: 99, itemOrder: [] }] };
    const lay = computeLayout(state.items, empty, grid, opts);
    const f = lay.frames.find((x) => x.groupId === "new")!;
    expect([f.cells.w, f.cells.h]).toEqual([2, 1]);
    expect(cellCollisions(lay.placements)).toEqual([]);
    expect(computeLayout(state.items, empty, grid, { ...opts, kind: "columns" }).frames.some((x) => x.groupId === "new")).toBe(false);
    // "This PC" dragged in Explorer onto the empty box joins the group.
    const it = state.items[0];
    const drops = desktopDrops({ [it.id]: it.position }, { [it.id]: cellToPoint(grid, { col: f.cells.x, row: f.cells.y }) }, lay, grid);
    expect(drops).toEqual([{ id: it.id, groupId: "new", beforeId: null }]);
  });
});
