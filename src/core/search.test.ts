import { describe, expect, it } from "vitest";
import { appItem, fold, isApp, searchAll, searchItems } from "./search";
import type { DesktopItem, Workspace } from "./types";

const item = (id: string, name: string, hidden = false): DesktopItem => ({ id, name, parsingPath: "C:/Users/x/Desktop/" + name, kind: "shortcut", ext: ".lnk", source: "user", hidden, position: { x: 0, y: 0 } });
const items = [item("1", "Steam"), item("2", "Visual Studio Code"), item("3", "Photoshop 2025"), item("4", "my steam notes.txt"), item("5", "أحمد صور"), item("6", "Secret", true)];
const ws: Workspace = { groups: [{ id: "g", name: "Games", color: "#f00", order: 0, itemOrder: [] }], assignments: { "1": "g" } };

describe("quick search", () => {
  it("puts names that start with the text first, then word starts, then the rest", () => {
    expect(searchItems(items, ws, "st").map((h) => h.item.id)).toEqual(["1", "4", "2"]);
  });
  it("needs every word, in any order", () => {
    expect(searchItems(items, ws, "code vis").map((h) => h.item.id)).toEqual(["2"]);
    expect(searchItems(items, ws, "code photo")).toEqual([]);
  });
  it("ignores case, accents and Arabic letter forms", () => {
    expect(fold("Éclair")).toBe("eclair");
    expect(searchItems(items, ws, "احمد").map((h) => h.item.id)).toEqual(["5"]);
    expect(searchItems(items, ws, "PHOTO").map((h) => h.item.id)).toEqual(["3"]);
  });
  it("shows the group and skips hidden items", () => {
    expect(searchItems(items, ws, "steam")[0]).toMatchObject({ group: "Games", color: "#f00" });
    expect(searchItems(items, ws, "secret")).toEqual([]);
    expect(searchItems(items, null, "").length).toBe(5);
  });
  it("adds Start menu apps after the desktop, only when something is typed, without doubles", () => {
    const apps = [appItem({ name: "Steam", path: "shell:AppsFolder\Valve.Steam" }), appItem({ name: "Calculator", path: "shell:AppsFolder\calc" }), appItem({ name: "Steam Tools", path: "shell:AppsFolder\st" })];
    expect(searchAll(items, apps, ws, "")).toHaveLength(5);
    const hits = searchAll(items, apps, ws, "steam");
    expect(hits.map((h) => h.item.name)).toEqual(["Steam", "my steam notes.txt", "Steam Tools"]);
    expect(isApp(hits[0].item)).toBe(false);
    expect(isApp(hits[2].item)).toBe(true);
    expect(searchAll(items, apps, ws, "calc")[0].item.parsingPath).toBe("shell:AppsFolder\calc");
  });
});
