// Desktop widgets (clock, calendar, weather). They live in the same icon grid as the groups and reserve their cells,
// so icons never end up under them. Pure: no DOM, no network.
import type { MonitorGrid } from "./grid";
import { t, type Lang } from "./i18n";
import type { GroupStyle } from "./style";
import type { Cell, LayoutOptions, LayoutResult, Rect, Workspace } from "./types";

export type WidgetKind = "clock" | "calendar" | "weather" | "folder" | "note" | "usage" | "specs" | "mixer";
export type WidgetSize = "s" | "m" | "l";
export type ClockFace = "digital" | "analog" | "minimal" | "flip" | "words";
export interface Place { name: string; lat: number; lon: number }

export interface Widget {
  id: string;
  kind: WidgetKind;
  /** Top-left cell, monitor-local. */
  cell: Cell;
  size: WidgetSize;
  color: string;
  lang: Lang;
  /** Text colour (white if not set). */
  text?: string;
  /** Takes its colour from the wallpaper instead of `color`. */
  fromWall?: boolean;
  /** Own look; what is missing follows the groups' look. */
  style?: GroupStyle;
  /** No glass panel behind it. */
  plain?: boolean;
  face?: ClockFace;
  hour12?: boolean;
  seconds?: boolean;
  /** Clock: another city's time (its name and IANA time zone, e.g. "Asia/Tokyo"). Unset = this PC's time. */
  zone?: { name: string; tz: string };
  hijri?: boolean;
  /** The moon sighting can differ from the calculated calendar by a day or two. */
  hijriShift?: number;
  place?: Place;
  fahrenheit?: boolean;
  /** Folder widget: the folder shown (unset = Downloads). */
  folder?: string;
  /** Folder widget folded to its bar: one row of cells; its list drops down over what is below when opened. */
  collapsed?: boolean;
  /** Folder widget on its bar, kept open: its list stays dropped over what is below (it reserves only the bar's cells). */
  pinned?: boolean;
  /** Folder widget: its order, like Explorer's "Sort by" (unset = newest first). */
  sort?: FolderSort;
  /** Stays where it is when the whole desktop is arranged (see arrangeDesktop.ts). */
  locked?: boolean;
  /** The screen it was put on (unset: the main screen). Drawn on the main screen while that screen is away. */
  display?: import("./displays").DisplayRef;
  /** Note widget: its title and text (kept in the app's settings, never in a file of its own). */
  title?: string;
  note?: string;
  /** Note widget as a checklist: these lines with a tick each, instead of the text. */
  list?: boolean;
  items?: NoteItem[];
  /** PC usage widget: what it shows (missing = the default for its size, see usageShows). */
  show?: Partial<Record<UsagePart, boolean>>;
  /** PC usage widget: seconds between readings (missing = USAGE_EVERY). */
  every?: number;
  /** Sound mixer widget: only these apps, while they run (their program file in lower case, "discord.exe"). Unset = every app with sound. */
  onlyApps?: string[];
}

export type UsagePart = "cpu" | "gpu" | "ram" | "vram" | "disk" | "net" | "temps" | "graph" | "apps";
export const USAGE_PARTS: UsagePart[] = ["cpu", "gpu", "ram", "vram", "disk", "net", "temps", "graph", "apps"];
/** Seconds between PC usage readings when the widget has no own choice: light on weak PCs. */
export const USAGE_EVERY = 5;

/** What a PC usage widget shows: its own choice, else the processor, graphics card, memory and temperatures, and
 *  on the large size also the graph and the busiest apps. */
export function usageShows(w: Pick<Widget, "show" | "size">, part: UsagePart): boolean {
  const own = w.show?.[part];
  if (own !== undefined) return own;
  return part === "cpu" || part === "gpu" || part === "ram" || part === "temps" || ((part === "graph" || part === "apps") && w.size === "l");
}

export interface NoteItem { text: string; done: boolean }

export type FolderSortBy = "name" | "modified" | "created" | "size" | "type";
/** desc: Z to A, newest, largest first. */
export interface FolderSort { by: FolderSortBy; desc: boolean; foldersFirst: boolean }

/** Drawn without the glass panel: plain widgets, and notes (which are their own sheet of paper). */
/** A note is a small sheet: its title and text stop here (they must fit on the desktop). */
export const NOTE_TITLE_MAX = 40, NOTE_TEXT_MAX = 300;
/** A checklist keeps to the same room as a text note: at most this many lines, and the same characters in all. */
export const NOTE_ITEMS_MAX = 12;
export function clampNote(p: { title: string; note: string; list?: boolean; items?: NoteItem[] }) {
  let room = NOTE_TEXT_MAX;
  const items = (p.items ?? []).slice(0, NOTE_ITEMS_MAX).map((i) => {
    const text = String(i.text ?? "").replace(/\n/g, " ").slice(0, Math.max(0, room));
    room -= text.length;
    return { text, done: !!i.done };
  });
  return { title: p.title.slice(0, NOTE_TITLE_MAX), note: p.note.slice(0, NOTE_TEXT_MAX), list: !!p.list, items };
}
/** Switching a note between text and checklist keeps what was written: one line becomes one item, and back. */
export const textToItems = (note: string, old: NoteItem[] = []): NoteItem[] =>
  note.split("\n").map((l) => l.trim()).filter(Boolean).map((text) => ({ text, done: old.find((o) => o.text === text)?.done ?? false }));
export const itemsToText = (items: NoteItem[]) => items.map((i) => i.text.trim()).filter(Boolean).join("\n");
export const noGlass = (w: Widget) => !!w.plain || w.kind === "note";

export const CLOCK_FACES: { id: ClockFace; label: string }[] = [
  { id: "digital", label: "Digital" },
  { id: "analog", label: "Analog" },
  { id: "minimal", label: "Minimal" },
  { id: "flip", label: "Flip" },
  { id: "words", label: "Words" },
];

/** Width x height in icon cells. */
export const WIDGET_SIZES: Record<WidgetKind, Record<WidgetSize, { w: number; h: number }>> = {
  clock: { s: { w: 2, h: 2 }, m: { w: 3, h: 2 }, l: { w: 4, h: 3 } },
  calendar: { s: { w: 2, h: 2 }, m: { w: 3, h: 3 }, l: { w: 4, h: 4 } },
  weather: { s: { w: 2, h: 2 }, m: { w: 3, h: 2 }, l: { w: 4, h: 3 } },
  folder: { s: { w: 3, h: 3 }, m: { w: 4, h: 4 }, l: { w: 5, h: 5 } },
  note: { s: { w: 2, h: 2 }, m: { w: 3, h: 3 }, l: { w: 4, h: 4 } },
  usage: { s: { w: 2, h: 2 }, m: { w: 3, h: 3 }, l: { w: 4, h: 4 } },
  specs: { s: { w: 3, h: 2 }, m: { w: 4, h: 3 }, l: { w: 5, h: 4 } },
  mixer: { s: { w: 3, h: 2 }, m: { w: 3, h: 3 }, l: { w: 4, h: 4 } },
};

/** The cells a widget takes in this size: a folder folded to its bar is one row high. */
/** One look for every folder widget: its bar, whose list opens over what is below. A folder saved fully open (the old
 *  mode that held all its cells) becomes a bar kept open (pinned), so it still shows its files. */
export const folderLook = (w: Widget): Widget => (w.kind === "folder" && !w.collapsed ? { ...w, collapsed: true, pinned: true } : w);

export function spanOf(w: Pick<Widget, "kind" | "collapsed">, size: WidgetSize): { w: number; h: number } {
  const s = WIDGET_SIZES[w.kind][size];
  return w.kind === "folder" && w.collapsed ? { w: s.w, h: 1 } : s;
}
/** The sizes a widget can take, as spanOf gives them (the edit overlay's resize steps). */
export const sizesOf = (w: Pick<Widget, "kind" | "collapsed">) =>
  ({ s: spanOf(w, "s"), m: spanOf(w, "m"), l: spanOf(w, "l") }) as Record<WidgetSize, { w: number; h: number }>;

export interface WidgetFrame { widget: Widget; cells: Rect }

const GAP = { compact: 1, comfortable: 2, airy: 3 } as const;

export function usableColumns(grid: MonitorGrid, opts: LayoutOptions) {
  const m = grid.cols >= 8 ? Math.max(0, opts.edgeMargin ?? 1) : 0;
  return { lo: m, hi: grid.cols - m, gap: GAP[opts.panelSpacing ?? "comfortable"] ?? 2 };
}

const hit = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h && b.y < a.y + a.h;

/** Widgets on this grid, pulled back on screen when the resolution changed. One that can't fit anywhere is left out. */
export function widgetFrames(ws: Workspace, grid: MonitorGrid, opts: LayoutOptions, avoid: Rect[] = []): WidgetFrame[] {
  // Like a dropped group, a widget may sit right at the screen edge (only new ones keep the free side column); never on
  // the notch / island.
  const lo = 0, hi = grid.cols;
  void opts;
  const out: WidgetFrame[] = [];
  for (const widget of ws.widgets ?? []) {
    const size = WIDGET_SIZES[widget.kind]?.[widget.size] && spanOf(widget, widget.size);
    if (!size || size.w > grid.cols || size.h > grid.rows) continue;
    const c = clampCell(widget.cell, size, grid), want = { x: Math.min(Math.max(lo, c.col), hi - size.w), y: c.row, ...size };
    const taken = [...avoid, ...out.map((o) => o.cells)];
    const cells = taken.some((o) => hit(o, want)) ? scan(size, lo, hi, grid.rows, taken) : want;
    if (cells) out.push({ widget, cells });
  }
  return out;
}

export const clampCell = (c: Cell, size: { w: number; h: number }, grid: { cols: number; rows: number }): Cell => ({
  col: Math.min(Math.max(0, c.col), grid.cols - size.w), row: Math.min(Math.max(0, c.row), grid.rows - size.h),
});

/** First free spot, starting at the top right (groups usually start on the left). */
function scan(size: { w: number; h: number }, lo: number, hi: number, rows: number, taken: Rect[]): Rect | null {
  for (let x = hi - size.w; x >= lo; x--) for (let y = 0; y + size.h <= rows; y++) {
    const r = { x, y, ...size };
    if (!taken.some((t) => hit(t, r))) return r;
  }
  return null;
}

/** Cells in use: groups with their name row and the side gap, and the other widgets (which may touch). */
function occupied(layout: LayoutResult, gap: number): Rect[] {
  return [
    ...layout.frames.map((f) => ({ x: f.cells.x - gap, y: f.cells.y - 1, w: f.cells.w + gap * 2, h: f.cells.h + 1 })),
    ...(layout.widgets ?? []).map((f) => f.cells),
  ];
}

/** A place for a new widget that moves nothing; null when the desktop is full. */
export function freeWidgetCell(kind: WidgetKind, size: WidgetSize, layout: LayoutResult, grid: MonitorGrid, opts: LayoutOptions, avoid: Rect[] = [], span?: { w: number; h: number }): Cell | null {
  const { lo, hi, gap } = usableColumns(grid, opts);
  const s = span ?? WIDGET_SIZES[kind][size];
  const r = scan(s, lo, hi, grid.rows, [...avoid, ...occupied(layout, gap)]) ?? scan(s, lo, hi, grid.rows, [...avoid, ...occupied(layout, 1)]);
  return r && { col: r.x, row: r.y };
}

/** Can this widget sit at `cell` in `size` without touching a group or another widget? */
export function widgetFits(w: Widget, cell: Cell, size: WidgetSize, layout: LayoutResult, grid: MonitorGrid, opts: LayoutOptions, avoid: Rect[] = []): boolean {
  const { gap } = usableColumns(grid, opts), lo = 0, hi = grid.cols; // placed by hand: the screen edge is fine
  const r = { x: cell.col, y: cell.row, ...spanOf(w, size) };
  if (r.x < lo || r.y < 0 || r.x + r.w > hi || r.y + r.h > grid.rows) return false;
  if (avoid.some((a) => hit(a, r))) return false;
  return !layout.frames.some((f) => hit({ x: f.cells.x, y: f.cells.y - 1, w: f.cells.w, h: f.cells.h + 1 }, r, f.groupId.startsWith("icon:") ? 0 : Math.min(gap, 1))) // one free column from a group, like two groups; a loose icon only its cell
    && !(layout.widgets ?? []).some((f) => f.widget.id !== w.id && hit(f.cells, r));
}

// ---------------- text ----------------
const AR_HOURS = ["الثانية عشرة", "الواحدة", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة", "الحادية عشرة"];
const AR_PARTS = ["تمامًا", "وخمس دقائق", "وعشر دقائق", "والربع", "والثلث", "والنصف إلا خمس دقائق", "والنصف", "والنصف وخمس دقائق", "إلا ثلثًا", "إلا ربعًا", "إلا عشر دقائق", "إلا خمس دقائق"];
const EN_HOURS = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
const EN_PARTS = ["", "five past", "ten past", "quarter past", "twenty past", "twenty-five past", "half past", "twenty-five to", "twenty to", "quarter to", "ten to", "five to"];
const FR_HOURS = ["douze heures", "une heure", "deux heures", "trois heures", "quatre heures", "cinq heures", "six heures", "sept heures", "huit heures", "neuf heures", "dix heures", "onze heures"];
const FR_PARTS = ["", "cinq", "dix", "et quart", "vingt", "vingt-cinq", "et demie", "moins vingt-cinq", "moins vingt", "moins le quart", "moins dix", "moins cinq"];
const ES_HOURS = ["las doce", "la una", "las dos", "las tres", "las cuatro", "las cinco", "las seis", "las siete", "las ocho", "las nueve", "las diez", "las once"];
const ES_PARTS = ["", "y cinco", "y diez", "y cuarto", "y veinte", "y veinticinco", "y media", "menos veinticinco", "menos veinte", "menos cuarto", "menos diez", "menos cinco"];
const ZH_HOURS = ["十二点", "一点", "两点", "三点", "四点", "五点", "六点", "七点", "八点", "九点", "十点", "十一点"];
const ZH_PARTS = ["整", "五分", "十分", "一刻", "二十分", "二十五分", "半", "三十五分", "四十分", "三刻", "五十分", "五十五分"];

/** The time in words, in five-minute steps (Arabic, English, French, Spanish or Chinese), as two lines. */
/** The wall-clock time in time zone `tz` as a local Date, so every clock face draws it as it draws local time.
 *  An unknown zone gives the PC's own time. */
export function inZone(d: Date, tz?: string): Date {
  if (!tz) return d;
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(d).map((x) => [x.type, +x.value]));
    return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, d.getMilliseconds());
  } catch {
    return d;
  }
}

export function timeInWords(d: Date, lang: Lang): [string, string] {
  const step = Math.floor(d.getMinutes() / 5);
  if (lang === "ar") return [AR_HOURS[(d.getHours() + (step >= 8 ? 1 : 0)) % 12], AR_PARTS[step]];
  if (lang === "zh") return [ZH_HOURS[d.getHours() % 12], ZH_PARTS[step]];
  if (lang === "fr") return [FR_HOURS[(d.getHours() + (step >= 7 ? 1 : 0)) % 12], FR_PARTS[step]];
  if (lang === "es") return [ES_HOURS[(d.getHours() + (step >= 7 ? 1 : 0)) % 12], ES_PARTS[step]];
  const hour = EN_HOURS[(d.getHours() + (step >= 7 ? 1 : 0)) % 12];
  return step ? [EN_PARTS[step], hour] : [hour, "o’clock"];
}

/** Hijri date (Umm al-Qura), moved by `shift` days. */
export function hijriDate(d: Date, lang: Lang, shift = 0): string {
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift, 12);
  return new Intl.DateTimeFormat(`${lang}-u-ca-islamic-umalqura-nu-latn`, { day: "numeric", month: "long", year: "numeric" }).format(day);
}

/** Month as rows of 7 (null = outside the month), weeks starting on Sunday. */
export function monthGrid(d: Date): (number | null)[][] {
  const first = new Date(d.getFullYear(), d.getMonth(), 1).getDay();
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

// ---------------- weather ----------------
export type Sky = "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm";
export interface Weather {
  at: number;
  temp: number;
  code: number;
  day: boolean;
  days: { date: string; code: number; max: number; min: number }[];
}

/** WMO weather code -> one of our drawings. */
export function skyOf(code: number): Sky {
  if (code <= 1) return "clear";
  if (code === 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "rain";
}
/** In English; shown through t(). */
export const SKY_TEXT: Record<Sky, string> = {
  clear: "Clear", partly: "Partly cloudy", cloudy: "Cloudy", fog: "Fog", rain: "Rain", snow: "Snow", storm: "Thunderstorm",
};
export const skyText = (s: Sky, lang: Lang) => t(SKY_TEXT[s], undefined, lang);

export const weatherKey = (p: Place) => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;

export function parseWeather(j: any, at: number): Weather {
  const c = j?.current, d = j?.daily;
  if (typeof c?.temperature_2m !== "number" || !Array.isArray(d?.time)) throw new Error("unexpected weather answer");
  return {
    at, temp: c.temperature_2m, code: c.weather_code ?? 3, day: c.is_day !== 0,
    days: d.time.map((date: string, i: number) => ({ date, code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i] })),
  };
}

export const degrees = (celsius: number, fahrenheit?: boolean) => `${Math.round(fahrenheit ? celsius * 1.8 + 32 : celsius)}°`;

/** Size of a widget's live preview in the app: the same proportions as its cells on the desktop (a folded folder is
 *  one row high), scaled down to fit the preview area. Faces size their text by their own box, so it stays readable. */
export function previewBox(w: Pick<Widget, "kind" | "collapsed" | "size">, max = { w: 520, h: 280 }, cell = { w: 76, h: 96 }) {
  const span = spanOf(w, w.size ?? "m");
  const bw = span.w * cell.w, bh = span.h * cell.h;
  const k = Math.min(1, max.w / bw, max.h / bh);
  return { w: Math.round(bw * k), h: Math.round(bh * k) };
}
