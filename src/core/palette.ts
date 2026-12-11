// Colours taken from a wallpaper: the few strongest hues in it, made clear enough to tint a panel.

const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");

function hsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function fromHsl(h: number, s: number, l: number) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return hex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/** Up to `max` colours from RGBA pixels, strongest first. Near-black, near-white and grey pixels don't count; a
 *  picture with no colour at all gives []. */
export function paletteFromPixels(px: ArrayLike<number>, max = 4): string[] {
  const bins = Array.from({ length: 12 }, () => ({ w: 0, h: 0, s: 0, l: 0 }));
  for (let i = 0; i + 3 < px.length; i += 4) {
    const { h, s, l } = hsl(px[i], px[i + 1], px[i + 2]);
    if (s < 0.18 || l < 0.08 || l > 0.92) continue;
    const w = s * (1 - Math.abs(l - 0.5));
    const b = bins[Math.floor(h / 30) % 12];
    b.w += w; b.h += h * w; b.s += s * w; b.l += l * w;
  }
  const total = bins.reduce((a, b) => a + b.w, 0);
  return bins
    .filter((b) => b.w > total * 0.04)
    .sort((a, b) => b.w - a.w)
    .slice(0, max)
    .map((b) => fromHsl(b.h / b.w, Math.min(0.8, Math.max(0.45, b.s / b.w)), Math.min(0.62, Math.max(0.5, b.l / b.w))));
}

/** A dark see-through tint of a colour, for the notch: still dark, so white text stays easy to read. */
export function darkTint(color: string, dark = 0.7): string {
  const n = parseInt(color.slice(1), 16), base = [11, 12, 15];
  return hex(((n >> 16) & 255) * (1 - dark) + base[0] * dark, ((n >> 8) & 255) * (1 - dark) + base[1] * dark, (n & 255) * (1 - dark) + base[2] * dark);
}
