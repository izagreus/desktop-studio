// A still of the current wallpaper for previews: a scene's thumbnail, a picture, or a video's first frame.
import type { CSSProperties } from "react";
import type { Wallpaper } from "../../core/wallpapers";
import { fileUrl } from "../../platform/walls";
import { sceneThumb } from "../../ui/WallpaperView";

export function wallShot(w: Wallpaper | null | undefined): CSSProperties {
  const url = !w ? "" : w.type === "scene" ? sceneThumb(w.id) : w.video ? "" : fileUrl(w.path);
  return url ? { backgroundImage: `url("${url}")` } : {};
}

/** What the Wallpapers hero shows: a picture, a video's first frame (never played there), or nothing. */
export type Shot = { kind: "image" | "video"; url: string } | null;
export function heroShot(w: Wallpaper | null | undefined, we: { path: string; video: boolean } | null): Shot {
  if (w?.type === "scene") return { kind: "image", url: sceneThumb(w.id) };
  if (w?.type === "file") return { kind: w.video ? "video" : "image", url: fileUrl(w.path) };
  if (we) return { kind: we.video ? "video" : "image", url: fileUrl(we.path) }; // Wallpaper Engine: its preview
  return null;
}

export function wallState(w: Wallpaper | null | undefined): string {
  return !w ? "Off" : w.type === "scene" && w.moving ? "Moving" : w.type === "file" && w.video ? "Video" : "On";
}
