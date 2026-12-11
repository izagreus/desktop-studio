// "Colours from the wallpaper": the notch and the widgets take their colours from what is on the desktop: a
// built-in scene's own colours, or the strongest colours of the picture or video (read once, from a small copy).
import { useEffect, useState } from "react";
import { paletteFromPixels } from "../../core/palette";
import { SCENE_COLORS, type Wallpaper } from "../../core/wallpapers";
import { fileUrl } from "../../platform/walls";

const KEY = "desktop-studio.wallColors";
const cache = new Map<string, string[]>();

/** Reads a small copy of a picture or a video's first second and returns its colours. */
async function readColors(path: string, video: boolean): Promise<string[]> {
  const W = 48, H = 27;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return [];
  const src = fileUrl(path);
  if (video) {
    const v = document.createElement("video");
    v.muted = true; v.crossOrigin = "anonymous"; v.preload = "auto"; v.src = src;
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); }; v.onseeked = () => ok(); v.onerror = () => bad(new Error("video")); });
    g.drawImage(v, 0, 0, W, H);
    v.removeAttribute("src"); v.load();
  } else {
    const img = new Image(); img.crossOrigin = "anonymous"; img.decoding = "async"; img.src = src;
    await img.decode();
    g.drawImage(img, 0, 0, W, H);
  }
  return paletteFromPixels(g.getImageData(0, 0, W, H).data);
}

/** `wallpaper`: Desktop Studio's own wallpaper on the main screen, else null; `windowsPath`: the Windows wallpaper. */
export function useWallColors(wallpaper: Wallpaper | null, windowsPath: string | null) {
  const [on, setOnState] = useState(() => { try { return localStorage.getItem(KEY) === "on"; } catch { return false; } });
  const setOn = (v: boolean) => { try { localStorage.setItem(KEY, v ? "on" : "off"); } catch { /* ignore */ } setOnState(v); };
  const scene = wallpaper?.type === "scene" ? SCENE_COLORS[wallpaper.id] ?? null : null;
  const file = wallpaper?.type === "file" ? { path: wallpaper.path, video: wallpaper.video } : !wallpaper && windowsPath ? { path: windowsPath, video: false } : null;
  const key = file ? `${file.path}|${file.video}` : "";
  const [read, setRead] = useState<{ key: string; colors: string[] } | null>(null);
  useEffect(() => {
    if (!on || !file) return;
    const hit = cache.get(key);
    if (hit) { setRead({ key, colors: hit }); return; }
    let stop = false;
    void readColors(file.path, file.video).then((colors) => { cache.set(key, colors); if (!stop) setRead({ key, colors }); }).catch(() => { if (!stop) setRead({ key, colors: [] }); });
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key]);
  const colors = !on ? null : scene ?? (read?.key === key && read.colors.length ? read.colors : null);
  return { wallColors: on, setWallColors: setOn, wallPalette: colors };
}
