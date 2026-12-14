import { describe, expect, it } from "vitest";
import { isPage, navReduce, PAGES, scrollFor, START, step, type NavState } from "./nav";

describe("sidebar navigation", () => {
  it("goes to a page, keeps where the last one was scrolled, and comes back there", () => {
    let s = navReduce(START, { type: "go", page: "groups", scrollTop: 120 });
    expect(s.page).toBe("groups"); expect(s.back).toEqual(["desktop"]); expect(s.scroll.desktop).toBe(120);
    expect(scrollFor(s)).toBe(0); // groups never seen
    s = navReduce(s, { type: "go", page: "settings", scrollTop: 340 });
    s = navReduce(s, { type: "go", page: "groups", scrollTop: 55 });
    expect(s.scroll.groups).toBe(340); expect(scrollFor(s)).toBe(340); expect(s.scroll.settings).toBe(55);
  });
  it("Back returns to the previous page and its scroll; with no history it stays", () => {
    let s = navReduce(START, { type: "go", page: "widgets", scrollTop: 80 });
    s = navReduce(s, { type: "back", scrollTop: 10 });
    expect(s.page).toBe("desktop"); expect(scrollFor(s)).toBe(80); expect(s.scroll.widgets).toBe(10); expect(s.back).toEqual([]);
    expect(navReduce(s, { type: "back", scrollTop: 0 })).toBe(s);
  });
  it("a jump target opens the page at the top, once", () => {
    let s = navReduce(START, { type: "go", page: "settings", scrollTop: 0, target: "autostart" });
    expect(s.target).toBe("autostart"); expect(scrollFor(s)).toBe(0);
    s = navReduce(s, { type: "consumed" }); expect(s.target).toBeNull();
    expect(navReduce(s, { type: "consumed" })).toBe(s);
    // Same page with a new target: no history entry, just the target.
    const same = navReduce(s, { type: "go", page: "settings", scrollTop: 0, target: "app-mode" });
    expect(same.back).toEqual(s.back); expect(same.target).toBe("app-mode");
    expect(navReduce(s, { type: "go", page: "settings", scrollTop: 0 })).toBe(s);
  });
  it("history is bounded", () => {
    let s: NavState = START;
    for (let i = 0; i < 100; i++) s = navReduce(s, { type: "go", page: i % 2 ? "desktop" : "groups", scrollTop: 0 });
    expect(s.back.length).toBe(30);
  });
  it("arrow keys wrap around the list", () => {
    expect(step("desktop", -1)).toBe("settings"); expect(step("settings", 1)).toBe("desktop"); expect(step("groups", 1)).toBe("widgets");
    expect(PAGES).toHaveLength(8); expect(isPage("island")).toBe(true); expect(isPage("taskbar")).toBe(false);
  });
});
