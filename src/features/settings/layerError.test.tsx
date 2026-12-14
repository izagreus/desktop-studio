// @vitest-environment jsdom
// When the live layer fails, Settings says why (the old settings panel did; the first navigation-first build lost it).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  // Recent Node versions hide jsdom's localStorage, so a small stand-in is used.
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
vi.mock("../../platform/api", () => ({ appVersion: async () => "0.0.0" }));
vi.mock("../../platform/tools", () => ({ tools: { available: () => false } }));

import { StudioCtx } from "../../app/context";
import { PageStateProvider } from "../../app/pageState";
import SettingsPage from "./SettingsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ERR = "The live panels could not come back after Explorer restarted (test). Switch them on again in Settings.";

async function render(widgetError: string | null) {
  // Only what the Settings page reads; anything else is off or absent (browser-like, not live).
  const s = new Proxy({ widgetError, langPref: "auto", autostart: null, isLive: false, theme: "blue" } as Record<string, unknown>,
    { get: (o, k) => (k in o ? o[k as string] : undefined) });
  const value = { s, up: { available: false }, nav: { page: "settings", go: vi.fn(), back: vi.fn(), canBack: false, target: null, consumeTarget: vi.fn() },
    ui: { confirm: vi.fn(), note: vi.fn(), menuAt: vi.fn(), menuUnder: vi.fn() } } as never;
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<StudioCtx.Provider value={value}><PageStateProvider><SettingsPage /></PageStateProvider></StudioCtx.Provider>));
  await act(async () => { await Promise.resolve(); }); // the version number arrives a moment later
  const open = async (label: string) => {
    const b = [...el.querySelectorAll<HTMLButtonElement>(".st-cat")].find((x) => x.textContent === label)!;
    await act(async () => b.click());
  };
  return { el, open, done: () => { root.unmount(); el.remove(); } };
}

describe("live layer error in Settings", () => {
  it("shows why the live layer is off in Performance and Desktop Integration", async () => {
    const r = await render(ERR);
    await r.open("Performance");
    expect(r.el.querySelector(".ds-callout.danger")?.textContent).toContain("could not come back after Explorer restarted");
    await r.open("Desktop Integration");
    expect(r.el.querySelector(".ds-callout.danger")?.textContent).toContain("could not come back");
    await r.open("General");
    expect(r.el.querySelector(".ds-callout.danger")).toBeNull();
    r.done();
  });
  it("shows nothing when the layer works", async () => {
    const r = await render(null);
    await r.open("Performance");
    expect(r.el.querySelector(".ds-callout.danger")).toBeNull();
    r.done();
  });
});
