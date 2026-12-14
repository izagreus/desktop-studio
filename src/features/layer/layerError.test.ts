import { describe, expect, it, vi } from "vitest";

const warn = vi.hoisted(() => vi.fn());
vi.mock("../../platform/log", () => ({ log: { warn, error: vi.fn(), info: vi.fn() } }));
import { layerError, layerErrorKey, layerErrorText } from "./layerError";

describe("live layer errors", () => {
  it("are logged to the diag log when they happen, once per failure", () => {
    const e = layerError("lost", "window gone");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("layer", "lost: window gone");
    expect(layerErrorText(e)).toContain("Explorer restarted (window gone)");
  });
  it("say what still works when the layer cannot start", () => {
    expect(layerErrorText(layerError("unsupported", "E_FAIL"))).toMatch(/drawn into the wallpaper instead/);
  });
  it("the same failure has the same key, so a closed message does not come back", () => {
    expect(layerErrorKey({ kind: "lost", detail: "a" })).toBe(layerErrorKey({ kind: "lost", detail: "a" }));
    expect(layerErrorKey({ kind: "lost", detail: "a" })).not.toBe(layerErrorKey({ kind: "lost", detail: "b" }));
    expect(layerErrorKey(null)).toBe("");
  });
  it("keep long details short", () => {
    expect(layerError("lost", "x".repeat(1000)).detail.length).toBe(300);
  });
});
