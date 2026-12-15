import { describe, expect, it } from "vitest";
import { scaleOf, stepZoom } from "./preview";

describe("Live Preview zoom", () => {
  it("fit fills the stage, never above 1.5x, and a number is that scale", () => {
    expect(scaleOf("fit", { w: 300, h: 100 }, { w: 624, h: 224 })).toBeCloseTo(1.5); // room for 2x: capped
    expect(scaleOf("fit", { w: 600, h: 400 }, { w: 324, h: 424 })).toBeCloseTo(0.5); // too wide: half
    expect(scaleOf(1, { w: 600, h: 400 }, { w: 100, h: 100 })).toBe(1);
    expect(scaleOf("fit", { w: 0, h: 0 }, { w: 300, h: 300 })).toBe(1); // nothing measured yet
  });
  it("zoom steps go to the next step from the scale shown now, and stop at the ends", () => {
    expect(stepZoom(0.73, 1)).toBe(0.8);
    expect(stepZoom(0.73, -1)).toBe(0.67);
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.5, -1)).toBe(0.5);
  });
});
