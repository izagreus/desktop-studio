import { describe, expect, it } from "vitest";
import { keepSelection, matchGroups } from "./groupSearch";

const groups = [{ id: "games", name: "Games" }, { id: "work", name: "Work & Dev" }, { id: "ar", name: "الألعاب" }];
const icons: Record<string, string[]> = { games: ["Steam", "Epic Games Launcher"], work: ["Visual Studio Code", "Steam Workshop Tool"], ar: ["مُشغِّل"] };
const names = (g: { id: string }) => icons[g.id];

describe("groups search", () => {
  it("finds groups by their name or by an icon in them, every word", () => {
    expect(matchGroups(groups, "steam", names).map((g) => g.id)).toEqual(["games", "work"]);
    expect(matchGroups(groups, "steam tool", names).map((g) => g.id)).toEqual(["work"]);
    expect(matchGroups(groups, "  ", names)).toBe(groups);
    expect(matchGroups(groups, "qqq", names)).toEqual([]);
  });
  it("Arabic: diacritics and letter forms do not matter", () => {
    expect(matchGroups(groups, "الالعاب", names).map((g) => g.id)).toEqual(["ar"]);
    expect(matchGroups(groups, "مشغل", names).map((g) => g.id)).toEqual(["ar"]);
  });
  it("keeps the selection in sync with what shows", () => {
    const shown = matchGroups(groups, "steam", names);
    expect(keepSelection(shown, "work", "steam", groups)).toBe("work"); // still shown: stays
    expect(keepSelection(shown, "ar", "steam", groups)).toBe("games"); // hidden: the first match
    expect(keepSelection([], "games", "qqq", groups)).toBeNull(); // no match: nothing, the page says so
    expect(keepSelection(groups, null, "", groups)).toBe("games");
  });
});
