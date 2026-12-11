import { describe, expect, it } from "vitest";
import { singleMonitor4k } from "../fixtures";
import { suggestWorkspace } from "./categorize";
import { cellAtScreen, groupRect, widgetRect } from "./glass";
import { monitorGrid } from "./grid";
import { computeLayout, DEFAULT_LAYOUT } from "./layout";
import { stateFromScan } from "./scan";
import { clampNote, degrees, freeWidgetCell, hijriDate, inZone, itemsToText, monthGrid, NOTE_ITEMS_MAX, NOTE_TEXT_MAX, NOTE_TITLE_MAX, parseWeather, skyOf, textToItems, timeInWords, widgetFits, widgetFrames, type Widget } from "./widgets";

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
      if (col) { expect(f.cells.x + f.cells.w).toBe(grid.cols); expect(m.bounds.w - r.x - r.w).toBe(gap); } else { expect(f.cells.x).toBe(0); expect(r.x).toBe(Math.round((2 * m.dpi) / 96)); }
      expect(l.warnings.filter((x) => x.includes("overlaps"))).toEqual([]);
    }
  });
  it("widgets placed by hand may reach the screen edge like groups, and groups still stay clear of them", () => {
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
    expect(timeInWords(at(15, 30), "ar")).toEqual(["الثالثة", "والنصف"]);
    expect(timeInWords(at(23, 50), "ar")).toEqual(["الثانية عشرة", "إلا عشر دقائق"]);
    expect(timeInWords(at(15, 35), "ar")).toEqual(["الثالثة", "والنصف وخمس دقائق"]);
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

describe("note widget", () => {
  it("is its own sheet of paper, never glass", async () => {
    const { noGlass } = await import("./widgets");
    expect(noGlass({ kind: "note" } as never)).toBe(true);
    expect(noGlass({ kind: "clock" } as never)).toBe(false);
    expect(noGlass({ kind: "clock", plain: true } as never)).toBe(true);
  });
});

describe("widget gaps", () => {
  it("two widgets side by side or stacked keep exactly the box gap, never overlap", async () => {
    const { widgetRect } = await import("./glass");
    for (const gap of [6, 8, 20, 48]) {
      const a = widgetRect(state, grid, { x: 10, y: 3, w: 3, h: 3 }, gap), b = widgetRect(state, grid, { x: 13, y: 3, w: 2, h: 2 }, gap);
      const c = widgetRect(state, grid, { x: 10, y: 6, w: 3, h: 2 }, gap), s = grid.monitor.dpi / 96;
      expect(Math.abs(b.x - (a.x + a.w) - gap * s)).toBeLessThanOrEqual(2);
      expect(Math.abs(c.y - (a.y + a.h) - gap * s)).toBeLessThanOrEqual(3);
    }
  });
});

describe("note checklist", () => {
  it("switches text <-> checklist keeping what was written, and keeps ticks", () => {
    const items = textToItems("milk\n\n  bread \neggs");
    expect(items.map((i) => i.text)).toEqual(["milk", "bread", "eggs"]);
    expect(itemsToText(items)).toBe("milk\nbread\neggs");
    const again = textToItems("milk\nbread", [{ text: "milk", done: true }]);
    expect(again[0].done).toBe(true);
    expect(again[1].done).toBe(false);
  });
  it("keeps a checklist to the same room as a text note", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ text: `${i}`.repeat(40), done: i % 2 === 0 }));
    const c = clampNote({ title: "x".repeat(99), note: "", list: true, items: many });
    expect(c.items.length).toBeLessThanOrEqual(NOTE_ITEMS_MAX);
    expect(c.items.reduce((n, i) => n + i.text.length, 0)).toBeLessThanOrEqual(NOTE_TEXT_MAX);
    expect(c.title.length).toBeLessThanOrEqual(NOTE_TITLE_MAX);
    expect(clampNote({ title: "", note: "", items: [{ text: "a\nb", done: false }] }).items[0].text).toBe("a b");
  });
});

describe("clock in another city", () => {
  const at = new Date(Date.UTC(2026, 11, 31, 20, 30, 15));
  const wall = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
  it("shows that city's wall-clock time, its date included", () => {
    expect(wall(inZone(at, "Asia/Tokyo"))).toEqual([2027, 1, 1, 5, 30, 15]); // UTC+9: already next year
    expect(wall(inZone(at, "America/New_York"))).toEqual([2026, 12, 31, 15, 30, 15]);
    expect(wall(inZone(at, "Asia/Kolkata"))).toEqual([2027, 1, 1, 2, 0, 15]); // half-hour zone
  });
  it("keeps the PC's own time without a zone or with an unknown one", () => {
    expect(inZone(at)).toBe(at);
    expect(inZone(at, "Nowhere/Atlantis")).toBe(at);
  });
});

describe("a widget dropped by its screen point", () => {
  it("lands on the cell it was drawn on", () => {
    const m = grid.monitor;
    for (const c of [{ x: 0, y: 0 }, { x: 5, y: 3 }, { x: grid.cols - 3, y: grid.rows - 2 }]) {
      const r = widgetRect(state, grid, { ...c, w: 3, h: 2 }, 12);
      expect(cellAtScreen(state, grid, { x: m.bounds.x + r.x + 9, y: m.bounds.y + r.y - 7 }, { w: 3, h: 2 }, 12)).toEqual({ col: c.x, row: c.y });
    }
  });
});
