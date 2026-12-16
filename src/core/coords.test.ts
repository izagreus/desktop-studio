import { describe, expect, it } from "vitest";
import { realScale125, realScale150, realScale150b } from "../fixtures/realScale";
import { cssToPhys, effectiveSpacing, gridFit, measuredPitch, monitorAt, monitorToVirtual, physToCss, resolveGrid, scaleOf, toLogical, toPhysical, viewToVirtual, virtualToMonitor, virtualToView } from "./coords";
import { cellToPoint, inferGridOrigin, monitorGrid, pointToCell } from "./grid";
import { stateFromScan } from "./scan";
import type { Monitor } from "./types";

const mon = (id: string, x: number, y: number, w: number, h: number, dpi: number, primary = false): Monitor =>
  ({ id, primary, bounds: { x, y, w, h }, work: { x, y, w, h: h - Math.round(48 * dpi / 96) }, dpi });

describe("unit conversions", () => {
  it("handles every common and custom scale without drift", () => {
    for (const pct of [100, 110, 125, 150, 175, 200, 225, 250, 300, 137.5]) {
      const dpi = (96 * pct) / 100;
      expect(scaleOf(dpi)).toBeCloseTo(pct / 100, 10);
      for (const px of [0, 1, 37, 112, 3840, -1920, 7680]) {
        // physical -> logical -> physical returns the same integer: logical values are never rounded.
        expect(toPhysical(toLogical(px, dpi), dpi)).toBe(px);
      }
    }
  });
  it("css px follows the page's devicePixelRatio", () => {
    expect(physToCss(300, 1.5)).toBe(200);
    expect(cssToPhys(200, 1.5)).toBe(300);
    expect(cssToPhys(10, 0)).toBe(10);
  });
  it("view, virtual and monitor coordinates round-trip with negative origins", () => {
    const left = mon("L", -2560, -200, 2560, 1440, 120);
    const p = { x: 40, y: 75 };
    const v = viewToVirtual(p, { x: -2560, y: -200 });
    expect(v).toEqual({ x: -2520, y: -125 });
    expect(virtualToView(v, { x: -2560, y: -200 })).toEqual(p);
    expect(virtualToMonitor(v, left)).toEqual({ x: 40, y: 75 });
    expect(monitorToVirtual({ x: 40, y: 75 }, left)).toEqual(v);
    const main = mon("M", 0, 0, 3840, 2160, 144, true);
    expect(monitorAt([left, main], { x: -1, y: 0 })?.id).toBe("L");
    expect(monitorAt([left, main], { x: 0, y: 0 })?.id).toBe("M");
    expect(monitorAt([left, main], { x: -2561, y: 0 })).toBeUndefined();
  });
});

describe("Explorer spacing", () => {
  it("converts GetSpacing from the system dpi to the view's dpi", () => {
    expect(effectiveSpacing({ x: 114, y: 124 }, 144, 120)).toEqual({ x: 95, y: 103 });
    expect(effectiveSpacing({ x: 112, y: 127 }, 144, 144)).toEqual({ x: 112, y: 127 });
    expect(effectiveSpacing({ x: 112, y: 127 }, undefined, 120)).toEqual({ x: 112, y: 127 });
  });
  it("measures a grid pitch from positions, ignoring gaps", () => {
    expect(measuredPitch([217, 312, 407, 597, 787, 882, 977, 1167, 3637], 57, 228)).toBe(95);
    expect(measuredPitch([10, 20], 5, 40)).toBeNull();
    expect(gridFit([27, 122, 217, 3637], 95)).toEqual({ fit: 1, offset: 27 });
  });
  it("real 150 % reading: the reported spacing is the real grid", () => {
    const s = stateFromScan(realScale150, "fixture");
    expect(s.view.spacing).toEqual({ x: 112, y: 127 });
    expect(s.view.spacingSource).toBe("reported");
    expect(inferGridOrigin(s)).toEqual({ x: 31, y: 2 });
  });
  it("real 125 % reading after a scale change: GetSpacing is stale, the icons sit on 95x103", () => {
    // An old scan without systemDpi: the grid is measured from the icons.
    const s = stateFromScan(realScale125, "fixture");
    expect(s.view.spacing).toEqual({ x: 95, y: 103 });
    expect(s.view.spacingSource).toBe("measured");
    expect(s.view.reportedSpacing).toEqual({ x: 114, y: 124 });
    expect(inferGridOrigin(s)).toEqual({ x: 27, y: 2 });
    // With the system dpi (new scans), the conversion alone gives the same grid.
    const t = stateFromScan({ ...realScale125, view: { ...realScale125.view, systemDpi: 144 } }, "fixture");
    expect(t.view.spacing).toEqual({ x: 95, y: 103 });
    expect(t.view.spacingSource).toBe("system-dpi");
    // Every icon is on a grid point of the resolved grid.
    const g = monitorGrid(t, t.monitors[0]);
    for (const it of t.items) expect(cellToPoint(g, pointToCell(g, it.position))).toEqual(it.position);
  });
  it("the old code put the 125 % grid in the wrong place (root cause)", () => {
    const s = stateFromScan(realScale125, "fixture");
    const old = { ...s, view: { ...s.view, spacing: { x: 114, y: 124 } } };
    const g = monitorGrid(old, old.monitors[0]);
    const off = old.items.filter((it) => { const p = cellToPoint(g, pointToCell(g, it.position)); return p.x !== it.position.x || p.y !== it.position.y; });
    expect(off.length).toBeGreaterThan(50); // most icons were drawn away from their glass
  });
  it("back at 150 %: the same positions and grid as before the change", () => {
    const a = stateFromScan(realScale150, "fixture"), b = stateFromScan(realScale150b, "fixture");
    expect(b.view.spacing).toEqual(a.view.spacing);
    expect(b.items.map((i) => i.position)).toEqual(a.items.map((i) => i.position));
  });
  it("keeps the converted spacing when snap to grid is off or there are too few icons", () => {
    expect(resolveGrid([], { x: 114, y: 124 }, 144, 120).spacing).toEqual({ x: 95, y: 103 });
    expect(resolveGrid([{ position: { x: 5, y: 9 } }], { x: 114, y: 124 }, 144, 120, false).source).toBe("system-dpi");
  });
});
