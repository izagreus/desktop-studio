// Studio navigation: which page shows, back history, each page's scroll position, and a pending jump target.
// Pure: no React, no DOM. The shell keeps one NavState; pages read their own slice.
import type { IconName } from "../ui/icons";

export const PAGES = [
  { id: "desktop", label: "Desktop", icon: "monitor" },
  { id: "groups", label: "Groups", icon: "group" },
  { id: "widgets", label: "Widgets", icon: "widget" },
  { id: "island", label: "Notch & Island", icon: "notch" },
  { id: "wallpapers", label: "Wallpapers", icon: "image" },
  { id: "appearance", label: "Appearance", icon: "palette" },
  { id: "profiles", label: "Profiles", icon: "profiles" },
  { id: "settings", label: "Settings", icon: "settings" },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];
export type PageId = (typeof PAGES)[number]["id"];
export const isPage = (v: unknown): v is PageId => PAGES.some((p) => p.id === v);

export interface NavState {
  page: PageId;
  /** Pages visited before, most recent last (for Back). */
  back: PageId[];
  /** Where each page was scrolled when it was left. */
  scroll: Partial<Record<PageId, number>>;
  /** Set by a jump (settings search, "Edit group"…): the page scrolls to this anchor once and clears it. */
  target: string | null;
}

export type NavAction =
  | { type: "go"; page: PageId; scrollTop: number; target?: string | null }
  | { type: "back"; scrollTop: number }
  | { type: "consumed" };

export const START: NavState = { page: "desktop", back: [], scroll: {}, target: null };
const BACK_MAX = 30;

export function navReduce(s: NavState, a: NavAction): NavState {
  switch (a.type) {
    case "go": {
      if (a.page === s.page) return a.target ? { ...s, target: a.target } : s;
      return { page: a.page, back: [...s.back, s.page].slice(-BACK_MAX), scroll: { ...s.scroll, [s.page]: a.scrollTop }, target: a.target ?? null };
    }
    case "back": {
      const prev = s.back[s.back.length - 1];
      if (!prev) return s;
      return { page: prev, back: s.back.slice(0, -1), scroll: { ...s.scroll, [s.page]: a.scrollTop }, target: null };
    }
    case "consumed":
      return s.target ? { ...s, target: null } : s;
  }
}

/** The scroll position to restore when a page shows (0 for a page never seen, or one opened for a jump). */
export const scrollFor = (s: NavState) => (s.target ? 0 : s.scroll[s.page] ?? 0);

/** Next / previous page for arrow keys in the sidebar (wraps). */
export function step(page: PageId, d: 1 | -1): PageId {
  const i = PAGES.findIndex((p) => p.id === page);
  return PAGES[(i + d + PAGES.length) % PAGES.length].id;
}
