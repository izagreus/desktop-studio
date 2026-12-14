import { describe, expect, it } from "vitest";
import { joinPath, pickBy, rowWindow, SORT_DEFAULT, sortOf, sortSample, type SampleEntry } from "./folderView";

const e = (name: string, dir = false, n = 0): SampleEntry => ({ name, dir, modified: n, created: n, size: n });

describe("folder widget order", () => {
  it("an old widget without an order keeps newest first", () => {
    expect(sortOf(undefined)).toEqual(SORT_DEFAULT);
    expect(sortOf({ by: "name" })).toEqual({ by: "name", desc: false, foldersFirst: false });
    expect(sortOf({ by: "bogus" as never })).toEqual(SORT_DEFAULT);
  });
  it("a new column starts its own way, the same column keeps its direction", () => {
    const s = { by: "name" as const, desc: true, foldersFirst: true };
    expect(pickBy(s, "size")).toEqual({ by: "size", desc: true, foldersFirst: true });
    expect(pickBy({ ...s, by: "size", desc: false }, "type")).toEqual({ by: "type", desc: false, foldersFirst: true });
    expect(pickBy(s, "name")).toBe(s);
  });
  it("sorts names naturally, folders first when asked", () => {
    const list = [e("Folder 10", true), e("file 2"), e("Folder 2", true), e("file 10")];
    expect(sortSample(list, { by: "name", desc: false, foldersFirst: false }).map((x) => x.name)).toEqual(["file 2", "file 10", "Folder 2", "Folder 10"]);
    expect(sortSample(list, { by: "name", desc: true, foldersFirst: true }).map((x) => x.name)).toEqual(["Folder 10", "Folder 2", "file 10", "file 2"]);
  });
  it("joins paths the Windows way", () => {
    expect(joinPath("C:\\Users\\me\\Downloads", "a.txt")).toBe("C:\\Users\\me\\Downloads\\a.txt");
    expect(joinPath("D:\\", "a.txt")).toBe("D:\\a.txt");
  });
});

describe("drawing only the rows in view", () => {
  it("draws what shows plus a few rows each side", () => {
    expect(rowWindow(0, 200, 20, 10_000)).toEqual([0, 14]);
    expect(rowWindow(2000, 200, 20, 10_000)).toEqual([96, 114]);
    expect(rowWindow(199_800, 200, 20, 10_000)).toEqual([9986, 10_000]);
  });
  it("copes with empty lists and a size not measured yet", () => {
    expect(rowWindow(0, 200, 20, 0)).toEqual([0, 0]);
    expect(rowWindow(0, 0, 0, 500)).toEqual([0, 30]);
    expect(rowWindow(5000, 200, 20, 3)).toEqual([3, 3]);
  });
});

describe("a folder folded to its bar", () => {
  it("takes one row of its width, in every size", async () => {
    const { spanOf, sizesOf, WIDGET_SIZES } = await import("./widgets");
    const f = { kind: "folder" as const, collapsed: true };
    expect(spanOf(f, "m")).toEqual({ w: WIDGET_SIZES.folder.m.w, h: 1 });
    expect(sizesOf(f)).toEqual({ s: { w: 3, h: 1 }, m: { w: 4, h: 1 }, l: { w: 5, h: 1 } });
    expect(spanOf({ kind: "folder" }, "l")).toEqual(WIDGET_SIZES.folder.l);
    // Only folders fold.
    expect(spanOf({ kind: "clock", collapsed: true }, "m")).toEqual(WIDGET_SIZES.clock.m);
  });
});
