import { describe, expect, it } from "vitest";
import { copyName, findDupes } from "./dupes";
import { DUPES, orderedGroups, DEFAULT_LAYOUT, isTemporary, TEMP } from "./layout";
import type { DesktopItem, Workspace } from "./types";

const item = (name: string, path = `c:\\users\\me\\desktop\\${name}.lnk`): DesktopItem =>
  ({ id: path.toLowerCase(), name, parsingPath: path, kind: "shortcut", ext: "lnk", source: "user", hidden: false, position: { x: 0, y: 0 } });

describe("repeated icons", () => {
  it("knows Windows' copy names", () => {
    expect(copyName("AJAZZ Driver - Copy")).toBe(true);
    expect(copyName("AJAZZ Driver - Copy (12)")).toBe(true);
    expect(copyName("Report (2).docx")).toBe(true);
    expect(copyName("AJAZZ Driver")).toBe(false);
    expect(copyName("Copy machine")).toBe(false);
  });

  it("keeps the original and marks the copies", () => {
    const a = item("AJAZZ Driver"), b = item("AJAZZ Driver - Copy"), c = item("AJAZZ Driver - Copy (2)"), d = item("Steam");
    const keys = { [a.parsingPath]: "k1", [b.parsingPath]: "k1", [c.parsingPath]: "k1", [d.parsingPath]: "k2" };
    expect(findDupes([c, b, a, d], keys)).toEqual({ [b.id]: a.id, [c.id]: a.id });
  });

  it("differently named shortcuts to one app both stay", () => {
    const a = item("Hassan - Chrome"), b = item("Hassan (Your Chrome) - Chrome");
    expect(findDupes([a, b], { [a.parsingPath]: "k", [b.parsingPath]: "k" })).toEqual({});
  });

  it("files without a key are never copies", () => {
    expect(findDupes([item("A"), item("A - Copy")], {})).toEqual({});
  });

  it("copies leave their group for Duplicates", () => {
    const a = item("AJAZZ Driver"), b = item("AJAZZ Driver - Copy");
    const ws = { groups: [{ id: "util", name: "Utilities", color: "#f00", order: 0, itemOrder: [] }], assignments: { [a.id]: "util", [b.id]: "util" } } as unknown as Workspace;
    const out = orderedGroups([a, b], ws, DEFAULT_LAYOUT, { [b.id]: a.id });
    expect(out.map((g) => [g.group.id, g.items.map((i) => i.name)])).toEqual([["util", ["AJAZZ Driver"]], [DUPES.id, ["AJAZZ Driver - Copy"]]]);
  });

  it("temporary items (Google Drive's .tmp folders, .tmp files, unfinished downloads) get a group of their own", () => {
    const at = (name: string) => item(name, `c:\\users\\me\\desktop\\${name}`);
    const up = at(".tmp.driveupload"), down = at(".tmp.drivedownload"), part = at("movie.mp4.crdownload"), doc = at("notes.txt"), tilde = at("~notes.txt");
    expect([up, down, part, at("x.tmp"), at("y.part")].every(isTemporary)).toBe(true);
    expect([doc, tilde, at("tmp report.docx"), at("temp"), { ...at("~WRL0001.tmp"), hidden: true }].some(isTemporary)).toBe(false);
    const ws = { groups: [{ id: "docs", name: "Documents", color: "#f00", order: 0, itemOrder: [] }], assignments: { [up.id]: "docs", [doc.id]: "docs" } } as unknown as Workspace;
    const out = orderedGroups([{ ...up, hidden: true }, { ...down, hidden: true }, part, doc], ws, DEFAULT_LAYOUT); // Drive hides its folders
    expect(out.map((g) => [g.group.id, g.items.length])).toEqual([["docs", 1], [TEMP.id, 3]]);
  });
});
