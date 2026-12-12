import { describe, expect, it } from "vitest";
import { AUTO_LEVELS, autoRange, autoStep, integratedGpu, normalizeWallpaper, normalizeWallScreens, SCENES, sceneSize, sharedRange, WALL_SCREENS, wallFor, type PcHints } from "./wallpapers";

const pc = (p: Partial<PcHints> = {}): PcHints => ({ renderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11)", software: false, threads: 16, memory: 8, battery: false, screenH: 1440, ...p });

describe("wallpaper Auto quality", () => {
  it("knows graphics built into the processor", () => {
    expect(integratedGpu("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)")).toBe(true);
    expect(integratedGpu("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)")).toBe(true);
    expect(integratedGpu("ANGLE (AMD, AMD Radeon RX 6600 Direct3D11)")).toBe(false);
    expect(integratedGpu("ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11)")).toBe(false);
    expect(integratedGpu(pc().renderer)).toBe(false);
  });

  it("starts lighter on weak PCs and never sharper than the screen", () => {
    expect(autoRange(pc())).toEqual({ start: 4, max: 5 });
    expect(autoRange(pc({ screenH: 1080 })).max).toBe(4);
    const laptop = autoRange(pc({ renderer: "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)", threads: 4, memory: 8, screenH: 1080 }));
    expect(AUTO_LEVELS[laptop.start].h).toBeLessThanOrEqual(720);
    expect(laptop.max).toBe(2);
    expect(autoRange(pc({ software: true })).max).toBe(1);
    expect(autoRange(pc({ battery: true })).max).toBe(2);
  });

  it("goes down at once when the PC is busy and back up only after a calm while", () => {
    let st = { level: 4, calm: 0, ceiling: 5 };
    st = autoStep(st, 45, 16.7, 5);
    expect(st.level).toBe(3);
    for (let i = 0; i < 5; i++) st = autoStep(st, 17, 16.7, 5);
    expect(st.level).toBe(3); // the level that was too much needs a long calm
    for (let i = 0; i < 60; i++) st = autoStep(st, 17, 16.7, 5);
    expect(st.level).toBe(4);
    // A screen held at 30 frames a second by Windows' battery saver is its normal pace, not "busy".
    expect(autoStep({ level: 2, calm: 0, ceiling: 5 }, 33.5, 33.3, 5).level).toBe(2);
  });

  it("is always used; fixed choices saved by older versions (720p to 4K) become Auto", () => {
    expect(normalizeWallpaper({ type: "scene", id: "aurora", moving: true })).toMatchObject({ height: 0 });
    for (const h of [720, 1080, 1440, 2160, 999]) expect(normalizeWallpaper({ type: "scene", id: "aurora", moving: true, height: h })).toMatchObject({ height: 0, moving: true });
    expect(sceneSize({ type: "scene", id: "aurora", moving: true, height: 0 }, { w: 3840, h: 2160 }, 720)).toEqual({ w: 1280, h: 720 });
  });
});

describe("wallpaper per screen", () => {
  const sky = { type: "scene", id: SCENES[0].id, moving: true, height: 0 } as const;
  const sea = { type: "scene", id: SCENES[1].id, moving: false, height: 0 } as const;
  it("keeps only the main screen's wallpaper by default", () => {
    expect(wallFor("a", true, sky, WALL_SCREENS)).toEqual(sky);
    expect(wallFor("b", false, sky, WALL_SCREENS)).toBeNull();
  });
  it("plays the same one everywhere, or each screen its own", () => {
    expect(wallFor("b", false, sky, { same: true, other: { b: sea } })).toEqual(sky);
    expect(wallFor("b", false, sky, { same: false, other: { b: sea } })).toEqual(sea);
    expect(wallFor("b", false, null, { same: false, other: { b: sea } })).toEqual(sea);
  });
  it("reads saved choices safely", () => {
    expect(normalizeWallScreens(null)).toEqual(WALL_SCREENS);
    expect(normalizeWallScreens({ same: true, other: { b: sea, c: { type: "nope" } } })).toEqual({ same: true, other: { b: { ...sea, height: 0 } } });
  });
});

describe("moving wallpapers on several screens", () => {
  it("each takes a step less when more than one plays", () => {
    expect(sharedRange({ start: 4, max: 5 }, 1)).toEqual({ start: 4, max: 5 });
    expect(sharedRange({ start: 4, max: 5 }, 2)).toEqual({ start: 4, max: 4 });
    expect(sharedRange({ start: 0, max: 0 }, 2)).toEqual({ start: 0, max: 0 });
  });
});
