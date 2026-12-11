import { describe, expect, it } from "vitest";
import { dualMonitor } from "../fixtures";
import { sortLoose, suggestCategory, suggestWorkspace } from "./categorize";
import { stateFromScan } from "./scan";

describe("sortLoose", () => {
  const items = stateFromScan(structuredClone(dualMonitor), "fixture").items;
  const full = suggestWorkspace(items);

  it("brings back a deleted group and sorts its icons into it", () => {
    const gone = full.groups[0];
    const loose = items.filter((i) => full.assignments[i.id] === gone.id);
    const ws = { groups: full.groups.filter((g) => g.id !== gone.id), assignments: Object.fromEntries(Object.entries(full.assignments).filter(([k]) => !loose.some((i) => i.id === k))) };
    const r = sortLoose(ws, loose);
    expect(r.moved).toBe(loose.length);
    expect(r.workspace.groups.map((g) => g.id)).toContain(gone.id);
    for (const it of loose) expect(r.workspace.assignments[it.id]).toBe(suggestCategory(it).categoryId);
  });

  it("keeps the user's own groups and names", () => {
    const mine = { ...full, groups: full.groups.map((g, i) => (i === 0 ? { ...g, name: "Mine" } : g)) };
    const r = sortLoose(mine, items.slice(0, 2));
    expect(r.workspace.groups.length).toBe(mine.groups.length);
    expect(r.workspace.groups[0].name).toBe("Mine");
  });

  it("does nothing with no loose icons", () => {
    expect(sortLoose(full, []).workspace).toBe(full);
  });
});
