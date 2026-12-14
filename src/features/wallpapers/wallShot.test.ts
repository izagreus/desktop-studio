// The Wallpapers hero is never empty when there is something to show (Wallpaper Engine, a video, a picture, a scene).
import { describe, expect, it } from "vitest";
import { heroShot } from "./wallShot";

describe("Wallpapers hero", () => {
  it("shows Wallpaper Engine's preview picture when it runs and none of ours is chosen", () => {
    expect(heroShot(null, { path: "D:\\we\\123\\preview.gif", video: false })).toEqual({ kind: "image", url: expect.stringContaining("preview.gif") });
  });
  it("shows a frame of a Wallpaper Engine video, and of our own video wallpaper", () => {
    expect(heroShot(null, { path: "D:\\we\\9\\clip.mp4", video: true })?.kind).toBe("video");
    expect(heroShot({ type: "file", path: "C:\\v\\rain.mp4", video: true } as never, null)?.kind).toBe("video");
  });
  it("shows our own picture over Wallpaper Engine's, and nothing when there is nothing", () => {
    expect(heroShot({ type: "file", path: "C:\\p\\sea.jpg" } as never, { path: "x.gif", video: false })).toEqual({ kind: "image", url: expect.stringContaining("sea.jpg") });
    expect(heroShot(null, null)).toBeNull();
  });
});
