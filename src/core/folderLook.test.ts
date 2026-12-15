import { describe, expect, it } from "vitest";
import { folderLook, spanOf, type Widget } from "./widgets";

const base: Widget = { id: "f", kind: "folder", cell: { col: 0, row: 0 }, size: "m", color: "#fff" } as Widget;

describe("one folder look", () => {
  it("a folder saved fully open becomes a bar kept open, holding one row", () => {
    const w = folderLook({ ...base, collapsed: false });
    expect(w).toMatchObject({ collapsed: true, pinned: true });
    expect(spanOf(w, "m").h).toBe(1);
  });
  it("bars and other widgets stay as they are", () => {
    const bar = { ...base, collapsed: true };
    expect(folderLook(bar)).toBe(bar);
    const clock = { ...base, kind: "clock" } as Widget;
    expect(folderLook(clock)).toBe(clock);
  });
});
