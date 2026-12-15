// A "look" file: how the desktop looks, without which icon is where. Saved to share or keep, loaded back later.
// Pure: no DOM. Loading never changes group membership, so it cannot send icons to other groups.
import type { Workspace, Group } from "./types";
import type { PanelStyle, GroupStyle } from "./style";
import { folderLook, type Widget } from "./widgets";
import type { Wallpaper } from "./wallpapers";

export const LOOK_APP = "desktop-studio-look";

export interface LookGroup { id: string; name: string; color: string; icon?: string; iconColor?: string; style?: GroupStyle }

export interface LookFile {
  app: typeof LOOK_APP;
  version: 1;
  style?: Partial<PanelStyle>;
  groups: LookGroup[];
  widgets: Widget[];
  theme?: string;
  island?: "off" | "notch" | "island";
  islandLook?: { color: string; text: string; opacity: number; glass?: boolean };
  /** Only built-in scenes: a picture or video file lives on one PC. */
  wallpaper?: Wallpaper | null;
}

export interface LookExtras {
  theme?: string;
  island?: "off" | "notch" | "island";
  islandLook?: LookFile["islandLook"];
  wallpaper?: Wallpaper | null;
}

export function makeLook(ws: Workspace, extras: LookExtras): LookFile {
  return {
    app: LOOK_APP,
    version: 1,
    style: ws.style,
    groups: ws.groups.map((g) => ({ id: g.id, name: g.name, color: g.color, ...(g.icon ? { icon: g.icon } : {}), ...(g.iconColor ? { iconColor: g.iconColor } : {}), ...(g.style ? { style: g.style } : {}) })),
    // A folder widget's folder lives on one PC: on another it shows Downloads.
    // A note's text is private; a group widget's group may not exist there (it then asks to pick one).
    widgets: (ws.widgets ?? []).map(({ folder: _folder, note: _note, ...w }) => w),
    theme: extras.theme,
    island: extras.island,
    islandLook: extras.islandLook ? { color: extras.islandLook.color, text: extras.islandLook.text, opacity: extras.islandLook.opacity, glass: extras.islandLook.glass } : undefined,
    wallpaper: extras.wallpaper?.type === "scene" ? extras.wallpaper : undefined,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v);
const WIDGET_KINDS = ["clock", "calendar", "weather", "folder", "note"];

/** Reads a look file. Anything broken or unknown is left out; a file that is not a look at all gives null. */
export function parseLook(text: string): LookFile | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObj(raw) || raw.app !== LOOK_APP) return null;
  const groups: LookGroup[] = (Array.isArray(raw.groups) ? raw.groups : []).flatMap((g) =>
    isObj(g) && typeof g.id === "string" && typeof g.name === "string" && isColor(g.color)
      ? [{ id: g.id, name: g.name.slice(0, 80), color: g.color, ...(typeof g.icon === "string" ? { icon: g.icon } : {}), ...(typeof g.iconColor === "string" && /^#[0-9a-f]{6}$/i.test(g.iconColor) ? { iconColor: g.iconColor } : {}), ...(isObj(g.style) ? { style: g.style as GroupStyle } : {}) }]
      : []);
  const widgets = (Array.isArray(raw.widgets) ? raw.widgets : []).filter((w): w is Widget =>
    isObj(w) && typeof w.id === "string" && WIDGET_KINDS.includes(w.kind as string) && isObj(w.cell)
    && typeof (w.cell as Record<string, unknown>).col === "number" && typeof (w.cell as Record<string, unknown>).row === "number");
  const il = raw.islandLook;
  const wp = raw.wallpaper;
  return {
    app: LOOK_APP,
    version: 1,
    style: isObj(raw.style) ? (raw.style as Partial<PanelStyle>) : undefined,
    groups,
    widgets,
    theme: typeof raw.theme === "string" ? raw.theme : undefined,
    island: raw.island === "off" || raw.island === "notch" || raw.island === "island" ? raw.island : undefined,
    islandLook: isObj(il) && isColor(il.color) && isColor(il.text) && typeof il.opacity === "number"
      ? { color: il.color, text: il.text, opacity: Math.min(1, Math.max(0, il.opacity)), glass: il.glass === true } : undefined,
    wallpaper: isObj(wp) && wp.type === "scene" && typeof wp.id === "string" ? (wp as unknown as Wallpaper) : undefined,
  };
}

const norm = (s: string) => s.trim().toLocaleLowerCase();

/** Puts a look on a workspace: the panel look, the widgets, and each group's colour, icon and own look
 *  (matched by id, then by name). Groups and which icons are in them stay as they are. */
export function applyLook(ws: Workspace, look: LookFile): Workspace {
  const groups: Group[] = ws.groups.map((g) => {
    const m = look.groups.find((l) => l.id === g.id) ?? look.groups.find((l) => norm(l.name) === norm(g.name));
    if (!m) return g;
    const next: Group = { ...g, color: m.color };
    if (m.icon) next.icon = m.icon; else delete next.icon;
    if (m.iconColor) next.iconColor = m.iconColor; else delete next.iconColor;
    if (m.style) next.style = m.style; else delete next.style;
    return next;
  });
  return { ...ws, groups, style: look.style ?? ws.style, widgets: look.widgets.map(folderLook) };
}
