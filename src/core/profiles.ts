// Profiles: several complete set-ups of the desktop (groups, widgets, arrangement, look, wallpaper, island) to switch between.
// The active profile IS the live state, so it has no stored copy; the others wait here with theirs.
import { t } from "./i18n";
import type { LayoutOptions, Workspace } from "./types";
import { normalizeWallpaper, type Wallpaper } from "./wallpapers";

/** What is drawn on the desktop. Arranging icons has its own switch (pause), which is not part of a profile. */
export interface Features { groups: boolean; widgets: boolean }
export const ALL_ON: Features = { groups: true, widgets: true };
/** Only an explicit "off" counts: settings files from before this existed have everything on. */
export const normalizeFeatures = (v: unknown): Features => ({ groups: (v as any)?.groups !== false, widgets: (v as any)?.widgets !== false });

export interface ProfileData {
  features?: Features;
  workspace: Workspace;
  opts: Partial<LayoutOptions>;
  island: "off" | "notch" | "island";
  islandLook?: { color: string; text: string; opacity: number; glass?: boolean; screen?: import("./displays").DisplayRef };
  wallpaper: Wallpaper | null;
}
/** `at`: "HH:MM", the desktop switches to this profile by itself at that time every day. */
export interface Profile { id: string; name: string; data: ProfileData | null; at?: string }
/** An empty list = profiles are not used yet; the live state then counts as "main". */
export interface Profiles { active: string; list: Profile[] }

export const NO_PROFILES: Profiles = { active: "main", list: [] };
export const cleanName = (s: string) => s.trim().slice(0, 30);

/** From the settings file: drops what can't be used and always keeps an entry for the live state. */
export function normalizeProfiles(v: unknown): Profiles {
  const p = v as Partial<Profiles> | null | undefined;
  if (!p || typeof p.active !== "string" || !Array.isArray(p.list) || !p.list.length) return NO_PROFILES;
  const active = p.active, seen = new Set<string>(), list: Profile[] = [];
  for (const x of p.list) {
    if (typeof x?.id !== "string" || typeof x.name !== "string" || seen.has(x.id)) continue;
    const d = x.data, ws = d?.workspace;
    if (x.id !== active && !(Array.isArray(ws?.groups) && ws?.assignments && typeof ws.assignments === "object")) continue;
    seen.add(x.id);
    list.push({ id: x.id, name: cleanName(x.name) || t("Profile"), ...(isTime(x.at) ? { at: x.at } : {}), data: x.id === active || !d ? null : {
      ...d, island: d.island === "notch" || d.island === "island" ? d.island : "off", wallpaper: normalizeWallpaper(d.wallpaper),
    } });
  }
  if (!seen.has(active)) list.unshift({ id: active, name: t("Main"), data: null });
  return { active, list };
}

/** The live state becomes a second profile that starts as a copy; nothing on the desktop changes. */
export function addProfile(p: Profiles, id: string, name: string, live: ProfileData): Profiles {
  const list = p.list.length ? p.list : [{ id: p.active, name: t("Main"), data: null }];
  return { active: id, list: [...list.map((x) => (x.id === p.active ? { ...x, data: live } : x)), { id, name: cleanName(name) || t("Profile {n}", { n: list.length + 1 }), data: null }] };
}

/** Puts the live state away and hands out the other one. Null when there is nothing to switch to. */
export function switchTo(p: Profiles, id: string, live: ProfileData): { profiles: Profiles; data: ProfileData } | null {
  const data = p.list.find((x) => x.id === id)?.data;
  if (id === p.active || !data) return null;
  return { data, profiles: { active: id, list: p.list.map((x) => (x.id === p.active ? { ...x, data: live } : x.id === id ? { ...x, data: null } : x)) } };
}

/** Change the waiting workspaces, e.g. after a file was renamed on the desktop. Same object back when nothing changed. */
export function mapWaiting(p: Profiles, fn: (ws: Workspace) => Workspace): Profiles {
  let hit = false;
  const list = p.list.map((x) => {
    const ws = x.data && fn(x.data.workspace);
    if (!x.data || !ws || ws === x.data.workspace) return x;
    hit = true;
    return { ...x, data: { ...x.data, workspace: ws } };
  });
  return hit ? { ...p, list } : p;
}

export const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** The profile whose switch time passed last in (from, to], local time. Null when none did.
 *  Used every half minute, and after the PC slept: then the last one that came due wins. */
export function dueProfile(list: Profile[], from: number, to: number): string | null {
  if (!(to > from)) return null;
  let best: { id: string; when: number } | null = null;
  for (const p of list) {
    if (!isTime(p.at)) continue;
    const [h, m] = p.at.split(":").map(Number);
    const d = new Date(to);
    d.setHours(h, m, 0, 0);
    if (d.getTime() > to) d.setDate(d.getDate() - 1); // the latest time it was due, at or before "to"
    const when = d.getTime();
    if (when > from && (!best || when > best.when)) best = { id: p.id, when };
  }
  return best?.id ?? null;
}
