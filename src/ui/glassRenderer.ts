// Renders the desktop wallpaper with frosted-glass group panels and name tags (canvas, runs in the webview).
import { panelBox, type GlassPanel, type GlassScene } from "../core/glass";
import { cornerRadius, panelColor, rgba, type PanelStyle } from "../core/style";
import type { Rect } from "../core/types";
import { GROUP_ICONS, isGroupIcon } from "../core/groupIcons";

export interface Background {
  /** Decoded original wallpaper, or null for a solid colour / no access. */
  image: ImageBitmap | null;
  color: string;
  /** DESKTOP_WALLPAPER_POSITION: 0 center, 1 tile, 2 stretch, 3 fit, 4 fill, 5 span. */
  mode: number;
  /** For span mode: this monitor's rect inside the virtual screen union. */
  monitor: Rect;
  union: Rect;
}

export function drawBackground(ctx: OffscreenCanvasRenderingContext2D, W: number, H: number, bg: Background) {
  ctx.fillStyle = bg.color;
  ctx.fillRect(0, 0, W, H);
  const img = bg.image;
  if (!img) return;
  const iw = img.width, ih = img.height;
  const cover = (w: number, h: number) => { const k = Math.max(w / iw, h / ih); return [iw * k, ih * k]; };
  switch (bg.mode) {
    case 0: ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2); break; // center
    case 1: { ctx.fillStyle = ctx.createPattern(img, "repeat")!; ctx.fillRect(0, 0, W, H); break; } // tile
    case 2: ctx.drawImage(img, 0, 0, W, H); break; // stretch
    case 3: { const k = Math.min(W / iw, H / ih); ctx.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k); break; } // fit
    case 5: { // span: cover the whole virtual screen, show this monitor's part
      const [w, h] = cover(bg.union.w, bg.union.h);
      ctx.drawImage(img, (bg.union.w - w) / 2 - (bg.monitor.x - bg.union.x), (bg.union.h - h) / 2 - (bg.monitor.y - bg.union.y), w, h);
      break;
    }
    default: { const [w, h] = cover(W, H); ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); } // fill
  }
}

function glassShape(ctx: OffscreenCanvasRenderingContext2D, base: OffscreenCanvas, r: Rect, radius: number, s: number, color: string, st: PanelStyle, strength: number) {
  // soft drop shadow
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${0.15 + 0.25 * st.opacity})`;
  ctx.shadowBlur = 30 * s * strength;
  ctx.shadowOffsetY = 10 * s * strength;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, radius); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, radius); ctx.clip();
  // what shows through: the wallpaper (blurred, brightness/contrast) for "image", always under the fill
  ctx.filter = `blur(${Math.round(st.blur * s)}px) brightness(${st.brightness}) contrast(${st.contrast}) saturate(140%)`;
  ctx.drawImage(base, 0, 0);
  ctx.filter = "none";
  if (st.fill === "solid") {
    ctx.fillStyle = rgba("#14171f", st.opacity);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  } else if (st.fill === "gradient") {
    const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.6, r.y + r.h);
    g.addColorStop(0, rgba(color, st.opacity)); g.addColorStop(1, rgba("#0b0d14", st.opacity));
    ctx.fillStyle = g; ctx.fillRect(r.x, r.y, r.w, r.h);
  } else {
    ctx.fillStyle = rgba("#0a0c12", st.opacity * 0.35); // keeps white icon labels readable
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.fillStyle = rgba(color, st.tint * (st.fill === "image" ? 1 : 0.6));
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const sheen = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.4, r.y + r.h);
  sheen.addColorStop(0, `rgba(255,255,255,${0.18 * st.opacity})`);
  sheen.addColorStop(0.45, "rgba(255,255,255,0.04)");
  sheen.addColorStop(1, "rgba(255,255,255,0.02)");
  ctx.fillStyle = sheen;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  // edge light: brighter on top, fading down
  const edge = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  edge.addColorStop(0, `rgba(255,255,255,${0.25 + 0.3 * st.opacity})`);
  edge.addColorStop(0.35, "rgba(255,255,255,0.14)");
  edge.addColorStop(1, "rgba(255,255,255,0.08)");
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(1, 1.2 * s);
  ctx.beginPath(); ctx.roundRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, radius); ctx.stroke();
}

function nameTag(ctx: OffscreenCanvasRenderingContext2D, base: OffscreenCanvas, p: GlassPanel, s: number, st: PanelStyle, inside?: Rect & { head: number }) {
  const fontPx = inside ? Math.round(Math.min(inside.head * 0.3, 18.6 * s)) : Math.round(15 * s);
  ctx.font = `600 ${fontPx}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
  const dot = Math.round(4.5 * s);
  const padX = Math.round(12 * s);
  const textW = ctx.measureText(p.name).width;
  const h = inside ? inside.head : p.label!.h;
  const icon = isGroupIcon(p.icon) ? GROUP_ICONS[p.icon] : null;
  const lead = icon ? Math.round(fontPx * 1.05) : dot * 2; // the icon, or the coloured dot, before the name
  const w = Math.min(padX * 2 + lead + Math.round(8 * s) + textW, p.rect.w);
  const r = inside ? { x: inside.x + Math.round(4 * s), y: inside.y, w: inside.w - Math.round(8 * s), h } : { x: p.label!.x, y: p.label!.y, w, h };
  if (!inside) glassShape(ctx, base, r, h / 2, s, panelColor(st, p.color), { ...st, opacity: Math.max(st.opacity, 0.6) }, 0.5);
  const cy = r.y + h / 2;
  if (icon) {
    const k = lead / 24;
    ctx.save();
    ctx.translate(r.x + padX, cy - lead / 2);
    ctx.scale(k, k);
    ctx.strokeStyle = panelColor(st, p.color);
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.stroke(new Path2D(icon));
    ctx.restore();
  } else {
    ctx.fillStyle = panelColor(st, p.color);
    ctx.beginPath(); ctx.arc(r.x + padX + dot, cy, dot, 0, Math.PI * 2); ctx.fill();
  }
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 4 * s;
  ctx.textBaseline = "middle";
  const tx = r.x + padX + lead + Math.round(8 * s);
  const maxW = r.x + r.w - padX - tx;
  let label = p.name;
  while (label.length > 1 && ctx.measureText(label).width > maxW) label = label.slice(0, -2) + "…";
  ctx.fillText(label, tx, cy + 0.5);
  ctx.restore();
}

export async function renderGlassWallpaper(scene: GlassScene, bg: Background, style: PanelStyle): Promise<Blob> {
  const { width: W, height: H, scale: s } = scene;
  const base = new OffscreenCanvas(W, H);
  drawBackground(base.getContext("2d")!, W, H, bg);
  const out = new OffscreenCanvas(W, H);
  const ctx = out.getContext("2d")!;
  ctx.drawImage(base, 0, 0);
  for (const p of scene.panels) { const st = p.style ?? style, b = panelBox(p, st); glassShape(ctx, base, b, cornerRadius(st, b.w, b.h), s, panelColor(st, p.color), st, 1); }
  // Folder look: the name goes inside the top of the box, without its own tag.
  for (const p of scene.panels) if (p.label && (p.style ?? style).folder) { const b = panelBox(p, p.style ?? style); nameTag(ctx, base, p, s, p.style ?? style, b.head ? b : undefined); }
  return out.convertToBlob({ type: "image/png" });
}

/** Stand-in wallpaper for browser dev mode and when the real one cannot be read. */
export function placeholderBackground(W: number, H: number): Promise<ImageBitmap> {
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext("2d")!;
  const lg = g.createLinearGradient(0, 0, W, H);
  lg.addColorStop(0, "#1b2a4a"); lg.addColorStop(0.5, "#3b2a5e"); lg.addColorStop(1, "#0d3b4f");
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  for (const [x, y, r, col] of [[0.25, 0.3, 0.35, "#4f7cff"], [0.7, 0.65, 0.4, "#c05cff"], [0.85, 0.2, 0.25, "#2bd4b4"]] as const) {
    const rg = g.createRadialGradient(W * x, H * y, 0, W * x, H * y, W * r);
    rg.addColorStop(0, col + "cc"); rg.addColorStop(1, col + "00");
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
  }
  return createImageBitmap(c);
}
