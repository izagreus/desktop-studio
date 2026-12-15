import { describe, expect, it } from "vitest";
import { clampFit } from "./widgetFit";

describe("clampFit", () => {
  it("a widget nearly full keeps its whole glass", () => {
    expect(clampFit(1.4)).toBe(1);
    expect(clampFit(0.98)).toBe(1);
  });
  it("one with little in it gets a glass only as tall as its content", () => {
    expect(clampFit(0.42)).toBe(0.42);
  });
  it("never thinner than a fifth, and nothing odd gets through", () => {
    expect(clampFit(0.05)).toBe(0.2);
    expect(clampFit(Number.NaN)).toBe(1);
    expect(clampFit(Infinity)).toBe(1);
  });
});
