import { describe, expect, it } from "vitest";
import { applyLook, makeLook, parseLook } from "./look";
import type { Workspace } from "./types";

const ws: Workspace = {
  groups: [
    { id: "games", name: "Games", color: "#ff0000", order: 0, itemOrder: [], icon: "game", iconColor: "#ffd34d" },
    { id: "work", name: "Work", color: "#00ff00", order: 1, itemOrder: [] },
  ],
  assignments: {},
};

describe("a group icon's own colour", () => {
  it("is kept in a look file and comes back when the look is loaded", () => {
    const back = parseLook(JSON.stringify(makeLook(ws, {})))!;
    expect(back.groups[0].iconColor).toBe("#ffd34d");
    expect(back.groups[1].iconColor).toBeUndefined();
    const plain = { ...ws, groups: ws.groups.map((g) => { const { iconColor: _, ...rest } = g; return rest; }) };
    const loaded = applyLook(plain, back);
    expect(loaded.groups.find((g) => g.id === "games")!.iconColor).toBe("#ffd34d");
  });
  it("a look without one puts the icon back on the group's colour", () => {
    const back = parseLook(JSON.stringify(makeLook({ ...ws, groups: ws.groups.map((g) => ({ ...g, iconColor: undefined })) }, {})))!;
    expect(applyLook(ws, back).groups.find((g) => g.id === "games")!.iconColor).toBeUndefined();
  });
  it("a look file with something that is not a colour is ignored", () => {
    const raw = JSON.parse(JSON.stringify(makeLook(ws, {})));
    raw.groups[0].iconColor = "url(javascript:x)";
    expect(parseLook(JSON.stringify(raw))!.groups[0].iconColor).toBeUndefined();
  });
});
