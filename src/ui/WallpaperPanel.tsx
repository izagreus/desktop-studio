// Wallpaper drawer: the Windows one, built-in scenes, and the user's own pictures and videos.
import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeWallpaper, SCENES, WALL_EVERY, WALL_SITES, wallMoves, type WallFile, type WallLibrary, type Wallpaper } from "../core/wallpapers";
import { t } from "../core/i18n";
import { fileUrl, walls } from "../platform/walls";
import { Toggle } from "./Toggle";
import type { WeVideo } from "../platform/walls";
import type { Studio } from "./useStudio";
import { sceneThumb } from "./WallpaperView";
import { desktopLayer, screenKey } from "../platform/desktopLayer";

/** Loaded only while in view: a folder of 4K files would fill the memory otherwise. */
function FileThumb({ file, on, screen, pick, forget }: { file: WallFile; on: boolean; screen: number; pick: () => void; forget?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { rootMargin: "120px" });
    if (box.current) io.observe(box.current);
    return () => io.disconnect();
  }, []);
  const small = !!size && Math.max(size.w, size.h) < screen;
  return (
    <div className={`wp-tile ${on ? "on" : ""}`} ref={box}>
      <button onClick={pick} disabled={bad} title={bad ? `${file.name}: ${t("Windows can't show this file here")}` : `${file.name}${small ? ` (${t("smaller than your screen, can look soft")})` : ""}`} aria-pressed={on}>
        {seen && !bad && (file.video
          ? <video src={fileUrl(file.path) + "#t=1"} muted preload="metadata" onLoadedMetadata={(e) => setSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} onError={() => setBad(true)} />
          : <img src={fileUrl(file.path)} alt="" decoding="async" onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} onError={() => setBad(true)} />)}
        {bad ? <span className="wp-tag">{t("Can't play")}</span> : <span className={`wp-tag ${small ? "low" : ""}`}>{file.video ? "▶ " : ""}{size ? `${size.w}×${size.h}` : ""}</span>}
      </button>
      {forget && <button className="wp-x" aria-label={`${t("Take off the list (the file stays)")}: ${file.name}`} title={t("Take off the list (the file stays)")} onClick={forget}>✕</button>}
    </div>
  );
}

/** The last wallpaper used, so that switching the wallpaper off and on again brings it back. */
const LAST = "last-wallpaper";
function lastWallpaper(): Wallpaper {
  try { const w = normalizeWallpaper(JSON.parse(localStorage.getItem(LAST) ?? "null")); if (w) return w; } catch { /* damaged: use the first scene */ }
  return { type: "scene", id: SCENES[0].id, moving: true, height: 0 };
}

/** A Wallpaper Engine video: its own preview picture, or a frame of the video when it has none. */
function WeThumb({ v, on, pick }: { v: WeVideo; on: boolean; pick: () => void }) {
  return (
    <div className={`wp-tile ${on ? "on" : ""}`}>
      <button onClick={pick} aria-pressed={on} title={v.title}>
        {v.preview ? <img src={fileUrl(v.preview)} alt="" decoding="async" loading="lazy" /> : <video src={fileUrl(v.path) + "#t=1"} muted preload="metadata" />}
        <span className="wp-tag">▶ {v.title}</span>
      </button>
    </div>
  );
}

/** With more than one screen: the same wallpaper on all, or each screen its own (then pick the screen to change). */
function ScreensPick({ s, target, setTarget }: { s: Studio; target: string; setTarget: (id: string) => void }) {
  const ws = s.wallScreens;
  const others = s.screens.filter((m) => m.id !== s.mainScreen);
  const playing = ws.same ? (wallMoves(s.wallpaper) ? s.screens.length : 0)
    : (wallMoves(s.wallpaper) ? 1 : 0) + others.filter((m) => wallMoves(ws.other[screenKey(m.id)])).length;
  return (
    <div className="wp-opts">
      <h3>{t("Screens")}</h3>
      <div className="seg small" role="group" aria-label={t("Screens")}>
        <button className={ws.same ? "on" : ""} aria-pressed={ws.same} onClick={() => s.setWallScreens((x) => ({ ...x, same: true }))}>{t("Same on every screen")}</button>
        <button className={!ws.same ? "on" : ""} aria-pressed={!ws.same} onClick={() => s.setWallScreens((x) => ({ ...x, same: false }))}>{t("Each screen its own")}</button>
      </div>
      {!ws.same && <>
        <div className="seg small wide" role="group" aria-label={t("Screen")}>
          {s.screens.map((m, i) => (
            <button key={m.id} className={target === m.id ? "on" : ""} aria-pressed={target === m.id} onClick={() => setTarget(m.id)} title={`${m.bounds.w}×${m.bounds.h}`} style={{ whiteSpace: "nowrap" }}>
              {`${i + 1}${m.id === s.mainScreen ? ` · ${t("Main")}` : ""}`}
            </button>
          ))}
        </div>
        <small>{t("Pick a screen, then its wallpaper.")}</small>
      </>}
      {playing > 1 && <small>{t("Moving wallpapers on more than one screen share the graphics card: each plays a little lighter, and each rests while a window fills its screen.")}</small>}
    </div>
  );
}

export function WallpaperPanel({ s }: { s: Studio }) {
  const many = s.screens.length > 1;
  const [target, setTarget] = useState(s.mainScreen);
  // The main screen's wallpaper (also every screen's when they share one), or another screen's own.
  const onMain = !many || s.wallScreens.same || target === s.mainScreen || !s.screens.some((m) => m.id === target);
  const key = screenKey(target);
  const w = onMain ? s.wallpaper : s.wallScreens.other[key] ?? null;
  const [weVideos, setWeVideos] = useState<WeVideo[]>([]);
  useEffect(() => { void walls.weVideos().then(setWeVideos).catch(() => {}); }, []);
  const fromWe = w?.type === "file" && weVideos.some((v) => v.path === w.path);
  const [lib, setLib] = useState<WallLibrary>({ folder: null, files: [] });
  const [err, setErr] = useState<string | null>(null);
  const run = useCallback((p: Promise<WallLibrary>) => void p.then((l) => { setLib(l); setErr(null); }).catch((e) => setErr(String(e))), []);
  useEffect(() => {
    const load = () => run(walls.list());
    load();
    window.addEventListener("focus", load); // new downloads show up when the user comes back
    return () => window.removeEventListener("focus", load);
  }, [run]);
  const screen = s.monitor ? Math.max(s.monitor.bounds.w, s.monitor.bounds.h) : 0;
  const set = (x: Wallpaper | null) => (onMain ? s.setWallpaper(x) : s.setWallScreens((ws) => ({ ...ws, other: { ...ws.other, [key]: x } })));
  const scene = w?.type === "scene" ? w : null;
  // The app starts without the graphics card when the wallpaper is still (saves memory); a moving one needs it.
  const [gpu, setGpu] = useState(true);
  useEffect(() => { void desktopLayer.renderGpu().then(setGpu).catch(() => {}); }, []);
  const moving = !!w && (w.type === "scene" ? w.moving : w.video);
  useEffect(() => { if (w) localStorage.setItem(LAST, JSON.stringify(w)); }, [w]);
  const power = (
    <Toggle on={!!w} onChange={(on) => set(on ? lastWallpaper() : null)} label={t("Use a Desktop Studio wallpaper")}
      hint={!onMain ? t("Off: this screen keeps its Windows wallpaper") : w ? t("Off = your own wallpaper shows again") : s.weActive ? t("Off: Wallpaper Engine stays as it is") : t("Off: your own Windows wallpaper stays as it is")} />
  );
  const screens = many ? <ScreensPick s={s} target={onMain ? s.mainScreen : target} setTarget={setTarget} /> : null;
  if (!w) return (
    <div className="drawer-body wp">{screens}{power}<small>{t("Optional. Groups, widgets and the island work the same without it.")}</small>
      {weVideos.length > 0 && <small>{t("Your Wallpaper Engine videos can play here too, with glass that moves with them. Turn this on to pick one.")}</small>}
    </div>
  );
  return (
    <div className="drawer-body wp">
      {s.isLive && !s.widgetsOn && <p className="note">{t("Wallpapers need “Live layer behind icons”.")} <button className="link" onClick={() => void s.setWidgetsOn(true)}>{t("Turn on")}</button></p>}
      {screens}
      {power}
      {moving && !gpu && <p className="note">{t("Moving wallpapers play smoothly after Desktop Studio starts again.")} <button className="link" onClick={() => void desktopLayer.restartApp()}>{t("Restart now")}</button></p>}

      <h3>{t("Built in")}</h3>
      <div className="wp-grid">
        {SCENES.map((x) => (
          <div key={x.id} className={`wp-tile ${scene?.id === x.id ? "on" : ""}`}>
            <button aria-pressed={scene?.id === x.id} onClick={() => set({ type: "scene", id: x.id, moving: scene?.moving ?? true, height: scene?.height ?? 0 })}>
              <img src={sceneThumb(x.id)} alt="" /><span className="wp-tag">{t(x.name)}</span>
            </button>
          </div>
        ))}
      </div>
      {scene && (
        <div className="wp-opts">
          <div className="seg small" role="group" aria-label={t("Movement")}>
            {[true, false].map((m) => <button key={String(m)} className={scene.moving === m ? "on" : ""} aria-pressed={scene.moving === m} onClick={() => set({ ...scene, moving: m })}>{m ? t("Moving") : t("Still")}</button>)}
          </div>
          <small>{scene.moving ? t("Picks the sharpness and smoothness this PC keeps up with, and goes lighter when the PC is busy, so the notch and your apps stay smooth.") : t("Drawn at your screen's full resolution")}</small>
          {scene.moving && <small>{t("The preview in this window stays still; it moves on your desktop.")}</small>}
        </div>
      )}

      {moving && (
        <div className="wp-opts">
          <label className="check"><input type="checkbox" checked={s.wallPauseAny} onChange={(e) => s.setWallPauseAny(e.target.checked)} />{t("Pause while apps are open")}</label>
          <small>{t("The wallpaper stands still while an app window is open on its screen, and moves again when you go back to the desktop. Off: it rests only behind full-screen and maximized windows.")}</small>
        </div>
      )}
      {onMain && w && (w.type === "scene" || lib.files.some((f) => f.path === w.path)) && (
        <div className="wp-opts">
          <h3>{t("Change by itself")}</h3>
          <div className="seg small" role="group" aria-label={t("Change by itself")}>
            {WALL_EVERY.map((e) => <button key={e.id} className={s.wallEvery === e.id ? "on" : ""} aria-pressed={s.wallEvery === e.id} onClick={() => s.setWallEvery(e.id)}>{t(e.label)}</button>)}
          </div>
          {s.wallEvery !== "off" && <small>{w.type === "scene" ? t("The next built-in wallpaper comes when a new day or week starts.") : t("The next wallpaper from your list comes when a new day or week starts.")}</small>}
        </div>
      )}

      {weVideos.length > 0 && <>
        <h3>{t("From Wallpaper Engine")}</h3>
        <div className="wp-grid">
          {weVideos.map((v) => <WeThumb key={v.path} v={v} on={w?.type === "file" && w.path === v.path}
            pick={() => set({ type: "file", path: v.path, video: true, fit: w?.type === "file" ? w.fit : "cover" })} />)}
        </div>
        <small>{fromWe && s.weActive ? t("Wallpaper Engine is still running under it. Pause or close it from its icon by the clock, so the PC doesn't play both.")
          : t("Its video wallpapers play here, with glass that moves with them. Scenes only play in Wallpaper Engine.")}</small>
      </>}

      <h3>{t("Yours")}</h3>
      {walls.available() && (
        <div className="wp-add">
          <button className="btn" onClick={() => run(walls.addFiles())}>＋ {t("Add files")}</button>
          <button className="btn" onClick={() => run(walls.pickFolder())}>{lib.folder ? t("Change folder") : `＋ ${t("Add folder")}`}</button>
        </div>
      )}
      {lib.folder && <p className="wp-folder"><span dir="ltr" title={lib.folder}>{lib.folder}</span><button className="link" onClick={() => run(walls.forgetFolder())}>{t("Remove")}</button></p>}
      {err && <p className="note">{err}</p>}
      {lib.files.length > 0 ? (
        <div className="wp-grid">
          {lib.files.map((f) => (
            <FileThumb key={f.path} file={f} screen={screen} on={w?.type === "file" && w.path === f.path}
              pick={() => set({ type: "file", path: f.path, video: f.video, fit: w?.type === "file" ? w.fit : "cover" })}
              forget={f.folder ? undefined : () => { if (w?.type === "file" && w.path === f.path) set(null); run(walls.forget(f.path)); }} />
          ))}
        </div>
      ) : <small>{t("Pictures (JPG, PNG, WebP, GIF) and videos (MP4, WebM).")}</small>}
      {w?.type === "file" && (
        <div className="seg small" role="group" aria-label={t("Fit")}>
          {(["cover", "contain"] as const).map((f) => <button key={f} className={w.fit === f ? "on" : ""} aria-pressed={w.fit === f} onClick={() => set({ ...w, fit: f })}>{f === "cover" ? t("Fill the screen") : t("Show all of it")}</button>)}
        </div>
      )}

      <h3>{t("Download more")}</h3>
      <div className="wp-sites">
        {WALL_SITES.map((x) => <button key={x.id} className="btn" disabled={!walls.available()} onClick={() => void walls.openSite(x.id).catch((e) => setErr(String(e)))}><b>{x.name}</b><small>{t(x.what)}</small></button>)}
      </div>
      <small>{t("Opens in your browser. Save the files in your wallpaper folder and they appear here.")}</small>
    </div>
  );
}
