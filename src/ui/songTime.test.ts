import { describe, expect, it } from "vitest";
import { songTime } from "./IslandView";

describe("songTime", () => {
  it("minutes and seconds, hours only when there are some", () => {
    expect(songTime(0)).toBe("0:00");
    expect(songTime(187.9)).toBe("3:07");
    expect(songTime(3727)).toBe("1:02:07");
    expect(songTime(-4)).toBe("0:00");
  });
});
