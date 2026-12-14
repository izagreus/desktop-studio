// Settings search: a small local index over every setting (and the feature pages that hold their own settings).
// Pure: no DOM, no React. The index is built once per language; a query only scores the prepared strings.
import { fold } from "./search";

/** One searchable place: a setting row, or a whole feature page. */
export interface SearchEntry {
  /** Unique id; also the DOM anchor the UI scrolls to (data-setting="..."). */
  id: string;
  /** The page that holds it: "settings" or a feature page such as "island". */
  page: string;
  /** The Settings section (or page tab) that holds it. */
  section: string;
  /** Shown in the results, already translated. */
  title: string;
  /** Translated section name, shown under the title. */
  sectionLabel: string;
  /** Translated description, optional. */
  desc?: string;
  /** Extra words: English and translated titles, option values, internal terms. Not shown. */
  terms?: string[];
}

/** Words people use for the same thing. A query word that is in a set also matches every other word of that set. */
export const SYNONYMS: string[][] = [
  ["startup", "start", "autostart", "boot", "launch", "login", "logon", "sign in", "windows start"],
  ["dark", "light", "theme", "appearance", "colour", "color", "app color"],
  ["tray", "minimize", "minimise", "notification area", "close", "quit", "exit"],
  ["wallpaper", "background", "animated", "video", "picture", "moving", "scene", "wallpaper engine"],
  ["widget", "widgets", "mixer", "weather", "notes", "note", "clock", "calendar", "specs", "usage"],
  ["notch", "island", "music", "timer", "media", "dynamic island"],
  ["reset", "restore", "defaults", "default", "recovery", "undo", "original", "start over"],
  ["shortcut", "shortcuts", "hotkey", "hotkeys", "keyboard", "keys"],
  ["language", "lang", "arabic", "english", "translation"],
  ["update", "updates", "version", "upgrade"],
  ["search", "find", "quick search"],
  ["clean", "hide", "clean screen", "focus"],
  ["export", "import", "save", "load", "file", "backup"],
  ["report", "problem", "diagnostics", "log", "bug", "feedback"],
  ["group", "groups", "panel", "panels", "folder"],
  ["arrange", "sort", "organize", "organise", "tidy", "auto arrange"],
  // Arabic: the common words for the same sets (folded, so any alef or ta marbuta form matches).
  ["تشغيل", "بدء", "بدء التشغيل", "الاقلاع", "ويندوز", "تلقائي", "تشغيل تلقائي"],
  ["داكن", "فاتح", "سمه", "المظهر", "مظهر", "لون", "وضع", "الوضع الداكن", "الوضع الفاتح"],
  ["خلفيه", "خلفيات", "متحركه", "صوره"],
  ["ويدجت", "مكون", "الطقس", "ملاحظه", "ملاحظات", "الساعه", "التقويم", "الصوت"],
  ["النتوء", "الجزيره", "نتوء", "جزيره", "موسيقي", "مؤقت"],
  ["اعاده", "استعاده", "افتراضي", "الافتراضيه", "استرداد", "الاصلي"],
  ["اختصار", "اختصارات", "لوحه المفاتيح"],
  ["تحديث", "تحديثات", "اصدار"],
];

/** Folded synonym sets, and a word → set index. */
const FOLDED = SYNONYMS.map((set) => set.map(fold));
const BY_WORD = new Map<string, number[]>();
FOLDED.forEach((set, i) => set.forEach((w) => BY_WORD.set(w, [...(BY_WORD.get(w) ?? []), i])));

/** Every way to spell what the word means: the word itself, plus its synonyms (only for whole known words). */
export function expand(word: string): string[] {
  const w = fold(word);
  // Arabic: "السمة" also matches "سمة" (the definite article is dropped as a second form).
  const bare = w.length > 3 && w.startsWith("ال") ? w.slice(2) : w;
  return [...new Set([w, bare, ...[w, bare].flatMap((x) => (BY_WORD.get(x) ?? []).flatMap((i) => FOLDED[i]))])];
}

interface Prepared { entry: SearchEntry; title: string; text: string }

/** Built once per entry list (and language): the folded strings a query is matched against. */
export function buildIndex(entries: SearchEntry[]): Prepared[] {
  return entries.map((entry) => ({
    entry,
    title: fold(entry.title),
    text: fold([entry.title, entry.sectionLabel, entry.section, entry.desc ?? "", ...(entry.terms ?? [])].join(" \u0001 ")),
  }));
}

/** Splits a query into folded words. Words of a multi-word synonym ("sign in") still match one by one. */
const wordsOf = (q: string) => fold(q).split(/\s+/).filter(Boolean);

/**
 * Every word of the query must match (the word itself or one of its synonyms), anywhere in the entry.
 * Ranking: title starts with it < a title word starts with it < in the title < synonym in the title < elsewhere.
 */
export function searchIndex(index: Prepared[], query: string, limit = 30): SearchEntry[] {
  const words = wordsOf(query);
  if (!words.length) return [];
  const scored: { e: SearchEntry; score: number }[] = [];
  for (const p of index) {
    let score = 0;
    let ok = true;
    for (const w of words) {
      const forms = expand(w);
      let best = Infinity;
      forms.forEach((f, i) => {
        const syn = i > 0 ? 3 : 0;
        const at = p.title.indexOf(f);
        if (at === 0) best = Math.min(best, syn);
        // A word of the title that starts with it; only inside a word ("board" in "Keyboard") ranks like the rest of the text.
        else if (at > 0) best = Math.min(best, syn + ((" " + p.title).includes(" " + f) ? 1 : 7));
        // Elsewhere (description, terms): a word that starts with it ranks before one that only contains it ("board" is not "keyboard").
        else if (p.text.includes(f)) best = Math.min(best, syn + ((" " + p.text).includes(" " + f) ? 6 : 7));
      });
      if (best === Infinity) { ok = false; break; }
      score += best;
    }
    if (ok) scored.push({ e: p.entry, score: score * 1000 + p.title.length });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((s) => s.e);
}
