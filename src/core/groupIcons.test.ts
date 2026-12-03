import { describe, expect, it } from "vitest";
import { CATEGORIES } from "./categorize";
import { LANGS, t } from "./i18n";
import { groupIconOf, suggestGroupIcon } from "./groupIcons";

describe("group icons", () => {
  it("every built-in group gets its icon in every language", () => {
    const want: Record<string, string> = { system: "system", games: "game", media: "media", work: "work", internet: "globe", utilities: "tools", documents: "file", folders: "folder", apps: "apps" };
    for (const c of CATEGORIES) for (const { id: lang } of LANGS) {
      expect([c.id, lang, suggestGroupIcon(t(c.name, undefined, lang))]).toEqual([c.id, lang, want[c.id]]);
    }
  });
  it("short words only match whole words, and the user's choice wins", () => {
    expect(suggestGroupIcon("Start")).toBeNull();
    expect(suggestGroupIcon("Art stuff")).toBe("design");
    expect(suggestGroupIcon("ألعابي")).toBe("game");
    expect(groupIconOf({ name: "Games", icon: "star" })).toBe("star");
    expect(groupIconOf({ name: "Games", icon: "none" })).toBeNull();
    expect(groupIconOf({ name: "Games", icon: "nope" })).toBe("game");
  });
});
