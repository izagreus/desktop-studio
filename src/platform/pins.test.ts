import { describe, expect, it } from "vitest";
import { labelOf } from "./pins";

describe("pinned widget windows", () => {
  it("name windows the same way as pins.rs", () => {
    expect(labelOf("widget-12ab")).toBe("pin-widget-12ab");
    expect(labelOf("w:1 2")).toBe("pin-w_1_2");
  });
});
