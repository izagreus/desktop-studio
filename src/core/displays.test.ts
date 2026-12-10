import { describe, expect, it } from "vitest";
import { screenOf } from "./displays";
import type { Monitor } from "./types";

const mon = (id: string, w: number, h: number, x = 0, primary = false): Monitor => ({ id, primary, bounds: { x, y: 0, w, h }, work: { x, y: 0, w, h: h - 48 }, dpi: 96 });
const main = mon("\\.\DISPLAY1", 3840, 2160, 0, true), side = mon("\\.\DISPLAY2", 1920, 1080, 3840);

describe("which screen a widget is drawn on", () => {
  it("no screen saved, or the main one: the main screen", () => {
    expect(screenOf(undefined, [main, side], main.id)).toBe(main.id);
    expect(screenOf({ id: main.id, w: 3840, h: 2160 }, [main, side], main.id)).toBe(main.id);
  });
  it("its own screen while it is connected", () => {
    expect(screenOf({ id: side.id, w: 1920, h: 1080 }, [main, side], main.id)).toBe(side.id);
  });
  it("the screen is unplugged: the main screen (and back once it returns)", () => {
    const ref = { id: side.id, w: 1920, h: 1080 };
    expect(screenOf(ref, [main], main.id)).toBe(main.id);
    expect(screenOf(ref, [main, side], main.id)).toBe(side.id);
  });
  it("re-plugged under another name: found again by its size, only when that is unambiguous", () => {
    const renamed = { ...side, id: "\\.\DISPLAY3" };
    expect(screenOf({ id: side.id, w: 1920, h: 1080 }, [main, renamed], main.id)).toBe(renamed.id);
    const twin = { ...side, id: "\\.\DISPLAY4", bounds: { ...side.bounds, x: 5760 } };
    expect(screenOf({ id: side.id, w: 1920, h: 1080 }, [main, renamed, twin], main.id)).toBe(main.id);
  });
  it("the screens swapped roles (docking): a widget of the new main screen is simply on the main screen", () => {
    expect(screenOf({ id: side.id, w: 1920, h: 1080 }, [main, side], side.id)).toBe(side.id);
  });
});
