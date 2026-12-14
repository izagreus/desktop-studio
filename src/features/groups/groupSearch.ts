// Groups page search: which groups show for a query, and which stays selected. Pure.
import { fold } from "../../core/search";

export interface GroupLike { id: string; name: string }

/** A group matches when its name, or the name of one of its icons, has every word of the query (folded). */
export function matchGroups<G extends GroupLike>(groups: G[], q: string, iconNames: (g: G) => string[]): G[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  return groups.filter((g) => {
    const text = fold([g.name, ...iconNames(g)].join(" "));
    return words.every((w) => text.includes(w));
  });
}

/** Keep the selection while it still shows; else the first match; with no match, nothing (the page says so). */
export function keepSelection(shown: GroupLike[], selected: string | null, q: string, all: GroupLike[]): string | null {
  if (selected && shown.some((g) => g.id === selected)) return selected;
  if (shown.length) return shown[0].id;
  return q.trim() ? null : all[0]?.id ?? null;
}
