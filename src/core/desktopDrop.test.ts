import { describe, expect, it } from "vitest";
import { desktopDrops } from "./desktopDrop";
import type { MonitorGrid } from "./grid";
import type { LayoutResult } from "./types";

// 100 px cells from (0,0); group A covers cols 0-2 rows 0-1, group B cols 5-7 rows 0-1.
const grid = { origin: { x: 0, y: 0 }, spacing: { x: 100, y: 100 }, colStart: 0, rowStart: 0, cols: 20, rows: 10 } as unknown as MonitorGrid;
const at = (col: number, row: number) => ({ x: col * 100, y: row * 100 });
const layout: LayoutResult = {
  frames: [
    { groupId: "A", name: "A", color: "#fff", cells: { x: 0, y: 0, w: 3, h: 2 } },
    { groupId: "B", name: "B", color: "#fff", cells: { x: 5, y: 0, w: 3, h: 2 } },
  ],
  placements: { a1: { col: 0, row: 0 }, a2: { col: 1, row: 0 }, b1: { col: 5, row: 0 }, b2: { col: 6, row: 0 }, b3: { col: 7, row: 0 } },
  overflow: [], warnings: [],
};
const before = { a1: at(0, 0), a2: at(1, 0), b1: at(5, 0), b2: at(6, 0), b3: at(7, 0) };

describe("desktopDrops", () => {
  it("an icon dropped on another group's panel joins it before the icon that held that cell", () => {
    expect(desktopDrops(before, { ...before, a1: at(6, 0) }, layout, grid)).toEqual([{ id: "a1", groupId: "B", beforeId: "b2" }]);
  });
  it("dropped after the last icon, it goes to the end", () => {
    expect(desktopDrops(before, { ...before, a1: at(6, 1) }, layout, grid)).toEqual([{ id: "a1", groupId: "B", beforeId: null }]);
  });
  it("an icon dropped outside every panel is left alone", () => {
    expect(desktopDrops(before, { ...before, a1: at(12, 5) }, layout, grid)).toEqual([]);
  });
  it("icons that did not move change nothing (a click or a selection box)", () => {
    expect(desktopDrops(before, before, layout, grid)).toEqual([]);
  });
  it("a drag inside the same group reorders it", () => {
    expect(desktopDrops(before, { ...before, b3: at(5, 0) }, layout, grid)).toEqual([{ id: "b3", groupId: "B", beforeId: "b1" }]);
  });
  it("several icons dragged together keep their order", () => {
    const r = desktopDrops(before, { ...before, a1: at(6, 0), a2: at(7, 0) }, layout, grid);
    expect(r).toEqual([{ id: "a1", groupId: "B", beforeId: "b2" }, { id: "a2", groupId: "B", beforeId: "b3" }]);
  });
  it("a snap a few pixels off still counts as the nearest cell", () => {
    expect(desktopDrops(before, { ...before, a1: { x: 612, y: 38 } }, layout, grid)).toEqual([{ id: "a1", groupId: "B", beforeId: "b2" }]);
  });
});
