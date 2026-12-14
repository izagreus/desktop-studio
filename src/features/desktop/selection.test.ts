import { describe, expect, it } from "vitest";
import { clampZoom, toggleItem, ZOOM_MAX, ZOOM_MIN, type Sel } from "./selection";

describe("desktop zoom", () => {
  it("stays between fit and 3x", () => {
    expect(clampZoom(0.2)).toBe(ZOOM_MIN); expect(clampZoom(9)).toBe(ZOOM_MAX); expect(clampZoom(1.5)).toBe(1.5);
  });
  it("steps in and out land back on 100%", () => {
    let z = 1; for (let i = 0; i < 5; i++) z = clampZoom(z + 0.25); for (let i = 0; i < 5; i++) z = clampZoom(z - 0.25);
    expect(z).toBe(1);
    let y = 1; for (let i = 0; i < 7; i++) y = clampZoom(y * 1.1); for (let i = 0; i < 7; i++) y = clampZoom(y / 1.1);
    expect(Math.abs(y - 1)).toBeLessThan(0.03);
  });
});

describe("desktop selection", () => {
  it("a plain click selects only that icon; Ctrl adds and removes", () => {
    let s: Sel = { kind: "group", id: "g" };
    s = toggleItem(s, "a", true); expect(s).toEqual({ kind: "items", ids: ["a"] });
    s = toggleItem(s, "b", true); expect(s).toEqual({ kind: "items", ids: ["a", "b"] });
    s = toggleItem(s, "a", true); expect(s).toEqual({ kind: "items", ids: ["b"] });
    s = toggleItem(s, "b", true); expect(s).toEqual({ kind: "none" });
    expect(toggleItem({ kind: "items", ids: ["a", "b"] }, "c", false)).toEqual({ kind: "items", ids: ["c"] });
  });
});
