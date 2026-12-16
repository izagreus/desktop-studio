// @vitest-environment jsdom
// Runs the real useStudio hook against the in-memory mock desktop, with fake time.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockDesktopAdapter } from "../core/adapter";
import { suggestWorkspace } from "../core/categorize";
import { stateFromScan } from "../core/scan";
import { MemorySnapshotStore } from "../core/snapshots";
import type { DesktopItem } from "../core/types";
import { singleMonitor4k } from "../fixtures";

const h = vi.hoisted(() => {
  // Recent Node versions hide jsdom's localStorage, so a small stand-in is used.
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k), clear: () => m.clear(),
  } });
  return { flags: [] as any[], adapter: null as any, store: null as any, load: null as any, saved: [] as any[], layer: false, scenes: [] as any[], edit: null as any, island: [] as any[], shows: [] as any[], restored: null as any, tray: null as any, pick: null as any, keys: [] as boolean[] };
});
vi.mock("../platform/api", () => ({
  platform: {
    kind: "tauri", sources: [{ id: "explorer", label: "x", live: true }],
    adapterFor: () => h.adapter,
    get snapshots() { return h.store; },
    load: () => h.load(), save: async (p: any) => { h.saved.push(p); },
  },
  wallpaperApi: { available: () => false, info: async () => null, image: async () => null, set: async () => "", restore: async () => {} },
  autostartApi: { available: () => false, get: async () => true, set: async () => true },
  // The real queue is tested in saveQueue.test.ts; here every save is recorded as it is asked for.
  settingsSaver: { schedule: (p: any) => { h.saved.push(p); }, flush: async () => {} },
  onSettingsSaveError: () => {},
  quitWhenSaved: async () => {},
  onQuitRequest: async () => () => {},
}));
vi.mock("../platform/desktopLayer", () => {
  const off = async () => () => {};
  return { widgetKey: (id: string) => `w:${id}`, screenKey: (id: string) => id.replace(/[^A-Za-z0-9]/g, "_"), desktopLayer: { available: () => h.layer, show: async (b: any) => { h.shows.push(b); }, hide: async () => {}, update: async (s: any) => { h.scenes.push(s); }, closeEdit: async () => {}, openEdit: async () => {}, onEdit: async (cb: any) => { h.edit = cb; return () => {}; }, trayProfiles: async (p: any) => { h.tray = p; }, shortcut: async (on: boolean) => { h.keys.push(on); }, onProfile: async (cb: any) => { h.pick = cb; return () => {}; }, onEditToggle: off, onEditState: off, onClean: off, cleanShortcut: async () => {}, cleanToggle: async () => {}, sideKeep: async () => {}, editSides: async () => {}, editFocused: async () => false, cursor: async () => null, sideShow: async () => {}, sideUpdate: async () => {}, renderGpu: async () => true, restartApp: async () => {}, setViewFlags: async (a: any, g: any) => { h.flags.push([a, g]); if (a !== undefined) h.adapter.setAutoArrange(a); }, onRestored: async (cb: any) => { h.restored = cb; return () => {}; }, onFailed: off } };
});
vi.mock("../platform/island", () => ({ ISLAND_LOOK: { color: "#0b0c0f", text: "#ffffff", opacity: 1 }, DESK_HIDE: [10, 30, 60, 300], island: { set: async (i: any) => { h.island.push(i); }, onError: async () => () => {}, onSkip: async () => () => {} } }));
import { useStudio } from "./useStudio";
import { UNSORTED } from "../core/layout";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let cur: ReturnType<typeof useStudio>; let errors: string[] = []; let root: Root;
function Probe() { cur = useStudio(); if (cur.error && errors[errors.length - 1] !== cur.error) errors.push(cur.error); return null; }
const run = async (ms: number) => { for (let t = 0; t < ms; t += 250) await act(async () => { await vi.advanceTimersByTimeAsync(250); }); };
const mount = async () => { root = createRoot(document.createElement("div")); await act(async () => { root.render(<Probe />); }); };
const raw = () => h.adapter.state as { items: DesktopItem[]; view: any };
const addFile = (name: string, x: number, y: number) => raw().items.push({ ...raw().items[10], id: "c:\\users\\demo\\desktop\\" + name.toLowerCase(), name, parsingPath: "C:\\Users\\Demo\\Desktop\\" + name, position: { x, y } });
const oop = () => cur.outOfPlace;

beforeEach(() => {
  vi.useFakeTimers(); errors = []; h.flags = []; h.saved = []; h.scenes = []; h.shows = []; h.island = []; h.layer = false;
  localStorage.clear(); localStorage.setItem("desktop-studio.consent", "yes");
  const s = stateFromScan(structuredClone(singleMonitor4k), "explorer");
  h.adapter = new MockDesktopAdapter(s); h.store = new MemorySnapshotStore();
  h.load = async () => ({ workspace: suggestWorkspace(s.items), baseline: null, opts: null });
});
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers(); });

describe("keeps the desktop arranged", () => {
  it("arranges at start-up, without an Undo step", async () => {
    await mount(); await run(4000);
    expect(oop()).toBe(0); expect(cur.status).toBe("live"); expect(cur.canUndo).toBe(false);
  });
  it("retries after one failed write", async () => {
    h.adapter.faults.failAfterMoves = 5; await mount(); await run(20000);
    expect(oop()).toBe(0); expect(cur.error).toBeNull();
  });
  it("retries while Explorer keeps failing, says so, and clears the message once it works", async () => {
    const orig = h.adapter.setPositions.bind(h.adapter); let n = 0;
    h.adapter.setPositions = async (m: any) => { if (n++ < 8) throw new Error("boom"); return orig(m); };
    await mount(); await run(300000);
    expect(oop()).toBe(0); expect(cur.error).toBeNull(); expect(cur.status).toBe("live");
  });
  it("keeps the error on screen when it never works, and stops retrying", async () => {
    let n = 0; h.adapter.setPositions = async () => { n++; throw new Error("boom"); };
    await mount(); await run(400000);
    const tries = n;
    expect(cur.error).toContain("Press Arrange"); expect(cur.status).toBe("needs-arrange");
    await run(300000); expect(n).toBe(tries); expect(cur.error).toContain("Press Arrange");
  });
  it("catches up when many files arrive quickly", async () => {
    await mount(); await run(4000);
    for (let i = 0; i < 8; i++) { addFile(`late${i}.pdf`, 3613, 2 + i * 127); await run(3000); }
    await run(90000); expect(oop()).toBe(0);
  });
  it("explains Windows Auto arrange and continues by itself once it is off", async () => {
    h.adapter.setAutoArrange(true); await mount(); await run(5000);
    expect(cur.blocker).toContain("Auto arrange");
    h.adapter.setAutoArrange(false); await run(8000);
    expect(cur.blocker).toBeNull(); expect(oop()).toBe(0);
  });
  it("puts small drifts back after a pause", async () => {
    await mount(); await run(4000); await act(async () => cur.setPaused(true));
    for (const i of [3, 4, 5]) h.adapter.moveExternally(raw().items[i].id, { x: 3613, y: i * 127 + 2 });
    await run(6000); expect(oop()).toBeGreaterThan(0);
    await act(async () => cur.setPaused(false)); await run(6000); expect(oop()).toBe(0);
  });
});

describe("undo", () => {
  it("gets no step from an automatic repair", async () => {
    await mount(); await run(4000);
    h.adapter.moveExternally(raw().items[3].id, { x: 3613, y: 1907 }); await run(6000);
    addFile("new.pdf", 3613, 1907); await run(6000);
    expect(oop()).toBe(0); expect(cur.canUndo).toBe(false);
  });
  it("goes back one user change, and new files keep their group", async () => {
    await mount(); await run(4000); const was = cur.opts.panelArrange;
    await act(async () => cur.setArrange({ panelArrange: "board" })); await run(4000);
    expect(cur.canUndo).toBe(true);
    addFile("new-game steam.pdf", 3613, 1907); await run(6000);
    const id = raw().items[raw().items.length - 1].id; const g = cur.workspace!.assignments[id];
    await act(async () => cur.undo());
    expect(cur.workspace!.assignments[id]).toBe(g);
    await run(5000);
    expect(cur.opts.panelArrange).toBe(was); expect(cur.canUndo).toBe(false); expect(oop()).toBe(0);
  });
});

describe("Arrange Desktop", () => {
  it("packs the moved groups once, even with the switch off, keeps the switch, and Undo puts them back", async () => {
    await mount(); await run(4000);
    const g = cur.workspace!.groups[0];
    await act(async () => cur.pinGroup(g.id, { col: 20, row: 6 })); await run(4000);
    expect(oop()).toBe(0);
    const at = () => JSON.stringify(raw().items.map((i) => i.position)), moved = at();
    await act(async () => cur.setPaused(true)); await run(1000);
    await act(async () => cur.arrangeDesktop()); await run(4000);
    expect(cur.workspace!.groups.find((x) => x.id === g.id)!.pin).not.toEqual({ col: 20, row: 6 }); // packed at the edge
    expect(cur.paused).toBe(true); // the switch is its own thing
    expect(at()).not.toBe(moved); expect(oop()).toBe(0);
    await act(async () => cur.undo()); await run(4000);
    expect(cur.workspace!.groups.find((x) => x.id === g.id)!.pin).toEqual({ col: 20, row: 6 });
    expect(at()).toBe(moved);
  });
  it("leaves a locked group where it is", async () => {
    await mount(); await run(4000);
    const g = cur.workspace!.groups[0];
    await act(async () => cur.pinGroup(g.id, { col: 20, row: 6 })); await run(4000);
    await act(async () => cur.setLocked("group", g.id, true));
    await act(async () => cur.arrangeDesktop()); await run(4000);
    expect(cur.workspace!.groups.find((x) => x.id === g.id)!.pin).toEqual({ col: 20, row: 6 });
    expect(oop()).toBe(0);
  });
});

describe("moving several icons at once (Groups page)", () => {
  it("is one Undo step, and undo puts every icon back in its group", async () => {
    await mount(); await run(4000);
    const ids = raw().items.slice(0, 3).map((i) => i.id);
    const before = ids.map((id) => cur.workspace!.assignments[id]);
    expect(cur.canUndo).toBe(false);
    // What the bulk "Move selected to…" does: one assignItem per icon, in one click.
    await act(async () => { ids.forEach((id) => cur.assignItem(id, "games")); }); await run(4000);
    expect(ids.map((id) => cur.workspace!.assignments[id])).toEqual(["games", "games", "games"]);
    expect(oop()).toBe(0);
    await act(async () => cur.undo()); await run(4000);
    expect(ids.map((id) => cur.workspace!.assignments[id])).toEqual(before);
    expect(cur.canUndo).toBe(false); expect(oop()).toBe(0);
  });
  it("Remove from group sends the icons to Unsorted, and undo brings them back", async () => {
    await mount(); await run(4000);
    const f = raw().items.find((i) => i.name === "notes.txt")!;
    await act(async () => cur.assignItem(f.id, "games")); await run(4000);
    await act(async () => cur.assignItem(f.id, UNSORTED.id)); await run(4000);
    expect(cur.workspace!.assignments[f.id]).toBe(UNSORTED.id);
    expect(cur.workspace!.groups.find((g) => g.id === "games")?.itemOrder ?? []).not.toContain(f.id);
    await act(async () => cur.undo()); await run(4000);
    expect(cur.workspace!.assignments[f.id]).toBe("games");
  });
});

describe("redo", () => {
  it("puts back what undo took away; a new change clears it", async () => {
    await mount(); await run(4000); const was = cur.opts.panelArrange;
    await act(async () => cur.setArrange({ panelArrange: "board" })); await run(4000);
    await act(async () => cur.undo()); await run(4000);
    expect(cur.opts.panelArrange).toBe(was); expect(cur.canRedo).toBe(true);
    await act(async () => cur.redo()); await run(4000);
    expect(cur.opts.panelArrange).toBe("board"); expect(cur.canRedo).toBe(false); expect(cur.canUndo).toBe(true); expect(oop()).toBe(0);
    await act(async () => cur.undo()); await run(4000); expect(cur.canRedo).toBe(true);
    await act(async () => { cur.addGroup(); }); await run(2000);
    expect(cur.canRedo).toBe(false);
  });
});

describe("undo keeps unrelated changes", () => {
  for (const space of [8, 40]) it(`group, note and note text are separate steps (space ${space} px)`, async () => {
    h.layer = true; await mount(); await run(4000);
    await act(async () => cur.setStyle({ boxSpace: space })); await run(2000);
    const groups = cur.workspace!.groups.length;
    let a = ""; await act(async () => { a = cur.addGroup(); }); await run(2000);
    expect(cur.canUndo).toBe(true);
    let b = ""; await act(async () => { b = cur.addWidget("note")!; }); await run(2000);
    await act(async () => cur.setWidget(b, { note: "hello" })); await run(2000);
    const pos = JSON.stringify(cur.targetPositions);
    // Undo the text: the note stays, empty; group A and the spacing stay.
    await act(async () => cur.undo()); await run(2000);
    expect(cur.widgets.find((w) => w.id === b)?.note).toBe("");
    expect(cur.workspace!.groups.some((g) => g.id === a)).toBe(true); expect(cur.style.boxSpace).toBe(space);
    // Undo the note: group A and the spacing stay, icons do not move.
    await act(async () => cur.undo()); await run(2000);
    expect(cur.widgets.some((w) => w.id === b)).toBe(false);
    expect(cur.workspace!.groups.some((g) => g.id === a)).toBe(true); expect(cur.style.boxSpace).toBe(space);
    expect(JSON.stringify(cur.targetPositions)).toBe(pos);
    // Undo group A: only now it goes.
    await act(async () => cur.undo()); await run(2000);
    expect(cur.workspace!.groups).toHaveLength(groups); expect(cur.style.boxSpace).toBe(space);
    // What is saved is what is shown, so a restart does not bring the note or the group back.
    const saved = h.saved[h.saved.length - 1].workspace;
    expect(saved.widgets ?? []).toHaveLength(0); expect(saved.groups).toHaveLength(groups); expect(saved.style.boxSpace).toBe(space);
  });
  it("a slider drag is one step", async () => {
    await mount(); await run(4000);
    for (const v of [10, 14, 18, 22]) await act(async () => cur.setStyle({ boxSpace: v }));
    const was = cur.style.boxSpace;
    await act(async () => cur.undo()); expect(cur.style.boxSpace).not.toBe(22); expect(cur.canUndo).toBe(false); void was;
  });
});

describe("group panels follow arranging and the Group panels switch", () => {
  it("hides panels and their drag targets when either is off, and keeps the groups", async () => {
    h.layer = true; await mount(); await run(4000);
    const last = () => h.scenes[h.scenes.length - 1];
    const groups = JSON.stringify(cur.workspace!.groups);
    expect(last().panels.length).toBeGreaterThan(0);
    for (const [paused, on] of [[true, true], [false, false], [true, false], [false, true]] as const) {
      await act(async () => { cur.setPaused(paused); cur.setFeature({ groups: on }); }); await run(2000);
      const want = !paused && on;
      expect(cur.panelsOn).toBe(want);
      expect(last().panels.length > 0).toBe(want);
      expect(last().frames.some((f: any) => !f.sizes)).toBe(want);
    }
    // Quick flips in both orders end where the switches are.
    await act(async () => { cur.setPaused(true); cur.setPaused(false); cur.setFeature({ groups: false }); cur.setFeature({ groups: true }); }); await run(2000);
    expect(last().panels.length).toBeGreaterThan(0);
    expect(JSON.stringify(cur.workspace!.groups)).toBe(groups);
  });
});

describe("widgets on another screen", () => {
  it("go to their screen, come to the main screen while it is unplugged, and go back when it returns", async () => {
    const st = h.adapter.state;
    const main = st.monitors[0];
    const side = { ...main, id: "\\.\DISPLAY2", primary: false, dpi: 96, bounds: { x: main.bounds.x + main.bounds.w, y: 0, w: 1920, h: 1080 }, work: { x: main.bounds.x + main.bounds.w, y: 0, w: 1920, h: 1032 } };
    st.monitors.push(side);
    await mount(); await run(4000);
    let id = ""; await act(async () => { id = cur.addWidget("clock")!; }); await run(2000);
    expect(cur.layout!.widgets!.some((f) => f.widget.id === id)).toBe(true);
    await act(async () => cur.setWidgetScreen(id, side.id)); await run(2000);
    expect(cur.layout!.widgets!.some((f) => f.widget.id === id)).toBe(false);
    expect(cur.sideScenes).toHaveLength(1);
    const r = cur.sideScenes[0].scene.widgets![0].rect;
    expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.w).toBeLessThanOrEqual(1920); expect(r.y + r.h).toBeLessThanOrEqual(1032);
    // Unplugged: drawn on the main screen, the choice is kept.
    st.monitors.pop(); await run(8000);
    expect(cur.sideScenes).toHaveLength(0);
    expect(cur.layout!.widgets!.some((f) => f.widget.id === id)).toBe(true);
    expect(cur.widgets.find((w) => w.id === id)!.display?.id).toBe(side.id);
    // Back: on its screen again.
    st.monitors.push(side); await run(8000);
    expect(cur.sideScenes).toHaveLength(1);
    // Back to the main screen from the picker.
    await act(async () => cur.setWidgetScreen(id, main.id)); await run(2000);
    expect(cur.widgets.find((w) => w.id === id)!.display).toBeUndefined();
    expect(cur.sideScenes).toHaveLength(0);
  });
});

describe("settings", () => {
  it("a renamed file stays in the group the user chose", async () => {
    await mount(); await run(4000);
    const f = raw().items.find((i) => i.name === "notes.txt")!;
    await act(async () => cur.assignItem(f.id, "games")); await run(4000);
    const i = raw().items.indexOf(f);
    raw().items[i] = { ...f, id: f.id.replace("notes.txt", "plan.txt"), name: "plan.txt", parsingPath: f.parsingPath.replace("notes.txt", "plan.txt"), position: { ...raw().items[i].position } };
    await run(6000);
    expect(cur.workspace!.assignments[raw().items[i].id]).toBe("games");
  });
  it("permission and pause come back from the settings file", async () => {
    await mount(); await run(4000);
    expect(h.saved.at(-1).prefs).toMatchObject({ consent: true, paused: false });
    const file = h.saved.at(-1);
    await act(async () => root.unmount());
    localStorage.clear(); h.load = async () => file;
    h.adapter.moveExternally(raw().items[3].id, { x: 3613, y: 1907 });
    await mount(); await run(4000);
    expect(cur.consent).toBe(true); expect(oop()).toBe(0);
  });
  it("says when a damaged settings file was replaced", async () => {
    h.load = async () => ({ workspace: null, baseline: null, recovered: "reset" });
    await mount(); await run(4000);
    expect(cur.error).toContain("damaged"); expect(cur.workspace!.groups.length).toBeGreaterThan(0);
  });
  it("never moves anything without permission", async () => {
    localStorage.clear(); const before = JSON.stringify(raw().items.map((i) => i.position));
    await mount(); await run(20000);
    expect(JSON.stringify(raw().items.map((i) => i.position))).toBe(before);
  });
});

describe("widgets", () => {
  const pos = () => JSON.stringify(raw().items.map((i) => i.position));
  it("adds, moves, resizes, removes and undoes without moving one icon", async () => {
    h.layer = true; await mount(); await run(4000);
    const before = pos();
    let id = ""; await act(async () => { id = cur.addWidget("clock")!; }); await run(4000);
    expect(id).toBeTruthy(); expect(h.scenes[h.scenes.length - 1].widgets).toHaveLength(1);
    const f = cur.layout!.widgets![0];
    await act(async () => { h.edit({ groupId: "w:" + id, pin: { col: f.cells.x, row: f.cells.y + 3 } }); }); await run(4000);
    expect(cur.layout!.widgets![0].cells.y).toBe(f.cells.y + 3);
    await act(async () => { expect(cur.placeWidget(id, { size: "l" })).toBe(true); }); await run(4000);
    expect(cur.layout!.widgets![0].cells.w).toBe(4);
    await act(async () => cur.undo()); await run(4000);
    expect(cur.layout!.widgets![0].cells.w).toBe(3);
    await act(async () => cur.removeWidget(id)); await run(4000);
    expect(cur.widgets).toHaveLength(0); expect(pos()).toBe(before); expect(oop()).toBe(0);
  });
  it("a drop past the screen edge lands by the edge, unarranged groups do not block it, real icons do", async () => {
    localStorage.clear(); h.layer = true; await mount(); await run(4000); // no permission: icons are not arranged
    const before = pos();
    let id = ""; await act(async () => { id = cur.addWidget("clock")!; }); await run(1000);
    await act(async () => { h.edit({ groupId: "w:" + id, pin: { col: 999, row: 0 } }); }); await run(1000);
    const c = cur.layout!.widgets![0].cells, g0 = cur.grid!; expect(c.x + c.w).toBeGreaterThanOrEqual(g0.cols - 1); // by the edge, but not over the icon that is really there
    for (const it of raw().items) { const col = Math.round((it.position.x - g0.origin.x) / g0.spacing.x) - g0.colStart, row = Math.round((it.position.y - g0.origin.y) / g0.spacing.y) - g0.rowStart; expect(col >= c.x && col < c.x + c.w && row >= c.y && row < c.y + c.h).toBe(false); }
    const g = cur.layout!.frames[0].cells;
    await act(async () => { expect(cur.placeWidget(id, { cell: { col: g.x, row: g.y } })).toBe(true); });
    expect(pos()).toBe(before);
  });
  it("refuses a spot on a group", async () => {
    await mount(); await run(4000);
    let id = ""; await act(async () => { id = cur.addWidget("calendar")!; });
    const g = cur.layout!.frames[0].cells, was = cur.widgets[0].cell;
    await act(async () => { expect(cur.placeWidget(id, { cell: { col: g.x, row: g.y } })).toBe(false); });
    expect(cur.widgets[0].cell).toEqual(was);
  });
  it("keeps widgets when groups are re-sorted, and saves them", async () => {
    await mount(); await run(4000);
    await act(async () => { cur.addWidget("clock"); }); await act(async () => cur.resetGroups()); await run(4000);
    expect(cur.widgets).toHaveLength(1); expect(h.saved[h.saved.length - 1].workspace.widgets).toHaveLength(1);
  });
  it("a widget keeps its own color and style without touching groups or filling Undo", async () => {
    h.layer = true; await mount(); await run(4000);
    let id = ""; await act(async () => { id = cur.addWidget("clock")!; }); await run(1000);
    const groups = JSON.stringify(cur.workspace!.groups);
    await act(async () => { cur.setStyle({ perGroupColor: false, opacity: 0.5 }); });
    for (const color of ["#110000", "#220000", "#330000"]) await act(async () => cur.setWidget(id, { color }));
    await act(async () => cur.setGroupStyle("w:" + id, { opacity: 0.2 })); await run(1000);
    const w = h.scenes[h.scenes.length - 1].widgets[0];
    expect(w.widget.color).toBe("#330000"); expect(w.style).toMatchObject({ opacity: 0.2, perGroupColor: true });
    expect(JSON.stringify(cur.workspace!.groups)).toBe(groups);
    await act(async () => cur.resetGroupStyle("w:" + id)); expect(cur.styleFor("w:" + id).opacity).toBe(0.5);
    // Each change is its own step (a dragged colour is one): undo them one by one, back to before the widget.
    await act(async () => cur.undo()); expect(cur.styleFor("w:" + id).opacity).toBe(0.2);
    await act(async () => cur.undo()); expect(cur.styleFor("w:" + id).opacity).toBe(0.5); expect(cur.widgets[0].color).toBe("#330000");
    await act(async () => cur.undo()); expect(cur.widgets[0].color).not.toBe("#330000"); expect(cur.style.opacity).toBe(0.5);
    for (let i = 0; i < 5 && cur.canUndo; i++) await act(async () => cur.undo());
    await run(1000); expect(cur.widgets).toHaveLength(0);
  });
  it("the island is off until chosen, and the choice is saved and restored", async () => {
    h.layer = true; await mount(); await run(1000);
    expect(h.island.every((i: any) => i === null)).toBe(true);
    await act(async () => cur.setIslandMode("notch")); await run(1000);
    expect(h.island[h.island.length - 1]).toMatchObject({ mode: "notch" });
    const saved = h.saved[h.saved.length - 1]; expect(saved.prefs.island).toBe("notch");
    await act(async () => root.unmount()); h.island = []; h.load = async () => saved;
    await mount(); await run(1000);
    expect(h.island[h.island.length - 1]).toMatchObject({ mode: "notch" });
  });
  it("the notch above open apps is off by default, and the switch and hidden apps are sent and saved", async () => {
    h.layer = true; await mount(); await run(1000);
    await act(async () => cur.setIslandMode("notch")); await run(1000);
    expect(h.island[h.island.length - 1]).toMatchObject({ above: false, skip: [] });
    await act(async () => cur.setIslandTop({ on: true, skip: ["vlc.exe"] })); await run(1000);
    expect(h.island[h.island.length - 1]).toMatchObject({ above: true, skip: ["vlc.exe"] });
    expect(h.island[h.island.length - 1].deskHide).toBeUndefined();
    await act(async () => cur.setIslandTop({ on: true, skip: ["vlc.exe"], deskHide: 30 })); await run(1000);
    expect(h.island[h.island.length - 1]).toMatchObject({ deskHide: 30 });
    const saved = h.saved[h.saved.length - 1]; expect(saved.prefs.islandTop).toEqual({ on: true, skip: ["vlc.exe"], deskHide: 30 });
    await act(async () => root.unmount()); h.island = []; h.load = async () => saved;
    await mount(); await run(1000);
    expect(h.island[h.island.length - 1]).toMatchObject({ above: true, skip: ["vlc.exe"], deskHide: 30 });
  });
});

describe("wallpaper and default settings", () => {
  const scene = { type: "scene", id: "aurora", moving: true, height: 1080 } as const;
  it("saves the wallpaper and sends it to the desktop layer", async () => {
    h.layer = true; await mount(); await run(4000);
    await act(async () => cur.setWallpaper(scene)); await run(500);
    expect(h.saved.at(-1).prefs.wallpaper).toEqual(scene);
    expect(h.scenes.at(-1)).toMatchObject({ custom: scene, transparent: false });
  });
  it("ignores a wallpaper setting it does not know", async () => {
    const load = h.load; h.load = async () => ({ ...(await load()), prefs: { consent: true, paused: false, wallpaper: { type: "scene", id: "nope" } } });
    await mount(); await run(1000);
    expect(cur.wallpaper).toBeNull();
  });
  it("puts settings back to the defaults but keeps groups and widgets", async () => {
    await mount(); await run(4000);
    const groups = cur.workspace!.groups.map((g) => g.name), assigned = cur.workspace!.assignments;
    await act(async () => { cur.addWidget("clock"); }); await run(1000);
    await act(async () => { cur.setStyle({ blur: 3 }); cur.setGroupStyle(cur.workspace!.groups[0].id, { tint: 0.9 }); cur.setArrange({ panelArrange: "center", panelSpacing: "airy" }); cur.setIslandMode("notch"); cur.setWallpaper(scene); });
    await run(4000);
    await act(async () => cur.resetSettings()); await run(4000);
    expect(cur.style.blur).toBe(18); expect(cur.workspace!.groups.every((g) => !g.style && !g.pin && !g.width)).toBe(true);
    expect(cur.opts).toMatchObject({ panelArrange: "stack", panelSpacing: "compact" });
    expect(cur.islandMode).toBe("off"); expect(cur.wallpaper).toBeNull();
    expect(cur.workspace!.groups.map((g) => g.name)).toEqual(groups); expect(cur.workspace!.assignments).toEqual(assigned); expect(cur.widgets).toHaveLength(1);
    expect(oop()).toBe(0);
  });
});

describe("profiles", () => {
  const pos = () => JSON.stringify(raw().items.map((i) => [i.id, i.position]));
  const named = (n: string) => cur.profiles.list.find((p) => p.name === n)!.id;
  const two = async () => {
    await mount(); await run(4000);
    await act(async () => cur.addProfile("Gaming")); await run(1000);
  };
  it("a new profile is a copy: no icon moves and no Undo step", async () => {
    await mount(); await run(4000); const before = pos();
    await act(async () => cur.addProfile("Gaming")); await run(4000);
    expect(pos()).toBe(before); expect(cur.canUndo).toBe(false);
    expect(cur.profiles.list.map((p) => p.name)).toEqual(["Main", "Gaming"]); expect(cur.profiles.active).toBe(named("Gaming"));
  });
  it("switching brings back icons, look, island and wallpaper of each one, and Undo switches back", async () => {
    await two(); const main = pos();
    await act(async () => { cur.setArrange({ panelArrange: "board" }); cur.setStyle({ blur: 3 }); cur.setIslandMode("notch"); cur.setWallpaper({ type: "scene", id: "aurora", moving: true, height: 1080 }); cur.addWidget("clock"); });
    await run(4000); const gaming = pos(); expect(gaming).not.toBe(main);
    await act(async () => cur.switchProfile("main")); await run(4000);
    expect(pos()).toBe(main); expect(oop()).toBe(0); expect(cur.style.blur).toBe(18); expect(cur.islandMode).toBe("off"); expect(cur.wallpaper).toBeNull(); expect(cur.widgets).toHaveLength(0);
    await act(async () => cur.undo()); await run(4000);
    expect(cur.profiles.active).toBe(named("Gaming")); expect(pos()).toBe(gaming); expect(cur.style.blur).toBe(3); expect(cur.islandMode).toBe("notch"); expect(cur.widgets).toHaveLength(1);
    await act(async () => cur.undo()); await run(4000);
    expect(cur.profiles.active).toBe(named("Gaming")); expect(pos()).toBe(main); expect(cur.canUndo).toBe(false);
  });
  it("comes back from the settings file", async () => {
    await two(); await act(async () => cur.setArrange({ panelArrange: "board" })); await run(4000);
    const file = JSON.parse(JSON.stringify(h.saved.at(-1))), name = cur.profiles.active;
    await act(async () => root.unmount()); h.load = async () => file;
    await mount(); await run(4000);
    expect(cur.profiles.active).toBe(name); expect(cur.opts.panelArrange).toBe("board");
    await act(async () => cur.switchProfile("main")); await run(4000);
    expect(cur.opts.panelArrange).toBe("stack"); expect(oop()).toBe(0);
  });
  it("new and renamed files are right in the waiting profile too", async () => {
    await two();
    await act(async () => cur.switchProfile("main")); await run(4000);
    const f = raw().items.find((i) => i.name === "notes.txt")!;
    await act(async () => cur.assignItem(f.id, "games")); await run(4000);
    await act(async () => cur.switchProfile(named("Gaming"))); await run(4000);
    const i = raw().items.indexOf(raw().items.find((x) => x.id === f.id)!);
    raw().items[i] = { ...raw().items[i], id: f.id.replace("notes.txt", "plan.txt"), name: "plan.txt", position: { ...raw().items[i].position } };
    await run(6000); addFile("late.pdf", 3613, 1907); await run(6000);
    await act(async () => cur.switchProfile("main")); await run(6000);
    expect(cur.workspace!.assignments[raw().items[i].id]).toBe("games");
    expect(cur.workspace!.assignments[raw().items.at(-1)!.id]).toBeTruthy(); expect(oop()).toBe(0);
  });
  it("removes only waiting profiles, and Undo never goes to a removed one", async () => {
    await two(); await act(async () => cur.setArrange({ panelArrange: "board" })); await run(4000);
    await act(async () => cur.switchProfile("main")); await run(4000); expect(cur.canUndo).toBe(true);
    await act(async () => cur.removeProfile("main")); expect(cur.profiles.list).toHaveLength(2);
    await act(async () => cur.removeProfile(named("Gaming"))); await run(1000);
    expect(cur.profiles.list).toHaveLength(1); expect(cur.canUndo).toBe(false);
  });
  it("the tray lists them and switches; paused moves nothing", async () => {
    h.layer = true; await two(); await act(async () => cur.setArrange({ panelArrange: "board" })); await run(4000);
    expect(h.tray.map((p: any) => [p.name, p.active])).toEqual([["Main", false], ["Gaming", true]]);
    await act(async () => cur.setPaused(true)); const before = pos();
    await act(async () => h.pick("main")); await run(4000);
    expect(cur.profiles.active).toBe("main"); expect(pos()).toBe(before);
    await act(async () => cur.setPaused(false)); await run(4000); expect(pos()).not.toBe(before); expect(oop()).toBe(0);
  });
  it("a tray click while icons are moving is done afterwards", async () => {
    h.layer = true; await two(); await act(async () => cur.setArrange({ panelArrange: "board" })); await run(4000);
    const orig = h.adapter.setPositions.bind(h.adapter);
    h.adapter.setPositions = async (m: any) => { await new Promise((r) => setTimeout(r, 2000)); return orig(m); };
    await act(async () => cur.setArrange({ panelArrange: "center" })); await run(500); expect(cur.busy).toBe(true);
    await act(async () => h.pick("main")); expect(cur.profiles.active).not.toBe("main");
    await run(12000); expect(cur.profiles.active).toBe("main"); expect(cur.opts.panelArrange).toBe("stack"); expect(oop()).toBe(0);
  });
  it("survives a damaged list in the file", async () => {
    const load = h.load; h.load = async () => ({ ...(await load()), prefs: { consent: true, paused: false, profiles: { active: "x", list: [null, { id: "bad", name: "Bad", data: {} }, 5] } } });
    await mount(); await run(4000);
    expect(cur.profiles).toEqual({ active: "x", list: [{ id: "x", name: "Main", data: null }] }); expect(cur.error).toBeNull();
  });
});

describe("everything is optional", () => {
  const last = () => h.scenes.at(-1);
  it("group panels off: no glass, no icon moves, and back again", async () => {
    h.layer = true; await mount(); await run(6000); expect(last().panels.length).toBeGreaterThan(0);
    const at = () => JSON.stringify(raw().items.map((i) => i.position)), before = at();
    await act(async () => cur.setFeature({ groups: false })); await run(4000);
    expect(last().panels).toEqual([]); expect(last().frames).toEqual([]); expect(at()).toBe(before);
    await act(async () => cur.setFeature({ groups: true })); await run(1000);
    expect(last().panels.length).toBeGreaterThan(0); expect(at()).toBe(before);
  });
  it("arranging off: icons stay put, nothing is asked, groups can't be dragged on the desktop", async () => {
    localStorage.clear(); h.layer = true; await mount(); await act(async () => cur.setPaused(true)); await run(2000);
    const at = () => JSON.stringify(raw().items.map((i) => i.position)), before = at();
    await act(async () => cur.setArrange({ panelArrange: "board" })); await run(6000);
    addFile("new.pdf", 3613, 1907); await run(6000);
    expect(JSON.stringify(raw().items.slice(0, -1).map((i) => i.position))).toBe(before);
    expect(cur.askConsent).toBe(false); expect(last().frames).toEqual([]);
    await act(async () => cur.openEdit()); expect(cur.error).toContain("nothing to edit");
  });
  it("widgets off hides them but keeps them; adding one shows them", async () => {
    h.layer = true; await mount(); await run(5000); await act(async () => { cur.addWidget("clock"); }); await run(2000);
    expect(last().widgets).toHaveLength(1);
    await act(async () => cur.setFeature({ widgets: false })); await run(2000);
    expect(last().widgets).toEqual([]); expect(last().frames.some((f: any) => f.sizes)).toBe(false); expect(cur.widgets).toHaveLength(1); expect(oop()).toBe(0);
    await act(async () => { cur.addWidget("calendar"); }); await run(2000); expect(last().widgets).toHaveLength(2);
  });
  it("comes back from the settings file; old files have everything on", async () => {
    h.layer = true; h.keys = []; await mount(); await run(4000); expect(cur.features).toEqual({ groups: true, widgets: true }); expect(h.keys).toEqual([]);
    await act(async () => { cur.setFeature({ groups: false }); }); await run(1000); expect(h.keys).toEqual([]); // Ctrl+Alt+E is gone: never registered
    const file = h.saved.at(-1); await act(async () => root.unmount()); h.load = async () => file; h.keys = [];
    await mount(); await run(4000);
    expect(cur.features).toEqual({ groups: false, widgets: true }); expect(h.keys).toEqual([]);
  });
  it("the Ctrl+Alt+E choice comes back from the settings file", async () => {
    h.layer = true; h.keys = []; await mount(); await run(4000);
    await act(async () => { cur.setShortcut(true); }); await run(1000); expect(cur.shortcut).toBe(true);
    const file = h.saved.at(-1); expect(file.prefs.shortcut).toBe(true);
    await act(async () => root.unmount()); h.load = async () => file; h.keys = [];
    await mount(); await run(4000);
    expect(cur.shortcut).toBe(true); expect(h.keys).toContain(true);
  });
  it("each profile keeps its own", async () => {
    await mount(); await run(4000); await act(async () => cur.addProfile("Gaming")); await act(async () => cur.setFeature({ groups: false })); await run(1000);
    await act(async () => cur.switchProfile("main")); await run(4000); expect(cur.features.groups).toBe(true);
    await act(async () => cur.switchProfile(cur.profiles.list.find((p) => p.name === "Gaming")!.id)); await run(4000); expect(cur.features.groups).toBe(false);
  });
});

describe("desktop layer", () => {
  it("is made again when the resolution changes, and only then", async () => {
    h.layer = true; await mount(); await run(6000); expect(h.shows).toHaveLength(1);
    const m = (raw() as any).monitors[0]; m.bounds = { ...m.bounds, w: 2560, h: 1440 }; m.work = { ...m.work, w: 2560, h: 1390 };
    await run(8000); expect(h.shows).toHaveLength(2); expect(h.shows[1]).toMatchObject({ w: 2560, h: 1440 });
    await run(8000); expect(h.shows).toHaveLength(2);
  });
  it("keeps each group's own style after Explorer restarts", async () => {
    h.layer = true; await mount(); await run(4000); const id = cur.workspace!.groups[0].id;
    await act(async () => cur.setGroupStyle(id, { opacity: 0.11 })); await run(500);
    await act(async () => h.restored());
    expect(h.scenes.at(-1).panels.find((p: any) => p.groupId === id).style.opacity).toBe(0.11);
  });
});

describe("first run keeps the original desktop", () => {
  it("saves it before anything moves, and Restore puts every icon and the icon settings back", async () => {
    const before = structuredClone(raw().items.map((i) => i.position));
    raw().view.autoArrange = false;
    await mount(); await run(4000);
    expect(oop()).toBe(0); // arranged
    const orig = (await h.store.list()).find((x: any) => x.kind === "original");
    expect(orig).toBeDefined();
    expect(Object.values(orig.positions)).toEqual(before);
    expect(raw().items.map((i) => i.position)).not.toEqual(before);
    await act(async () => { await cur.restoreOriginal(); }); await run(2000);
    expect(raw().items.map((i) => i.position)).toEqual(before);
    expect(cur.paused).toBe(true);
    expect(h.flags[h.flags.length - 1]).toEqual([false, orig.view.snapToGrid]);
  });
  it("saves it only once", async () => {
    await mount(); await run(4000);
    await act(async () => root.unmount()); await mount(); await run(4000);
    expect((await h.store.list()).filter((x: any) => x.kind === "original")).toHaveLength(1);
  });
});

describe("smart groups (live)", () => {
  const addLink = (name: string, x = 3613, y = 1907) => raw().items.push({ ...raw().items[10], id: "c:\\users\\demo\\desktop\\" + name.toLowerCase() + ".lnk", name, kind: "shortcut", ext: "lnk", parsingPath: "C:\\Users\\Demo\\Desktop\\" + name + ".lnk", position: { x, y } });
  const frames = () => Object.fromEntries(cur.layout!.frames.map((f) => [f.groupId, f.cells]));
  it("a new game joins Games without an Undo step; no other group or icon moves", async () => {
    await mount(); await run(4000);
    const before = frames(), at = { ...cur.layout!.placements };
    addLink("Valorant"); await run(8000);
    const id = raw().items[raw().items.length - 1].id;
    expect(cur.workspace!.assignments[id]).toBe("games");
    expect(cur.workspace!.incoming).toBeUndefined();
    expect(cur.canUndo).toBe(false); expect(oop()).toBe(0);
    for (const [g, c] of Object.entries(before)) if (g !== "games") expect(frames()[g]).toEqual(c);
    for (const [k, c] of Object.entries(at)) if (cur.workspace!.assignments[k] !== "games") expect(cur.layout!.placements[k]).toEqual(c);
  });
  it("Games off: nothing moves, new games go to Unsorted, which shows up; on again leaves them there", async () => {
    await mount(); await run(4000);
    const at = { ...cur.layout!.placements };
    await act(async () => cur.setGroupSmart("games", false)); await run(3000);
    expect(cur.layout!.placements).toEqual(at); expect(oop()).toBe(0);
    addLink("Fortnite"); await run(8000);
    const id = raw().items[raw().items.length - 1].id;
    expect(cur.workspace!.assignments[id]).toBe(UNSORTED.id);
    expect(cur.layout!.frames.some((f) => f.groupId === UNSORTED.id)).toBe(true);
    await act(async () => cur.setGroupSmart("games", true)); await run(3000);
    expect(cur.workspace!.assignments[id]).toBe(UNSORTED.id);
  });
  it("an older settings file keeps every group and icon; icons made while the app was closed are sorted at start", async () => {
    const s = stateFromScan(structuredClone(singleMonitor4k), "explorer");
    const old = suggestWorkspace(s.items);
    const legacy = { assignments: old.assignments, groups: old.groups.filter((g) => g.id !== "apps").map(({ auto: _a, categories: _c, ...g }) => (g.id === "games" ? { ...g, name: "My games" } : g)) };
    h.load = async () => ({ workspace: structuredClone(legacy), baseline: null, opts: null });
    addLink("Minecraft");
    await mount(); await run(6000);
    const ws = cur.workspace!;
    expect(ws.smart).toBe(1);
    for (const [k, g] of Object.entries(legacy.assignments)) expect(ws.assignments[k]).toBe(g);
    expect(ws.groups.map((g) => [g.id, g.name])).toEqual(legacy.groups.map((g) => [g.id, g.name]));
    expect(ws.assignments[raw().items[raw().items.length - 1].id]).toBe("games");
    expect(oop()).toBe(0);
  });
  it("a manual move survives a restart and a deleted group is not made again", async () => {
    await mount(); await run(4000);
    const steam = raw().items.find((i) => i.name === "Steam")!;
    await act(async () => cur.assignItem(steam.id, UNSORTED.id)); await run(3000);
    await act(async () => cur.removeGroup("games")); await run(3000);
    const saved = h.saved[h.saved.length - 1].workspace;
    await act(async () => root.unmount());
    h.load = async () => ({ workspace: structuredClone(saved), baseline: null, opts: null });
    addLink("Valorant");
    await mount(); await run(6000);
    expect(cur.workspace!.assignments[steam.id]).toBe(UNSORTED.id);
    expect(cur.workspace!.manual?.[steam.id]).toBe(true);
    expect(cur.workspace!.groups.some((g) => g.id === "games")).toBe(false);
    expect(cur.workspace!.assignments[raw().items[raw().items.length - 1].id]).toBe(UNSORTED.id);
  });
});
