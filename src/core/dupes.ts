// Repeated icons: files on the desktop that are copies of one another (see dupes.rs for the keys). Pure: no I/O.
import type { DesktopItem } from "./types";

const COPY = / - (copy|نسخة)( \(\d+\))?$| \(\d+\)$/i;
const stem = (name: string) => name.replace(/\.[^.\\/]{1,8}$/, "");
/** A name Windows gives a copy: "X - Copy", "X - Copy (3)", "X (2)". */
export function copyName(name: string): boolean {
  return COPY.test(stem(name));
}
/** The name without Windows' copy ending: "X - Copy (3)" -> "x". */
export const baseName = (name: string) => stem(name).replace(COPY, "").trim().toLowerCase();

/**
 * Copy -> the icon it repeats. Items with the same key and the same name (apart from a copy ending) form a set: two
 * differently named shortcuts to one app were made on purpose and both stay. In a set, the one kept is a name that is not a copy's
 * ("X" over "X - Copy"), then the shortest name, then the first by name. Items with no key are never copies.
 */
export function findDupes(items: DesktopItem[], keyOfPath: Record<string, string>): Record<string, string> {
  const sets = new Map<string, DesktopItem[]>();
  for (const it of items) {
    const k = keyOfPath[it.parsingPath] && `${keyOfPath[it.parsingPath]}|${baseName(it.name)}`;
    if (k) (sets.get(k) ?? sets.set(k, []).get(k)!).push(it);
  }
  const out: Record<string, string> = {};
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    const keep = [...set].sort((a, b) => Number(copyName(a.name)) - Number(copyName(b.name)) || a.name.length - b.name.length
      || a.name.localeCompare(b.name, undefined, { numeric: true }))[0];
    for (const it of set) if (it.id !== keep.id) out[it.id] = keep.id;
  }
  return out;
}
