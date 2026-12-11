import { describe, expect, it } from "vitest";
import { nextWallpaper, SCENES, wallTurn } from "./wallpapers";

describe("wallpaper rotation", () => {
  it("a new day each day, a new week on Monday", () => {
    const sun = new Date(2026, 11, 13, 23, 0), mon = new Date(2026, 11, 14, 0, 30), tue = new Date(2026, 11, 15, 12, 0);
    expect(wallTurn("day", mon)).toBe(wallTurn("day", sun) + 1);
    expect(wallTurn("week", mon)).toBe(wallTurn("week", sun) + 1);
    expect(wallTurn("week", tue)).toBe(wallTurn("week", mon));
  });

  it("goes to the next scene and keeps moving or still", () => {
    const last = { type: "scene" as const, id: SCENES[SCENES.length - 1].id, moving: false, height: 0 as const };
    expect(nextWallpaper(last)).toEqual({ ...last, id: SCENES[0].id });
  });

  it("goes through the user's own files, and leaves other files alone", () => {
    const files = [{ path: "a.jpg", name: "a", video: false, bytes: 1, folder: true }, { path: "b.mp4", name: "b", video: true, bytes: 1, folder: true }];
    expect(nextWallpaper({ type: "file", path: "a.jpg", video: false, fit: "cover" }, files)).toEqual({ type: "file", path: "b.mp4", video: true, fit: "cover" });
    const other = { type: "file" as const, path: "x.jpg", video: false, fit: "cover" as const };
    expect(nextWallpaper(other, files)).toBe(other);
    expect(nextWallpaper(null)).toBeNull();
  });
});
