// Windows that live on the desktop itself: the widget layer (behind the icons) and the edit overlay.
import { useEffect, useRef, useState } from "react";
import { panelColor, panelCss } from "../core/style";
import { desktopLayer, type LayerScene } from "../platform/desktopLayer";

function useScene() {
  const [scene, setScene] = useState<LayerScene | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    void desktopLayer.scene().then((s) => s && setScene(s));
    void desktopLayer.onScene(setScene).then((u) => (off = u));
    return () => off?.();
  }, []);
  return scene;
}

/** Original wallpaper as a blob URL (read through the app's allow-listed command). */
function useWallpaper(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) { setUrl(null); return; }
    let u: string | null = null;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke<ArrayBuffer>("wallpaper_image", { path })).then((buf) => {
      u = URL.createObjectURL(new Blob([buf]));
      setUrl(u);
    }).catch(() => setUrl(null));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [path]);
  return url;
}

/**
 * Physical px -> CSS px for this window. devicePixelRatio is unreliable once the window is re-parented behind the
 * desktop icons (it can report 1 on a 150 % screen), so derive it from the window's CSS width vs the monitor's
 * physical width, which the window exactly covers.
 */
function useScale(scene: LayerScene | null) {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return scene && scene.monitor.w > 0 && w > 0 ? w / scene.monitor.w : 1 / (window.devicePixelRatio || 1);
}

const FIT: Record<number, string> = { 0: "auto", 1: "auto", 2: "100% 100%", 3: "contain", 4: "cover", 5: "cover" };

function Panels({ scene, k, edit }: { scene: LayerScene; k: number; edit?: boolean }) {
  const st = scene.style;
  const look = (scene.scale ?? 1) * k; // style sizes are defined at 100 % scale
  return (
    <>
      {scene.panels.map((p) => (
        <div key={p.groupId} className="dl-panel" data-group={p.groupId}
          style={{ left: p.rect.x * k, top: p.rect.y * k, width: p.rect.w * k, height: p.rect.h * k, ...(edit ? {} : panelCss(p.style ?? st, p.color, look, { w: p.rect.w * k, h: p.rect.h * k }, { noBackdrop: scene.transparent })) }} />
      ))}
      {st.labels && !edit && scene.panels.filter((p) => p.label).map((p) => (
        <div key={p.groupId + "-tag"} className="dl-tag" style={{ left: p.label!.x * k, top: p.label!.y * k, height: p.label!.h * k, ["--c" as string]: panelColor(p.style ?? st, p.color), fontSize: p.label!.h * k * 0.5 }}>
          {p.name}
        </div>
      ))}
    </>
  );
}

/** Behind the icons: wallpaper + live glass panels. Receives no input (Explorer's icons are above it). */
export function LayerView() {
  const scene = useScene();
  const wall = useWallpaper(scene?.transparent ? null : scene?.wallpaper.path);
  const k = useScale(scene);
  useEffect(() => { document.documentElement.classList.add("desktop-view"); }, []);
  if (!scene) return null;
  const mode = scene.wallpaper.mode;
  return (
    <div className="dl-root" style={scene.transparent ? {} : {
      backgroundColor: scene.wallpaper.color,
      backgroundImage: wall ? `url(${wall})` : undefined,
      backgroundSize: FIT[mode] ?? "cover",
      backgroundRepeat: mode === 1 ? "repeat" : "no-repeat",
      backgroundPosition: "center",
    }}>
      <Panels scene={scene} k={k} />
    </div>
  );
}

/** Over the desktop while editing: drag a group by its name, stretch it from the right edge. Icons move on drop. */
export function EditView() {
  const scene = useScene();
  const [drag, setDrag] = useState<{ id: string; mode: "move" | "size"; x0: number; y0: number; dx: number; dy: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const k = useScale(scene);
  useEffect(() => {
    document.documentElement.classList.add("desktop-view", "edit-view");
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") void desktopLayer.closeEdit(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!scene) return <div className="edit-banner">Loading…</div>;
  const sx = scene.spacing.x * k, sy = scene.spacing.y * k;
  const snap = (d: { dx: number; dy: number }) => ({ x: Math.round(d.dx / sx) * sx, y: Math.round(d.dy / sy) * sy });

  const finish = () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    const f = scene.frames.find((x) => x.groupId === d.id);
    if (!f) return;
    const dc = Math.round(d.dx / sx), dr = Math.round(d.dy / sy);
    if (d.mode === "move" && (dc || dr)) void desktopLayer.sendEdit({ groupId: d.id, pin: { col: f.x + dc, row: f.y - 1 + dr } });
    if (d.mode === "size" && dc) void desktopLayer.sendEdit({ groupId: d.id, width: Math.max(1, f.w + dc) });
  };
  const start = (id: string, mode: "move" | "size") => (e: React.PointerEvent) => {
    e.preventDefault();
    try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    setDrag({ id, mode, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };
  const move = (e: React.PointerEvent) => { const d = dragRef.current; if (d) setDrag({ ...d, dx: e.clientX - d.x0, dy: d.mode === "size" ? 0 : e.clientY - d.y0 }); };

  return (
    <div className="edit-root" onPointerMove={move} onPointerUp={finish} onPointerCancel={() => setDrag(null)}>
      <div className="edit-banner">
        <b>Edit desktop</b> · drag a group by its name · drag the right edge to resize · icons move when you let go
        <button className="edit-done" onClick={() => void desktopLayer.closeEdit()}>Done (Esc)</button>
      </div>
      {scene.panels.map((p) => {
        const mine = drag?.id === p.groupId;
        const off = mine && drag!.mode === "move" ? snap(drag!) : { x: 0, y: 0 };
        const grow = mine && drag!.mode === "size" ? snap(drag!).x : 0;
        const c = panelColor(p.style ?? scene.style, p.color);
        return (
          <div key={p.groupId}>
            <div className={`edit-panel ${mine ? "active" : ""}`} style={{ left: p.rect.x * k + off.x, top: p.rect.y * k + off.y, width: Math.max(sx, p.rect.w * k + grow), height: p.rect.h * k, ["--c" as string]: c }}>
              <div className="edit-size" onPointerDown={start(p.groupId, "size")} title="Drag to resize" />
            </div>
            <div className="edit-tag" onPointerDown={start(p.groupId, "move")} title="Drag to move the whole group"
              style={{ left: (p.label ?? p.rect).x * k + off.x, top: (p.label ? p.label.y : p.rect.y - 34 * (scene.scale ?? 1)) * k + off.y, height: 30 * (scene.scale ?? 1) * k, fontSize: 15 * (scene.scale ?? 1) * k, ["--c" as string]: c }}>
              ⠿ {p.name}
            </div>
          </div>
        );
      })}
    </div>
  );
}
