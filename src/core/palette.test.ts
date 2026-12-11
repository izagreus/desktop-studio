import { describe, expect, it } from "vitest";
import { darkTint, paletteFromPixels } from "./palette";

const px = (...cols: [number, number, number, number][]) => cols.flatMap(([r, g, b, n]) => Array.from({ length: n }, () => [r, g, b, 255]).flat());

describe("paletteFromPixels", () => {
  it("finds the main colours, strongest first", () => {
    const p = paletteFromPixels(px([200, 40, 40, 60], [40, 60, 220, 30], [10, 10, 10, 200]));
    expect(p).toHaveLength(2);
    expect(parseInt(p[0].slice(1, 3), 16)).toBeGreaterThan(parseInt(p[0].slice(5, 7), 16)); // red first
    expect(parseInt(p[1].slice(5, 7), 16)).toBeGreaterThan(parseInt(p[1].slice(1, 3), 16)); // then blue
  });
  it("a grey picture has no colours", () => {
    expect(paletteFromPixels(px([120, 120, 120, 50], [0, 0, 0, 50], [255, 255, 255, 50]))).toEqual([]);
  });
  it("darkTint keeps it dark", () => {
    const d = darkTint("#ff8000");
    expect(parseInt(d.slice(1, 3), 16)).toBeLessThan(100);
  });
});
