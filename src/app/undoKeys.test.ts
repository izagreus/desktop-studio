// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
vi.mock("../platform/studioShown", () => ({ useStudioShown: () => true }));
import { typing } from "./Shell";

const el = (html: string) => { const d = document.createElement("div"); d.innerHTML = html; return d.firstElementChild!; };

describe("Ctrl+Z / Ctrl+Y in the studio", () => {
  it("text fields keep them for their own text", () => {
    expect(typing(el(`<input>`))).toBe(true);
    expect(typing(el(`<input type="search">`))).toBe(true);
    expect(typing(el(`<textarea></textarea>`))).toBe(true);
    const ce = el(`<div contenteditable="true"></div>`) as HTMLElement;
    Object.defineProperty(ce, "isContentEditable", { value: true });
    expect(typing(ce)).toBe(true);
  });
  it("a slider, tick box, colour, list or button that kept the focus does not block undo", () => {
    for (const h of [`<input type="range">`, `<input type="checkbox">`, `<input type="color">`, `<select></select>`, `<button></button>`]) expect(typing(el(h))).toBe(false);
  });
});
