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
  return { adapter: null as any, store: null as any, load: null as any, saved: [] as any[], layer: false, scenes: [] as any[] };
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
}));
vi.mock("../platform/desktopLayer", () => {
  const off = async () => () => {};
  return { desktopLayer: { available: () => h.layer, show: async () => {}, hide: async () => {}, update: async (s: any) => { h.scenes.push(s); }, closeEdit: async () => {}, openEdit: async () => {}, onEdit: off, onEditToggle: off, onEditState: off, onRestored: off, onFailed: off } };
});
import { useStudio } from "./useStudio";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let cur: ReturnType<typeof useStudio>; let errors: string[] = []; let root: Root;
function Probe() { cur = useStudio(); if (cur.error && errors[errors.length - 1] !== cur.error) errors.push(cur.error); return null; }
const run = async (ms: number) => { for (let t = 0; t < ms; t += 250) await act(async () => { await vi.advanceTimersByTimeAsync(250); }); };
const mount = async () => { root = createRoot(document.createElement("div")); await act(async () => { root.render(<Probe />); }); };
const raw = () => h.adapter.state as { items: DesktopItem[]; view: any };
const addFile = (name: string, x: number, y: number) => raw().items.push({ ...raw().items[10], id: "c:\\users\\demo\\desktop\\" + name.toLowerCase(), name, parsingPath: "C:\\Users\\Demo\\Desktop\\" + name, position: { x, y } });
const oop = () => cur.outOfPlace;

beforeEach(() => {
  vi.useFakeTimers(); errors = []; h.saved = []; h.scenes = []; h.layer = false;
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
    expect(h.saved.at(-1).prefs).toEqual({ consent: true, paused: false });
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
