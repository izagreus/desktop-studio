import { describe, expect, it } from "vitest";
import { WIDGET_SIZES } from "../core/widgets";
import { memText, SAMPLE_USAGE } from "./usage";

describe("PC usage", () => {
  it("shows memory in MB, then GB", () => {
    expect(memText(310)).toBe("310 MB");
    expect(memText(1840)).toBe("1.8 GB");
  });
  it("has a size for every widget size", () => {
    expect(Object.keys(WIDGET_SIZES.usage)).toEqual(["s", "m", "l"]);
  });
  it("the preview sample lists the busiest app first", () => {
    const cpu = SAMPLE_USAGE.apps.map((a) => a.cpu);
    expect([...cpu].sort((a, b) => b - a)).toEqual(cpu);
  });
});

import { usageShows } from "../core/widgets";
describe("what a PC usage widget shows", () => {
  it("defaults by size, own choice wins", () => {
    expect(usageShows({ size: "m" }, "cpu")).toBe(true);
    expect(usageShows({ size: "m" }, "graph")).toBe(false);
    expect(usageShows({ size: "l" }, "graph")).toBe(true);
    expect(usageShows({ size: "l" }, "net")).toBe(false);
    expect(usageShows({ size: "l", show: { cpu: false, net: true } }, "cpu")).toBe(false);
    expect(usageShows({ size: "l", show: { net: true } }, "net")).toBe(true);
  });
});
