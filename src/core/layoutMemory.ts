// Layout memory per display configuration (and per profile).
//
// The arrangement the user made (where groups were dropped, where widgets sit) is saved in grid cells. Cells are
// never re-scaled: each display configuration keeps its own copy. Leaving a configuration remembers its arrangement;
// coming back restores it exactly; a configuration seen for the first time gets the last one, moved as little as
// possible (each element keeps its distance to the nearest screen edge). Everything else in the settings
// (membership, rules, names, looks, group widths, widget sizes, locks, wallpaper, notch) is never touched here.
//
// Kept in its own file (layout-memory.json, see src/platform/display.ts), bounded, with a version for migrations.
import { displayLabel } from "./displayConfig";
import type { Cell, DesktopState, Workspace } from "./types";
import { spanOf, type Widget } from "./widgets";

export const MEMORY_VERSION = 1;
/** At most this many remembered configurations in all, and per profile. The oldest go first. */
export const MEMORY_MAX = 24, MEMORY_MAX_PER_PROFILE = 8;

export interface GridSize { cols: number; rows: number }

export interface Arrangement {
  /** Size of the grid the cells belong to. */
  grid: GridSize;
  /** Group id -> the cell it was dropped at (null = placed automatically). */
  groups: Record<string, Cell | null>;
  /** Widget id -> its top-left cell. */
  widgets: Record<string, Cell>;
}

export interface MemoryEntry { profile: string; signature: string; label: string; savedAt: string; arrangement: Arrangement }

export interface LayoutMemory {
  version: number;
  entries: MemoryEntry[];
  /** Profile id -> signature of the configuration the profile's live settings are arranged for. */
  current: Record<string, string>;
}

export const EMPTY_MEMORY: LayoutMemory = { version: MEMORY_VERSION, entries: [], current: {} };

const isCell = (c: unknown): c is Cell => !!c && typeof c === "object" && Number.isFinite((c as Cell).col) && Number.isFinite((c as Cell).row);
const isStr = (s: unknown): s is string => typeof s === "string" && s.length > 0 && s.length < 2000;

/**
 * Reads a stored memory. Malformed entries are dropped one by one (never the whole file). A file written by a newer
 * version is used read-only: `writable` is false, so it is never overwritten with less than it holds.
 */
export function migrateMemory(raw: unknown): { memory: LayoutMemory; writable: boolean } {
  if (!raw || typeof raw !== "object") return { memory: structuredClone(EMPTY_MEMORY), writable: true };
  const r = raw as Partial<LayoutMemory>;
  const version = typeof r.version === "number" ? r.version : 0;
  const entries: MemoryEntry[] = [];
  for (const e of Array.isArray(r.entries) ? r.entries : []) {
    const a = e?.arrangement;
    if (!isStr(e?.profile) || !isStr(e?.signature) || !a || !a.grid || !Number.isFinite(a.grid.cols) || !Number.isFinite(a.grid.rows)) continue;
    const groups: Arrangement["groups"] = {}, widgets: Arrangement["widgets"] = {};
    for (const [id, c] of Object.entries(a.groups ?? {})) if (c === null || isCell(c)) groups[id] = c ? { col: c.col, row: c.row } : null;
    for (const [id, c] of Object.entries(a.widgets ?? {})) if (isCell(c)) widgets[id] = { col: c.col, row: c.row };
    entries.push({ profile: e.profile, signature: e.signature, label: typeof e.label === "string" ? e.label : "", savedAt: typeof e.savedAt === "string" ? e.savedAt : new Date(0).toISOString(), arrangement: { grid: { cols: a.grid.cols, rows: a.grid.rows }, groups, widgets } });
  }
  const current: Record<string, string> = {};
  for (const [p, s] of Object.entries(r.current ?? {})) if (isStr(s)) current[p] = s;
  return { memory: prune({ version: MEMORY_VERSION, entries, current }), writable: version <= MEMORY_VERSION };
}

/** The arrangement in the live settings, on a grid of this size. */
export function captureArrangement(ws: Workspace, grid: GridSize): Arrangement {
  const groups: Arrangement["groups"] = {}, widgets: Arrangement["widgets"] = {};
  for (const g of ws.groups) groups[g.id] = g.pin ? { ...g.pin } : null;
  for (const w of ws.widgets ?? []) widgets[w.id] = { ...w.cell };
  return { grid: { ...grid }, groups, widgets };
}

/**
 * Puts an arrangement into the settings. Only groups and widgets that still exist are touched (deleted ones are never
 * brought back); ones made later keep what they have. Nothing but `pin` and `cell` changes. Returns the same object
 * when nothing changed, so React does no work.
 */
export function restoreArrangement(ws: Workspace, a: Arrangement): Workspace {
  let changed = false;
  const groups = ws.groups.map((g) => {
    if (!(g.id in a.groups)) return g;
    const want = a.groups[g.id];
    if (sameCell(g.pin, want ?? undefined)) return g;
    changed = true;
    if (!want) { const { pin: _p, ...rest } = g; return rest; }
    return { ...g, pin: { ...want } };
  });
  const widgets = ws.widgets?.map((w) => {
    const want = a.widgets[w.id];
    if (!want || sameCell(w.cell, want)) return w;
    changed = true;
    return { ...w, cell: { ...want } };
  });
  return changed ? { ...ws, groups, ...(ws.widgets ? { widgets } : {}) } : ws;
}

const sameCell = (a: Cell | undefined, b: Cell | undefined) => (!a && !b) || (!!a && !!b && a.col === b.col && a.row === b.row);

/**
 * The same arrangement on a grid of another size, moving each element as little as possible: an element in the right
 * half keeps its distance to the right edge, one in the left half to the left edge (same for top and bottom). So
 * groups dropped on the left stay on the left and widgets on the right stay on the right; the empty middle stays
 * empty. Sizes in cells never change. `sizes` gives an element's footprint in cells (for the far edge).
 */
export function adaptArrangement(a: Arrangement, to: GridSize, sizes: { groups?: Record<string, { w: number; h: number }>; widgets?: Record<string, { w: number; h: number }> } = {}): Arrangement {
  if (a.grid.cols === to.cols && a.grid.rows === to.rows) return { ...a, grid: { ...to } };
  const move = (c: Cell, size = { w: 1, h: 1 }): Cell => {
    const right = c.col + size.w / 2 > a.grid.cols / 2, bottom = c.row + size.h / 2 > a.grid.rows / 2;
    const col = right ? to.cols - (a.grid.cols - c.col) : c.col;
    const row = bottom ? to.rows - (a.grid.rows - c.row) : c.row;
    return { col: Math.max(0, Math.min(col, Math.max(0, to.cols - size.w))), row: Math.max(0, Math.min(row, Math.max(0, to.rows - size.h))) };
  };
  const groups: Arrangement["groups"] = {}, widgets: Arrangement["widgets"] = {};
  for (const [id, c] of Object.entries(a.groups)) groups[id] = c ? move(c, sizes.groups?.[id]) : null;
  for (const [id, c] of Object.entries(a.widgets)) widgets[id] = move(c, sizes.widgets?.[id]);
  return { grid: { ...to }, groups, widgets };
}

/** Footprints for adaptArrangement from the settings. */
export function footprints(ws: Workspace, panelWidth: number, itemsPerGroup: Record<string, number> = {}) {
  const groups: Record<string, { w: number; h: number }> = {}, widgets: Record<string, { w: number; h: number }> = {};
  for (const g of ws.groups) {
    const n = Math.max(1, itemsPerGroup[g.id] ?? 1), w = Math.max(1, Math.min(g.width ?? panelWidth, n));
    groups[g.id] = { w, h: Math.ceil(n / w) + 1 };
  }
  for (const w of ws.widgets ?? []) widgets[w.id] = spanOf(w as Widget, w.size);
  return { groups, widgets };
}

export const findEntry = (m: LayoutMemory, profile: string, signature: string) => m.entries.find((e) => e.profile === profile && e.signature === signature);

/** Remembers an arrangement (newest first), keeping the memory bounded. Unchanged arrangements return the same memory. */
export function remember(m: LayoutMemory, profile: string, signature: string, state: Pick<DesktopState, "monitors">, a: Arrangement, now = new Date()): LayoutMemory {
  const old = findEntry(m, profile, signature);
  if (old && JSON.stringify(old.arrangement) === JSON.stringify(a) && m.entries[0] === old) return m;
  const entry: MemoryEntry = { profile, signature, label: displayLabel(state), savedAt: now.toISOString(), arrangement: structuredClone(a) };
  return prune({ ...m, entries: [entry, ...m.entries.filter((e) => e !== old)] });
}

export const setCurrent = (m: LayoutMemory, profile: string, signature: string): LayoutMemory =>
  m.current[profile] === signature ? m : { ...m, current: { ...m.current, [profile]: signature } };

function prune(m: LayoutMemory): LayoutMemory {
  const per = new Map<string, number>();
  const keep = m.entries.filter((e) => {
    const n = (per.get(e.profile) ?? 0) + 1;
    per.set(e.profile, n);
    return n <= MEMORY_MAX_PER_PROFILE;
  }).slice(0, MEMORY_MAX);
  // A profile's "current" always has its entry (never pruned away).
  for (const [p, s] of Object.entries(m.current)) {
    if (!keep.some((e) => e.profile === p && e.signature === s)) {
      const e = m.entries.find((x) => x.profile === p && x.signature === s);
      if (e) keep.push(e);
    }
  }
  return keep.length === m.entries.length ? m : { ...m, entries: keep };
}

export interface Transition {
  /** The settings to use for the new configuration (the same object when nothing moves). */
  workspace: Workspace;
  memory: LayoutMemory;
  /** "restored": a remembered arrangement came back; "adapted": first time here; "same": nothing to do. */
  kind: "restored" | "adapted" | "same" | "first";
}

/**
 * The display configuration (or the profile) changed: remember the arrangement of the configuration being left, then
 * bring back the one remembered for the new configuration, or adapt the last one.
 */
export function transition(m: LayoutMemory, profile: string, ws: Workspace, state: Pick<DesktopState, "monitors">, signature: string, grid: GridSize, sizes: Parameters<typeof adaptArrangement>[2] = {}, now = new Date()): Transition {
  const from = m.current[profile];
  if (!from) {
    const mem = setCurrent(remember(m, profile, signature, state, captureArrangement(ws, grid), now), profile, signature);
    return { workspace: ws, memory: mem, kind: "first" };
  }
  if (from === signature) return { workspace: ws, memory: m, kind: "same" };
  // The settings hold the arrangement of the configuration being left; keep its grid size from its entry.
  const left = findEntry(m, profile, from);
  const leftArr = captureArrangement(ws, left?.arrangement.grid ?? grid);
  let mem = left ? { ...m, entries: m.entries.map((e) => (e === left ? { ...e, arrangement: leftArr } : e)) } : remember(m, profile, from, { monitors: [] }, leftArr, now);
  const target = findEntry(mem, profile, signature);
  // Groups and widgets made since this configuration was last seen are adapted from where they are now.
  const adapted = adaptArrangement(leftArr, grid, sizes);
  const arr: Arrangement = target
    ? { grid: { ...grid }, groups: { ...adapted.groups, ...target.arrangement.groups }, widgets: { ...adapted.widgets, ...target.arrangement.widgets } }
    : adapted;
  const next = restoreArrangement(ws, arr);
  mem = setCurrent(remember(mem, profile, signature, state, captureArrangement(next, grid), now), profile, signature);
  return { workspace: next, memory: mem, kind: target ? "restored" : "adapted" };
}
