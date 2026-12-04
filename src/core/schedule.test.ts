import { describe, expect, it } from "vitest";
import { dueProfile, isTime, normalizeProfiles, type Profile } from "./profiles";

const at = (h: number, m: number, day = 4) => new Date(2026, 11, day, h, m, 0, 0).getTime();
const list: Profile[] = [
  { id: "work", name: "Work", data: null, at: "09:00" },
  { id: "home", name: "Home", data: null, at: "17:30" },
  { id: "game", name: "Gaming", data: null },
];

describe("profile switch times", () => {
  it("reads only real times", () => {
    expect(isTime("09:00")).toBe(true);
    expect(isTime("23:59")).toBe(true);
    expect(["24:00", "9:00", "09:60", "", null, "ab:cd"].some(isTime)).toBe(false);
  });

  it("switches once, when the time is passed", () => {
    expect(dueProfile(list, at(8, 59), at(9, 0))).toBe("work");
    expect(dueProfile(list, at(9, 0), at(9, 1))).toBeNull(); // already done: a manual switch afterwards stays
    expect(dueProfile(list, at(17, 0), at(17, 30))).toBe("home");
    expect(dueProfile(list, at(10, 0), at(17, 0))).toBeNull();
  });

  it("after sleep, the last one that came due wins, also across midnight", () => {
    expect(dueProfile(list, at(8, 0), at(18, 0))).toBe("home");
    expect(dueProfile(list, at(18, 0, 3), at(9, 30))).toBe("work");
    expect(dueProfile(list, at(18, 0, 3), at(8, 0))).toBeNull();
  });

  it("keeps the time through the settings file and drops broken ones", () => {
    const p = normalizeProfiles({ active: "work", list: [{ id: "work", name: "Work", at: "09:00" }, { id: "home", name: "Home", at: "25:00", data: { workspace: { groups: [], assignments: {} }, opts: {}, island: "off", wallpaper: null } }] });
    expect(p.list[0].at).toBe("09:00");
    expect(p.list[1].at).toBeUndefined();
  });
});
