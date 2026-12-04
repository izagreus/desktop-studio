import { describe, expect, it } from "vitest";
import { applyLook, makeLook, parseLook, LOOK_APP } from "./look";
import type { Workspace } from "./types";

const ws: Workspace = {
  groups: [
    { id: "games", name: "Games", color: "#ff0000", order: 0, itemOrder: ["a"], icon: "game" },
    { id: "g2", name: "My Work", color: "#00ff00", order: 1, itemOrder: [] },
  ],
  assignments: { a: "games", b: "g2" },
  style: { radius: 20 } as Workspace["style"],
  widgets: [{ id: "w1", kind: "clock", cell: { col: 1, row: 1 }, size: "s", color: "#123456", lang: "en" }],
};

describe("look files", () => {
  it("round-trips through text", () => {
    const look = makeLook(ws, { theme: "black", island: "notch", islandLook: { color: "#000000", text: "#ffffff", opacity: 1, glass: true }, wallpaper: { type: "scene", id: "aurora", moving: true, height: 1080 } });
    const back = parseLook(JSON.stringify(look));
    expect(back).toEqual(look);
    expect(back!.groups[0].icon).toBe("game");
  });

  it("never carries a picture file path or a folder path (they live on one PC)", () => {
    const withFolder = { ...ws, widgets: [{ id: "f", kind: "folder" as const, cell: { col: 0, row: 0 }, size: "m" as const, color: "#000", lang: "en" as const, folder: "D:/secret" }] };
    expect(JSON.stringify(makeLook(withFolder, {}))).not.toContain("secret");
    expect(makeLook(withFolder, {}).widgets[0].kind).toBe("folder");
    const withNote = { ...ws, widgets: [{ id: "n", kind: "note" as const, cell: { col: 0, row: 0 }, size: "s" as const, color: "#000", lang: "en" as const, note: "my bank pin" }] };
    expect(JSON.stringify(makeLook(withNote, {}))).not.toContain("bank");
    const look = makeLook(ws, { wallpaper: { type: "file", path: "C:/Users/x/a.png", video: false, fit: "cover" } });
    expect(look.wallpaper).toBeUndefined();
    expect(JSON.stringify(look)).not.toContain("a.png");
  });

  it("rejects files that are not looks, and drops broken parts", () => {
    expect(parseLook("not json")).toBeNull();
    expect(parseLook(JSON.stringify({ app: "other" }))).toBeNull();
    const p = parseLook(JSON.stringify({ app: LOOK_APP, version: 1, groups: [{ id: "x", name: "X", color: "red" }, { id: "y", name: "Y", color: "#abc" }], widgets: [{ id: "w", kind: "bomb", cell: { col: 0, row: 0 } }], islandLook: { color: "#000", text: "#fff", opacity: 7 } }));
    expect(p!.groups.map((g) => g.id)).toEqual(["y"]);
    expect(p!.widgets).toEqual([]);
    expect(p!.islandLook!.opacity).toBe(1);
  });

  it("changes looks only: groups and their icons stay", () => {
    const look = parseLook(JSON.stringify({ app: LOOK_APP, version: 1, style: { radius: 4 }, groups: [{ id: "other-id", name: " my work ", color: "#0000ff", icon: "code" }, { id: "games", name: "Games", color: "#111111" }], widgets: [] }))!;
    const out = applyLook(ws, look);
    expect(out.assignments).toEqual(ws.assignments);
    expect(out.groups.map((g) => g.id)).toEqual(["games", "g2"]);
    expect(out.groups[0]).toMatchObject({ color: "#111111", itemOrder: ["a"] });
    expect(out.groups[0].icon).toBeUndefined();
    expect(out.groups[1]).toMatchObject({ color: "#0000ff", icon: "code" });
    expect(out.style).toEqual({ radius: 4 });
    expect(out.widgets).toEqual([]);
  });
});
