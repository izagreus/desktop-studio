// The wallpaper changes by itself every day or every week: the next built-in scene, or the next file of the user's
// wallpaper list. It changes when a new day (or week) starts, never right after the user picked one.
import { useEffect, useState } from "react";
import { nextWallpaper, wallTurn, type WallEvery, type Wallpaper } from "../../core/wallpapers";
import { walls } from "../../platform/walls";

const KEY = "desktop-studio.wallRotate", TURN = "desktop-studio.wallTurn";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export function useWallRotate(wallpaper: Wallpaper | null, setWallpaper: (w: Wallpaper | null) => void) {
  const [every, setEveryState] = useState<WallEvery>(() => { const v = read(KEY); return v === "day" || v === "week" ? v : "off"; });
  const setEvery = (e: WallEvery) => { write(KEY, e); write(TURN, String(wallTurn(e, new Date()))); setEveryState(e); };
  const key = wallpaper ? (wallpaper.type === "scene" ? `${wallpaper.id}:${wallpaper.moving}` : wallpaper.path) : "";
  useEffect(() => {
    if (every === "off" || !wallpaper) return;
    let stop = false;
    const check = async () => {
      const now = wallTurn(every, new Date()), last = Number(read(TURN));
      if (!Number.isFinite(last) || read(TURN) === null) { write(TURN, String(now)); return; }
      if (now === last) return;
      const files = wallpaper.type === "file" ? (await walls.list().catch(() => null))?.files ?? [] : [];
      if (stop) return;
      write(TURN, String(now));
      const next = nextWallpaper(wallpaper, files);
      if (next !== wallpaper) setWallpaper(next);
    };
    void check();
    const id = setInterval(() => void check(), 60000); // once a minute: catches midnight, also after sleep
    return () => { stop = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [every, key]);
  return { wallEvery: every, setWallEvery: setEvery };
}
