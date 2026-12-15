import { describe, expect, it } from "vitest";
import { previewBox } from "./widgets";

describe("previewBox", () => {
  it("keeps the desktop proportions of a widget", () => {
    const b = previewBox({ kind: "folder", size: "m" });
    expect(b.w / b.h).toBeCloseTo((4 * 76) / (4 * 96), 2);
  });
  it("draws a folded folder as one row, not as a full-height box", () => {
    const open = previewBox({ kind: "folder", size: "m" }), bar = previewBox({ kind: "folder", size: "m", collapsed: true });
    expect(bar.h).toBe(96);
    expect(bar.h).toBeLessThan(open.h / 2); // the open one is scaled down to fit, the bar is not
  });
  it("never grows past the preview area", () => {
    for (const kind of ["clock", "calendar", "weather", "folder", "note", "usage", "specs", "mixer"] as const)
      for (const size of ["s", "m", "l"] as const) {
        const b = previewBox({ kind, size });
        expect(b.w).toBeLessThanOrEqual(520);
        expect(b.h).toBeLessThanOrEqual(280);
      }
  });
});
