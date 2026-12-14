// Real Windows icons for files and desktop items, as data URLs. The cache is bounded (least recently used goes first)
// so a desktop with thousands of files, or a long session, cannot grow memory without limit.
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface Pixels { w: number; h: number; rgba: string }
export const ICON_CACHE_MAX = 800;
const cache = new Map<string, string>();
const asked = new Set<string>();
/** Many icons asked for at once go out as one request (one IPC call instead of one per icon). */
let queue: { paths: Set<string>; size: number; wait: Promise<boolean>; done: (v: boolean) => void } | null = null;

function toUrl(p: Pixels): string {
  const c = document.createElement("canvas");
  c.width = p.w; c.height = p.h;
  const bytes = Uint8ClampedArray.from(atob(p.rgba), (ch) => ch.charCodeAt(0));
  c.getContext("2d")!.putImageData(new ImageData(bytes, p.w, p.h), 0, 0);
  return c.toDataURL();
}

/** Keeps the cache within ICON_CACHE_MAX: the entry used longest ago is dropped (and may be asked for again). */
export function remember(path: string, url: string, store = cache, seen = asked, max = ICON_CACHE_MAX) {
  store.delete(path);
  store.set(path, url);
  while (store.size > max) {
    const old = store.keys().next().value as string;
    store.delete(old);
    seen.delete(old);
  }
}

export const iconOf = (path: string) => {
  const v = cache.get(path);
  if (v !== undefined) { cache.delete(path); cache.set(path, v); } // most recently used goes last
  return v;
};

/** Fetches the icons not seen yet; resolves true when new ones arrived. Each path is asked for once. */
export async function loadIcons(paths: string[], size = 32): Promise<boolean> {
  const want = paths.filter((p) => !asked.has(p));
  if (!want.length || !isTauri()) return false;
  want.forEach((p) => asked.add(p));
  if (!queue || queue.size !== size) {
    let done!: (v: boolean) => void;
    const q = { paths: new Set<string>(), size, wait: new Promise<boolean>((r) => { done = r; }), done };
    queue = q;
    setTimeout(() => {
      if (queue === q) queue = null;
      const list = [...q.paths];
      void (async () => {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const got = await invoke<Record<string, Pixels>>("item_icons", { paths: list, size: q.size });
          for (const [p, px] of Object.entries(got)) remember(p, toUrl(px));
          q.done(Object.keys(got).length > 0);
        } catch {
          list.forEach((p) => asked.delete(p));
          q.done(false);
        }
      })();
    }, 16);
  }
  want.forEach((p) => queue!.paths.add(p));
  return queue.wait;
}
