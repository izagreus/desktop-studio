// @vitest-environment jsdom
// Settings search in the real page: the terms people type (English and Arabic, synonyms and option values) find
// something, results are counted with the right plural, Esc clears the search, and a hit opens its place.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
vi.mock("../../platform/api", () => ({ appVersion: async () => "0.0.0" }));
vi.mock("../../platform/tools", () => ({ tools: { available: () => false } }));

import { StudioCtx } from "../../app/context";
import { PageStateProvider } from "../../app/pageState";
import { setLang } from "../../core/i18n";
import SettingsPage, { resultsText } from "./SettingsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render() {
  const s = new Proxy({ langPref: "auto", autostart: false, isLive: false, theme: "blue" } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : undefined) });
  const go = vi.fn();
  const value = { s, up: { available: false }, nav: { page: "settings", go, back: vi.fn(), canBack: false, target: null, consumeTarget: vi.fn() },
    ui: { confirm: vi.fn(), note: vi.fn(), menuAt: vi.fn(), menuUnder: vi.fn() } } as never;
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<StudioCtx.Provider value={value}><PageStateProvider><SettingsPage /></PageStateProvider></StudioCtx.Provider>));
  const input = el.querySelector<HTMLInputElement>("[data-test=settings-search]")!;
  const type = async (v: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { set.call(input, v); input.dispatchEvent(new Event("input", { bubbles: true })); });
  };
  const hits = () => [...el.querySelectorAll(".st-hit .name")].map((x) => x.textContent ?? "");
  return { el, input, type, hits, go, done: () => { root.unmount(); el.remove(); } };
}

afterEach(() => setLang("en", false));

describe("Settings search, in the page", () => {
  it("finds every term from the checklist in English", async () => {
    const r = await render();
    const want: Record<string, RegExp> = {
      Startup: /Start with Windows/i, Dark: /theme|mode|appearance/i, Light: /theme|mode|appearance/i, Tray: /tray|clock/i, Island: /island|notch/i,
      Wallpaper: /wallpaper/i, Reset: /reset/i, Restore: /restore|recovery/i, Gaming: /profile/i, Performance: /performance/i,
    };
    for (const [term, re] of Object.entries(want)) {
      await r.type(term);
      expect(r.hits().length, term).toBeGreaterThan(0);
      expect(r.hits().some((h) => re.test(h)), `${term}: ${r.hits().slice(0, 5).join(" | ")}`).toBe(true);
    }
    r.done();
  });

  it("finds the Arabic terms with the app in Arabic", async () => {
    setLang("ar", false);
    const r = await render();
    for (const term of ["تشغيل تلقائي", "الوضع الداكن", "الخلفيات", "الجزيرة", "استعادة"]) {
      await r.type(term);
      expect(r.hits().length, term).toBeGreaterThan(0);
    }
    r.done();
  });

  it("Esc clears the search and shows the sections again", async () => {
    const r = await render();
    await r.type("tray");
    expect(r.el.querySelector(".st-results")).not.toBeNull();
    await act(async () => r.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(r.input.value).toBe("");
    expect(r.el.querySelector(".st-results")).toBeNull();
    r.done();
  });

  it("Enter on a feature hit opens its page at the place", async () => {
    const r = await render();
    await r.type("gaming");
    await act(async () => r.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(r.go).toHaveBeenCalledWith("profiles", "profiles-list");
    r.done();
  });

  it("counts results with the right plural", () => {
    expect(resultsText(1)).toBe("1 result");
    expect(resultsText(5)).toBe("5 results");
    setLang("ar", false);
    expect(resultsText(0)).toBe("لا توجد نتائج");
    expect(resultsText(2)).toBe("نتيجتان");
    expect(resultsText(5)).toBe("5 نتائج");
    expect(resultsText(12)).toBe("12 نتيجة");
  });
});
