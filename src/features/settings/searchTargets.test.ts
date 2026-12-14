// Settings search opens a feature page at an anchor: every anchor must exist on that page, or the jump lands nowhere.
import { describe, expect, it } from "vitest";
import { buildIndex, searchIndex } from "../../core/settingsSearch";

declare global { interface ImportMeta { glob(pattern: string[], o: { query: string; import: string; eager: true }): Record<string, string> } }
const PAGES = import.meta.glob(["../*/*Page.tsx"], { query: "?raw", import: "default", eager: true });
const pageFile = (name: string) => Object.entries(PAGES).find(([k]) => k.endsWith(name + ".tsx"))?.[1];
const settings = pageFile("SettingsPage")!;
const entries = [...settings.matchAll(/\{ id: "([a-z-]+)", page: "([a-z]+)", title: "([^"]+)", section: "([^"]+)", desc: "([^"]+)", terms: \[([^\]]*)\] \}/g)]
  .map((m) => ({ id: m[1], page: m[2], title: m[3], section: m[4], desc: m[5], terms: [...m[6].matchAll(/"([^"]+)"/g)].map((x) => x[1]) }));
const fileOf: Record<string, string> = { island: "island/IslandPage", wallpapers: "wallpapers/WallpapersPage", widgets: "widgets/WidgetsPage", appearance: "appearance/AppearancePage", profiles: "profiles/ProfilesPage", groups: "groups/GroupsPage" };

describe("settings search → feature pages", () => {
  it("finds the feature entries in the source", () => { expect(entries.length).toBeGreaterThanOrEqual(8); });
  it("every jump target exists on its page", () => {
    for (const e of entries) expect(pageFile(fileOf[e.page]), e.id).toMatch(new RegExp(`data-section="${e.id}"|"${e.id}"`));
  });
  it("search words reach the right page", () => {
    const index = buildIndex(entries.map((e) => ({ id: e.id, page: e.page, section: e.section, sectionLabel: e.section, title: e.title, desc: e.desc, terms: e.terms })));
    expect(searchIndex(index, "wallpaper engine")[0]?.id).toBe("wall-choose");
    expect(searchIndex(index, "clock")[0]?.id).toBe("widgets-gallery");
    expect(searchIndex(index, "board")[0]?.id).toBe("look-layout");
    expect(searchIndex(index, "gaming")[0]?.id).toBe("profiles-list");
  });
});

describe("ranking", () => {
  it("a word that starts with the query beats one that only contains it", () => {
    const index = buildIndex([
      { id: "keys", page: "settings", section: "keys", sectionLabel: "Settings", title: "Keyboard Shortcuts" },
      { id: "look-layout", page: "appearance", section: "Appearance", sectionLabel: "Appearance", title: "Layout and spacing", terms: ["board", "edges"] },
    ]);
    expect(searchIndex(index, "board").map((e) => e.id)).toEqual(["look-layout", "keys"]);
    expect(searchIndex(index, "key")[0].id).toBe("keys");
  });
});
