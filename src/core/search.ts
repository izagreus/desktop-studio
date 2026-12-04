// Quick search: finds desktop items by name. Pure: no DOM.
import type { DesktopItem, Workspace } from "./types";

export interface Hit { item: DesktopItem; group: string | null; color: string | null }

/** Lower case, no accents or Arabic marks, alef/yeh/teh-marbuta forms made one, so "احمد" finds "أحمد". */
export function fold(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLocaleLowerCase()
    .trim();
}

/** Best first: the name starts with it, then a word in it does, then it is anywhere in the name; then shorter names.
 *  Several words must all be found. An empty query lists everything by name. */
export function searchItems(items: DesktopItem[], ws: Workspace | null, query: string, limit = 50): Hit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const scored: { hit: Hit; score: number }[] = [];
  for (const item of items) {
    if (item.hidden) continue;
    const name = fold(item.name);
    let score = 0;
    let ok = true;
    for (const w of words) {
      const at = name.indexOf(w);
      if (at < 0) { ok = false; break; }
      score += at === 0 ? 0 : /[\s._\-()[\]]/.test(name[at - 1]) ? 1 : 2;
    }
    if (!ok) continue;
    const g = ws ? ws.groups.find((x) => x.id === ws.assignments[item.id]) : undefined;
    scored.push({ hit: { item, group: g?.name ?? null, color: g?.color ?? null }, score: score * 1000 + name.length });
  }
  scored.sort((a, b) => a.score - b.score || a.hit.item.name.localeCompare(b.hit.item.name));
  return scored.slice(0, limit).map((s) => s.hit);
}

/** What to hand Windows to open the item: the shortcut file itself (so its own start folder and arguments apply). */
export const openPath = (item: DesktopItem) => item.parsingPath;

/** An app from the Start menu, shaped like a desktop item so the same search and icons work. */
export interface StartApp { name: string; path: string }
export const appItem = (a: StartApp): DesktopItem => ({
  id: "app:" + a.path, name: a.name, parsingPath: a.path, kind: "application", ext: null,
  source: "other", hidden: false, position: { x: 0, y: 0 },
});
export const isApp = (item: DesktopItem) => item.id.startsWith("app:");

/** Desktop first, then Start menu apps (only once something is typed, and not the ones already on the desktop). */
export function searchAll(items: DesktopItem[], apps: DesktopItem[], ws: Workspace | null, query: string, limit = 50): Hit[] {
  const desk = searchItems(items, ws, query, limit);
  if (!fold(query) || !apps.length) return desk;
  const have = new Set(desk.map((h) => fold(h.item.name)));
  const more = searchItems(apps, null, query, limit).filter((h) => !have.has(fold(h.item.name)));
  return [...desk, ...more].slice(0, limit);
}
