// @vitest-environment jsdom
// The Notch & Island page's example states: all ten from Prototype B, drawn from fixed sample text, never the PC's
// real state (no microphone, volume, media session or timer is read or started), and one minute clock while shown.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const platform = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../../ui/NotchPanel", () => ({ NotchPanel: () => null }));
vi.mock("../wallpapers/useHeroShot", () => ({ useHeroShot: () => null }));
vi.mock("../../platform/api", () => new Proxy({}, { get: () => { platform.calls++; return () => Promise.resolve(null); } }));

import { StudioCtx } from "../../app/context";
import { PageStateProvider } from "../../app/pageState";
import IslandPage from "./IslandPage";
import { DEMOS } from "./demos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Notch & Island example states", () => {
  it("has the ten states of Prototype B", () => {
    expect(DEMOS.map((d) => d.id)).toEqual(["idle", "music", "media", "volume", "mic", "camera", "lang", "caps", "timer", "weather"]);
  });

  it("shows each state in the preview only, with one clock timer that stops when the page goes", async () => {
    const setInterval = vi.spyOn(window, "setInterval");
    const clearInterval = vi.spyOn(window, "clearInterval");
    const s = { islandMode: "island", islandLook: { color: "#000", text: "#fff", opacity: 1, glass: false, clear: false }, isLive: false, wallpaper: null, weActive: false };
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
      expect(el.querySelector(".is-shape")?.getAttribute("data-demo")).toBe(DEMOS[i].id);
      expect(c.getAttribute("aria-checked")).toBe("true");
      expect(el.querySelector(".wg-prev-tag")?.textContent).toBe(i === 0 ? "Preview" : "Example");
    }
    expect(el.querySelector(".is-shape.is-tall")).toBeNull(); // weather is last; only media is the tall one
    await act(async () => chips[2].click());
    expect(el.querySelector(".is-shape.is-tall .is-ctl")).not.toBeNull();
    expect(setInterval).toHaveBeenCalledTimes(1);
    expect(platform.calls).toBe(0);
    await act(async () => root.unmount());
    expect(clearInterval).toHaveBeenCalled();
    el.remove();
  });
});
