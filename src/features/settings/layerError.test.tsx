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
vi.mock("../../platform/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { StudioCtx } from "../../app/context";
import { PageStateProvider } from "../../app/pageState";
import SettingsPage from "./SettingsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import type { LayerError } from "../layer/layerError";
const ERR: LayerError = { kind: "lost", detail: "test" };

async function render(widgetError: LayerError | null, setWidgetsOn = vi.fn()) {
  // Only what the Settings page reads; anything else is off or absent (browser-like, not live).
  const s = new Proxy({ widgetError, setWidgetsOn, langPref: "auto", autostart: null, isLive: false, theme: "blue" } as Record<string, unknown>,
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
    expect(r.el.querySelector(".ds-callout.danger")?.textContent).toContain("stopped after Explorer restarted (test)");
    await r.open("Desktop Integration");
    expect(r.el.querySelector(".ds-callout.danger")?.textContent).toContain("Try again");
    await r.open("General");
    expect(r.el.querySelector(".ds-callout.danger")).toBeNull();
    r.done();
  });
  it("Try again starts the layer again", async () => {
    const setWidgetsOn = vi.fn();
    const r = await render({ kind: "unsupported", detail: "0x80004005" }, setWidgetsOn);
    await r.open("Performance");
    expect(r.el.querySelector("[data-test=layer-error]")?.textContent).toContain("could not start on this Windows build (0x80004005)");
    const retry = [...r.el.querySelectorAll<HTMLButtonElement>(".ds-callout.danger button")].find((b) => b.textContent === "Try again")!;
    await act(async () => retry.click());
    expect(setWidgetsOn).toHaveBeenCalledWith(true);
    r.done();
  });
  it("shows nothing when the layer works", async () => {
    const r = await render(null);
    await r.open("Performance");
    expect(r.el.querySelector(".ds-callout.danger")).toBeNull();
    r.done();
  });
});
