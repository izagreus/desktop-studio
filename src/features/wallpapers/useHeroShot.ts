// The current wallpaper as one still or one paused video frame, for the Wallpapers hero and the Notch & Island stage.
// Wallpaper Engine's own wallpaper is asked for once per change (no polling); a page that is not shown asks nothing.
import { useEffect, useState } from "react";
import type { Wallpaper } from "../../core/wallpapers";
import { wallpaperApi } from "../../platform/api";
import { heroShot, type Shot } from "./wallShot";

export function useHeroShot(w: Wallpaper | null | undefined, weActive: boolean): Shot {
  const [we, setWe] = useState<{ path: string; video: boolean } | null>(null);
  const askWe = weActive && !w && wallpaperApi.available();
  useEffect(() => {
    if (!askWe) { setWe(null); return; }
    let live = true;
    void wallpaperApi.weBackdrop(0).then((b) => { if (live) setWe(b); }).catch(() => {});
    return () => { live = false; };
  }, [askWe]);
  return heroShot(w, askWe ? we : null);
}
