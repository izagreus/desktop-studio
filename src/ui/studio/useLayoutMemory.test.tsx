// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { displaySignature } from "../../core/displayConfig";
import { monitorGrid } from "../../core/grid";
import { EMPTY_MEMORY, type LayoutMemory } from "../../core/layoutMemory";
import { stateFromScan } from "../../core/scan";
import type { DesktopState, Workspace } from "../../core/types";
import { realScale125, realScale150 } from "../../fixtures/realScale";
import { useLayoutMemory } from "./useLayoutMemory";

const saved: LayoutMemory[] = [];
let stored: LayoutMemory = structuredClone(EMPTY_MEMORY);
vi.mock("../../platform/display", () => ({
  displayApi: {
    load: async () => ({ memory: structuredClone(stored), writable: true }),
    save: async (m: LayoutMemory) => { saved.push(structuredClone(m)); },
    onChange: async () => () => {},
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const s150 = stateFromScan(realScale150, "fixture"), s125 = stateFromScan(realScale125, "fixture");
const WS: Workspace = { groups: [{ id: "g", name: "G", color: "#fff", order: 0, itemOrder: [], pin: { col: 30, row: 2 } }], widgets: [], assignments: {} };

type Out = ReturnType<typeof useLayoutMemory> & { ws: Workspace | null; setState: (s: DesktopState) => void; setOverflow: (n: number) => void };
let out: Out;
let root: Root | null = null;
function Probe({ initial, settling }: { initial: DesktopState; settling: { current: boolean } }) {
  const [state, setState] = useState(initial);
  const [ws, setWs] = useState<Workspace | null>(WS);
  const [overflow, setOverflow] = useState(0);
  const grid = monitorGrid(state, state.monitors[0]);
  const r = useLayoutMemory({ enabled: true, state, workspace: ws, setWorkspace: setWs, profile: "main", grid, panelWidth: 3, overflow, settling });
  out = { ...r, ws, setState, setOverflow };
  return null;
}
async function mount(initial: DesktopState, settling = { current: false }) {
  const el = document.createElement("div");
  root = createRoot(el);
  await act(async () => { root!.render(<Probe initial={initial} settling={settling} />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
afterEach(() => { act(() => root?.unmount()); root = null; saved.length = 0; stored = structuredClone(EMPTY_MEMORY); });

describe("layout memory in the app", () => {
  it("is ready once the memory is matched to the display; nothing arranges before that", async () => {
    await mount(s150);
    expect(out.ready).toBe(true);
    expect(out.hold).toBe(false);
  });
  it("a restart on another display brings back that display's own arrangement", async () => {
    const grid = monitorGrid(s125, s125.monitors[0]);
    stored = {
      version: 1, current: { main: displaySignature(s150) },
      entries: [
        { profile: "main", signature: displaySignature(s150), label: "", savedAt: "t", arrangement: { grid: { cols: 34, rows: 16 }, groups: { g: { col: 30, row: 2 } }, widgets: {} } },
        { profile: "main", signature: displaySignature(s125), label: "", savedAt: "t", arrangement: { grid: { cols: grid.cols, rows: grid.rows }, groups: { g: { col: 7, row: 7 } }, widgets: {} } },
      ],
    };
    await mount(s125);
    expect(out.ws!.groups[0].pin).toEqual({ col: 7, row: 7 });
  });
  it("holds instead of moving icons when the new display has less room; Arrange releases it", async () => {
    await mount(s150);
    await act(async () => { out.setOverflow(0); });
    // The display changes and the new layout leaves two groups out.
    await act(async () => { out.setState(s125); out.setOverflow(2); });
    expect(out.hold).toBe(true);
    await act(async () => { out.release(); });
    expect(out.hold).toBe(false);
  });
  it("remembers nothing while the display is settling", async () => {
    const settling = { current: true };
    await mount(s150, settling);
    expect(out.ready).toBe(false);
    await act(async () => { await new Promise((r) => setTimeout(r, 1700)); });
    expect(saved).toHaveLength(0);
  });
});
