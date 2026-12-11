// Panel look, shared by the in-app preview, the desktop widget layer and the wallpaper fallback.

export type PanelFill = "image" | "solid" | "gradient";

export interface PanelStyle {
  /** What shows through the panel: the blurred wallpaper, a solid colour, or a two-tone gradient. */
  fill: PanelFill;
  /** Use each group's own colour for tint/fill; otherwise `color` for all panels. */
  perGroupColor: boolean;
  color: string;
  /** How strongly the colour tints the panel, 0..1. */
  tint: number;
  /** Panel opacity 0..1 (0 = only an outline, 1 = fully covers what is behind). */
  opacity: number;
  /** Frost amount in CSS px at 100 % scale (0 = clear glass). */
  blur: number;
  /** Brightness / contrast of what shows through, 1 = unchanged. */
  brightness: number;
  contrast: number;
  /** Corner radius in px at 100 % (legacy; used only when a panel's size is unknown). */
  radius: number;
  /** Corner shape: 0 = square, 1 = fully round (each corner is a half circle of the panel's shorter side). */
  roundness: number;
  /** Show the name tag above each panel. */
  labels: boolean;
  /** Folder look: the name sits inside the top of the box, like a folder, instead of on a tag above it. */
  folder: boolean;
  /** Space between two boxes side by side, px at 100 % (look only: the icons never move for it). At the most the boxes
   *  hug their icons; less makes them reach towards each other. (Was `boxGap`, which grew the boxes by default.) */
  boxSpace: number;
}

/** The space slider: from a small safe gap (boxes never touch) up to boxes that just hug their icons. */
export const BOX_SPACE_MIN = 8, BOX_SPACE_MAX = 64;
/** Widgets sit inside their own cells, so they keep a small gap whatever the box space. */
export const WIDGET_GAP = 10;

export const DEFAULT_STYLE: PanelStyle = {
  fill: "image",
  perGroupColor: true,
  color: "#3d8bff",
  tint: 0.16,
  opacity: 0.85,
  blur: 18,
  brightness: 0.85,
  contrast: 1.05,
  radius: 12,
  roundness: 0.14,
  labels: true,
  folder: true,
  boxSpace: BOX_SPACE_MAX,
};

/** Quick corner shapes for the Roundness control. */
export const CORNER_PRESETS: { label: string; roundness: number }[] = [
  { label: "Square", roundness: 0 },
  { label: "Soft", roundness: 0.08 },
  { label: "Round", roundness: 0.22 },
];

/** Highest Roundness: a bit past the Round preset. More turns tall panels into odd ovals. */
export const MAX_ROUNDNESS = 0.3;

/** Corner radius in px for a box of the given size. */
export function cornerRadius(style: PanelStyle, w: number, h: number) {
  return Math.round(style.roundness * Math.min(w, h) / 2);
}

/** The keys a look preset sets: everything about how a box looks (never the box space, which is about layout). */
export type LookKeys = "fill" | "perGroupColor" | "color" | "tint" | "opacity" | "blur" | "brightness" | "contrast" | "roundness" | "folder";
/** A suggested look: shape, corners, colours and glass in one click. Anything can be changed afterwards. A palette
 *  gives the groups new colours, in order (applied to All groups only). */
/** A preset leaves the shape (panel or folder) as it is: that has its own switch beside the looks. */
export interface LookPreset { id: string; label: string; style: Pick<PanelStyle, Exclude<LookKeys, "folder">>; palette?: string[] }
const look = (fill: PanelFill, tint: number, opacity: number, blur: number, brightness: number, contrast: number, roundness: number, more: Partial<PanelStyle> = {}) =>
  ({ fill, perGroupColor: true, color: DEFAULT_STYLE.color, tint, opacity, blur, brightness, contrast, roundness, ...more });
export const STYLE_PRESETS: LookPreset[] = [
  { id: "glass", label: "Glass", style: look("image", 0.16, 0.85, 18, 0.85, 1.05, 0.14) },
  { id: "clear", label: "Clear", style: look("image", 0.08, 0.55, 4, 0.95, 1, 0.14) },
  // No blur and no dark layer: the wallpaper (a live Wallpaper Engine one too) shows through, with a light colour.
  { id: "see", label: "Transparent", style: look("image", 0.3, 0, 0, 1, 1, 0.14) },
  { id: "frosted", label: "Frosted", style: look("image", 0.1, 0.95, 34, 1.08, 0.9, 0.22) },
  { id: "dark", label: "Dark", style: look("solid", 0.18, 0.72, 0, 0.6, 1.1, 0.08) },
  { id: "color", label: "Color", style: look("gradient", 0.55, 0.78, 0, 0.9, 1, 0.22) },
  { id: "mono", label: "Minimal", style: look("image", 0.06, 0.7, 26, 0.7, 1.12, 0.06, { perGroupColor: false, color: "#8a94a8" }) },
  { id: "pastel", label: "Pastel", style: look("gradient", 0.32, 0.72, 20, 1.08, 0.94, 0.3),
    palette: ["#ffb3ba", "#ffdfba", "#fff2a8", "#baffc9", "#bae1ff", "#d7baff", "#ffc6e8", "#c4f1f9"] },
  { id: "neon", label: "Neon", style: look("image", 0.42, 0.82, 12, 0.7, 1.3, 0.2),
    palette: ["#00e5ff", "#ff2bd6", "#a6ff00", "#ffb000", "#7c4dff", "#ff3d57", "#00ffa3", "#2979ff"] },
  { id: "sunset", label: "Sunset", style: look("gradient", 0.48, 0.8, 10, 0.88, 1.06, 0.18),
    palette: ["#ff7e5f", "#feb47b", "#ff5e62", "#ffcc70", "#c471ed", "#f64f59", "#fd9d5d", "#e96443"] },
];

/** The preset this look still matches (colour only counts when one colour is used for all), if any. */
export function presetOf(st: PanelStyle) {
  const near = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.005 : a === b);
  return STYLE_PRESETS.find((p) => (Object.keys(p.style) as Exclude<LookKeys, "folder">[]).every((k) => (k === "color" && p.style.perGroupColor) || near(p.style[k], st[k])));
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

/** Fill in missing fields and clamp ranges (styles come from persisted JSON and sliders). */
export function normalizeStyle(s: Partial<PanelStyle> | undefined): PanelStyle {
  const m = { ...DEFAULT_STYLE, ...(s ?? {}) };
  return {
    ...m,
    fill: (["image", "solid", "gradient"] as const).includes(m.fill) ? m.fill : "image",
    color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : DEFAULT_STYLE.color,
    tint: clamp(m.tint, 0, 1),
    opacity: clamp(m.opacity, 0, 1),
    blur: clamp(m.blur, 0, 60),
    brightness: clamp(m.brightness, 0.3, 1.6),
    contrast: clamp(m.contrast, 0.5, 1.6),
    radius: clamp(m.radius, 0, 32),
    roundness: clamp(m.roundness, 0, MAX_ROUNDNESS),
    folder: m.folder === true,
    boxSpace: Math.round(clamp(typeof m.boxSpace === "number" ? m.boxSpace : BOX_SPACE_MAX, BOX_SPACE_MIN, BOX_SPACE_MAX)),
  };
}

export function panelColor(style: PanelStyle, groupColor: string) {
  return style.perGroupColor ? groupColor : style.color;
}

/** "#rrggbb" + alpha 0..1 -> rgba() */
export function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(clamp(a, 0, 1) * 1000) / 1000})`;
}

/**
 * CSS for one panel (preview + widget layer). The look is built from layers so every control is independent:
 * backdrop (blur/brightness/contrast) -> base fill (image shows through / solid / gradient) -> colour tint -> sheen.
 */
export function panelCss(style: PanelStyle, groupColor: string, scale = 1, size?: { w: number; h: number }, o: { noBackdrop?: boolean } = {}): Record<string, string> {
  const c = panelColor(style, groupColor);
  // Over another app's live wallpaper (Wallpaper Engine) there is nothing to blur, so the box is plain see-through:
  // the Tint slider sets how much of the group's colour is laid on (0 none, full a strong colour) and the Opacity
  // slider how dark it is (0 fully clear, full nearly solid). The edge and shine follow Opacity, so at 0 only a thin
  // faint edge is left: no haze.
  if (o.noBackdrop && style.fill === "image") {
    const tint = rgba(c, style.tint * 0.5);
    const veil = rgba("#0b0d14", Math.min(0.92, style.opacity * 0.8 * (2 - style.brightness)));
    const shine = 0.14 * style.opacity;
    return {
      background: `linear-gradient(160deg, rgba(255,255,255,${shine}) 0%, rgba(255,255,255,${shine / 4}) 42%, rgba(255,255,255,0) 100%), linear-gradient(${tint}, ${tint}), ${veil}`,
      backdropFilter: "none",
      borderRadius: `${size ? cornerRadius(style, size.w, size.h) : style.radius * scale}px`,
      border: `${Math.max(1, scale)}px solid rgba(255,255,255,${0.1 + 0.1 * style.opacity})`,
      boxShadow: style.opacity > 0.05 ? `inset 0 1px 0 rgba(255,255,255,${0.2 * style.opacity}), 0 ${8 * scale}px ${24 * scale}px rgba(0,0,0,${0.2 * style.opacity})` : "none",
    };
  }
  const base =
    style.fill === "solid" ? rgba("#14171f", style.opacity)
    : style.fill === "gradient" ? `linear-gradient(160deg, ${rgba(c, style.opacity)}, ${rgba("#0b0d14", style.opacity)})`
    : rgba("#0a0c12", style.opacity * 0.35);
  const tint = rgba(c, style.tint * (style.fill === "image" ? 1 : 0.6));
  return {
    background: `linear-gradient(155deg, rgba(255,255,255,${0.16 * style.opacity}) 0%, rgba(255,255,255,0.03) 45%, rgba(255,255,255,0.02) 100%), linear-gradient(${tint}, ${tint}), ${base}`,
    backdropFilter: style.fill === "image" ? `blur(${style.blur * scale}px) brightness(${style.brightness}) contrast(${style.contrast}) saturate(1.4)` : `brightness(${style.brightness}) contrast(${style.contrast})`,
    borderRadius: `${size ? cornerRadius(style, size.w, size.h) : style.radius * scale}px`,
    border: `${Math.max(1, scale)}px solid rgba(255,255,255,${0.12 + 0.2 * style.opacity})`,
    boxShadow: `inset 0 1px 0 rgba(255,255,255,${0.15 + 0.2 * style.opacity}), 0 ${8 * scale}px ${24 * scale}px rgba(0,0,0,${0.15 + 0.25 * style.opacity})`,
  };
}

/** Fields a single group may override (name tags stay a global choice). */
export type GroupStyle = Partial<Omit<PanelStyle, "labels">>;

/**
 * Effective look of one group: the shared style with that group's own overrides on top.
 * A group with its own colour field uses it as a single colour.
 */
export function groupStyle(shared: PanelStyle, override?: GroupStyle): PanelStyle {
  if (!override || !Object.keys(override).length) return shared;
  const { labels: _l, ...o } = override as Partial<PanelStyle>;
  return normalizeStyle({ ...shared, ...o, labels: shared.labels });
}

/** Which fields of a group differ from the shared style (for the "custom" markers in the UI). */
export function overriddenKeys(override?: GroupStyle): (keyof PanelStyle)[] {
  return override ? (Object.keys(override) as (keyof PanelStyle)[]).filter((k) => k !== "labels") : [];
}
