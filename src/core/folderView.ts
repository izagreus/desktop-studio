// Folder widget: its order (as Explorer's "Sort by") and which rows of a long list are drawn. Pure: no DOM.
import type { FolderSort, FolderSortBy } from "./widgets";

/** A widget that never picked an order shows the newest things first, as it always did. */
export const SORT_DEFAULT: FolderSort = { by: "modified", desc: true, foldersFirst: false };
export const SORT_BYS: FolderSortBy[] = ["name", "modified", "created", "size", "type"];

export const sortOf = (s?: Partial<FolderSort> | null): FolderSort => {
  const by = s?.by && SORT_BYS.includes(s.by) ? s.by : null;
  if (!by) return { ...SORT_DEFAULT, foldersFirst: !!s?.foldersFirst };
  return { by, desc: typeof s?.desc === "boolean" ? s.desc : firstDesc(by), foldersFirst: !!s?.foldersFirst };
};

/** The way a column starts when picked, as in Explorer: names and types A to Z, dates and sizes newest/largest first. */
export const firstDesc = (by: FolderSortBy) => by === "modified" || by === "created" || by === "size";

/** Picking a column: the same one keeps its direction, another starts its own way. */
export const pickBy = (s: FolderSort, by: FolderSortBy): FolderSort => (s.by === by ? s : { ...s, by, desc: firstDesc(by) });

export const sameSort = (a: FolderSort, b: FolderSort) => a.by === b.by && a.desc === b.desc && a.foldersFirst === b.foldersFirst;

/** A file's full path from its folder and name ("D:\" already ends with the separator). */
export const joinPath = (dir: string, name: string) => (!dir ? name : /[\\/]$/.test(dir) ? dir + name : `${dir}\\${name}`);

/** Rows [from, to) to draw for this scroll position, with a few extra on each side so a fast scroll shows no gap. */
export function rowWindow(scrollTop: number, viewH: number, step: number, count: number, extra = 4): [number, number] {
  if (count <= 0) return [0, 0];
  if (!(step > 0) || !(viewH > 0)) return [0, Math.min(count, 30)];
  const from = Math.max(0, Math.floor(scrollTop / step) - extra);
  const to = Math.min(count, Math.ceil((scrollTop + viewH) / step) + extra);
  return [Math.min(from, to), to];
}

/** The browser preview has no folder to read: its sample rows are sorted here (the app sorts in Rust, folders.rs). */
export interface SampleEntry { name: string; dir: boolean; modified: number; created: number; size: number }
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const typeOf = (e: SampleEntry) => (e.dir ? "" : /.\.([^.]+)$/.exec(e.name)?.[1]?.toLowerCase() ?? "");
export function sortSample<T extends SampleEntry>(list: T[], s: FolderSort): T[] {
  const col = (a: T, b: T) =>
    s.by === "name" ? collator.compare(a.name, b.name)
      : s.by === "type" ? (typeOf(a) < typeOf(b) ? -1 : typeOf(a) > typeOf(b) ? 1 : 0)
        : (a[s.by] as number) - (b[s.by] as number);
  return [...list].sort((a, b) => {
    if (s.foldersFirst && a.dir !== b.dir) return a.dir ? -1 : 1;
    const c = col(a, b);
    return (s.desc ? -c : c) || collator.compare(a.name, b.name);
  });
}
