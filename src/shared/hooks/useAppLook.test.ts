// The studio window's own look is a UI-only preference: kept in localStorage, never in the layout/settings file.
import { beforeEach, describe, expect, it } from "vitest";
import { setAppMode, setMotion, storedMode, storedMotion } from "./useAppLook";

const m = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(),
} });

describe("app look preferences", () => {
  beforeEach(() => m.clear());
  it("follows Windows until a choice is made; unknown values fall back", () => {
    expect(storedMode()).toBe("system"); expect(storedMotion()).toBe(true);
    m.set("desktop-studio.app-mode", "purple"); expect(storedMode()).toBe("system");
  });
  it("is stored under its own keys only", () => {
    setAppMode("light"); setMotion(false);
    expect(storedMode()).toBe("light"); expect(storedMotion()).toBe(false);
    expect([...m.keys()].sort()).toEqual(["desktop-studio.app-mode", "desktop-studio.motion"]);
  });
});
