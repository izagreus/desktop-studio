// Display scaling and resolution changes, simulated. Explorer is modelled as measured on a real 4K screen
// (fixtures/realScale.ts): the icon grid is ~75x84 logical px at any scale, GetSpacing is expressed for the system dpi,
// and after a scale change Explorer re-lays each icon onto the nearest point of its new grid.
import { describe, expect, it } from "vitest";
import { displaySignature } from "./displayConfig";
import { DisplaySettler } from "./displaySettle";
import { sideGrid } from "./displays";
import { cellToPoint, inferGridOrigin, monitorGrid, pointToCell, type MonitorGrid } from "./grid";
import { adaptArrangement, captureArrangement, EMPTY_MEMORY, footprints, MEMORY_MAX, MEMORY_MAX_PER_PROFILE, migrateMemory, remember, restoreArrangement, transition, type LayoutMemory } from "./layoutMemory";
import { cellCollisions, computeLayout, DEFAULT_LAYOUT } from "./layout";
import { planFromSnapshot, snapshotGrid } from "./plan";
import { stateFromScan, type ScanPayload } from "./scan";
import type { Cell, DesktopState, Group, LayoutResult, Snapshot, Workspace } from "./types";
import type { Widget } from "./widgets";

// ---------- a model of Explorer ----------
interface Screen { id: string; w: number; h: number; pct: number; x?: number; y?: number; primary?: boolean }
const SPACING_LP = { x: 75, y: 84 }; // logical px between icons (Explorer's default, ~74.7x84.7 measured)
const dpiOf = (pct: number) => (96 * pct) / 100;
const realSpacing = (pct: number) => ({ x: Math.round(SPACING_LP.x * pct / 100), y: Math.round(SPACING_LP.y * pct / 100) });
const realOrigin = (pct: number) => ({ x: Math.round(20 * pct / 100), y: 2 });

/** A scan as Explorer would report it, with `n` icons on the given cells (Explorer's own grid). */
function scanOf(screens: Screen[], cells: Cell[], systemPct = 150, opts: { systemDpi?: boolean } = { systemDpi: true }): ScanPayload {
  const main = screens.find((s) => s.primary) ?? screens[0];
  const sp = realSpacing(main.pct), o = realOrigin(main.pct), sys = dpiOf(systemPct), dpi = dpiOf(main.pct);
  const vx = Math.min(...screens.map((s) => s.x ?? 0)), vy = Math.min(...screens.map((s) => s.y ?? 0));
  const vr = Math.max(...screens.map((s) => (s.x ?? 0) + s.w)), vb = Math.max(...screens.map((s) => (s.y ?? 0) + s.h));
  const mx = (main.x ?? 0) - vx, my = (main.y ?? 0) - vy; // main screen's origin in view coordinates
  return {
    capturedAt: "2026-12-16T00:00:00Z",
    monitors: screens.map((s, i) => ({ device: s.id, primary: s === main, bounds: { x: s.x ?? 0, y: s.y ?? 0, w: s.w, h: s.h }, work: { x: s.x ?? 0, y: s.y ?? 0, w: s.w, h: s.h - Math.round(48 * s.pct / 100) }, dpi: dpiOf(s.pct) + i * 0 })),
    virtualScreen: { x: vx, y: vy, w: vr - vx, h: vb - vy },
    view: {
      windowRect: { x: vx, y: vy, w: vr - vx, h: vb - vy }, viewMode: 1, iconSize: 32,
      // GetSpacing: expressed for the system dpi.
      spacing: { x: Math.round(sp.x * sys / dpi), y: Math.round(sp.y * sys / dpi) },
      ...(opts.systemDpi ? { systemDpi: sys } : {}),
      autoArrange: false, snapToGrid: true,
    },
    items: cells.map((c, i) => ({ name: `Item ${i + 1}`, parsingPath: `C:\\Desktop\\item-${i + 1}.lnk`, attributes: 0x40010000, position: { x: mx + o.x + c.col * sp.x, y: my + o.y + c.row * sp.y } })),
  };
}

const cellsFor = (n: number, rows = 8): Cell[] => Array.from({ length: n }, (_, i) => ({ col: Math.floor(i / rows), row: i % rows }));
const G = (id: string, order: number, extra: Partial<Group> = {}): Group => ({ id, name: id, color: "#3d8bff", order, itemOrder: [], ...extra });
const W = (id: string, cell: Cell, extra: Partial<Widget> = {}): Widget => ({ id, kind: "clock", cell, size: "m", color: "#3d8bff", lang: "en", ...extra } as Widget);

function workspaceFor(n: number): Workspace {
  const assignments: Record<string, string> = {};
  for (let i = 0; i < n; i++) assignments[`c:\\desktop\\item-${i + 1}.lnk`] = ["games", "apps", "docs", "web"][i % 4];
  return {
    groups: [G("games", 0, { width: 4 }), G("apps", 1), G("docs", 2, { pin: { col: 12, row: 2 } }), G("web", 3, { pin: { col: 20, row: 9 }, locked: true })],
    widgets: [W("clock", { col: 26, row: 0 }), W("cal", { col: 24, row: 8 }, { kind: "calendar" })],
    assignments,
  };
}

const mainGrid = (s: DesktopState) => monitorGrid(s, s.monitors.find((m) => m.primary)!);
const layoutOf = (s: DesktopState, ws: Workspace) => computeLayout(s.items, ws, mainGrid(s), DEFAULT_LAYOUT);
const sizes = (ws: Workspace) => {
  const counts: Record<string, number> = {};
  for (const g of Object.values(ws.assignments)) counts[g] = (counts[g] ?? 0) + 1;
  return footprints(ws, DEFAULT_LAYOUT.panelWidth, counts);
};
/** Physical points of the layout: where icons go and where each glass panel's top-left cell is drawn. */
function physical(s: DesktopState, l: LayoutResult) {
  const g = mainGrid(s);
  return {
    icons: Object.fromEntries(Object.entries(l.placements).map(([id, c]) => [id, cellToPoint(g, c)])),
    frames: l.frames.map((f) => ({ id: f.groupId, at: cellToPoint(g, { col: f.cells.x, row: f.cells.y }) })),
    widgets: (l.widgets ?? []).map((f) => ({ id: f.widget.id, at: cellToPoint(g, { col: f.cells.x, row: f.cells.y }) })),
  };
}

/** Every placed icon sits on a grid point Explorer can hold, inside the work area, none stacked. */
function expectSound(s: DesktopState, l: LayoutResult) {
  const g = mainGrid(s);
  expect(cellCollisions(l.placements)).toEqual([]);
  for (const c of Object.values(l.placements)) {
    expect(c.col).toBeGreaterThanOrEqual(0); expect(c.row).toBeGreaterThanOrEqual(0);
    expect(c.col).toBeLessThan(g.cols); expect(c.row).toBeLessThan(g.rows);
    const p = cellToPoint(g, c);
    expect(pointToCell(g, p)).toEqual(c);
  }
}

const N = 40;

// ---------- resolutions and scales ----------
const RESOLUTIONS: [number, number][] = [[1280, 720], [1366, 768], [1600, 900], [1920, 1080], [2560, 1440], [3440, 1440], [3840, 2160], [5120, 1440], [7680, 4320], [1080, 1920], [1440, 2560], [2736, 1824]];
const SCALES = [100, 110, 125, 137.5, 150, 175, 200, 225, 250, 300];

describe("any resolution, any scale", () => {
  it("the grid the app uses is the grid Explorer uses (stale GetSpacing converted or measured)", () => {
    for (const [w, h] of RESOLUTIONS) for (const pct of SCALES) for (const sys of [100, 150, 200]) {
      const raw = scanOf([{ id: "\\\\.\\DISPLAY1", w, h, pct }], cellsFor(N, 6), sys);
      const s = stateFromScan(raw, "fixture");
      const want = realSpacing(pct);
      // Exact: the conversion is checked against the icons, and a rounding slip through the system dpi is measured away;
      // the grid matches Explorer to the pixel.
      expect(Math.abs(s.view.spacing.x - want.x), `${w}x${h}@${pct} sys ${sys}`).toBe(0);
      expect(Math.abs(s.view.spacing.y - want.y), `${w}x${h}@${pct} sys ${sys}`).toBe(0);
      expect(inferGridOrigin(s)).toEqual(realOrigin(pct));
      // Every icon is exactly on a cell of the app's grid: glass and hit tests line up with the real icons.
      const g = mainGrid(s);
      for (const it of s.items) expect(cellToPoint(g, pointToCell(g, it.position))).toEqual(it.position);
    }
  });
  it("older scans without the system dpi still resolve from the icons themselves", () => {
    for (const pct of SCALES) {
      const s = stateFromScan(scanOf([{ id: "D1", w: 3840, h: 2160, pct }], cellsFor(N, 6), 150, { systemDpi: false }), "fixture");
      expect(s.view.spacing).toEqual(realSpacing(pct));
    }
  });
  it("layouts fit every resolution and scale without stacking or leaving the screen", () => {
    for (const [w, h] of RESOLUTIONS) for (const pct of SCALES) {
      const s = stateFromScan(scanOf([{ id: "D1", w, h, pct }], cellsFor(N, 6)), "fixture");
      const ws = workspaceFor(N);
      const l = layoutOf(s, restoreArrangement(ws, adaptArrangement(captureArrangement(ws, { cols: 33, rows: 15 }), mainGrid(s), sizes(ws))));
      expectSound(s, l);
      // What does not fit is reported, never hidden on top of something else.
      const placed = Object.keys(l.placements).length + l.overflow.length;
      expect(placed).toBe(N);
    }
  });
});

// ---------- repeated transitions: no drift ----------
function cycle(screens: Screen[][], rounds: number) {
  let mem: LayoutMemory = structuredClone(EMPTY_MEMORY);
  let ws = workspaceFor(N);
  const firstSeen = new Map<string, ReturnType<typeof physical>>();
  const settingsBefore = JSON.stringify(ws.groups.map(({ pin: _p, ...g }) => g)) + JSON.stringify(ws.widgets?.map(({ cell: _c, ...w }) => w)) + JSON.stringify(ws.assignments);
  let cells = cellsFor(N, 6);
  for (let r = 0; r < rounds; r++) {
    for (const scr of screens) {
      const s = stateFromScan(scanOf(scr, cells), "fixture");
      const sig = displaySignature(s), g = mainGrid(s);
      const tr = transition(mem, "main", ws, s, sig, { cols: g.cols, rows: g.rows }, sizes(ws));
      mem = tr.memory; ws = tr.workspace;
      const l = layoutOf(s, ws);
      expectSound(s, l);
      const ph = physical(s, l);
      const seen = firstSeen.get(sig);
      if (seen) expect(ph, `round ${r} ${sig}`).toEqual(seen); // exactly the same as the first visit: no drift
      else firstSeen.set(sig, ph);
      // Explorer keeps the icons where the app put them (on its grid) for the next change.
      cells = s.items.map((it) => { const c = l.placements[it.id]; return c ? { col: c.col + g.colStart, row: c.row + g.rowStart } : pointToCell({ ...g, colStart: 0, rowStart: 0 }, it.position); });
    }
  }
  // Nothing but pins and widget cells is ever different, and the memory stays bounded.
  const settingsAfter = JSON.stringify(ws.groups.map(({ pin: _p, ...g }) => g)) + JSON.stringify(ws.widgets?.map(({ cell: _c, ...w }) => w)) + JSON.stringify(ws.assignments);
  expect(settingsAfter).toBe(settingsBefore);
  expect(mem.entries.length).toBeLessThanOrEqual(MEMORY_MAX_PER_PROFILE);
  return { mem, ws };
}

describe("repeated display changes (20+ cycles) never drift", () => {
  const s4k = (pct: number): Screen[] => [{ id: "D1", w: 3840, h: 2160, pct }];
  it("100 → 125 → 150 → 175 → 100 %", () => { cycle([100, 125, 150, 175].map(s4k), 22); });
  it("150 → 200 → 125 → 150 %", () => { cycle([150, 200, 125].map(s4k), 22); });
  it("4K → 1440p → 1080p → 4K", () => {
    cycle([[{ id: "D1", w: 3840, h: 2160, pct: 150 }], [{ id: "D1", w: 2560, h: 1440, pct: 125 }], [{ id: "D1", w: 1920, h: 1080, pct: 100 }]], 21);
  });
  it("landscape ↔ portrait and an ultrawide", () => {
    cycle([[{ id: "D1", w: 2560, h: 1440, pct: 100 }], [{ id: "D1", w: 1440, h: 2560, pct: 100 }], [{ id: "D1", w: 5120, h: 1440, pct: 125 }]], 20);
  });
  it("coming back restores the exact arrangement the user made there", () => {
    let mem: LayoutMemory = structuredClone(EMPTY_MEMORY);
    let ws = workspaceFor(N);
    const at = (pct: number) => stateFromScan(scanOf(s4k(pct), cellsFor(N, 6)), "fixture");
    const go = (s: DesktopState) => { const g = mainGrid(s); const t = transition(mem, "main", ws, s, displaySignature(s), { cols: g.cols, rows: g.rows }, sizes(ws)); mem = t.memory; ws = t.workspace; return t.kind; };
    expect(go(at(150))).toBe("first");
    // The user drags a group at 150 %.
    ws = { ...ws, groups: ws.groups.map((g) => (g.id === "apps" ? { ...g, pin: { col: 8, row: 4 } } : g)) };
    expect(go(at(100))).toBe("adapted");
    // ...and another one at 100 %.
    ws = { ...ws, groups: ws.groups.map((g) => (g.id === "docs" ? { ...g, pin: { col: 3, row: 10 } } : g)) };
    expect(go(at(150))).toBe("restored");
    expect(ws.groups.find((g) => g.id === "apps")!.pin).toEqual({ col: 8, row: 4 });
    expect(ws.groups.find((g) => g.id === "docs")!.pin).toEqual({ col: 12, row: 2 }); // 150 %'s own place for it
    expect(go(at(100))).toBe("restored");
    expect(ws.groups.find((g) => g.id === "docs")!.pin).toEqual({ col: 3, row: 10 });
  });
});

// ---------- adaptive placement ----------
describe("a configuration seen for the first time", () => {
  it("keeps each element's distance to its nearest edge; sizes never change", () => {
    const a = { grid: { cols: 34, rows: 16 }, groups: { left: { col: 1, row: 1 }, right: { col: 30, row: 2 }, auto: null }, widgets: { w: { col: 28, row: 12 } } };
    const b = adaptArrangement(a, { cols: 25, rows: 12 }, { groups: { left: { w: 3, h: 4 }, right: { w: 3, h: 4 } }, widgets: { w: { w: 3, h: 2 } } });
    expect(b.groups.left).toEqual({ col: 1, row: 1 });
    expect(b.groups.right).toEqual({ col: 21, row: 2 }); // 4 columns from the right edge, as before
    expect(b.groups.auto).toBeNull(); // automatic groups stay automatic (left, by the layout)
    expect(b.widgets.w).toEqual({ col: 19, row: 8 }); // bottom-right stays bottom-right
  });
  it("clamps inside a much smaller grid instead of shrinking anything", () => {
    const b = adaptArrangement({ grid: { cols: 50, rows: 30 }, groups: {}, widgets: { w: { col: 0, row: 29 } } }, { cols: 10, rows: 5 }, { widgets: { w: { w: 4, h: 3 } } });
    expect(b.widgets.w).toEqual({ col: 0, row: 2 });
  });
  it("only pins and widget cells move; groups and widgets made later are adapted, deleted ones never come back", () => {
    const ws = workspaceFor(8);
    const arr = { grid: { cols: 34, rows: 16 }, groups: { docs: { col: 1, row: 1 }, gone: { col: 5, row: 5 } }, widgets: { clock: { col: 2, row: 2 }, deleted: { col: 9, row: 9 } } };
    const next = restoreArrangement(ws, arr);
    expect(next.groups.map((g) => g.id)).toEqual(ws.groups.map((g) => g.id));
    expect(next.widgets!.map((w) => w.id)).toEqual(ws.widgets!.map((w) => w.id));
    expect(next.groups.find((g) => g.id === "docs")!.pin).toEqual({ col: 1, row: 1 });
    expect(next.groups.find((g) => g.id === "games")).toBe(ws.groups.find((g) => g.id === "games")); // untouched
    expect(next.assignments).toBe(ws.assignments);
    expect(restoreArrangement(next, arr)).toBe(next); // nothing left to change: same object
  });
});

describe("not enough room", () => {
  it("a tiny grid reports what does not fit; nothing is stacked or hidden under something else", () => {
    const s = stateFromScan(scanOf([{ id: "D1", w: 1280, h: 720, pct: 300 }], cellsFor(N, 3)), "fixture");
    const l = layoutOf(s, workspaceFor(N));
    expect(l.overflow.length).toBeGreaterThan(0);
    expectSound(s, l);
    const big = stateFromScan(scanOf([{ id: "D1", w: 3840, h: 2160, pct: 100 }], cellsFor(N, 6)), "fixture");
    expect(layoutOf(big, workspaceFor(N)).overflow.length).toBeLessThan(l.overflow.length);
  });
});

// ---------- signatures ----------
describe("display signatures", () => {
  const base = () => stateFromScan(scanOf([{ id: "D1", w: 3840, h: 2160, pct: 150, primary: true }, { id: "D2", w: 1920, h: 1080, pct: 100, x: -1920, y: 300 }], cellsFor(12)), "fixture");
  it("ignores icon positions and the order Windows lists monitors in", () => {
    const a = base(), b = { ...a, monitors: [...a.monitors].reverse(), items: a.items.map((i) => ({ ...i, position: { x: i.position.x + 1, y: 0 } })) };
    expect(displaySignature(b)).toBe(displaySignature(a));
  });
  it("changes with scale, resolution, work area, primary, orientation, topology or Explorer's grid", () => {
    const a = base(), sig = displaySignature(a);
    const tweak = (f: (s: DesktopState) => void) => { const c = structuredClone(a); f(c); return displaySignature(c); };
    expect(tweak((s) => { s.monitors[0].dpi = 120; })).not.toBe(sig);
    expect(tweak((s) => { s.monitors[1].bounds.w = 2560; })).not.toBe(sig);
    expect(tweak((s) => { s.monitors[0].work.h -= 20; })).not.toBe(sig);
    expect(tweak((s) => { s.monitors[0].primary = false; s.monitors[1].primary = true; })).not.toBe(sig);
    expect(tweak((s) => { const b = s.monitors[1].bounds; [b.w, b.h] = [b.h, b.w]; })).not.toBe(sig);
    expect(tweak((s) => { s.monitors[1].bounds.x = 3840; s.monitors[1].bounds.y = 0; })).not.toBe(sig);
    expect(tweak((s) => { s.view.spacing.x += 1; })).not.toBe(sig);
    expect(tweak((s) => { s.monitors.pop(); })).not.toBe(sig);
  });
});

// ---------- mixed dpi, negative coordinates ----------
describe("mixed-dpi monitors with negative coordinates", () => {
  const screens: Screen[] = [
    { id: "A", w: 3840, h: 2160, pct: 150, primary: true },
    { id: "B", w: 1920, h: 1080, pct: 100, x: -1920, y: 0 },
    { id: "C", w: 2560, h: 1440, pct: 125, x: 3840, y: -400 },
  ];
  it("each screen has its own grid inside its own work area; cells round-trip on all of them", () => {
    const s = stateFromScan(scanOf(screens, cellsFor(10)), "fixture");
    expect(s.view.origin).toEqual({ x: -1920, y: -400 });
    for (const m of s.monitors) {
      const g: MonitorGrid = m.primary ? mainGrid(s) : sideGrid(s, m, 144).grid;
      expect(g.cols).toBeGreaterThan(0); expect(g.rows).toBeGreaterThan(0);
      for (const c of [{ col: 0, row: 0 }, { col: g.cols - 1, row: g.rows - 1 }]) {
        const p = cellToPoint(g, c);
        expect(pointToCell(g, p)).toEqual(c);
        // Inside that screen's work area (view coordinates).
        expect(p.x).toBeGreaterThanOrEqual(m.work.x - s.view.origin.x);
        expect(p.x).toBeLessThan(m.work.x - s.view.origin.x + m.work.w);
        expect(p.y).toBeGreaterThanOrEqual(m.work.y - s.view.origin.y);
      }
    }
  });
  it("side screens scale the shared spacing from the main screen's dpi, whichever screen the layout is on", () => {
    const s = stateFromScan(scanOf(screens, cellsFor(10)), "fixture");
    const b = s.monitors.find((m) => m.id === "B")!, c = s.monitors.find((m) => m.id === "C")!;
    expect(s.view.spacingDpi).toBe(144);
    // The same answer whether the caller passes the main screen's dpi or the side screen's (the old bug).
    expect(sideGrid(s, b, 144).grid.spacing).toEqual(sideGrid(s, b, 120).grid.spacing);
    expect(sideGrid(s, b, 144).grid.spacing).toEqual({ x: Math.round(s.view.spacing.x * 96 / 144), y: Math.round(s.view.spacing.y * 96 / 144) });
    expect(sideGrid(s, c, 144).grid.spacing.x).toBe(Math.round(s.view.spacing.x * 120 / 144));
  });
  it("unplugging a screen keeps the memory of both configurations; plugging it back restores it", () => {
    let mem: LayoutMemory = structuredClone(EMPTY_MEMORY), ws = workspaceFor(N);
    const go = (scr: Screen[]) => { const s = stateFromScan(scanOf(scr, cellsFor(N, 6)), "fixture"), g = mainGrid(s); const t = transition(mem, "main", ws, s, displaySignature(s), { cols: g.cols, rows: g.rows }, sizes(ws)); mem = t.memory; ws = t.workspace; return t.kind; };
    go(screens);
    ws = { ...ws, widgets: ws.widgets!.map((w) => (w.id === "clock" ? { ...w, cell: { col: 5, row: 5 }, display: { id: "C", w: 2560, h: 1440 } } : w)) };
    expect(go(screens.slice(0, 1))).toBe("adapted");
    expect(ws.widgets!.find((w) => w.id === "clock")!.display).toEqual({ id: "C", w: 2560, h: 1440 }); // assignment kept
    expect(go(screens)).toBe("restored");
    expect(ws.widgets!.find((w) => w.id === "clock")!.cell).toEqual({ col: 5, row: 5 });
  });
});

// ---------- memory file ----------
describe("layout memory storage", () => {
  it("is bounded per profile and in all, keeping each profile's current configuration", () => {
    let m: LayoutMemory = structuredClone(EMPTY_MEMORY);
    const st = { monitors: [] };
    const arr = { grid: { cols: 1, rows: 1 }, groups: {}, widgets: {} };
    m = { ...m, current: { p0: "sig-0" } };
    for (let p = 0; p < 5; p++) for (let i = 0; i < 12; i++) m = remember(m, `p${p}`, `sig-${i}`, st, arr, new Date(2026, 0, 1, p, i));
    expect(m.entries.length).toBeLessThanOrEqual(MEMORY_MAX + 1);
    for (let p = 0; p < 5; p++) expect(m.entries.filter((e) => e.profile === `p${p}`).length).toBeLessThanOrEqual(MEMORY_MAX_PER_PROFILE + 1);
    expect(m.entries.some((e) => e.profile === "p0" && e.signature === "sig-0")).toBe(true);
  });
  it("migrates safely: no file, partial or malformed entries, and files from newer versions", () => {
    expect(migrateMemory(null)).toEqual({ memory: EMPTY_MEMORY, writable: true });
    const raw = { version: 1, current: { main: "s1", bad: 5 }, entries: [
      { profile: "main", signature: "s1", label: "x", savedAt: "t", arrangement: { grid: { cols: 3, rows: 4 }, groups: { a: { col: 1, row: 2 }, b: null, c: "nope" }, widgets: { w: { col: 0, row: 0 }, v: { col: "x" } } } },
      { profile: "main", signature: "s2" }, // no arrangement: dropped
      "garbage",
    ] };
    const { memory, writable } = migrateMemory(raw);
    expect(writable).toBe(true);
    expect(memory.entries).toHaveLength(1);
    expect(memory.entries[0].arrangement).toEqual({ grid: { cols: 3, rows: 4 }, groups: { a: { col: 1, row: 2 }, b: null }, widgets: { w: { col: 0, row: 0 } } });
    expect(memory.current).toEqual({ main: "s1" });
    expect(migrateMemory({ ...raw, version: 99 }).writable).toBe(false); // never overwrite a newer file
  });
  it("profiles keep separate memories", () => {
    let mem: LayoutMemory = structuredClone(EMPTY_MEMORY);
    const s = stateFromScan(scanOf([{ id: "D1", w: 1920, h: 1080, pct: 100 }], cellsFor(4)), "fixture"), g = mainGrid(s), sig = displaySignature(s);
    const a = workspaceFor(4), b = { ...a, groups: a.groups.map((x) => ({ ...x, pin: { col: 2, row: 2 } })) };
    mem = transition(mem, "work", a, s, sig, g).memory;
    mem = transition(mem, "home", b, s, sig, g).memory;
    expect(mem.entries.find((e) => e.profile === "work")!.arrangement.groups.games).toBeNull();
    expect(mem.entries.find((e) => e.profile === "home")!.arrangement.groups.games).toEqual({ col: 2, row: 2 });
  });
});

// ---------- settling ----------
describe("waiting for Explorer to settle", () => {
  const at = (pct: number, cells = cellsFor(N, 6)) => stateFromScan(scanOf([{ id: "D1", w: 3840, h: 2160, pct }], cells), "fixture");
  it("waits for two readings in a row that agree", () => {
    const st = new DisplaySettler();
    expect(st.feed(at(125)).kind).toBe("wait");
    expect(st.feed(at(125, cellsFor(N, 7))).kind).toBe("wait"); // icons still moving
    const r = st.feed(at(125, cellsFor(N, 7)));
    expect(r.kind).toBe("settled");
  });
  it("never trusts a half-changed reading (icons off the grid)", () => {
    const mixed = at(125);
    mixed.warnings.push("Some icons are off Explorer's grid (the display may still be changing).");
    const st = new DisplaySettler();
    st.feed(mixed);
    expect(st.feed(mixed).kind).toBe("wait");
  });
  it("is bounded: a desktop that never settles is used but marked unsettled", () => {
    const st = new DisplaySettler({ stable: 2, maxReads: 5, interval: 10 });
    let r;
    for (let i = 0; i < 5; i++) r = st.feed(at(125, cellsFor(N, 3 + i)));
    expect(r!.kind).toBe("gave-up");
  });
  it("Explorer restarting (reads fail) counts towards the limit and starts the agreement over", () => {
    const st = new DisplaySettler({ stable: 2, maxReads: 3, interval: 10 });
    st.feed(at(150));
    expect(st.failed()).toEqual({ kind: "wait", delay: 20 });
    expect(st.feed(at(150)).kind).toBe("wait"); // agreement started over
    expect(st.feed(at(150)).kind).toBe("settled");
    const gone = new DisplaySettler({ stable: 2, maxReads: 2, interval: 10 });
    for (let i = 0; i < 4; i++) expect(gone.failed()).not.toBeNull();
    expect(gone.failed()).toBeNull();
  });
});

// ---------- snapshots ----------
describe("snapshots across display changes", () => {
  it("an old snapshot saved with the stale spacing is read on its real grid and restored cell for cell", () => {
    const at125 = stateFromScan(scanOf([{ id: "D1", w: 3840, h: 2160, pct: 125 }], cellsFor(N, 6)), "fixture");
    const positions: Snapshot["positions"] = Object.fromEntries(at125.items.map((i) => [i.id, i.position]));
    // What older versions saved: GetSpacing as reported, and an origin inferred from it.
    const old: Snapshot = { id: "s", name: "old", createdAt: "t", kind: "before-apply", monitorSignature: "", spacing: { x: 112, y: 126 }, gridOrigin: { x: 3, y: 50 }, positions, names: {} };
    expect(snapshotGrid(old)).toEqual({ spacing: realSpacing(125), origin: realOrigin(125) });
    const at150 = stateFromScan(scanOf([{ id: "D1", w: 3840, h: 2160, pct: 150 }], cellsFor(N, 6).map((c) => ({ col: c.col + 5, row: c.row }))), "fixture");
    const plan = planFromSnapshot(at150, old, { canWrite: true, label: "x" });
    const g150 = mainGrid(at150), g125 = mainGrid(at125);
    for (const m of plan.moves) {
      const before = pointToCell(g125, positions[m.id]);
      expect(pointToCell(g150, m.to)).toEqual({ col: before.col + g125.colStart - g150.colStart, row: before.row + g125.rowStart - g150.rowStart });
    }
  });
  it("a snapshot whose grid fits is used exactly as saved", () => {
    const s = stateFromScan(scanOf([{ id: "D1", w: 1920, h: 1080, pct: 100 }], cellsFor(10)), "fixture");
    const snap = { spacing: s.view.spacing, gridOrigin: inferGridOrigin(s), positions: Object.fromEntries(s.items.map((i) => [i.id, i.position])) };
    expect(snapshotGrid(snap)).toEqual({ spacing: s.view.spacing, origin: inferGridOrigin(s) });
  });
});
