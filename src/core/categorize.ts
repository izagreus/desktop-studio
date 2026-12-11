import { LANGS, t, type Lang } from "./i18n";
import type { DesktopItem, Group, Workspace } from "./types";

export interface CategoryDef { id: string; name: string; color: string; keywords: string[] }

/** Built-in suggestions. Users can rename/recolor/reorder; these only seed the first workspace. */
export const CATEGORIES: CategoryDef[] = [
  { id: "system", name: "System", color: "#8a8f98", keywords: [] },
  {
    id: "games", name: "Games", color: "#e5534b",
    keywords: ["steam", "epic games", "gog", "riot", "ea app", "battle.net", "ubisoft", "uplay", "xbox", "minecraft",
      "counter-strike", "valorant", "league of legends", "fortnite", "rockstar", "game"],
  },
  {
    id: "media", name: "Media & Creative", color: "#c678dd",
    keywords: ["obs", "vlc", "audacity", "blender", "davinci", "resolve", "premiere", "photoshop", "illustrator",
      "after effects", "lightroom", "gimp", "krita", "spotify", "capcut", "handbrake", "craft", "wallpaper engine", "media player"],
  },
  {
    id: "work", name: "Work & Dev", color: "#3d8bff",
    keywords: ["visual studio", "code", "git", "github", "postman", "terminal", "word", "excel", "powerpoint", "outlook",
      "teams", "slack", "notion", "office", "jetbrains", "android studio", "docker", "figma", "zoom"],
  },
  {
    id: "internet", name: "Internet & Social", color: "#2bb673",
    keywords: ["chrome", "edge", "firefox", "brave", "opera", "browser", "telegram", "discord", "signal", "whatsapp",
      "messenger", "skype", "anydesk", "teamviewer", "download manager", "qbittorrent"],
  },
  {
    id: "utilities", name: "Utilities", color: "#d19a66",
    keywords: ["cpu-z", "gpu-z", "afterburner", "recuva", "ccleaner", "7-zip", "winrar", "bitwarden", "keepass",
      "driver", "hotspot", "clicker", "monitor", "watch", "hwinfo", "everything", "powertoys"],
  },
  { id: "documents", name: "Documents", color: "#56b6c2", keywords: [] },
  { id: "folders", name: "Folders", color: "#e2b93d", keywords: [] },
  { id: "apps", name: "Applications", color: "#61afef", keywords: [] },
];

const DOC_EXT = new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "rtf", "odt", "csv", "json", "log"]);
const MEDIA_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "heic", "mp4", "mov", "mkv", "avi", "mp3", "wav", "flac", "psd", "ai", "svg"]);

export interface Suggestion { categoryId: string; confidence: number; reason: string }

function keywordHit(text: string, keywords: string[]): string | null {
  for (const k of keywords) {
    // word-ish boundary so "code" does not match "barcode"
    const re = new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`);
    if (re.test(text)) return k;
  }
  return null;
}

export function suggestCategory(item: DesktopItem): Suggestion {
  if (item.kind === "system") return { categoryId: "system", confidence: 1, reason: "Windows system item" };
  if (item.kind === "folder") return { categoryId: "folders", confidence: 0.9, reason: "Folder" };
  if (item.kind === "file") {
    if (item.ext && DOC_EXT.has(item.ext)) return { categoryId: "documents", confidence: 0.9, reason: `.${item.ext} document` };
    if (item.ext && MEDIA_EXT.has(item.ext)) return { categoryId: "media", confidence: 0.85, reason: `.${item.ext} media file` };
    return { categoryId: "documents", confidence: 0.5, reason: "Loose file" };
  }
  const text = `${item.name} ${item.target ?? ""}`.toLowerCase();
  // Order matters: specific categories before broad ones ("Epic Games Launcher" is games, not utilities).
  for (const id of ["games", "media", "work", "internet", "utilities"]) {
    const cat = CATEGORIES.find((c) => c.id === id)!;
    const hit = keywordHit(text, cat.keywords);
    if (hit) return { categoryId: id, confidence: 0.8, reason: `matched “${hit}”` };
  }
  if (item.kind === "internetShortcut") {
    // Desktop .url shortcuts are most often store-launched games (steam://rungameid/...).
    return { categoryId: "games", confidence: 0.45, reason: "Internet shortcut (usually a store game)" };
  }
  return { categoryId: "apps", confidence: 0.4, reason: "Shortcut with no known keyword" };
}

/** Create a first workspace from suggestions; only categories that receive items become groups. */
export function suggestWorkspace(items: DesktopItem[]): Workspace {
  const assignments: Record<string, string> = {};
  const used = new Set<string>();
  for (const it of items) {
    const s = suggestCategory(it);
    assignments[it.id] = s.categoryId;
    used.add(s.categoryId);
  }
  const groups: Group[] = CATEGORIES.filter((c) => used.has(c.id)).map((c, i) => ({
    id: c.id, name: t(c.name), color: c.color, order: i, itemOrder: [],
  }));
  return { groups, assignments };
}

/**
 * Sorts only the given icons (ones left without a group) by their type. An icon whose kind already has a group goes
 * into it; a kind with no group gets its group back, added after the others. Groups the user has stay as they are.
 */
export function sortLoose(ws: Workspace, loose: DesktopItem[]): { workspace: Workspace; moved: number } {
  if (!loose.length) return { workspace: ws, moved: 0 };
  const groups = [...ws.groups];
  const assignments = { ...ws.assignments };
  for (const it of loose) {
    const id = suggestCategory(it).categoryId;
    if (!groups.some((g) => g.id === id)) {
      const c = CATEGORIES.find((x) => x.id === id);
      if (!c) continue;
      groups.push({ id: c.id, name: t(c.name), color: c.color, order: groups.length, itemOrder: [] });
    }
    assignments[it.id] = id;
  }
  return { workspace: { ...ws, groups, assignments }, moved: loose.length };
}

/**
 * A rename changes an item's path (its identity) but not its place on the desktop. Carry the group and manual order
 * over when an item vanished and one with the same extension and kind appeared on exactly the same spot.
 */
export function carryRenames(ws: Workspace, before: DesktopItem[], after: DesktopItem[]): Workspace {
  const now = new Set(after.map((i) => i.id)), old = new Set(before.map((i) => i.id));
  const gone = before.filter((i) => !now.has(i.id) && i.id in ws.assignments);
  const fresh = after.filter((i) => !old.has(i.id) && !(i.id in ws.assignments));
  if (!gone.length || !fresh.length) return ws;
  const assignments = { ...ws.assignments };
  const renamed = new Map<string, string>();
  for (const g of gone) {
    const a = fresh.find((f) => f.ext === g.ext && f.kind === g.kind && f.position.x === g.position.x && f.position.y === g.position.y);
    if (!a) continue;
    assignments[a.id] = assignments[g.id];
    delete assignments[g.id];
    renamed.set(g.id, a.id);
  }
  if (!renamed.size) return ws;
  return { ...ws, assignments, groups: ws.groups.map((g) => ({ ...g, itemOrder: g.itemOrder.map((id) => renamed.get(id) ?? id) })) };
}

/** A group's sorting rules, cleaned: lower case, no empty ones, each once. ".psd" is a file type, anything else a
 *  word or words in the name. Commas (also the Arabic one), semicolons or new lines between them. */
export function parseRules(text: string): string[] {
  return [...new Set(text.split(/[,\n،;]+/).map((r) => r.trim().toLocaleLowerCase()).filter((r) => r && r !== "."))].slice(0, 40);
}

const foldName = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase();

export function ruleMatches(rule: string, item: DesktopItem): boolean {
  if (rule.startsWith(".")) {
    const ext = rule.slice(1);
    return (!!item.ext && item.ext.toLocaleLowerCase().replace(/^\./, "") === ext) || foldName(item.name).endsWith(rule);
  }
  return foldName(item.name).includes(foldName(rule));
}

/** The first group (in the order they are shown) with a rule that fits the item, if any. */
export function groupByRules(groups: Group[], item: DesktopItem): string | null {
  for (const g of [...groups].sort((a, b) => a.order - b.order)) if (g.rules?.some((r) => ruleMatches(r, item))) return g.id;
  return null;
}

/** "Sort now": items already on the desktop that a rule sends to another group, moved there. Returns how many. */
export function applyRules(ws: Workspace, items: DesktopItem[]): { workspace: Workspace; moved: number } {
  const assignments = { ...ws.assignments };
  let moved = 0;
  for (const it of items) {
    const g = groupByRules(ws.groups, it);
    if (g && assignments[it.id] !== g) { assignments[it.id] = g; moved++; }
  }
  return { workspace: moved ? { ...ws, assignments } : ws, moved };
}

/** Assign items the workspace has never seen (new desktop items) to a group: one whose rules fit, else the suggested
 *  group, creating it if needed. */
export function mergeNewItems(ws: Workspace, items: DesktopItem[]): { workspace: Workspace; added: string[] } {
  const added = items.filter((i) => !(i.id in ws.assignments));
  if (!added.length) return { workspace: ws, added: [] };
  const groups = [...ws.groups];
  const assignments = { ...ws.assignments };
  for (const it of added) {
    const byRule = groupByRules(groups, it);
    if (byRule) { assignments[it.id] = byRule; continue; }
    const s = suggestCategory(it);
    if (!groups.some((g) => g.id === s.categoryId)) {
      const c = CATEGORIES.find((x) => x.id === s.categoryId)!;
      groups.push({ id: c.id, name: t(c.name), color: c.color, order: groups.length, itemOrder: [] });
    }
    assignments[it.id] = s.categoryId;
  }
  return { workspace: { ...ws, groups, assignments }, added: added.map((a) => a.id) };
}

/** Group names Desktop Studio made itself (not typed by the user) follow a language change. */
export function relabelDefaultGroups(ws: Workspace, lang: Lang): Workspace {
  const names = [...CATEGORIES.map((c) => c.name), "New group"];
  let changed = false;
  const groups = ws.groups.map((g) => {
    const en = names.find((n) => g.name === n || LANGS.some((l) => t(n, undefined, l.id) === g.name));
    const next = en && t(en, undefined, lang);
    if (!next || next === g.name) return g;
    changed = true;
    return { ...g, name: next };
  });
  return changed ? { ...ws, groups } : ws;
}
