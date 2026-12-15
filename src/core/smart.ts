// Smart groups: each group sorts NEW desktop icons on its own (smart) or only takes what the user puts in it (manual).
//
// - Identity: a group's rules are its stable id + its own explicit fields (`auto`, `categories`, `rules`), never its
//   name. Renaming, recolouring, a new look, moving, resizing, a language change or a restart change none of them; a new
//   group with the name of a deleted one gets a new id and inherits nothing.
// - New icons only: an icon is new when the workspace's inventory (the keys of `assignments`) does not list it. Icons
//   already on the desktop, and icons the user placed by hand (`manual`), are never sorted again: turning a group on,
//   off or on again only changes where FUTURE icons go.
// - Fallback: an icon no smart group takes (no rule fits, its group is off or deleted, every group is manual, or the
//   guess is too unsure) goes to Unsorted, never to another group (not even the catch-all Applications).
// - Placement (settleIncoming): sorting is not arranging. A new icon fills its group's free space; when that would move
//   any other group, widget or icon it waits in the free corner instead, and nothing else moves.
import { CATEGORIES, ruleMatches, suggestCategory } from "./categorize";
import { computeLayout, isBuiltInGroup, isTransient, orderedGroups, UNSORTED } from "./layout";
import type { MonitorGrid } from "./grid";
import type { Cell, DesktopItem, Group, LayoutOptions, LayoutResult, Rect, Workspace } from "./types";

/** Current version of the smart-groups settings. */
export const SMART_VERSION = 1;
/** A built-in guess below this goes to Unsorted (today's weakest guess, a shortcut with no known word, is 0.4). */
export const MIN_CONFIDENCE = 0.4;

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));
/** One of the groups Desktop Studio suggests (Games, Applications, …): their id is the kind of icon they hold. */
export const isDefaultGroup = (id: string) => CATEGORY_IDS.has(id);

/** Sorts new icons on its own. Older settings (no `auto` yet): the suggested groups and groups with sorting rules did. */
export const isSmart = (g: Pick<Group, "id" | "auto" | "rules">): boolean =>
  !isBuiltInGroup(g.id) && (g.auto ?? (isDefaultGroup(g.id) || !!g.rules?.length));

/** The kinds of icon a group receives when smart. Older settings: a suggested group receives its own kind. */
export const groupCategories = (g: Pick<Group, "id" | "categories">): string[] =>
  (g.categories ?? (isDefaultGroup(g.id) ? [g.id] : [])).filter((c) => CATEGORY_IDS.has(c));

/**
 * Settings from before smart groups get the explicit fields once, from what each group already did: the suggested
 * groups (by id, never by name) stay automatic for their own kind, custom groups with sorting rules stay automatic, other
 * custom groups are manual. Nothing is re-sorted and no group is added or removed. Running it again changes nothing.
 */
export function migrateSmart(ws: Workspace): Workspace {
  if ((ws.smart ?? 0) >= SMART_VERSION) return ws;
  const groups = ws.groups.map((g) => {
    if (g.auto !== undefined) return g;
    const next: Group = { ...g, auto: isSmart(g) };
    if (isDefaultGroup(g.id) && !g.categories) next.categories = [g.id];
    return next;
  });
  return { ...ws, groups, smart: SMART_VERSION };
}

/** Groups in the order the overlap rule uses: shown order, then id, so the same settings always give the same answer. */
const byOrder = (groups: Group[]) => [...groups].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Where a new icon goes: the first smart group whose sorting rule fits its name or type; else the first smart group that
 * receives the kind the built-in guess gives (when the guess is sure enough); else Unsorted.
 */
export function classifyItem(groups: Group[], item: DesktopItem): string {
  const smart = byOrder(groups).filter(isSmart);
  for (const g of smart) if (g.rules?.some((r) => ruleMatches(r, item))) return g.id;
  const s = suggestCategory(item);
  if (s.confidence < MIN_CONFIDENCE) return UNSORTED.id;
  return smart.find((g) => groupCategories(g).includes(s.categoryId))?.id ?? UNSORTED.id;
}

export interface ClassifyOptions {
  /** Hand the sorted icons to settleIncoming (true while the app runs; false when a whole profile or Undo step is put
   *  back, which arranges the desktop anyway). */
  settle?: boolean;
}

/**
 * Sorts the icons the workspace has never seen (made while the app ran, or while it was closed) and adds them to its
 * inventory. Groups are never made, recreated or removed here. An icon a group takes goes to the end of the group, so
 * the icons already there keep their places. Icons that come and go on their own (Office's "~$" files) wait until they
 * stay. Returns the same workspace object when nothing is new.
 */
export function classifyNew(ws0: Workspace, items: DesktopItem[], o: ClassifyOptions = {}): { workspace: Workspace; added: string[] } {
  const ws = migrateSmart(ws0);
  const fresh = items.filter((i) => !(i.id in ws.assignments) && !isTransient(i));
  if (!fresh.length) return { workspace: ws, added: [] };
  const assignments = { ...ws.assignments };
  const groups = ws.groups.map((g) => ({ ...g }));
  const byId = new Map(groups.map((g) => [g.id, g]));
  const freshIds = new Set(fresh.map((i) => i.id));
  const byName = (a: DesktopItem, b: DesktopItem) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
  for (const it of fresh) {
    const gid = classifyItem(groups, it);
    assignments[it.id] = gid;
    const g = byId.get(gid);
    if (!g) continue;
    // Write down the order the group shows now (it may only be by name so far), then add the new icon after it.
    const rank = new Map(g.itemOrder.map((id, k) => [id, k]));
    const members = items.filter((i) => !freshIds.has(i.id) && assignments[i.id] === gid)
      .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || byName(a, b)).map((i) => i.id);
    const known = new Set(members);
    g.itemOrder = [...members, ...g.itemOrder.filter((id) => !known.has(id) && id !== it.id), it.id];
    freshIds.delete(it.id); // later new icons of this batch go after it
  }
  const added = fresh.map((i) => i.id);
  const incoming = o.settle === false ? ws.incoming : [...new Set([...(ws.incoming ?? []), ...added])];
  const next: Workspace = { ...ws, groups, assignments };
  if (incoming?.length) next.incoming = incoming; else delete next.incoming;
  return { workspace: next, added };
}

/** Marks icons as placed by the user (a drag, "Move to", taking them out of a group). */
export function markManual(ws: Workspace, ids: string[]): Workspace {
  if (!ids.length) return ws;
  const manual = { ...(ws.manual ?? {}) };
  for (const id of ids) manual[id] = true;
  return { ...ws, manual };
}

/** Turns a group's automatic sorting on or off. Its icons and its rules always stay; on again only affects new icons. */
export function setSmart(ws: Workspace, id: string, on: boolean, categories?: string[]): Workspace {
  return {
    ...ws,
    groups: ws.groups.map((g) => {
      if (g.id !== id || isBuiltInGroup(id)) return g;
      const next: Group = { ...g, auto: on };
      if (categories) next.categories = [...new Set(categories.filter((c) => CATEGORY_IDS.has(c)))];
      return next;
    }),
  };
}

/** Deletes a group: its icons go to Unsorted (their files are not touched) and sorting never makes the group again. */
export function deleteGroup(ws: Workspace, id: string): Workspace {
  const assignments = { ...ws.assignments };
  for (const k of Object.keys(assignments)) if (assignments[k] === id) assignments[k] = UNSORTED.id;
  const deleted = isBuiltInGroup(id) || ws.deleted?.includes(id) ? ws.deleted : [...(ws.deleted ?? []), id];
  return { ...ws, groups: ws.groups.filter((g) => g.id !== id).map((g, i) => ({ ...g, order: i })), assignments, ...(deleted ? { deleted } : {}) };
}

/** The next change the user makes arranges the desktop again: icons waiting in the corner join their groups then. */
export function releaseParked(ws: Workspace): Workspace {
  if (!ws.parked) return ws;
  const { parked: _p, ...rest } = ws;
  return rest;
}

/** Icons that do not take part in the layout right now: waiting in the corner, or sorted and not placed yet. */
export function waitingIds(ws: Workspace | null | undefined): ReadonlySet<string> {
  if (!ws?.parked?.length && !ws?.incoming?.length) return EMPTY;
  return new Set([...(ws.parked ?? []), ...(ws.incoming ?? [])]);
}
const EMPTY: ReadonlySet<string> = new Set();

/** A short description of what a smart group receives, for its settings: kind names (English, translate when shown) and
 *  its own words. */
export function receives(g: Group): { kinds: string[]; words: string[] } {
  return { kinds: groupCategories(g).map((c) => CATEGORIES.find((x) => x.id === c)!.name), words: g.rules ?? [] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Placement

export interface SettleInput {
  items: DesktopItem[];
  ws: Workspace;
  grid: MonitorGrid;
  opts: LayoutOptions;
  avoid?: Rect[];
  dupes?: Record<string, string>;
}

export interface SettleResult {
  /** The workspace with `incoming` cleared, `parked` updated and, when needed, the groups pinned where they are. */
  workspace: Workspace;
  /** New icons placed in their group / waiting in the corner. */
  placed: string[];
  parked: string[];
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** Nothing but the receiving groups changed: every other group, every widget and every icon outside those groups is where
 *  it was, the receiving groups only grew downwards, and nothing more stays off-screen. */
function safe(before: LayoutResult, after: LayoutResult, receiving: Set<string>, outside: string[]): boolean {
  const bw = before.widgets ?? [], aw = after.widgets ?? [];
  if (bw.length !== aw.length || bw.some((w, k) => w.widget.id !== aw[k].widget.id || !sameRect(w.cells, aw[k].cells))) return false;
  const now = new Map(after.frames.map((f) => [f.groupId, f.cells]));
  for (const f of before.frames) {
    const c = now.get(f.groupId);
    if (!c || c.x !== f.cells.x || c.y !== f.cells.y || c.w !== f.cells.w) return false;
    if (!receiving.has(f.groupId) && c.h !== f.cells.h) return false;
  }
  for (const id of outside) {
    const a = before.placements[id], b = after.placements[id];
    if (!a || !b || a.col !== b.col || a.row !== b.row) return false;
  }
  return after.overflow.length <= before.overflow.length;
}

/** Every user group pinned on the spot it has now (what dragging a group does to the others), so a growing group can use
 *  free space below it without the automatic arrangement moving its neighbours. */
function frozen(ws: Workspace, l: LayoutResult): Workspace {
  const at = new Map(l.frames.map((f) => [f.groupId, f.cells]));
  return { ...ws, groups: ws.groups.map((g) => { const c = at.get(g.id); return c && !g.pin ? { ...g, pin: { col: c.x, row: c.y - 1 } as Cell } : g; }) };
}

/**
 * Places the icons sorted a moment ago (`ws.incoming`) without arranging the desktop: one by one, each new icon joins its
 * group only if nothing else on the desktop moves. When a group needs a new row and the automatic arrangement would push
 * its neighbours, the groups are kept where they are (pinned) and the row goes into free space below; if even that would
 * move or cover something, the icon waits in the free corner (`parked`) and the layout stays as it is.
 */
export function settleIncoming(i: SettleInput): SettleResult {
  const { items, grid, opts, avoid = [], dupes = {} } = i;
  const present = new Set(items.map((x) => x.id));
  const incoming = (i.ws.incoming ?? []).filter((id) => present.has(id));
  const parked = new Set((i.ws.parked ?? []).filter((id) => present.has(id)));
  let ws: Workspace = { ...i.ws };
  delete ws.incoming;
  const placed: string[] = [];
  const parkedNow: string[] = [];
  const layoutOf = (w: Workspace, wait: Set<string>) => computeLayout(items, w, grid, opts, avoid, dupes, wait);
  for (const id of incoming) {
    const rest = new Set([...parked, ...incoming.filter((x) => x !== id && !placed.includes(x))]);
    const waitAll = new Set([...rest, id]);
    // Which group it lands in, and which icons sit outside every group that grows (they must not move).
    const groups = orderedGroups(items.filter((x) => !rest.has(x.id)), ws, opts, dupes);
    const home = groups.find((g) => g.items.some((x) => x.id === id));
    if (!home) { placed.push(id); continue; } // hidden, or not in a group: nothing to place
    const receiving = new Set([home.group.id]);
    const outside = groups.filter((g) => g.group.id !== home.group.id).flatMap((g) => g.items.map((x) => x.id));
    const before = layoutOf(ws, waitAll);
    if (safe(before, layoutOf(ws, rest), receiving, outside)) { placed.push(id); continue; }
    const still = frozen(ws, before);
    if (safe(before, layoutOf(still, waitAll), new Set(), outside.concat(home.items.filter((x) => x.id !== id).map((x) => x.id)))
      && safe(before, layoutOf(still, rest), receiving, outside)) { ws = still; placed.push(id); continue; }
    parked.add(id);
    parkedNow.push(id);
  }
  if (parked.size) ws.parked = [...parked]; else delete ws.parked;
  return { workspace: ws, placed, parked: parkedNow };
}
