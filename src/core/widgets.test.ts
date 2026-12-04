import { describe, expect, it } from "vitest";
import { singleMonitor4k } from "../fixtures";
import { suggestWorkspace } from "./categorize";
import { groupRect, widgetRect } from "./glass";
import { monitorGrid } from "./grid";
import { computeLayout, DEFAULT_LAYOUT } from "./layout";
import { stateFromScan } from "./scan";
import { degrees, freeWidgetCell, hijriDate, monthGrid, parseWeather, skyOf, timeInWords, widgetFits, widgetFrames, type Widget } from "./widgets";

const state = stateFromScan(structuredClone(singleMonitor4k), "fixture");
const grid = monitorGrid(state, state.monitors[0]);
const opts = { ...DEFAULT_LAYOUT, monitorId: state.monitors[0].id };
const w = (id: string, col: number, row: number, p: Partial<Widget> = {}): Widget => ({ id, kind: "clock", cell: { col, row }, size: "m", color: "#fff", lang: "en", ...p });
const over = (a: any, b: any) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const at = (h: number, m: number) => new Date(2026, 11, 2, h, m);

describe("placement", () => {
  it("groups and icons stay off widget cells in every arrangement", () => {
    for (const panelArrange of ["stack", "spread", "board", "center", "edges"] as const) {
      const ws = { ...suggestWorkspace(state.items), widgets: [w("a", 1, 0), w("b", 8, 3, { size: "l" })] };
      const l = computeLayout(state.items, ws, grid, { ...opts, panelArrange });
      expect(l.widgets).toHaveLength(2);
      for (const f of l.frames) for (const x of l.widgets!) expect(over({ ...f.cells, y: f.cells.y - 1, h: f.cells.h + 1 }, x.cells), `${panelArrange} ${f.groupId}`).toBe(false);
    }
  });
  it("finds a free spot that fits and clashes with nothing", () => {
    const ws = suggestWorkspace(state.items), l = computeLayout(state.items, ws, grid, opts);
    const cell = freeWidgetCell("calendar", "m", l, grid, opts)!;
    expect(widgetFits(w("n", 0, 0, { kind: "calendar" }), cell, "m", l, grid, opts)).toBe(true);
  });
  it("pulls widgets back on screen and apart, and leaves out what can't fit", () => {
    const f = widgetFrames({ ...suggestWorkspace([]), widgets: [w("a", 999, 999), w("b", 999, 999)] }, grid, opts);
    expect(f).toHaveLength(2); expect(over(f[0].cells, f[1].cells)).toBe(false);
    for (const x of f) { expect(x.cells.x + x.cells.w).toBeLessThanOrEqual(grid.cols); expect(x.cells.y + x.cells.h).toBeLessThanOrEqual(grid.rows); }
    expect(widgetFrames({ ...suggestWorkspace([]), widgets: [w("a", 0, 0, { size: "l" })] }, { ...grid, cols: 3 }, opts)).toHaveLength(0);
  });
});

describe("screen edge", () => {
  it("a widget in a corner cell sits right at the edges of the work area", () => {
    const m = grid.monitor, gap = Math.round((8 * m.dpi) / 96), x = m.work.x - m.bounds.x, y = m.work.y - m.bounds.y;
    const a = widgetRect(state, grid, { x: 0, y: 0, w: 3, h: 2 }), b = widgetRect(state, grid, { x: grid.cols - 3, y: grid.rows - 2, w: 3, h: 2 });
    expect([a.x - x, a.y - y]).toEqual([gap, gap]);
    expect([x + m.work.w - b.x - b.w, y + m.work.h - b.y - b.h]).toEqual([gap, gap]);
  });
  it("a group dropped at the side stays there, its panel reaches the edge and its icons stay inside", () => {
    const m = grid.monitor, gap = Math.round((8 * m.dpi) / 96), ws = suggestWorkspace(state.items), id = computeLayout(state.items, ws, grid, opts).frames[0].groupId;
    for (const col of [0, 999]) {
      const l = computeLayout(state.items, { ...ws, groups: ws.groups.map((g) => (g.id === id ? { ...g, pin: { col, row: 0 } } : g)) }, grid, opts);
      const f = l.frames.find((x) => x.groupId === id)!, r = groupRect(state, grid, f.cells);
      if (col) { expect(f.cells.x + f.cells.w).toBe(grid.cols); expect(m.bounds.w - r.x - r.w).toBe(gap); } else { expect(f.cells.x).toBe(0); expect(r.x).toBe(gap); }
      expect(l.warnings.filter((x) => x.includes("overlaps"))).toEqual([]);
    }
  });
  it("widgets may use the outer columns, and groups still stay clear of them", () => {
    const ws = { ...suggestWorkspace(state.items), widgets: [w("a", 0, 0), w("b", grid.cols - 3, 0)] };
    const l = computeLayout(state.items, ws, grid, opts);
    expect(l.widgets!.map((f) => f.cells.x)).toEqual([0, grid.cols - 3]);
    for (const f of l.frames) for (const x of l.widgets!) expect(over({ ...f.cells, y: f.cells.y - 1, h: f.cells.h + 1 }, x.cells)).toBe(false);
  });
});

describe("text", () => {
  it("says the time", () => {
    expect(timeInWords(at(12, 0), "en")).toEqual(["twelve", "o’clock"]);
    expect(timeInWords(at(11, 45), "en")).toEqual(["quarter to", "twelve"]);
    expect(timeInWords(at(15, 30), "ar")).toEqual(["الثلاثة", "ونص"]);
    expect(timeInWords(at(23, 50), "ar")).toEqual(["الدنعش", "إلا عشرة"]);
    expect(timeInWords(at(15, 35), "ar")).toEqual(["الثلاثة", "ونص وخمسة"]);
  });
  it("hijri date follows Umm al-Qura and the correction", () => {
    // 1 Muharram 1446 = 7 July 2024
    expect(hijriDate(new Date(2024, 6, 7), "en")).toContain("Muharram 1, 1446");
    expect(hijriDate(new Date(2024, 6, 7), "en", -1)).toContain("1445");
  });
  it("month grid", () => {
    const g = monthGrid(new Date(2026, 11, 2)); // December 2026 starts on a Tuesday
    expect(g[0]).toEqual([null, null, 1, 2, 3, 4, 5]); expect(g.flat().filter(Boolean)).toHaveLength(31);
  });
  it("weather", () => {
    const d = parseWeather({ current: { temperature_2m: 20.6, weather_code: 61, is_day: 0 }, daily: { time: ["2026-12-02"], weather_code: [95], temperature_2m_max: [22], temperature_2m_min: [9] } }, 5);
    expect(d).toMatchObject({ temp: 20.6, day: false, days: [{ max: 22, min: 9 }] });
    expect(() => parseWeather({ error: true }, 1)).toThrow();
    expect([0, 2, 3, 45, 61, 75, 80, 86, 99].map(skyOf)).toEqual(["clear", "partly", "cloudy", "fog", "rain", "snow", "rain", "snow", "storm"]);
    expect(degrees(20.6)).toBe("21°"); expect(degrees(20, true)).toBe("68°");
  });
});

describe("group widget", () => {
  it("lists the group's items in the group's order, without hidden ones", async () => {
    const { groupContents } = await import("./widgets");
    const ws = { groups: [{ id: "g", name: "Games", color: "#f00", order: 0, itemOrder: ["b", "a"], icon: "game" }], assignments: { a: "g", b: "g", c: "g", d: "x" } };
    const items = [{ id: "a", name: "Alpha", parsingPath: "A" }, { id: "b", name: "Beta", parsingPath: "B" }, { id: "c", name: "Ce", parsingPath: "C", hidden: true }, { id: "d", name: "Other", parsingPath: "D" }];
    expect(groupContents(ws, items, "g")).toEqual({ name: "Games", color: "#f00", icon: "game", items: [{ name: "Beta", path: "B" }, { name: "Alpha", path: "A" }] });
    expect(groupContents(ws, items, "gone")).toBeNull();
  });
});
