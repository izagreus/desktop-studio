import { suggestCategory, type Suggestion } from "./categorize";
import type { DesktopItem, DesktopState, Snapshot } from "./types";

export interface ChangeReport {
  added: { item: DesktopItem; suggestion: Suggestion }[];
  removed: { id: string; name: string }[];
  movedOutside: { id: string; name: string }[];
  possibleRenames: { fromId: string; fromName: string; to: DesktopItem }[];
}

const stem = (name: string) => name.toLowerCase().replace(/\s*\(\d+\)$/, "").replace(/\s*-\s*(shortcut|copy)$/, "");

/**
 * Compare a fresh scan with the last known baseline. Produces suggestions only; nothing is applied.
 * A removed + added pair with the same extension and similar name is reported as a possible rename.
 */
export function detectChanges(baseline: Snapshot, current: DesktopState): ChangeReport {
  const now = new Map(current.items.map((i) => [i.id, i]));
  const addedItems = current.items.filter((i) => !(i.id in baseline.positions));
  const removed = Object.keys(baseline.positions)
    .filter((id) => !now.has(id))
    .map((id) => ({ id, name: baseline.names[id] ?? id }));

  const possibleRenames: ChangeReport["possibleRenames"] = [];
  const ext = (id: string) => id.match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  for (const r of removed) {
    const match = addedItems.find(
      (a) => ext(a.id) === ext(r.id) && (stem(a.name) === stem(r.name) || a.position.x === baseline.positions[r.id].x && a.position.y === baseline.positions[r.id].y),
    );
    if (match && !possibleRenames.some((p) => p.to.id === match.id)) possibleRenames.push({ fromId: r.id, fromName: r.name, to: match });
  }

  const movedOutside = current.items
    .filter((i) => i.id in baseline.positions)
    .filter((i) => baseline.positions[i.id].x !== i.position.x || baseline.positions[i.id].y !== i.position.y)
    .map((i) => ({ id: i.id, name: i.name }));

  return {
    added: addedItems.map((item) => ({ item, suggestion: suggestCategory(item) })),
    removed,
    movedOutside,
    possibleRenames,
  };
}
