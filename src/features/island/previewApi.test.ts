import { describe, expect, it } from "vitest";
import { ISLAND_LOOK, type IslandInfo } from "../../platform/island";
import { DEMOS } from "./demos";
import { previewApi, previewInfo, previewState } from "./previewApi";

const info: IslandInfo = { mode: "notch", look: ISLAND_LOOK, lang: "en", hour12: true, backdrop: { monitor: { x: 0, y: 0, w: 10, h: 10 } } as never };

describe("Notch preview data", () => {
  it("keeps the notch's own settings (time format, mode, look) and drops the screen-cut glass backdrop", async () => {
    const i = await previewApi(info, "idle").info();
    expect(i).toMatchObject({ mode: "notch", hour12: true, lang: "en" });
    expect(i?.backdrop).toBeNull();
  });
  it("only the media examples have a song, and only Media controls opens", async () => {
    for (const d of DEMOS) {
      const song = await previewApi(info, d.id).media();
      expect(!!song).toBe(d.id === "music" || d.id === "media");
      expect(previewState(d.id).open).toBe(d.id === "media");
    }
  });
  it("turns on what an example needs to show, and adds sample weather only when no place is set", () => {
    expect(previewInfo(info, "mic").look.show?.privacy).toBe(true);
    expect(previewInfo(info, "timer").look.show?.timer).toBe(true);
    expect(previewInfo(info, "weather").weather).toBeTruthy();
    const real = { ...info, weather: { at: 1, temp: 30, code: 0, day: true, days: [] } };
    expect(previewInfo(real, "weather").weather?.temp).toBe(30);
  });
  it("every command does nothing and reports nothing done", async () => {
    const api = previewApi(info, "media");
    expect(await api.seek(10)).toBe(false);
    expect(await api.press("toggle")).toBe(false);
    expect(await api.micMute(true)).toBe(false);
    await expect(api.setVolume(0.2)).resolves.toBeUndefined();
    await expect(api.size(10, 10)).resolves.toBeUndefined();
    await expect(api.keysWatch(true)).resolves.toBeUndefined();
  });
});
