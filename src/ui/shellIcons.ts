// Real Windows icons for files and desktop items, as data URLs, kept for the life of the window.
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface Pixels { w: number; h: number; rgba: string }
const cache = new Map<string, string>();
const asked = new Set<string>();

function toUrl(p: Pixels): string {
  const c = document.createElement("canvas");
  c.width = p.w; c.height = p.h;
  const bytes = Uint8ClampedArray.from(atob(p.rgba), (ch) => ch.charCodeAt(0));
  c.getContext("2d")!.putImageData(new ImageData(bytes, p.w, p.h), 0, 0);
  return c.toDataURL();
}

export const iconOf = (path: string) => cache.get(path);

/** Fetches the icons not seen yet; resolves true when new ones arrived. Each path is asked for once. */
export async function loadIcons(paths: string[], size = 32): Promise<boolean> {
  const want = paths.filter((p) => !asked.has(p));
  if (!want.length || !isTauri()) return false;
  want.forEach((p) => asked.add(p));
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const got = await invoke<Record<string, Pixels>>("item_icons", { paths: want, size });
    for (const [p, px] of Object.entries(got)) cache.set(p, toUrl(px));
    return Object.keys(got).length > 0;
  } catch {
    want.forEach((p) => asked.delete(p));
    return false;
  }
}
