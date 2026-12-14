// The top bar's profile menu asks before switching, as the Profiles page does (switching moves icons).
import { describe, expect, it, vi } from "vitest";
import { askSwitch } from "./askSwitch";

const SOURCES = import.meta.glob(["../../app/Shell.tsx", "./ProfilesPage.tsx"], { query: "?raw", import: "default", eager: true });

describe("profile switch asks first", () => {
  it("switches only after Yes", () => {
    let yes: (() => void) | null = null;
    const ui = { confirm: vi.fn((a: { onYes: () => void }) => { yes = a.onYes; }) };
    const go = vi.fn();
    askSwitch(ui, { id: "gaming", name: "Gaming" }, go);
    expect(go).not.toHaveBeenCalled();
    yes!();
    expect(go).toHaveBeenCalledWith("gaming");
  });
  it("is used by the top bar and the Profiles page, which never switch directly", () => {
    for (const [f, src] of Object.entries(SOURCES)) {
      expect(src, f).toMatch(/askSwitch\(/);
      expect(src, f).not.toMatch(/=>\s*s\.switchProfile\(p\.id\)/);
    }
  });
});
