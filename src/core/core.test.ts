import { describe, expect, it } from "vitest";
import { dualMonitor, singleMonitor4k } from "../fixtures";
import { MockDesktopAdapter } from "./adapter";
import { suggestCategory, suggestWorkspace, mergeNewItems } from "./categorize";
import { detectChanges } from "./diff";
import { applyPlan, History } from "./engine";
import { glassScene } from "./glass";
import { cornerRadius, DEFAULT_STYLE, groupStyle, normalizeStyle, overriddenKeys, panelCss, rgba } from "./style";
import { cellToPoint, inferGridOrigin, monitorGrid } from "./grid";
import { buildItems, identityKey } from "./identity";
import { cellCollisions, computeLayout, DEFAULT_LAYOUT, islandArea } from "./layout";
import { planFromLayout, planFromSnapshot } from "./plan";
import { stateFromScan } from "./scan";
import { MemorySnapshotStore, snapshotFromState } from "./snapshots";
import type { DesktopState, LayoutOptions } from "./types";

const single = () => stateFromScan(structuredClone(singleMonitor4k), "fixture");
const dual = () => stateFromScan(structuredClone(dualMonitor), "fixture");
const item = (s: DesktopState, name: string) => s.items.find((i) => i.name === name)!;
const CAN_WRITE = { canWrite: true, label: "Mock desktop" };

function layoutPlan(state: DesktopState, opts: Partial<LayoutOptions> = {}, caps = CAN_WRITE) {
  const ws = suggestWorkspace(state.items);
  const mon = state.monitors.find((m) => m.primary)!;
  const grid = monitorGrid(state, mon);
  const layout = computeLayout(state.items, ws, grid, { ...DEFAULT_LAYOUT, monitorId: mon.id, ...opts });
  return { ws, grid, layout, plan: planFromLayout(state, grid, layout, caps) };
}

describe("identity", () => {
  it("normalizes case and separators", () => {
    expect(identityKey("C:/Users/Demo/Desktop/Steam.LNK")).toBe("c:\\users\\demo\\desktop\\steam.lnk");
  });
  it("keeps user and public items with the same name apart and warns", () => {
    const s = single();
    const pp = s.items.filter((i) => i.name === "Notepad++");
    expect(pp).toHaveLength(2);
    expect(new Set(pp.map((i) => i.id)).size).toBe(2);
    expect(pp.map((i) => i.source).sort()).toEqual(["public", "user"]);
    expect(s.warnings.some((w) => w.includes("notepad++"))).toBe(true);
  });
  it("disambiguates duplicate parsing paths", () => {
    const raw = { name: "A", parsingPath: "C:\\Users\\D\\Desktop\\a.txt", attributes: 0x40000000, position: { x: 0, y: 0 } };
    const { items, warnings } = buildItems([raw, { ...raw }]);
    expect(items[0].id).not.toBe(items[1].id);
    expect(warnings[0]).toMatch(/Duplicate identity/);
  });
  it("classifies kinds", () => {
    const s = single();
    expect(item(s, "Recycle Bin").kind).toBe("system");
    expect(item(s, "Control Panel").kind).toBe("system");
    expect(item(s, "Portal 2").kind).toBe("internetShortcut");
    expect(item(s, "Steam").kind).toBe("shortcut");
    expect(item(s, "Projects").kind).toBe("folder");
    expect(item(s, "notes.txt").kind).toBe("file");
    expect(item(s, ".sync-temp").hidden).toBe(true);
  });
});

describe("categorize", () => {
  const s = single();
  const cat = (n: string) => suggestCategory(item(s, n)).categoryId;
  it("suggests sensible categories with reasons", () => {
    expect(cat("Steam")).toBe("games");
    expect(cat("Epic Games Launcher")).toBe("games");
    expect(cat("Visual Studio Code")).toBe("work");
    expect(cat("Google Chrome")).toBe("internet");
    expect(cat("CPUID CPU-Z")).toBe("utilities");
    expect(cat("DaVinci Resolve")).toBe("media");
    expect(cat("Invoice 0142.pdf")).toBe("documents");
    expect(cat("Screenshot 2026-11-02.png")).toBe("media");
    expect(cat("Projects")).toBe("folders");
    expect(cat("This PC")).toBe("system");
    expect(suggestCategory(item(s, "Portal 2")).confidence).toBeLessThan(0.5);
    expect(suggestCategory(item(s, "Steam")).reason).toContain("steam");
  });
  it("uses word boundaries", () => {
    const fake = { ...item(s, "Tool Launcher"), name: "Barcode Studio" };
    expect(suggestCategory(fake).categoryId).not.toBe("work");
  });
  it("creates only groups that receive items, and merges new items", () => {
    const ws = suggestWorkspace(s.items);
    expect(ws.groups.every((g) => Object.values(ws.assignments).includes(g.id))).toBe(true);
    const withoutSteam = { ...ws, assignments: { ...ws.assignments } };
    delete withoutSteam.assignments[item(s, "Steam").id];
    const { added, workspace } = mergeNewItems(withoutSteam, s.items);
    expect(added).toEqual([item(s, "Steam").id]);
    expect(workspace.assignments[item(s, "Steam").id]).toBe("games");
  });
});

describe("grid", () => {
  it("infers the Explorer grid origin and monitor grid", () => {
    const s = single();
    expect(inferGridOrigin(s)).toEqual({ x: 29, y: 2 });
    const g = monitorGrid(s, s.monitors[0]);
    expect([g.cols, g.rows]).toEqual([34, 16]); // matches the real 4K probe
  });
  it("maps a left-hand monitor with negative coordinates into view space", () => {
    const s = dual();
    const left = s.monitors.find((m) => !m.primary)!;
    const g = monitorGrid(s, left);
    expect(g.cols).toBeGreaterThan(0);
    for (const c of [{ col: 0, row: 0 }, { col: g.cols - 1, row: g.rows - 1 }]) {
      const p = cellToPoint(g, c);
      expect(p.x).toBeGreaterThanOrEqual(g.workView.x);
      expect(p.x + g.spacing.x).toBeLessThanOrEqual(g.workView.x + g.workView.w);
      expect(p.y).toBeGreaterThanOrEqual(g.workView.y);
      expect(p.y + g.spacing.y).toBeLessThanOrEqual(g.workView.y + g.workView.h);
    }
    expect(s.warnings.some((w) => w.includes("different scaling"))).toBe(true);
  });
});

describe("layout", () => {
  for (const kind of ["columns", "zones", "dock"] as const) {
    for (const anchor of ["left", "right"] as const) {
      it(`${kind}/${anchor}: places every item once, inside the grid, without collisions`, () => {
        const s = single();
        const { layout, grid } = layoutPlan(s, { kind, anchor });
        expect(layout.overflow).toEqual([]);
        expect(Object.keys(layout.placements)).toHaveLength(s.items.length);
        expect(cellCollisions(layout.placements)).toEqual([]);
        for (const c of Object.values(layout.placements)) {
          expect(c.col).toBeGreaterThanOrEqual(0);
          expect(c.col).toBeLessThan(grid.cols);
          expect(c.row).toBeGreaterThanOrEqual(0);
          expect(c.row).toBeLessThan(grid.rows);
        }
      });
    }
  }
  it("keeps groups contiguous and in order (columns)", () => {
    const s = single();
    const { layout, ws } = layoutPlan(s, { kind: "columns", groupGap: 1 });
    const xs = layout.frames.map((f) => f.cells.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(layout.frames.map((f) => f.groupId)).toEqual([...ws.groups].sort((a, b) => a.order - b.order).map((g) => g.id));
    for (let i = 1; i < layout.frames.length; i++)
      expect(layout.frames[i].cells.x).toBe(layout.frames[i - 1].cells.x + layout.frames[i - 1].cells.w + 1);
  });
  it("dock puts icons on the bottom row, centered", () => {
    const { layout, grid } = layoutPlan(single(), { kind: "dock", dockEdge: "bottom" });
    const rows = new Set(Object.values(layout.placements).map((c) => c.row));
    expect(Math.max(...rows)).toBe(grid.rows - 1);
    // 42 items + group gaps exceed 34 columns, so it wraps upward; every row is centered.
    for (const r of rows) {
      const cols = Object.values(layout.placements).filter((c) => c.row === r).map((c) => c.col);
      const left = Math.min(...cols), right = grid.cols - 1 - Math.max(...cols);
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    }
  });
  it("respects manual order and name sort", () => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    const games = ws.groups.find((g) => g.id === "games")!;
    games.itemOrder = [item(s, "Steam").id, item(s, "GOG GALAXY").id];
    const grid = monitorGrid(s, s.monitors[0]);
    const lay = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "zones" });
    const f = lay.frames.find((x) => x.groupId === "games")!;
    expect(lay.placements[item(s, "Steam").id]).toEqual({ col: f.cells.x, row: f.cells.y });
  });
  it("reports overflow instead of overlapping on a tiny monitor", () => {
    const s = single();
    s.monitors[0].work = { x: 0, y: 0, w: 600, h: 400 };
    const { layout } = layoutPlan(s, { kind: "columns" });
    expect(layout.overflow.length).toBeGreaterThan(0);
    expect(cellCollisions(layout.placements)).toEqual([]);
    expect(layout.warnings.length).toBeGreaterThan(0);
  });
});

describe("plan", () => {
  it("blocks on auto-arrange and read-only adapters", () => {
    const s = single();
    s.view.autoArrange = true;
    const { plan } = layoutPlan(s, {}, { canWrite: false, label: "Explorer" });
    expect(plan.blockers.map((b) => b.code).sort()).toEqual(["adapter-read-only", "auto-arrange-on"]);
  });
  it("produces no moves when everything is already in place", () => {
    const s = single();
    const { plan, grid, layout } = layoutPlan(s);
    for (const m of plan.moves) s.items.find((i) => i.id === m.id)!.position = m.to;
    const again = planFromLayout(s, grid, layout, CAN_WRITE);
    expect(again.moves).toEqual([]);
    expect(again.blockers.map((b) => b.code)).toEqual(["no-moves"]);
  });
});

describe("engine (mock adapter)", () => {
  it("applies and verifies, keeping a before snapshot", async () => {
    const s = single();
    const mock = new MockDesktopAdapter(s);
    const store = new MemorySnapshotStore();
    const { plan } = layoutPlan(await mock.read());
    const r = await applyPlan(mock, plan, store, { batchSize: 5 });
    expect(r.status).toBe("applied");
    expect(r.applied).toBe(plan.moves.length);
    expect(mock.writeLog.length).toBe(Math.ceil(plan.moves.length / 5));
    const after = mock.peek();
    for (const m of plan.moves) expect(after.items.find((i) => i.id === m.id)!.position).toEqual(m.to);
    const before = await store.get(r.beforeSnapshotId!);
    expect(before!.positions[plan.moves[0].id]).toEqual(plan.moves[0].from);
  });

  it("is blocked when the plan has blockers", async () => {
    const s = single();
    s.view.autoArrange = true;
    const mock = new MockDesktopAdapter(s);
    const { plan } = layoutPlan(s);
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("blocked");
    expect(mock.writeLog).toEqual([]);
  });

  it("detects auto-arrange turned on after planning", async () => {
    const mock = new MockDesktopAdapter(single());
    const { plan } = layoutPlan(await mock.read());
    mock.setAutoArrange(true);
    expect((await applyPlan(mock, plan, new MemorySnapshotStore())).status).toBe("blocked");
  });

  it("rolls back when Explorer ignores some moves", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { ignoreIds: [plan.moves[2].id] });
    const original = mock.peek();
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("rolled-back");
    expect(r.failures.map((f) => f.id)).toEqual([plan.moves[2].id]);
    expect(mock.peek().items.map((i) => i.position)).toEqual(original.items.map((i) => i.position));
  });

  it("rolls back after a mid-way write failure", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { failAfterMoves: 7 });
    const original = mock.peek();
    const r = await applyPlan(mock, plan, new MemorySnapshotStore(), { batchSize: 4 });
    expect(r.status).toBe("rolled-back");
    expect(r.log.join("\n")).toMatch(/Write failed after 4 move/);
    expect(mock.peek().items.map((i) => i.position)).toEqual(original.items.map((i) => i.position));
  });

  it("reports rollback-failed and keeps the snapshot when every write fails", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { failAllWrites: true });
    const store = new MemorySnapshotStore();
    const r = await applyPlan(mock, plan, store);
    expect(r.status).toBe("rollback-failed");
    expect(await store.get(r.beforeSnapshotId!)).toBeDefined();
  });

  it("rolls back when the post-write verification read fails", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { failReadsAfterWrite: 1 });
    const original = mock.peek().items.map((i) => i.position);
    const store = new MemorySnapshotStore();
    const r = await applyPlan(mock, plan, store);
    expect(r.status).toBe("rolled-back");
    expect(r.log.join("\n")).toMatch(/Could not read the desktop to verify/);
    expect(mock.peek().items.map((i) => i.position)).toEqual(original);
    expect(await store.get(r.beforeSnapshotId!)).toBeDefined();
  });

  it("reports rollback-failed when the rollback verification read also fails", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { failReadsAfterWrite: 2 });
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("rollback-failed");
    expect(r.beforeSnapshotId).toBeDefined();
  });

  it("keeps undo/redo entries when a restore throws", async () => {
    const mock = new MockDesktopAdapter(single());
    const history = new History(mock, new MemorySnapshotStore());
    const original = mock.peek().items.map((i) => i.position);
    const { plan } = layoutPlan(await mock.read());
    await history.apply(plan);
    const organized = mock.peek().items.map((i) => i.position);

    mock.faults.disconnectNext = 10; // Explorer unreachable for longer than the retry budget
    await expect(history.undo()).rejects.toThrow(/Explorer restarted/);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
    expect(mock.peek().items.map((i) => i.position)).toEqual(organized);

    mock.faults.disconnectNext = 0;
    expect((await history.undo())!.status).toBe("applied");
    expect(mock.peek().items.map((i) => i.position)).toEqual(original);
    expect(history.canRedo).toBe(true);

    mock.faults.disconnectNext = 10;
    await expect(history.redo()).rejects.toThrow(/Explorer restarted/);
    expect(history.canRedo).toBe(true);
    expect(history.canUndo).toBe(false);

    mock.faults.disconnectNext = 0;
    expect((await history.redo())!.status).toBe("applied");
    expect(mock.peek().items.map((i) => i.position)).toEqual(organized);
  });

  it("keeps the undo entry when the restore is rolled back", async () => {
    const mock = new MockDesktopAdapter(single());
    const history = new History(mock, new MemorySnapshotStore());
    await history.apply(layoutPlan(await mock.read()).plan);
    mock.faults.failReadsAfterWrite = 1;
    expect((await history.undo())!.status).toBe("rolled-back");
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
  });

  it("survives an Explorer restart during apply", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { disconnectNext: 1 });
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("applied");
    expect(r.log.some((l) => l.includes("reconnecting"))).toBe(true);
  });

  it("refuses a stale plan when an icon moved since preview", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s);
    mock.moveExternally(plan.moves[0].id, { x: 3613, y: 1907 });
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("stale");
    expect(mock.writeLog).toEqual([]);
  });

  it("skips items deleted since preview", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s);
    mock.removeItem(plan.moves[0].id);
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("applied");
    expect(r.applied).toBe(plan.moves.length - 1);
  });

  it("undo restores the original layout and redo re-applies it", async () => {
    const s = single();
    const mock = new MockDesktopAdapter(s);
    const store = new MemorySnapshotStore();
    const history = new History(mock, store);
    const original = mock.peek().items.map((i) => i.position);
    const { plan } = layoutPlan(await mock.read());
    expect((await history.apply(plan)).status).toBe("applied");
    const organized = mock.peek().items.map((i) => i.position);
    expect((await history.undo())!.status).toBe("applied");
    expect(mock.peek().items.map((i) => i.position)).toEqual(original);
    expect((await history.redo())!.status).toBe("applied");
    expect(mock.peek().items.map((i) => i.position)).toEqual(organized);
  });
});

describe("snapshots", () => {
  it("restores by grid cell when spacing changed", () => {
    const s = single();
    const snap = snapshotFromState(s, "t", "manual");
    const changed = structuredClone(s);
    changed.view.spacing = { x: 100, y: 120 };
    for (const it of changed.items) it.position = { x: 29, y: 2 };
    const steam = item(s, "Steam");
    const plan = planFromSnapshot(changed, snap, CAN_WRITE);
    const col = Math.round((steam.position.x - 29) / 112), row = Math.round((steam.position.y - 2) / 127);
    const m = plan.moves.find((x) => x.id === steam.id)!;
    expect(m.to).toEqual({ x: 29 + col * 100, y: 2 + row * 120 });
    expect(plan.warnings.some((w) => w.includes("by grid cell"))).toBe(true);
  });
  it("lists missing items and newcomers without recreating anything", () => {
    const s = single();
    const snap = snapshotFromState(s, "t", "manual");
    const now = structuredClone(s);
    now.items = now.items.filter((i) => i.name !== "Steam");
    const plan = planFromSnapshot(now, snap, CAN_WRITE);
    expect(plan.missing).toEqual([item(s, "Steam").id]);
    expect(plan.moves.some((m) => m.id === item(s, "Steam").id)).toBe(false);
  });
});

describe("change detection", () => {
  it("suggests groups for new items and spots renames, removals and outside moves", () => {
    const s = single();
    const baseline = snapshotFromState(s, "base", "scan");
    const now = structuredClone(s);
    const notes = now.items.find((i) => i.name === "notes.txt")!;
    notes.id = notes.id.replace("notes.txt", "notes (2).txt");
    notes.name = "notes (2).txt";
    now.items = now.items.filter((i) => i.name !== "Recuva");
    now.items.find((i) => i.name === "Discord")!.position = { x: 3613, y: 2 };
    now.items.push({ ...item(s, "Steam"), id: "c:\\users\\demo\\desktop\\minecraft launcher.lnk", name: "Minecraft Launcher", position: { x: 141, y: 2 } });
    const r = detectChanges(baseline, now);
    expect(r.added.map((a) => a.item.name).sort()).toEqual(["Minecraft Launcher", "notes (2).txt"]);
    expect(r.added.find((a) => a.item.name === "Minecraft Launcher")!.suggestion.categoryId).toBe("games");
    expect(r.removed.map((x) => x.name).sort()).toEqual(["Recuva", "notes.txt"]);
    expect(r.possibleRenames).toEqual([expect.objectContaining({ fromName: "notes.txt" })]);
    expect(r.movedOutside.map((x) => x.name)).toEqual(["Discord"]);
  });
});

describe("panels layout + glass", () => {
  const setup = (mutate?: (ws: ReturnType<typeof suggestWorkspace>) => void) => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    mutate?.(ws);
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    return { s, ws, grid, layout };
  };

  it("places all groups as same-width panels with a free label row above each", () => {
    const { s, layout } = setup();
    expect(layout.overflow).toEqual([]);
    expect(Object.keys(layout.placements)).toHaveLength(s.items.length);
    expect(cellCollisions(layout.placements)).toEqual([]);
    const occupied = new Set(Object.values(layout.placements).map((c) => `${c.col},${c.row}`));
    for (const f of layout.frames) {
      expect(f.cells.w).toBe(3);
      expect(f.cells.y).toBeGreaterThanOrEqual(1);
      for (let c = f.cells.x; c < f.cells.x + 3; c++) expect(occupied.has(`${c},${f.cells.y - 1}`)).toBe(false);
    }
  });

  it("keeps panels apart by at least one column", () => {
    const { layout } = setup();
    for (const a of layout.frames) for (const b of layout.frames) {
      if (a === b) continue;
      const vert = a.cells.y - 1 < b.cells.y + b.cells.h && b.cells.y - 1 < a.cells.y + a.cells.h;
      if (vert) expect(a.cells.x + a.cells.w + 1 <= b.cells.x || b.cells.x + b.cells.w + 1 <= a.cells.x).toBe(true);
    }
  });

  it("moves a whole group when it is pinned, and others flow around it", () => {
    const { layout: before } = setup();
    const { layout, s, ws } = setup((w) => { w.groups.find((g) => g.id === "games")!.pin = { col: 20, row: 4 }; });
    const games = layout.frames.find((f) => f.groupId === "games")!;
    expect(games.cells).toMatchObject({ x: 20, y: 5 });
    expect(cellCollisions(layout.placements)).toEqual([]);
    const steam = item(s, "Steam").id;
    expect(before.placements[steam]).not.toEqual(layout.placements[steam]);
    expect(Object.keys(layout.placements)).toHaveLength(s.items.length);
    void ws;
  });

  it("lets groups use the top row when group names are hidden", () => {
    const { layout, s } = setup((w) => {
      w.style = { labels: false };
      w.groups.find((g) => g.id === "games")!.pin = { col: 20, row: -1 }; // dragged to the very top
    });
    expect(layout.frames.find((f) => f.groupId === "games")!.cells).toMatchObject({ x: 20, y: 0 });
    expect(layout.frames.filter((f) => f.cells.y === 0).length).toBeGreaterThan(1); // automatic places start at the top too
    for (const a of layout.frames) for (const b of layout.frames) { // still one empty row between groups above each other
      if (a === b || a.cells.x >= b.cells.x + b.cells.w || b.cells.x >= a.cells.x + a.cells.w) continue;
      expect(a.cells.y + a.cells.h < b.cells.y || b.cells.y + b.cells.h < a.cells.y).toBe(true);
    }
    expect(cellCollisions(layout.placements)).toEqual([]);
    expect(Object.keys(layout.placements)).toHaveLength(s.items.length);
    // Switching names off keeps a dropped group's icons where they were.
    const { layout: named } = setup((w) => { w.groups.find((g) => g.id === "games")!.pin = { col: 20, row: 4 }; });
    const { layout: bare } = setup((w) => { w.style = { labels: false }; w.groups.find((g) => g.id === "games")!.pin = { col: 20, row: 4 }; });
    expect(bare.frames.find((f) => f.groupId === "games")!.cells.y).toBe(named.frames.find((f) => f.groupId === "games")!.cells.y);
  });

  it("keeps groups clear of the notch / island at the top centre, with a gap", () => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    ws.style = { labels: false };
    const grid = monitorGrid(s, s.monitors[0]);
    const area = islandArea(s, grid)!;
    expect(area.y).toBe(0);
    expect(area.x + area.w / 2).toBeCloseTo(grid.cols / 2, 0); // centred
    // a group dropped right under the notch is moved away, and nothing sits in the area
    ws.groups.find((g) => g.id === "games")!.pin = { col: area.x + 1, row: -1 };
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3, panelArrange: "board" }, [area]);
    expect(Object.keys(layout.placements)).toHaveLength(s.items.length);
    for (const c of Object.values(layout.placements))
      expect(c.col >= area.x && c.col < area.x + area.w && c.row < area.y + area.h).toBe(false);
  });

  it("makes a group too tall for the screen wider instead of leaving its icons behind", () => {
    const s = single();
    const extra = Array.from({ length: 70 }, (_, i) => ({ ...s.items[0], id: "x" + i, name: "X" + i }));
    s.items.push(...extra);
    const ws = suggestWorkspace(s.items);
    for (const it of extra) ws.assignments[it.id] = "games";
    ws.groups.find((g) => g.id === "games")!.width = 3; // even a width the user chose gives way
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    expect(layout.overflow).toEqual([]);
    expect(Object.keys(layout.placements)).toHaveLength(s.items.length);
    expect(cellCollisions(layout.placements)).toEqual([]);
    const games = layout.frames.find((f) => f.groupId === "games")!;
    expect(games.cells.w).toBeGreaterThan(3);
    expect(games.cells.y + games.cells.h).toBeLessThanOrEqual(grid.rows);
  });

  it("clamps a pin dropped off-screen and auto-places a pin that would overlap", () => {
    const { layout } = setup((w) => {
      w.groups.find((g) => g.id === "games")!.pin = { col: 99, row: 99 };
      w.groups.find((g) => g.id === "media")!.pin = { col: 31, row: 12 }; // overlaps the clamped Games panel
    });
    const games = layout.frames.find((f) => f.groupId === "games")!;
    expect(games.cells.x + games.cells.w).toBe(34); // dropped by hand: right at the edge
    expect(games.cells.y + games.cells.h).toBe(16);
    expect(layout.warnings.some((w) => w.includes("Media"))).toBe(true);
    expect(cellCollisions(layout.placements)).toEqual([]);
  });

  it("builds glass panels in monitor pixels with labels above", () => {
    const { s, grid, layout } = setup();
    const scene = glassScene(s, grid, layout);
    expect(scene.scale).toBe(1.5);
    expect(scene.panels).toHaveLength(layout.frames.length);
    for (const p of scene.panels) {
      expect(p.labelAbove).toBe(true);
      expect(p.rect.x).toBeGreaterThanOrEqual(0);
      expect(p.rect.x + p.rect.w).toBeLessThanOrEqual(3840 + 12);
      expect(p.label!.y + p.label!.h).toBeLessThanOrEqual(p.rect.y);
      expect(p.label!.y).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("resizable group panels", () => {
  const lay = (width?: number) => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    if (width !== undefined) ws.groups.find((g) => g.id === "games")!.width = width;
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    return { s, layout, games: layout.frames.find((f) => f.groupId === "games")! };
  };
  it("a narrow group becomes a single column", () => {
    const { games, layout } = lay(1);
    expect(games.cells.w).toBe(1);
    expect(games.cells.h).toBe(7);
    expect(cellCollisions(layout.placements)).toEqual([]);
  });
  it("a wide group spreads into rows, capped at its item count", () => {
    const wide = lay(5).games;
    expect(wide.cells).toMatchObject({ w: 5, h: 2 });
    expect(lay(40).games.cells).toMatchObject({ w: 7, h: 1 });
  });
  it("other groups keep the default width and still never overlap", () => {
    const { layout } = lay(6);
    for (const f of layout.frames) if (f.groupId !== "games") expect(f.cells.w).toBe(3);
    expect(cellCollisions(layout.placements)).toEqual([]);
    expect(layout.overflow).toEqual([]);
  });
});

describe("glass panels align with real icons", () => {
  it("centres each panel column on the icon image, not the position point", () => {
    const s = single(); // iconSize 35 at 150 % => 52-53 px icon; spacing 112
    const ws = suggestWorkspace(s.items);
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    const scene = glassScene(s, grid, layout);
    for (const p of scene.panels) {
      const f = layout.frames.find((x) => x.groupId === p.groupId)!;
      const firstX = cellToPoint(grid, { col: f.cells.x, row: f.cells.y }).x;
      const iconCentre = firstX + Math.round(35 * 1.5) / 2;
      const panelCentreOfFirstCol = p.rect.x + (f.cells.x === 0 ? 0 : 0);
      // the panel's left edge sits about half a cell left of the first icon's centre (labels fit inside)
      // panels touching the screen edge are clamped on-screen; all others start half a cell left of the icon centre
      if (p.rect.x > Math.round(4 * 1.5)) expect(iconCentre - p.rect.x).toBeGreaterThanOrEqual(112 / 2 - 2);
      else expect(p.rect.x).toBe(Math.round(4 * 1.5));
      expect(p.rect.x).toBeGreaterThanOrEqual(0);
      void panelCentreOfFirstCol;
    }
  });
});

describe("panel style", () => {
  it("fills defaults and clamps ranges from untrusted JSON", () => {
    const s = normalizeStyle({ opacity: 3, blur: -5, color: "red", fill: "weird" as never, contrast: 9 });
    expect(s.opacity).toBe(1);
    expect(s.blur).toBe(0);
    expect(s.color).toBe(DEFAULT_STYLE.color);
    expect(s.fill).toBe("image");
    expect(s.contrast).toBe(1.6);
    expect(normalizeStyle(undefined)).toEqual(DEFAULT_STYLE);
  });
  it("builds CSS that follows the controls", () => {
    const glass = panelCss(normalizeStyle({ fill: "image", blur: 20 }), "#ff0000");
    expect(glass.backdropFilter).toContain("blur(20px)");
    const solid = panelCss(normalizeStyle({ fill: "solid" }), "#ff0000");
    expect(solid.backdropFilter).not.toContain("blur");
    const one = panelCss(normalizeStyle({ perGroupColor: false, color: "#00ff00", tint: 1 }), "#ff0000");
    expect(one.background).toContain("rgba(0, 255, 0");
    expect(rgba("#102030", 0.5)).toBe("rgba(16, 32, 48, 0.5)");
  });
});

describe("moving one group leaves the others in place", () => {
  it("pinned groups keep their spot when another group moves", () => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    const grid = monitorGrid(s, s.monitors[0]);
    const opts = { ...DEFAULT_LAYOUT, kind: "panels" as const, panelWidth: 3 };
    const before = computeLayout(s.items, ws, grid, opts);
    // what useStudio.freezeOthers does: pin every group at its current footprint, then move one
    for (const g of ws.groups) { const f = before.frames.find((x) => x.groupId === g.id)!; g.pin = { col: f.cells.x, row: f.cells.y - 1 }; }
    ws.groups.find((g) => g.id === "games")!.pin = { col: 20, row: 3 };
    const after = computeLayout(s.items, ws, grid, opts);
    const moved = Object.keys(after.placements).filter((id) => JSON.stringify(after.placements[id]) !== JSON.stringify(before.placements[id]));
    const games = new Set(Object.entries(ws.assignments).filter(([, g]) => g === "games").map(([id]) => id));
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.every((id) => games.has(id))).toBe(true);
  });
});

describe("screen edges", () => {
  it("automatic panels never use the first or last column, so labels never touch the edge", () => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    expect(layout.overflow).toEqual([]);
    for (const c of Object.values(layout.placements)) {
      expect(c.col).toBeGreaterThanOrEqual(1);
      expect(c.col).toBeLessThanOrEqual(grid.cols - 2);
    }
    const scene = glassScene(s, grid, layout);
    for (const p of scene.panels) expect(p.rect.x).toBeGreaterThan(40); // well clear of the left edge
  });
  it("edgeMargin 0 restores full width", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, suggestWorkspace(s.items), grid, { ...DEFAULT_LAYOUT, kind: "panels", edgeMargin: 0 });
    expect(Math.min(...Object.values(layout.placements).map((c) => c.col))).toBe(0);
  });
});

describe("name tags never cover icons", () => {
  it("columns layout (no free row above) gets panels without name tags", () => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "columns" });
    const scene = glassScene(s, grid, layout);
    expect(scene.panels.length).toBe(layout.frames.length);
    for (const p of scene.panels) expect(p.label).toBeNull();
  });
});

describe("panels stay on screen", () => {
  it("first-row panels do not start above the top edge", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, suggestWorkspace(s.items), grid, { ...DEFAULT_LAYOUT, kind: "columns" });
    for (const p of glassScene(s, grid, layout).panels) expect(p.rect.y).toBeGreaterThanOrEqual(0);
  });
});

describe("per-group style", () => {
  it("overrides only the fields a group sets and keeps name tags global", () => {
    const shared = normalizeStyle({ opacity: 0.8, blur: 20, labels: true });
    const g = groupStyle(shared, { opacity: 0.3, fill: "solid", labels: false } as never);
    expect(g.opacity).toBe(0.3);
    expect(g.fill).toBe("solid");
    expect(g.blur).toBe(20);
    expect(g.labels).toBe(true);
    expect(groupStyle(shared, undefined)).toBe(shared);
    expect(groupStyle(shared, {})).toBe(shared);
    expect(overriddenKeys({ opacity: 0.3, tint: 0.5 })).toEqual(["opacity", "tint"]);
  });
  it("clamps group overrides too", () => {
    expect(groupStyle(DEFAULT_STYLE, { opacity: 7 }).opacity).toBe(1);
  });
});

describe("panel arrangements and spacing", () => {
  const run = (panelArrange: LayoutOptions["panelArrange"], panelSpacing: LayoutOptions["panelSpacing"] = "comfortable") => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, suggestWorkspace(s.items), grid, { ...DEFAULT_LAYOUT, kind: "panels", panelArrange, panelSpacing });
    return { s, grid, layout };
  };
  const gapOk = (layout: ReturnType<typeof computeLayout>, minGap: number) => {
    for (const a of layout.frames) for (const b of layout.frames) {
      if (a === b) continue;
      const vert = a.cells.y - 1 < b.cells.y + b.cells.h && b.cells.y - 1 < a.cells.y + a.cells.h;
      if (vert) expect(a.cells.x + a.cells.w + minGap <= b.cells.x || b.cells.x + b.cells.w + minGap <= a.cells.x).toBe(true);
    }
  };
  for (const kind of ["stack", "spread", "board", "center", "edges"] as const) {
    for (const sp of ["compact", "comfortable", "airy"] as const) {
      it(`${kind}/${sp}: everything placed, no overlaps, gaps kept, edges clear`, () => {
        const { s, grid, layout } = run(kind, sp);
        expect(layout.overflow).toEqual([]);
        expect(Object.keys(layout.placements)).toHaveLength(s.items.length);
        expect(cellCollisions(layout.placements)).toEqual([]);
        gapOk(layout, { compact: 1, comfortable: 2, airy: 3 }[sp]);
        for (const c of Object.values(layout.placements)) {
          expect(c.col).toBeGreaterThanOrEqual(1);
          expect(c.col).toBeLessThanOrEqual(grid.cols - 2);
        }
      });
    }
  }
  it("spread uses the whole width; stack stays on one side", () => {
    const right = (l: ReturnType<typeof computeLayout>) => Math.max(...l.frames.map((f) => f.cells.x + f.cells.w));
    expect(right(run("spread").layout)).toBeGreaterThan(right(run("stack").layout) + 10);
  });
  it("center puts the panels around the middle of the screen", () => {
    const { layout, grid } = run("center");
    const xs = layout.frames.map((f) => f.cells.x + f.cells.w / 2);
    const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    expect(Math.abs(mid - grid.cols / 2)).toBeLessThan(4);
  });
  it("edges leaves the middle of the screen empty", () => {
    const { layout, grid } = run("edges");
    const c = Math.floor(grid.cols / 2);
    expect(Object.values(layout.placements).some((p) => p.col >= c - 3 && p.col <= c + 3)).toBe(false);
  });
});

describe("corner roundness", () => {
  it("goes from square up to a limit, measured on the shorter side", () => {
    const sq = normalizeStyle({ roundness: 0 });
    const most = normalizeStyle({ roundness: 1 }); // old saved "pill" values are held at the limit
    expect(most.roundness).toBe(0.3);
    expect(cornerRadius(sq, 300, 100)).toBe(0);
    expect(cornerRadius(most, 300, 100)).toBe(15);
    expect(cornerRadius(normalizeStyle({ roundness: 0.2 }), 300, 100)).toBe(10);
    expect(panelCss(most, "#ff0000", 1, { w: 300, h: 100 }).borderRadius).toBe("15px");
  });
});

describe("right-side panels hug the edge", () => {
  it("edges: every right-side panel ends at the same column", () => {
    const s = single();
    const ws = suggestWorkspace(s.items);
    ws.groups.find((g) => g.id === "games")!.width = 5;
    const grid = monitorGrid(s, s.monitors[0]);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelArrange: "edges" });
    const right = layout.frames.filter((f) => f.cells.x > grid.cols / 2);
    expect(right.length).toBeGreaterThan(1);
    expect(new Set(right.map((f) => f.cells.x + f.cells.w)).size).toBe(1);
    expect(cellCollisions(layout.placements)).toEqual([]);
  });
});
