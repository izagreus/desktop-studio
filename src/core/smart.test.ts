// Smart groups: the 18 scenarios of the spec, at the level of the workspace and the layout (no desktop involved).
import { describe, expect, it } from "vitest";
import { singleMonitor4k } from "../fixtures";
import { arrangeDesktop } from "./arrangeDesktop";
import { applyRules, carryRenames, relabelDefaultGroups, sortLoose, suggestWorkspace } from "./categorize";
import { monitorGrid } from "./grid";
import { cellCollisions, computeLayout, DEFAULT_LAYOUT, orderedGroups, UNSORTED } from "./layout";
import { stateFromScan } from "./scan";
import { classifyItem, classifyNew, deleteGroup, isSmart, markManual, migrateSmart, releaseParked, setSmart, settleIncoming, SMART_VERSION, waitingIds } from "./smart";
import type { DesktopItem, LayoutOptions, Workspace } from "./types";
import type { Widget } from "./widgets";

const lnk = (name: string, extra: Partial<DesktopItem> = {}): DesktopItem => ({
  id: `c:/users/demo/desktop/${name.toLowerCase()}.lnk`, name, parsingPath: `C:\\Users\\Demo\\Desktop\\${name}.lnk`,
  kind: "shortcut", ext: "lnk", source: "user", hidden: false, position: { x: 3000, y: 1500 }, ...extra,
});

function setup() {
  const state = stateFromScan(structuredClone(singleMonitor4k), "fixture");
  const mon = state.monitors.find((m) => m.primary)!;
  const grid = monitorGrid(state, mon);
  const opts: LayoutOptions = { ...DEFAULT_LAYOUT, kind: "panels", monitorId: mon.id };
  const ws = suggestWorkspace(state.items);
  return { items: state.items, grid, opts, ws };
}
const gameOf = (ws: Workspace, it: DesktopItem) => classifyNew(ws, [it]).workspace.assignments[it.id];

describe("smart groups: who receives a new icon", () => {
  it("1. a new game enters Games, at the end of the group", () => {
    const { items, ws } = setup();
    const game = lnk("Valorant");
    const r = classifyNew(ws, [...items, game]);
    expect(r.added).toEqual([game.id]);
    expect(r.workspace.assignments[game.id]).toBe("games");
    const g = r.workspace.groups.find((x) => x.id === "games")!;
    expect(g.itemOrder[g.itemOrder.length - 1]).toBe(game.id);
    expect(r.workspace.incoming).toEqual([game.id]);
  });

  it("2-4. renaming the group, a new icon, a new colour or its own look keep its rules", () => {
    const { ws } = setup();
    const changed: Workspace = { ...ws, groups: ws.groups.map((g) => (g.id === "games" ? { ...g, name: "Play", icon: "rocket", color: "#ff0000", style: { opacity: 40 } as never, width: 4, pin: { col: 9, row: 2 } } : g)) };
    expect(gameOf(changed, lnk("Minecraft"))).toBe("games");
  });

  it("5-6. off keeps its icons, and new games go to Unsorted, never to Applications", () => {
    const { items, ws } = setup();
    const off = setSmart(ws, "games", false);
    expect(off.assignments).toEqual(ws.assignments);
    expect(off.groups.find((g) => g.id === "games")!.categories).toEqual(["games"]); // kept for later
    expect(gameOf(off, lnk("Fortnite"))).toBe(UNSORTED.id);
    expect(classifyNew(off, items).added).toEqual([]);
  });

  it("7. on again only affects new icons: Unsorted icons stay", () => {
    const { ws } = setup();
    const early = lnk("Fortnite");
    const off = classifyNew(setSmart(ws, "games", false), [early]).workspace;
    expect(off.assignments[early.id]).toBe(UNSORTED.id);
    const on = setSmart(off, "games", true);
    const r = classifyNew(on, [early, lnk("Minecraft")]);
    expect(r.workspace.assignments[early.id]).toBe(UNSORTED.id);
    expect(r.workspace.assignments[lnk("Minecraft").id]).toBe("games");
  });

  it("8. a deleted Games is never made again, and a new group with its name inherits nothing", () => {
    const { items, ws } = setup();
    const gone = deleteGroup(ws, "games");
    expect(gone.deleted).toEqual(["games"]);
    for (const it of items) if (ws.assignments[it.id] === "games") expect(gone.assignments[it.id]).toBe(UNSORTED.id);
    const game = lnk("Valorant");
    const r = classifyNew(gone, [game]);
    expect(r.workspace.assignments[game.id]).toBe(UNSORTED.id);
    expect(r.workspace.groups.some((g) => g.id === "games")).toBe(false);
    // "Sort into groups by type" leaves it in Unsorted too.
    expect(sortLoose(r.workspace, [game]).workspace.groups.some((g) => g.id === "games")).toBe(false);
    // A new group called "Games" is a manual group with its own id.
    const again: Workspace = { ...r.workspace, groups: [...r.workspace.groups, { id: "group-123", name: "Games", color: "#f00", order: 99, itemOrder: [], auto: false }] };
    expect(gameOf(again, lnk("Minecraft"))).toBe(UNSORTED.id);
  });

  it("9. a manual group gets nothing, even with rules; switched on it gets its kinds and words", () => {
    const { ws } = setup();
    const mine: Workspace = { ...ws, groups: [...ws.groups, { id: "group-1", name: "Mine", color: "#0f0", order: -1, itemOrder: [], auto: false, rules: ["valorant"] }] };
    expect(gameOf(mine, lnk("Valorant"))).toBe("games");
    const on = setSmart(mine, "group-1", true);
    expect(gameOf(on, lnk("Valorant"))).toBe("group-1"); // its word, before the kind guess
    const kinds = setSmart(on, "group-1", true, ["media", "nope"]);
    expect(kinds.groups.find((g) => g.id === "group-1")!.categories).toEqual(["media"]);
    expect(gameOf(kinds, lnk("OBS Studio"))).toBe("group-1"); // first smart group (shown order) for the kind
  });

  it("overlaps resolve the same way every time: words first, then shown order, then id", () => {
    const { ws } = setup();
    const a = { id: "group-b", name: "B", color: "#000", order: 50, itemOrder: [], auto: true, categories: ["games"] };
    const b = { ...a, id: "group-a" };
    const groups = [...ws.groups.map((g) => ({ ...g, order: g.order + 100 })), a, b];
    expect(classifyItem(groups, lnk("Steam Deck"))).toBe("group-a");
    expect(classifyItem([...groups].reverse(), lnk("Steam Deck"))).toBe("group-a");
  });

  it("all groups manual: everything new goes to Unsorted", () => {
    const { ws } = setup();
    const manual = ws.groups.reduce((w, g) => setSmart(w, g.id, false), ws);
    for (const n of ["Valorant", "OBS Studio", "Notepad"]) expect(gameOf(manual, lnk(n))).toBe(UNSORTED.id);
  });
});

describe("smart groups: what the user placed stays", () => {
  it("10. manual moves survive a restart (saved and read back), rule changes, toggling and sorting", () => {
    const { items, ws } = setup();
    const steam = items.find((i) => i.name === "Steam")!, edge = items.find((i) => i.name === "Microsoft Edge")!;
    let w = markManual({ ...ws, assignments: { ...ws.assignments, [steam.id]: "work", [edge.id]: UNSORTED.id } }, [steam.id, edge.id]);
    w = JSON.parse(JSON.stringify(w)) as Workspace; // the settings file
    w = setSmart(setSmart(w, "games", false), "games", true);
    w = { ...w, groups: w.groups.map((g) => (g.id === "games" ? { ...g, rules: ["steam"] } : g)) };
    w = classifyNew(w, items).workspace;
    w = applyRules(w, items).workspace;
    w = sortLoose(w, [edge]).workspace;
    expect(w.assignments[steam.id]).toBe("work");
    expect(w.assignments[edge.id]).toBe(UNSORTED.id);
  });

  it("a renamed icon keeps its group and its hand-placed mark; a new shortcut renamed a moment later is sorted again", () => {
    const { ws } = setup();
    const a = lnk("Notes App", { position: { x: 100, y: 100 } });
    let w = markManual({ ...ws, assignments: { ...ws.assignments, [a.id]: "games" } }, [a.id]);
    const b = { ...a, id: "c:/x/notes 2.lnk", name: "Notes 2" };
    w = carryRenames(w, [a], [b]);
    expect(w.assignments[b.id]).toBe("games");
    expect(w.manual?.[b.id]).toBe(true);
    // Windows' "New shortcut" gets its real name at the end of the wizard.
    const tmp = lnk("New shortcut", { position: { x: 200, y: 200 } });
    const w2 = classifyNew(ws, [tmp]).workspace;
    expect(w2.assignments[tmp.id]).toBe("apps");
    const real = { ...tmp, id: "c:/x/valorant.lnk", name: "Valorant" };
    const w3 = classifyNew(carryRenames(w2, [tmp], [real], new Set([tmp.id])), [real]).workspace;
    expect(w3.assignments[real.id]).toBe("games");
    expect(tmp.id in w3.assignments).toBe(false);
  });
});

describe("smart groups: the desktop", () => {
  it("11-12. empty groups are not on the desktop (only in the app); Unsorted shows only with icons", () => {
    const s = setup();
    const { items, grid, opts } = s;
    const ws: Workspace = { ...s.ws, groups: [...s.ws.groups, { id: "group-e", name: "Empty", color: "#123", order: 3, itemOrder: [], auto: false, pin: { col: 2, row: 2 } }] };
    const lay = computeLayout(items, ws, grid, opts);
    const used = new Set(Object.values(ws.assignments));
    const empty = ws.groups.filter((g) => !used.has(g.id));
    expect(empty.length).toBeGreaterThan(0);
    for (const g of empty) expect(lay.frames.some((f) => f.groupId === g.id)).toBe(false);
    expect(orderedGroups(items, ws, opts, {}, true).map((x) => x.group.id)).toEqual(expect.arrayContaining(empty.map((g) => g.id)));
    expect(lay.frames.some((f) => f.groupId === UNSORTED.id)).toBe(false);
    const loose = classifyNew(setSmart(ws, "games", false), [...items, lnk("Valorant")]).workspace;
    expect(computeLayout([...items, lnk("Valorant")], loose, grid, opts).frames.some((f) => f.groupId === UNSORTED.id)).toBe(true);
    const back = markManual({ ...loose, assignments: { ...loose.assignments, [lnk("Valorant").id]: "games" } }, [lnk("Valorant").id]);
    expect(computeLayout([...items, lnk("Valorant")], back, grid, opts).frames.some((f) => f.groupId === UNSORTED.id)).toBe(false);
  });

  it("13. several shortcuts at once are sorted once; the same read again changes nothing", () => {
    const { items, ws } = setup();
    const batch = [lnk("Valorant"), lnk("Minecraft"), lnk("OBS Studio")];
    const r = classifyNew(ws, [...items, ...batch]);
    expect(r.added).toEqual(batch.map((b) => b.id));
    expect(new Set(r.workspace.groups.find((g) => g.id === "games")!.itemOrder.filter((id) => batch.some((b) => b.id === id))).size).toBe(2);
    const again = classifyNew(r.workspace, [...items, ...batch]);
    expect(again.added).toEqual([]);
    expect(again.workspace).toBe(r.workspace);
    // Office's "~$" owner files come and go: never sorted.
    expect(classifyNew(ws, [lnk("~$Report", { kind: "file", ext: "docx", parsingPath: "C:\\Users\\Demo\\Desktop\\~$Report.docx" })]).added).toEqual([]);
  });

  it("14. an upgrade keeps everything: ids, renamed defaults, custom groups, assignments, layout; no re-sorting", () => {
    const { items, grid, opts, ws } = setup();
    const old: Workspace = {
      groups: ws.groups.filter((g) => g.id !== "apps").map(({ auto: _a, categories: _c, ...g }) => (g.id === "games" ? { ...g, name: "My Games", pin: { col: 4, row: 3 } } : g))
        .concat([{ id: "group-x", name: "Clients", color: "#123", order: 20, itemOrder: [] }, { id: "group-y", name: "Design", color: "#321", order: 21, itemOrder: [], rules: [".psd"] }]),
      assignments: { ...ws.assignments, [items[5].id]: "group-x" },
    };
    const m = migrateSmart(old);
    expect(m.smart).toBe(SMART_VERSION);
    expect(m.assignments).toEqual(old.assignments);
    expect(m.groups.map((g) => [g.id, g.name, g.order])).toEqual(old.groups.map((g) => [g.id, g.name, g.order]));
    expect(isSmart(m.groups.find((g) => g.id === "games")!)).toBe(true);
    expect(m.groups.find((g) => g.id === "group-x")!.auto).toBe(false);
    expect(m.groups.find((g) => g.id === "group-y")!.auto).toBe(true);
    expect(migrateSmart(m)).toBe(m);
    expect(computeLayout(items, m, grid, opts)).toEqual(computeLayout(items, old, grid, opts));
    expect(classifyNew(old, items).added).toEqual([]);
    // Missing suggested groups are not added back (the user may have deleted them): their kind goes to Unsorted.
    expect(gameOf(old, lnk("Some Tool"))).toBe(UNSORTED.id);
  });

  it("15. a new icon fills its group without moving any other group, widget or icon", () => {
    const { items, grid, opts, ws } = setup();
    const widgets = [{ id: "clock", kind: "clock", cell: { col: 20, row: 2 }, size: "m", color: "#123", lang: "en" } as Widget];
    const placed = arrangeDesktop({ ...ws, widgets }, { items, current: computeLayout(items, { ...ws, widgets }, grid, opts), grid, opts }).workspace;
    const before = computeLayout(items, placed, grid, opts);
    const game = lnk("Valorant");
    const all = [...items, game];
    const r = classifyNew(placed, all);
    expect(waitingIds(r.workspace).has(game.id)).toBe(true);
    const s = settleIncoming({ items: all, ws: r.workspace, grid, opts });
    expect(s.placed).toEqual([game.id]);
    expect(s.workspace.incoming).toBeUndefined();
    const after = computeLayout(all, s.workspace, grid, opts, [], {}, waitingIds(s.workspace));
    expect(after.widgets!.map((w) => w.cells)).toEqual(before.widgets!.map((w) => w.cells));
    for (const f of before.frames) {
      const g = after.frames.find((x) => x.groupId === f.groupId)!;
      expect([g.cells.x, g.cells.y, g.cells.w]).toEqual([f.cells.x, f.cells.y, f.cells.w]);
    }
    for (const it of items) if (r.workspace.assignments[it.id] !== "games") expect(after.placements[it.id]).toEqual(before.placements[it.id]);
    expect(cellCollisions(after.placements)).toEqual([]);
    const games = after.frames.find((x) => x.groupId === "games")!;
    const at = after.placements[game.id];
    expect(at.col >= games.cells.x && at.col < games.cells.x + games.cells.w && at.row >= games.cells.y && at.row < games.cells.y + games.cells.h).toBe(true);
  });

  it("15b. with no safe place the new icon waits in the corner and the layout stays as it is", () => {
    const { items, grid, opts, ws } = setup();
    // Games is one column wide and full to its last row; a widget sits right under it.
    const games = ws.groups.find((g) => g.id === "games")!;
    const count = items.filter((i) => ws.assignments[i.id] === "games").length;
    const tight: Workspace = { ...ws, groups: ws.groups.map((g) => (g.id === "games" ? { ...games, pin: { col: 10, row: 0 }, width: 1 } : g)),
      widgets: [{ id: "note", kind: "clock", cell: { col: 9, row: 1 + count }, size: "m", color: "#123", lang: "en", locked: true } as Widget] };
    const before = computeLayout(items, tight, grid, opts);
    expect(before.frames.find((f) => f.groupId === "games")!.cells.h).toBe(count);
    const game = lnk("Valorant");
    const all = [...items, game];
    const s = settleIncoming({ items: all, ws: classifyNew(tight, all).workspace, grid, opts });
    expect(s.parked).toEqual([game.id]);
    expect(s.workspace.parked).toEqual([game.id]);
    const after = computeLayout(all, s.workspace, grid, opts, [], {}, waitingIds(s.workspace));
    expect(after.frames.map((f) => [f.groupId, f.cells])).toEqual(before.frames.map((f) => [f.groupId, f.cells]));
    expect(after.widgets!.map((w) => w.cells)).toEqual(before.widgets!.map((w) => w.cells));
    expect(after.placements[game.id]).toBeDefined(); // in the free corner, on no other icon
    expect(cellCollisions(after.placements)).toEqual([]);
    // The next change the user makes puts it in its group.
    expect(releaseParked(s.workspace).parked).toBeUndefined();
    expect(s.workspace.assignments[game.id]).toBe("games");
  });

  it("15c. groups in automatic rows: a group that needs a new row keeps everyone where they are (pinned), others never move", () => {
    const { items, grid, opts, ws } = setup();
    const one: Workspace = { ...ws, groups: ws.groups.map((g) => ({ ...g, width: 1 })) }; // full last rows, stacked
    const before = computeLayout(items, one, grid, opts);
    const game = lnk("Valorant");
    const all = [...items, game];
    const s = settleIncoming({ items: all, ws: classifyNew(one, all).workspace, grid, opts });
    const after = computeLayout(all, s.workspace, grid, opts, [], {}, waitingIds(s.workspace));
    for (const f of before.frames) {
      const g = after.frames.find((x) => x.groupId === f.groupId)!;
      expect([f.groupId, g.cells.x, g.cells.y]).toEqual([f.groupId, f.cells.x, f.cells.y]);
    }
    for (const it of items) if (one.assignments[it.id] !== "games") expect(after.placements[it.id]).toEqual(before.placements[it.id]);
    expect(cellCollisions(after.placements)).toEqual([]);
    if (s.placed.length) expect(after.frames.find((f) => f.groupId === "games")!.cells.h).toBe(before.frames.find((f) => f.groupId === "games")!.cells.h + 1);
    else expect(s.parked).toEqual([game.id]);
  });

  it("16. Arrange Desktop changes places, never which group an icon is in", () => {
    const { items, grid, opts, ws } = setup();
    const w = markManual({ ...ws, assignments: { ...ws.assignments, [items[4].id]: UNSORTED.id } }, [items[4].id]);
    const r = arrangeDesktop(w, { items, current: computeLayout(items, w, grid, opts), grid, opts });
    expect(r.workspace.assignments).toEqual(w.assignments);
    expect(r.workspace.manual).toEqual(w.manual);
    expect(r.workspace.groups.map((g) => [g.id, g.auto, g.categories])).toEqual(w.groups.map((g) => [g.id, g.auto, g.categories]));
  });

  it("17. a language change renames the suggested groups and keeps what they receive", () => {
    const { ws } = setup();
    const ar = relabelDefaultGroups(ws, "ar");
    expect(ar.groups.find((g) => g.id === "games")!.name).not.toBe(ws.groups.find((g) => g.id === "games")!.name);
    expect(ar.groups.map((g) => [g.id, g.auto, g.categories])).toEqual(ws.groups.map((g) => [g.id, g.auto, g.categories]));
    expect(gameOf(ar, lnk("Valorant"))).toBe("games");
  });

  it("18. icons made while the app was closed are sorted at the next start; the others are not touched", () => {
    const { items, ws } = setup();
    const saved = JSON.parse(JSON.stringify(markManual({ ...ws, assignments: { ...ws.assignments, [items[6].id]: "games" } }, [items[6].id]))) as Workspace;
    const made = [lnk("Valorant"), lnk("Krita")];
    const r = classifyNew(saved, [...items, ...made]);
    expect(r.added).toEqual(made.map((m) => m.id));
    expect(r.workspace.assignments[made[0].id]).toBe("games");
    expect(r.workspace.assignments[made[1].id]).toBe("media");
    for (const it of items) expect(r.workspace.assignments[it.id]).toBe(saved.assignments[it.id]);
  });
});
