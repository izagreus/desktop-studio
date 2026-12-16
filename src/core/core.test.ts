import { describe, expect, it } from "vitest";
import { dualMonitor, singleMonitor4k } from "../fixtures";
import { MockDesktopAdapter } from "./adapter";
import { suggestCategory, suggestWorkspace } from "./categorize";
import { classifyNew } from "./smart";
import { detectChanges } from "./diff";
import { applyPlan, History } from "./engine";
import { glassScene, panelBox } from "./glass";
import { cornerRadius, DEFAULT_STYLE, groupStyle, normalizeStyle, overriddenKeys, panelCss, presetOf, rgba, STYLE_PRESETS } from "./style";
import { cellToPoint, inferGridOrigin, monitorGrid } from "./grid";
import { buildItems, identityKey } from "./identity";
import { allPlacedGroups, cellCollisions, computeLayout, DEFAULT_LAYOUT, isTransient, islandArea, splitPlacedGroups, TEMP } from "./layout";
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
  it("creates every suggested group as a smart group, and sorts new items", () => {
    const ws = suggestWorkspace(s.items);
    expect(ws.groups.every((g) => g.auto === true && g.categories?.[0] === g.id)).toBe(true);
    const withoutSteam = { ...ws, assignments: { ...ws.assignments } };
    delete withoutSteam.assignments[item(s, "Steam").id];
    const { added, workspace } = classifyNew(withoutSteam, s.items);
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

  it("one icon Explorer refuses does not undo the rest", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { ignoreIds: [plan.moves[2].id] });
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("applied");
    expect(r.failures.map((f) => f.id)).toEqual([plan.moves[2].id]);
    const after = mock.peek();
    for (const m of plan.moves.filter((_, i) => i !== 2)) expect(after.items.find((i) => i.id === m.id)!.position).toEqual(m.to);
  });

  it("rolls back when Explorer ignores many moves", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const mock = new MockDesktopAdapter(s, { ignoreIds: plan.moves.slice(0, Math.ceil(plan.moves.length / 3)).map((m) => m.id) });
    const original = mock.peek();
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("rolled-back");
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

  it("keeps the free row above groups when names are hidden (switching names never moves icons)", () => {
    const { layout: named } = setup((w) => { w.groups.find((g) => g.id === "games")!.pin = { col: 20, row: 4 }; });
    const { layout: bare } = setup((w) => { w.style = { labels: false }; w.groups.find((g) => g.id === "games")!.pin = { col: 20, row: 4 }; });
    expect(bare.placements).toEqual(named.placements);
    for (const f of bare.frames) expect(f.cells.y).toBeGreaterThanOrEqual(1);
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

  it("clamps a pin dropped off-screen and moves a pin that would overlap to the nearest free spot", () => {
    const { layout } = setup((w) => {
      w.groups.find((g) => g.id === "games")!.pin = { col: 99, row: 99 };
      w.groups.find((g) => g.id === "media")!.pin = { col: 31, row: 12 }; // overlaps the clamped Games panel
    });
    const games = layout.frames.find((f) => f.groupId === "games")!;
    expect(games.cells.x + games.cells.w).toBe(34); // dropped by hand: right at the edge
    expect(games.cells.y + games.cells.h).toBe(16);
    const media = layout.frames.find((f) => f.groupId === "media")!;
    expect(Math.abs(media.cells.x - 31) + Math.abs(media.cells.y - 13)).toBeLessThanOrEqual(8); // near where it was dropped
    expect(layout.warnings.some((w) => w.includes("Media"))).toBe(false);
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

describe("one-column groups", () => {
  it("a column of several icons keeps a narrow box; only a single icon gets a square one", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    // A lone column in the middle of an empty screen (nothing beside it to stop the box from widening).
    const ids = s.items.slice(0, 5).map((i) => i.id);
    const ws = { groups: [{ id: "g", name: "Games", color: "#3d8bff", order: 0, itemOrder: [], width: 1, pin: { col: 10, row: 1 } }],
      assignments: Object.fromEntries(ids.map((id) => [id, "g"])) };
    const layout = computeLayout(s.items.slice(0, 5), ws, grid, { ...DEFAULT_LAYOUT, kind: "panels" });
    const scene = glassScene(s, grid, layout);
    const tall = layout.frames.filter((f) => f.cells.w === 1 && f.cells.h > 1);
    expect(tall.length).toBeGreaterThan(0);
    for (const f of tall) {
      const p = scene.panels.find((x) => x.groupId === f.groupId)!;
      expect(p.rect.w).toBeLessThan(grid.spacing.x * 2);
    }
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

describe("boxes fill the space between groups", () => {
  for (const panelSpacing of ["compact", "comfortable", "airy"] as const) {
    it(`never touch each other or another group's icons (${panelSpacing}, folder look)`, () => {
      const s = single();
      const grid = monitorGrid(s, s.monitors[0]);
      const ws = { ...suggestWorkspace(s.items), style: { folder: true, labels: false } };
      const opts = { ...DEFAULT_LAYOUT, kind: "panels" as const, panelSpacing };
      const layout = computeLayout(s.items, ws, grid, opts);
      const gap = { compact: 1, comfortable: 2, airy: 3 }[panelSpacing];
      const scene = glassScene(s, grid, layout, gap);
      const boxes = scene.panels.map((p) => ({ id: p.groupId, ...panelBox(p, { folder: true }) }));
      const hit = (a: { x: number; y: number; w: number; h: number }, b: typeof a, pad: number) =>
        a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
      for (const a of boxes) {
        expect(a.head).toBeGreaterThan(0); // the folder top is there
        for (const b of boxes) if (a.id !== b.id) expect(hit(a, b, Math.round(8 * scene.scale) - 1)).toBe(false);
        // Each other group's icon cells stay outside this box.
        for (const f of layout.frames) if (f.groupId !== a.id) {
          const own = scene.panels.find((p) => p.groupId === f.groupId)!.rect;
          expect(hit(a, own, 0)).toBe(false);
        }
      }
    });
  }
});

describe("groups dropped right next to each other", () => {
  it("keep equal boxes for equal columns, the same space between every pair, and no overlap (folder look)", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const ws = { ...suggestWorkspace(s.items), style: { folder: true } };
    // Stack them in two touching columns of 3, like a hand-made layout.
    ws.groups.forEach((g, i) => { g.width = 3; g.pin = { col: 1 + (i % 2) * 3, row: Math.floor(i / 2) * 4 }; });
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelSpacing: "compact" });
    const scene = glassScene(s, grid, layout, 1, 24);
    const boxes = scene.panels.map((p) => ({ p, b: panelBox(p, { folder: true }), f: layout.frames.find((f) => f.groupId === p.groupId)! }));
    const three = boxes.filter((x) => x.f.cells.w === 3).map((x) => x.b.w);
    expect(new Set(three).size).toBe(1);
    const gaps = new Set<number>();
    for (const a of boxes) for (const b of boxes) {
      if (a === b) continue;
      const overlapY = a.b.y < b.b.y + b.b.h && b.b.y < a.b.y + a.b.h;
      const overlapX = a.b.x < b.b.x + b.b.w && b.b.x < a.b.x + a.b.w;
      expect(overlapX && overlapY).toBe(false);
      if (overlapY && b.b.x > a.b.x) gaps.add(b.b.x - (a.b.x + a.b.w));
    }
    expect(gaps.size).toBeLessThanOrEqual(1);
    for (const g of gaps) expect(g).toBeGreaterThan(0);
  });
});

describe("panel look without names", () => {
  it("keeps the same space between boxes above each other as side by side", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const ws = { ...suggestWorkspace(s.items), style: { folder: false, labels: false } };
    ws.groups.forEach((g, i) => { g.width = 3; g.pin = { col: 1 + (i % 2) * 3, row: Math.floor(i / 2) * 4 }; });
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelSpacing: "compact" });
    const scene = glassScene(s, grid, layout, 1, 24, true);
    const gx = new Set<number>(), gy = new Set<number>();
    const cellsOf = (r: { x: number }) => layout.frames.find((f) => f.groupId === scene.panels.find((p) => p.rect === r)!.groupId)!.cells;
    for (const { rect: a } of scene.panels) for (const { rect: b } of scene.panels) {
      if (a === b) continue;
      const oneRow = cellsOf(b).y - (cellsOf(a).y + cellsOf(a).h) === 1; // only the name row between them
      const oy = a.y < b.y + b.h && b.y < a.y + a.h, ox = a.x < b.x + b.w && b.x < a.x + a.w;
      expect(ox && oy).toBe(false);
      if (oy && b.x > a.x) gx.add(b.x - (a.x + a.w));
      if (oneRow && ox && b.y > a.y && !scene.panels.some(({ rect: c }) => c !== a && c !== b && c.y > a.y && c.y < b.y && c.x < b.x + b.w && b.x < c.x + c.w)) gy.add(b.y - (a.y + a.h));
    }
    expect(gx.size).toBe(1);
    const x = [...gx][0];
    expect(gy.size).toBeGreaterThan(0);
    for (const y of gy) expect(Math.abs(y - x)).toBeLessThanOrEqual(1);
  });
});

describe("space slider", () => {
  it("keeps a safe gap at its lowest value, so boxes never touch", () => {
    expect(normalizeStyle({ boxSpace: 0 }).boxSpace).toBeGreaterThanOrEqual(8);
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    for (const [folder, labels] of [[true, true], [false, false]] as const) {
      const ws = { ...suggestWorkspace(s.items), style: { folder, labels } };
      ws.groups.forEach((g, i) => { g.width = 3; g.pin = { col: 1 + (i % 2) * 3, row: Math.floor(i / 2) * 4 }; });
      for (const panelSpacing of ["compact", "comfortable"] as const) {
        const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelSpacing });
        const scene = glassScene(s, grid, layout, panelSpacing === "compact" ? 1 : 2, normalizeStyle({ boxSpace: 0 }).boxSpace, !folder && !labels);
        const boxes = scene.panels.map((p) => panelBox(p, { folder }));
        const min = Math.round(8 * scene.scale);
        for (const a of boxes) for (const b of boxes) {
          if (a === b) continue;
          const touch = a.x < b.x + b.w + min && b.x < a.x + a.w + min && a.y < b.y + b.h + min && b.y < a.y + a.h + min;
          const apartX = b.x >= a.x + a.w + min || a.x >= b.x + b.w + min, apartY = b.y >= a.y + a.h + min || a.y >= b.y + b.h + min;
          expect(touch && !apartX && !apartY).toBe(false);
        }
      }
    }
  });
});

describe("only the folder shape has a name", () => {
  it("drops the name of panel-shaped groups and keeps it for a folder-shaped one", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const ws = suggestWorkspace(s.items);
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels" });
    const folderId = layout.frames.find((f) => f.cells.y > 0)!.groupId;
    const scene = glassScene(s, grid, layout, 1, 24, (id) => id !== folderId);
    for (const p of scene.panels) {
      if (p.groupId === folderId) { expect(p.label).not.toBeNull(); expect(p.fold).toBeDefined(); }
      else expect(p.label).toBeNull();
    }
  });
});

describe("one-column groups", () => {
  it("get a square box around the icon when nothing is beside them, and still keep clear of other boxes", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const ws = { ...suggestWorkspace(s.items), style: { folder: false } };
    ws.groups.forEach((g, i) => { g.width = i === 0 ? 1 : 3; g.pin = { col: 1 + (i % 2) * 4, row: Math.floor(i / 2) * 4 }; });
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelSpacing: "compact" });
    const scene = glassScene(s, grid, layout, 1, 8, true);
    const one = layout.frames.find((f) => f.cells.w === 1)!;
    const p = scene.panels.find((x) => x.groupId === one.groupId)!;
    expect(p.rect.w).toBeGreaterThan(grid.spacing.x * 1.2);
    for (const q of scene.panels) if (q !== p) {
      const a = p.rect, b = q.rect;
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    }
  });

  it("a single icon under a wider group stays inside that group's sides (straight column edges)", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const ws = { ...suggestWorkspace(s.items), style: { folder: true } };
    const [one, wide, ...rest] = ws.groups;
    const ids = s.items.filter((it) => !it.hidden).map((it) => it.id);
    for (const id of ids.slice(1, 7)) ws.assignments[id] = wide.id;
    ws.assignments[ids[0]] = one.id;
    wide.width = 2; wide.pin = { col: grid.cols - 6, row: 0 };
    one.width = 1; one.pin = { col: grid.cols - 5, row: 8 };
    rest.forEach((g, i) => { g.pin = { col: 1, row: i * 4 }; });
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelSpacing: "compact" });
    const scene = glassScene(s, grid, layout, 1, 8, false);
    const p = scene.panels.find((x) => x.groupId === one.id)!, q = scene.panels.find((x) => x.groupId === wide.id)!;
    expect(layout.frames.find((f) => f.groupId === one.id)!.cells).toMatchObject({ w: 1, h: 1 });
    expect(p.rect.x + p.rect.w).toBeLessThanOrEqual(q.rect.x + q.rect.w);
    expect(p.rect.x).toBeGreaterThanOrEqual(q.rect.x);
  });
});

describe("dropped groups keep a column apart", () => {
  it("moves a group dropped right next to another one column away, so the boxes have room", () => {
    const s = single();
    const grid = monitorGrid(s, s.monitors[0]);
    const ws = suggestWorkspace(s.items);
    ws.groups.forEach((g, i) => { g.width = 3; g.pin = { col: 1 + (i % 2) * 3, row: Math.floor(i / 2) * 4 }; }); // touching columns
    const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelSpacing: "compact" });
    for (const a of layout.frames) for (const b of layout.frames) {
      if (a === b || b.cells.x < a.cells.x + a.cells.w) continue;
      const rowsA = [a.cells.y - 1, a.cells.y + a.cells.h - 1], rowsB = [b.cells.y - 1, b.cells.y + b.cells.h - 1];
      if (rowsA[0] > rowsB[1] || rowsB[0] > rowsA[1]) continue;
      expect(b.cells.x - (a.cells.x + a.cells.w)).toBeGreaterThanOrEqual(1);
    }
    expect(cellCollisions(layout.placements)).toEqual([]);
    // With a column between them, the space slider changes the boxes.
    const w = (space: number) => glassScene(s, grid, layout, 1, space).panels[0].rect.w;
    expect(w(8)).toBeGreaterThan(w(40));
  });
});

describe("suggested looks", () => {
  it("are complete, in range, and recognised again after picking", () => {
    for (const p of STYLE_PRESETS) {
      const st = normalizeStyle({ ...DEFAULT_STYLE, ...p.style });
      for (const [k, v] of Object.entries(p.style)) expect(st[k as keyof typeof st], `${p.id}.${k}`).toEqual(v);
      expect(presetOf(st)?.id).toBe(p.id);
      for (const c of p.palette ?? []) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(new Set(STYLE_PRESETS.map((p) => p.id)).size).toBe(STYLE_PRESETS.length);
  });
  it("a tweaked slider is no longer the preset", () => {
    const st = normalizeStyle({ ...STYLE_PRESETS[0].style, blur: 40 });
    expect(presetOf(st)).toBeUndefined();
  });
});

describe("temporary files (Word ~$ owner files)", () => {
  it("never join a group and wait in the bottom-right corner", () => {
    const s = single();
    const base = s.items.find((i) => i.kind === "file") ?? s.items[0];
    const dir = base.parsingPath.slice(0, base.parsingPath.lastIndexOf("\\") + 1);
    const tmp = { ...base, id: "tmp-owner", name: "~$Report.docx", parsingPath: dir + "~$Report.docx", ext: "docx", hidden: true };
    const tmp2 = { ...base, id: "tmp-wrl", name: "~WRL0001.tmp", parsingPath: dir + "~WRL0001.tmp", ext: "tmp", hidden: true };
    const items = [...s.items, tmp, tmp2];
    const ws = suggestWorkspace(s.items);
    const grid = monitorGrid(s, s.monitors[0]);
    const with2 = computeLayout(items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    const without = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    // Groups are exactly the same with or without the temp files.
    expect(with2.frames).toEqual(without.frames);
    for (const id of Object.keys(without.placements)) expect(with2.placements[id]).toEqual(without.placements[id]);
    // The temp files sit in the last column, at the bottom, clear of everything else.
    expect(with2.placements["tmp-owner"].col).toBe(grid.cols - 1);
    expect(with2.placements["tmp-wrl"].col).toBe(grid.cols - 1);
    expect(cellCollisions(with2.placements)).toEqual([]);
  });

  it("Google Drive's hidden .tmp folders sit inside the Temporary files group, not in the corner", () => {
    const s = single();
    const base = s.items.find((i) => i.kind === "folder") ?? s.items[0];
    const dir = base.parsingPath.slice(0, base.parsingPath.lastIndexOf("\\") + 1);
    const up = { ...base, id: "drive-up", name: ".tmp.driveupload", parsingPath: dir + ".tmp.driveupload", kind: "folder" as const, hidden: true };
    const down = { ...base, id: "drive-down", name: ".tmp.drivedownload", parsingPath: dir + ".tmp.drivedownload", kind: "folder" as const, hidden: true };
    const ws = suggestWorkspace(s.items);
    const grid = monitorGrid(s, s.monitors[0]);
    const out = computeLayout([...s.items, up, down], ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelWidth: 3 });
    const f = out.frames.find((x) => x.groupId === TEMP.id)!;
    expect(f).toBeTruthy();
    for (const id of ["drive-up", "drive-down"]) {
      const c = out.placements[id];
      expect(c.col >= f.cells.x && c.col < f.cells.x + f.cells.w && c.row >= f.cells.y && c.row < f.cells.y + f.cells.h).toBe(true);
    }
    expect(cellCollisions(out.placements)).toEqual([]);
  });

  it("the Temporary files group stays where the user dragged it, and keeps its width", () => {
    const s = single();
    const base = s.items.find((i) => i.kind === "folder") ?? s.items[0];
    const dir = base.parsingPath.slice(0, base.parsingPath.lastIndexOf("\\") + 1);
    const up = { ...base, id: "drive-up", name: ".tmp.driveupload", parsingPath: dir + ".tmp.driveupload", kind: "folder" as const, hidden: true };
    const ws0 = suggestWorkspace(s.items);
    const grid = monitorGrid(s, s.monitors[0]);
    const opts = { ...DEFAULT_LAYOUT, kind: "panels" as const, panelWidth: 3 };
    const before = computeLayout([...s.items, up], ws0, grid, opts).frames.find((x) => x.groupId === TEMP.id)!;
    // What a drag does (useArrangeActions.pinGroup through updatePlaces): the pin lands on the app's own group.
    const pin = { col: grid.cols - 4, row: 2 };
    const ws = splitPlacedGroups(ws0, allPlacedGroups(ws0).map((g) => (g.id === TEMP.id ? { ...g, pin } : g)));
    expect(ws.builtIns?.[TEMP.id]?.pin).toEqual(pin);
    expect(ws.groups).toEqual(ws0.groups); // the user's groups are untouched
    const after = computeLayout([...s.items, up], ws, grid, opts).frames.find((x) => x.groupId === TEMP.id)!;
    expect(after.cells.x).toBe(pin.col);
    expect(after.cells.x).not.toBe(before.cells.x);
    // Resizing is kept the same way, and clearing the pin removes it again.
    const wide = splitPlacedGroups(ws, allPlacedGroups(ws).map((g) => (g.id === TEMP.id ? { ...g, width: 2 } : g)));
    expect(wide.builtIns?.[TEMP.id]).toEqual({ pin, width: 2 });
    const cleared = splitPlacedGroups(ws, allPlacedGroups(ws).map(({ pin: _p, ...g }) => g));
    expect(cleared.builtIns).toBeUndefined();
  });

  it("a normal hidden file is still arranged in its group", () => {
    expect(isTransient({ name: "notes.txt", parsingPath: "C:\Users\a\Desktop\notes.txt", hidden: true })).toBe(false);
    expect(isTransient({ name: "~$notes.docx", parsingPath: "C:\Users\a\Desktop\~$notes.docx", hidden: true })).toBe(true);
    expect(isTransient({ name: "Report.docx", parsingPath: "C:\Users\a\Desktop\Report.docx", hidden: false })).toBe(false);
    // Google Drive's upload folder and LibreOffice lock files.
    expect(isTransient({ name: ".tmp.driveupload", parsingPath: "C:\\Users\\a\\Desktop\\.tmp.driveupload", hidden: true })).toBe(true);
    expect(isTransient({ name: ".~lock.a.odt#", parsingPath: "C:\\Users\\a\\Desktop\\.~lock.a.odt#", hidden: true })).toBe(true);
    expect(isTransient({ name: ".tmp.driveupload", parsingPath: "C:\\Users\\a\\Desktop\\.tmp.driveupload", hidden: false })).toBe(false);
  });
});

describe("Windows 10: icons sent to an occupied spot get bumped", () => {
  /** A desktop where every icon is somewhere else: the layout's targets are held by other icons. */
  const crowded = () => {
    const s = single();
    const { plan } = layoutPlan(s);
    // Swap icons around so each target spot is held by another icon that still has to move.
    const targets = plan.moves.map((m) => m.to);
    s.items.forEach((it) => { const m = plan.moves.findIndex((x) => x.id === it.id); if (m >= 0) it.position = { ...targets[(m + 1) % targets.length] }; });
    return s;
  };

  it("arranges a crowded desktop without anything being bumped", async () => {
    const s = crowded();
    const mock = new MockDesktopAdapter(s, { bumpOnCollision: true });
    const { plan } = layoutPlan(await mock.read());
    expect(plan.moves.length).toBeGreaterThan(5);
    const r = await applyPlan(mock, plan, new MemorySnapshotStore());
    expect(r.status).toBe("applied");
    const after = mock.peek();
    for (const m of plan.moves) expect(after.items.find((i) => i.id === m.id)!.position).toEqual(m.to);
    // No write ever sends an icon onto a spot another icon holds at that moment.
    expect(cellCollisions(Object.fromEntries(after.items.map((i) => [i.id, { col: i.position.x, row: i.position.y }])))).toEqual([]);
  });

  it("an icon that does not belong to the layout on a target spot cannot break the rest", async () => {
    const s = single();
    const { plan } = layoutPlan(s);
    const intruder = s.items.find((i) => !plan.moves.some((m) => m.id === i.id && false))!;
    // Put a moved icon's target under an icon the plan never moves.
    const stranger = { ...intruder, id: "stranger", name: "stranger", position: { ...plan.moves[0].to } };
    s.items.push(stranger);
    const mock = new MockDesktopAdapter(s, { bumpOnCollision: true });
    const r = await applyPlan(mock, { ...plan, moves: plan.moves.map((m) => ({ ...m, from: s.items.find((i) => i.id === m.id)!.position })) }, new MemorySnapshotStore());
    // The other icons still land; only the blocked one may miss, and the desktop is not thrown back.
    expect(r.status).toBe("applied");
    expect(r.failures.length).toBeLessThanOrEqual(1);
  });
});

describe("boxes at the screen edge", () => {
  it("never reach under the box beside them (edge growth on a crowded screen)", () => {
    for (const edge of ["left", "right"] as const) {
      const s = single();
      // Like a laptop: the icon grid ends well short of the screen edges, so edge groups widen a lot.
      const m = s.monitors[0];
      m.bounds = { ...m.bounds, w: m.bounds.w + 100 }; m.work = { ...m.work, w: m.work.w + 100 };
      s.view = { ...s.view, origin: { x: 50, y: s.view.origin.y } };
      const grid = monitorGrid(s, m);
      const ws = { ...suggestWorkspace(s.items), style: { folder: true } };
      ws.groups.forEach((g, i) => {
        g.width = 2;
        const col = i % 2 === 0 ? 0 : 3;
        g.pin = { col: edge === "left" ? col : grid.cols - 2 - col, row: Math.floor(i / 2) * 5 };
      });
      const layout = computeLayout(s.items, ws, grid, { ...DEFAULT_LAYOUT, kind: "panels", panelSpacing: "compact" });
      const scene = glassScene(s, grid, layout, 1, 8, false);
      const boxes = scene.panels.map((p) => ({ ...p.rect, y: p.fold ?? p.rect.y, h: p.rect.h + p.rect.y - (p.fold ?? p.rect.y) }));
      for (const a of boxes) for (const b of boxes) if (a !== b)
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    }
  });
});
