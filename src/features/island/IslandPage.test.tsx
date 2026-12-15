// @vitest-environment jsdom
// The Notch & Island page's example states: all ten from Prototype B, drawn by the real notch component with the
// notch's own info and sample readings, never the PC's real state (no microphone, volume, media session or timer is
// read or started, no command is sent).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  // jsdom has no ResizeObserver (the Live Preview measures its stage with one).
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const platform = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../../ui/NotchPanel", () => ({ NotchPanel: () => null }));
vi.mock("../wallpapers/useHeroShot", () => ({ useHeroShot: () => null }));
vi.mock("../../platform/api", () => new Proxy({}, { get: () => { platform.calls++; return () => Promise.resolve(null); } }));
// The notch's real data source must never be used by the preview.
vi.mock("../../platform/island", async (orig) => {
  const real = await orig<typeof import("../../platform/island")>();
  return { ...real, island: new Proxy({}, { get: () => { platform.calls++; return () => Promise.resolve(null); } }) };
});

import { StudioCtx } from "../../app/context";
import { PageStateProvider } from "../../app/pageState";
import IslandPage from "./IslandPage";
import { DEMOS } from "./demos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Notch & Island example states", () => {
  it("has the ten states of Prototype B", () => {
    expect(DEMOS.map((d) => d.id)).toEqual(["idle", "music", "media", "volume", "mic", "camera", "lang", "caps", "timer", "weather"]);
  });

  it("draws each state with the real notch in the preview only, never touching the PC", async () => {
    const look = { color: "#000", text: "#fff", opacity: 1, glass: false, clear: false };
    const islandInfo = { mode: "island", look, lang: "en", hour12: false };
    const s = { islandMode: "island", islandLook: look, islandInfo, isLive: false, wallpaper: null, weActive: false };
    const value = { s, up: {}, nav: { page: "island", go: vi.fn(), back: vi.fn(), canBack: false, target: null, consumeTarget: vi.fn() },
      ui: { confirm: vi.fn(), note: vi.fn(), menuAt: vi.fn(), menuUnder: vi.fn() } } as never;
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    await act(async () => root.render(<StudioCtx.Provider value={value}><PageStateProvider><IslandPage /></PageStateProvider></StudioCtx.Provider>));
    const chips = [...el.querySelectorAll<HTMLButtonElement>(".is-demos [role=radio]")];
    expect(chips).toHaveLength(10);
    for (const [i, c] of chips.entries()) {
      await act(async () => c.click());
      expect(el.querySelector(".is-pv")?.getAttribute("data-demo")).toBe(DEMOS[i].id);
      expect(c.getAttribute("aria-checked")).toBe("true");
      expect(el.querySelector(".lp-title")?.textContent).toBe(i === 0 ? "Preview" : "Example");
      expect(el.querySelector(".isl.island")).not.toBeNull(); // the real notch component, in island mode
      // Only "Media controls" shows it open.
      expect(!!el.querySelector(".isl.open")).toBe(DEMOS[i].id === "media");
    }
    // The preview is a picture: nothing in it takes a click.
    expect(el.querySelector(".is-pv")?.hasAttribute("inert")).toBe(true);
    expect(platform.calls).toBe(0);
    await act(async () => root.unmount());
    el.remove();
  });
});
