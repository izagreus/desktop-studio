// Desktop widgets (clock, calendar, weather). They live in the same icon grid as the groups and reserve their cells,
// so icons never end up under them. Pure: no DOM, no network.
import type { MonitorGrid } from "./grid";
import type { GroupStyle } from "./style";
import type { Cell, LayoutOptions, LayoutResult, Rect, Workspace } from "./types";

export type WidgetKind = "clock" | "calendar" | "weather";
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
  lang: "en" | "ar";
  /** Text colour (white if not set). */
  text?: string;
  /** Own look; what is missing follows the groups' look. */
  style?: GroupStyle;
  /** No glass panel behind it. */
  plain?: boolean;
  face?: ClockFace;
  hour12?: boolean;
  seconds?: boolean;
  hijri?: boolean;
  /** The moon sighting can differ from the calculated calendar by a day or two. */
  hijriShift?: number;
  place?: Place;
  fahrenheit?: boolean;
}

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
};

export interface WidgetFrame { widget: Widget; cells: Rect }

const GAP = { compact: 1, comfortable: 2, airy: 3 } as const;

export function usableColumns(grid: MonitorGrid, opts: LayoutOptions) {
  const m = grid.cols >= 8 ? Math.max(0, opts.edgeMargin ?? 1) : 0;
  return { lo: m, hi: grid.cols - m, gap: GAP[opts.panelSpacing ?? "comfortable"] ?? 2 };
}

const hit = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h && b.y < a.y + a.h;

/** Widgets on this grid, pulled back on screen when the resolution changed. One that can't fit anywhere is left out. */
export function widgetFrames(ws: Workspace, grid: MonitorGrid, opts: LayoutOptions): WidgetFrame[] {
  const { lo, hi } = usableColumns(grid, opts);
  // The empty column at the sides is for icon labels: a widget may be dropped right at the screen edge.
  const out: WidgetFrame[] = [];
  for (const widget of ws.widgets ?? []) {
    const size = WIDGET_SIZES[widget.kind]?.[widget.size];
    if (!size || size.w > grid.cols || size.h > grid.rows) continue;
    const c = clampCell(widget.cell, size, grid), want = { x: c.col, y: c.row, ...size };
    const cells = out.some((o) => hit(o.cells, want)) ? scan(size, lo, hi, grid.rows, out.map((o) => o.cells)) : want;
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
export function freeWidgetCell(kind: WidgetKind, size: WidgetSize, layout: LayoutResult, grid: MonitorGrid, opts: LayoutOptions): Cell | null {
  const { lo, hi, gap } = usableColumns(grid, opts);
  const s = WIDGET_SIZES[kind][size];
  const r = scan(s, lo, hi, grid.rows, occupied(layout, gap)) ?? scan(s, lo, hi, grid.rows, occupied(layout, 1));
  return r && { col: r.x, row: r.y };
}

/** Can this widget sit at `cell` in `size` without touching a group or another widget? */
export function widgetFits(w: Widget, cell: Cell, size: WidgetSize, layout: LayoutResult, grid: MonitorGrid, opts: LayoutOptions): boolean {
  const { gap } = usableColumns(grid, opts);
  const r = { x: cell.col, y: cell.row, ...WIDGET_SIZES[w.kind][size] };
  if (r.x < 0 || r.y < 0 || r.x + r.w > grid.cols || r.y + r.h > grid.rows) return false;
  return !layout.frames.some((f) => hit({ x: f.cells.x, y: f.cells.y - 1, w: f.cells.w, h: f.cells.h + 1 }, r, gap))
    && !(layout.widgets ?? []).some((f) => f.widget.id !== w.id && hit(f.cells, r));
}

// ---------------- text ----------------
const AR_HOURS = ["الدنعش", "الوحدة", "الثنتين", "الثلاثة", "الأربعة", "الخمسة", "الستة", "السبعة", "الثمانية", "التسعة", "العشرة", "الدعش"];
const AR_PARTS = ["", "وخمسة", "وعشرة", "وربع", "وثلث", "ونص إلا خمسة", "ونص", "ونص وخمسة", "إلا ثلث", "إلا ربع", "إلا عشرة", "إلا خمسة"];
const EN_HOURS = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
const EN_PARTS = ["", "five past", "ten past", "quarter past", "twenty past", "twenty-five past", "half past", "twenty-five to", "twenty to", "quarter to", "ten to", "five to"];

/** The time in words, in five-minute steps (Iraqi Arabic or English), as two lines. */
export function timeInWords(d: Date, lang: "en" | "ar"): [string, string] {
  const step = Math.floor(d.getMinutes() / 5);
  if (lang === "ar") return [AR_HOURS[(d.getHours() + (step >= 8 ? 1 : 0)) % 12], AR_PARTS[step]];
  const hour = EN_HOURS[(d.getHours() + (step >= 7 ? 1 : 0)) % 12];
  return step ? [EN_PARTS[step], hour] : [hour, "o’clock"];
}

/** Hijri date (Umm al-Qura), moved by `shift` days. */
export function hijriDate(d: Date, lang: "en" | "ar", shift = 0): string {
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
export const SKY_TEXT: Record<Sky, { en: string; ar: string }> = {
  clear: { en: "Clear", ar: "صافي" }, partly: { en: "Partly cloudy", ar: "غيوم متفرقة" }, cloudy: { en: "Cloudy", ar: "غائم" },
  fog: { en: "Fog", ar: "ضباب" }, rain: { en: "Rain", ar: "مطر" }, snow: { en: "Snow", ar: "ثلج" }, storm: { en: "Thunderstorm", ar: "عاصفة رعدية" },
};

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
