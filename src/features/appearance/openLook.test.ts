// "Its own look" always opens the Appearance page scoped to the one group or widget it was chosen for.
import { describe, expect, it, vi } from "vitest";
import { openOwnLook } from "./openLook";

const SOURCES = import.meta.glob(["../*/*.tsx", "!../*/*.test.tsx"], { query: "?raw", import: "default", eager: true });

describe("openOwnLook", () => {
  it("writes the scope before opening the per-group tab", () => {
    const write = vi.fn(), go = vi.fn();
    openOwnLook(write, go, "g-games");
    expect(write.mock.calls).toEqual([["appearance", "tab", "groups"], ["appearance", "scope", "g-games"]]);
    expect(go).toHaveBeenCalledWith("appearance", "look-groups");
  });
  it("is the only way pages open the per-group tab (none opens it with the scope picked last)", () => {
    const bad = Object.entries(SOURCES).filter(([, src]) => /write\("appearance", "tab", "groups"\)/.test(src)).map(([f]) => f);
    expect(bad).toEqual([]);
    const desktop = Object.entries(SOURCES).find(([f]) => f.endsWith("/DesktopPage.tsx"))![1];
    expect(desktop).toMatch(/"Its own look"\).*openOwnLook\(write, nav\.go, g\.id\)/);
  });
});
