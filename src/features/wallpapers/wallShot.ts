// A still of the current wallpaper for previews: a scene's thumbnail or a picture; videos have none.
import type { CSSProperties } from "react";
import type { Wallpaper } from "../../core/wallpapers";
import { fileUrl } from "../../platform/walls";
import { sceneThumb } from "../../ui/WallpaperView";

export function wallShot(w: Wallpaper | null | undefined): CSSProperties {
  const url = !w ? "" : w.type === "scene" ? sceneThumb(w.id) : w.video ? "" : fileUrl(w.path);
  return url ? { backgroundImage: `url("${url}")` } : {};
}

export function wallState(w: Wallpaper | null | undefined): string {
  return !w ? "Off" : w.type === "scene" && w.moving ? "Moving" : w.type === "file" && w.video ? "Video" : "On";
}
