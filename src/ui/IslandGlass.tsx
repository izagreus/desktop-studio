// The glass of the notch / island. A window can't blur what is behind it, so the same piece of the wallpaper is drawn here, blurred once.
import { useEffect, useRef } from "react";
import type { Backdrop } from "../platform/island";
import { fileUrl } from "../platform/walls";
import { drawBackground } from "./glassRenderer";
import { sceneStill } from "./WallpaperView";

/** CSS px: the whole island window, so the picture never has to be redrawn while the shape grows. */
const W = 480, H = 210;
/** It is blurred anyway: half the pixels are enough. */
const Q = 0.5;
const BLUR = 16;

function element<T extends HTMLImageElement | HTMLVideoElement>(el: T, ready: string, src: string) {
  return new Promise<T>((ok, no) => { el.addEventListener(ready, () => ok(el), { once: true }); el.addEventListener("error", () => no(new Error("unreadable")), { once: true }); el.src = src; });
}

async function picture(b: Backdrop): Promise<{ image: ImageBitmap | null; mode: number; color: string }> {
  const { custom: c, wallpaper: w } = b;
  try {
    if (c?.type === "scene") return { image: await sceneStill(c.id, 960, Math.max(1, Math.round((960 * b.monitor.h) / b.monitor.w))), mode: 2, color: "#101418" };
    if (c) {
      const mode = c.fit === "contain" ? 3 : 4;
      if (!c.video) return { image: await createImageBitmap(await element(new Image(), "load", fileUrl(c.path))), mode, color: "#000" };
      const v = document.createElement("video");
      v.muted = true; v.preload = "auto";
      await element(v, "loadeddata", fileUrl(c.path));
      const image = await createImageBitmap(v);
      v.removeAttribute("src"); v.load();
      return { image, mode, color: "#000" };
    }
  } catch { /* moved, deleted or not playable: the Windows wallpaper shows there too */ }
  try {
    if (w.path) return { image: await createImageBitmap(new Blob([await (await import("@tauri-apps/api/core")).invoke<ArrayBuffer>("wallpaper_image", { path: w.path })])), mode: w.mode, color: w.color };
  } catch { /* unreadable: its background colour */ }
  return { image: null, mode: w.mode, color: w.color };
}

function paint(out: HTMLCanvasElement, b: Backdrop, p: Awaited<ReturnType<typeof picture>>) {
  const k = Q / (window.devicePixelRatio || 1); // screen px -> canvas px
  const pad = BLUR * 3 * Q;
  const w = W * Q, h = H * Q;
  const base = new OffscreenCanvas(w + pad * 2, h + pad * 2), g = base.getContext("2d")!;
  g.translate(pad + w / 2 - (b.monitor.w * k) / 2, pad);
  g.scale(k, k);
  drawBackground(g, b.monitor.w, b.monitor.h, { ...p, monitor: b.monitor, union: b.monitor });
  g.resetTransform();
  // Above the screen edge there is nothing: mirror the top, or the blur would fade out there.
  g.translate(0, pad); g.scale(1, -1);
  g.drawImage(base, 0, pad, base.width, pad, 0, 0, base.width, pad);
  const c = out.getContext("2d")!;
  c.clearRect(0, 0, w, h);
  c.filter = `blur(${BLUR * Q}px) saturate(1.5) brightness(.92)`;
  c.drawImage(base, -pad, -pad);
  c.filter = "none";
}

export function IslandGlass({ backdrop }: { backdrop: Backdrop | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(backdrop);
  useEffect(() => {
    if (!backdrop) return;
    let stop = false, done: Awaited<ReturnType<typeof picture>> | undefined;
    const draw = () => { if (!stop && done && ref.current) paint(ref.current, backdrop, done); };
    void picture(backdrop).then((p) => { done = p; draw(); if (stop) p.image?.close(); });
    window.addEventListener("resize", draw); // another display scale
    return () => { stop = true; window.removeEventListener("resize", draw); done?.image?.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return <div className="isl-glass">{backdrop && <canvas ref={ref} width={W * Q} height={H * Q} style={{ width: W, height: H }} aria-hidden />}</div>;
}
