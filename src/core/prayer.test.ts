import { describe, expect, it } from "vitest";
import { hhmm, nextPrayer, prayerTimes } from "./prayer";

// Baghdad, 4 December 2026. Times are local to the machine's zone, so they are compared in UTC minutes.
const day = new Date(2026, 11, 4, 12);
const zone = -day.getTimezoneOffset();
const utc = (m: number | undefined) => (m! - zone + 1440) % 1440;

describe("prayer times", () => {
  const t = prayerTimes(day, 33.31, 44.36, "mwl");
  it("are in order through the day", () => {
    const list = [t.fajr, t.sunrise, t.dhuhr, t.asr, t.maghrib, t.isha].map(utc);
    expect([...list].sort((a, b) => a - b)).toEqual(list);
  });
  it("give Baghdad's times within a few minutes (MWL)", () => {
    // Baghdad (UTC+3), 4 Dec: day length ~10h05m at 33.3°N (checked by hand: hour angle 75.5°), noon ~11:53.
    const near = (m: number | undefined, h: number, mm: number) => expect(Math.abs(utc(m) - ((h - 3) * 60 + mm))).toBeLessThanOrEqual(5);
    near(t.fajr, 5, 22); near(t.sunrise, 6, 50); near(t.dhuhr, 11, 53); near(t.asr, 14, 36); near(t.maghrib, 16, 55); near(t.isha, 18, 18);
  });
  it("Jafari maghrib is after sunset, Umm al-Qura isha is 90 minutes after maghrib", () => {
    const j = prayerTimes(day, 33.31, 44.36, "jafari");
    expect(utc(j.maghrib)).toBeGreaterThan(utc(t.maghrib) + 10);
    const k = prayerTimes(day, 33.31, 44.36, "makkah");
    expect(k.isha! - k.maghrib!).toBe(90);
  });
  it("after isha the next is tomorrow's fajr", () => {
    const late = new Date(2026, 11, 4, 23, 50);
    const n = nextPrayer(late, 33.31, 44.36, "mwl");
    expect(n.next?.name).toBe("fajr");
    expect(n.next!.inMinutes).toBeGreaterThan(60);
  });
  it("formats 12 and 24 hour", () => {
    expect(hhmm(17 * 60 + 3, true)).toBe("5:03");
    expect(hhmm(5 * 60 + 3, false)).toBe("05:03");
  });
});
