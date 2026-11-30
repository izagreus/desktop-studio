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
  /** Corner radius in px at 100 %. */
  radius: number;
  /** Show the name tag above each panel. */
  labels: boolean;
}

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
  labels: true,
};

export const STYLE_PRESETS: { id: string; label: string; style: Partial<PanelStyle> }[] = [
  { id: "glass", label: "Glass", style: { fill: "image", tint: 0.16, opacity: 0.85, blur: 18, brightness: 0.85, contrast: 1.05 } },
  { id: "clear", label: "Clear", style: { fill: "image", tint: 0.08, opacity: 0.55, blur: 4, brightness: 0.95, contrast: 1 } },
  { id: "frosted", label: "Frosted", style: { fill: "image", tint: 0.1, opacity: 0.95, blur: 34, brightness: 1.08, contrast: 0.9 } },
  { id: "dark", label: "Dark", style: { fill: "solid", tint: 0.18, opacity: 0.72, blur: 0, brightness: 0.6, contrast: 1.1 } },
  { id: "color", label: "Color", style: { fill: "gradient", tint: 0.55, opacity: 0.78, blur: 0, brightness: 0.9, contrast: 1 } },
];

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
export function panelCss(style: PanelStyle, groupColor: string, scale = 1): Record<string, string> {
  const c = panelColor(style, groupColor);
  const base =
    style.fill === "solid" ? rgba("#14171f", style.opacity)
    : style.fill === "gradient" ? `linear-gradient(160deg, ${rgba(c, style.opacity)}, ${rgba("#0b0d14", style.opacity)})`
    : rgba("#0a0c12", style.opacity * 0.35);
  const tint = rgba(c, style.tint * (style.fill === "image" ? 1 : 0.6));
  return {
    background: `linear-gradient(155deg, rgba(255,255,255,${0.16 * style.opacity}) 0%, rgba(255,255,255,0.03) 45%, rgba(255,255,255,0.02) 100%), linear-gradient(${tint}, ${tint}), ${base}`,
    backdropFilter: style.fill === "image" ? `blur(${style.blur * scale}px) brightness(${style.brightness}) contrast(${style.contrast}) saturate(1.4)` : `brightness(${style.brightness}) contrast(${style.contrast})`,
    borderRadius: `${style.radius * scale}px`,
    border: `${Math.max(1, scale)}px solid rgba(255,255,255,${0.12 + 0.2 * style.opacity})`,
    boxShadow: `inset 0 1px 0 rgba(255,255,255,${0.15 + 0.2 * style.opacity}), 0 ${8 * scale}px ${24 * scale}px rgba(0,0,0,${0.15 + 0.25 * style.opacity})`,
  };
}
