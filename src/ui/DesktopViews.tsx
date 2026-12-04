// Windows that live on the desktop itself: the widget layer (behind the icons) and the edit overlay.
import { useEffect, useRef, useState } from "react";
import { edgeFit } from "../core/glass";
import { getLang, setLang, t as tr } from "../core/i18n";
import { cornerRadius, panelColor, panelCss } from "../core/style";
import { desktopLayer, widgetKey, type LayerScene } from "../platform/desktopLayer";
import { WallpaperView } from "./WallpaperView";
import { WidgetFace } from "./WidgetFace";
import { GroupGlyph } from "./icons";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function useScene() {
  const [scene, setSceneState] = useState<LayerScene | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    // The overlay speaks the app's language (set before the render that uses it).
    const setScene = (s: LayerScene) => { if (s.lang && s.lang !== getLang()) setLang(s.lang, false); setSceneState(s); };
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
    let u: string | null = null, gone = false;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke<ArrayBuffer>("wallpaper_image", { path })).then((buf) => {
      if (gone) return; // a newer wallpaper was asked for meanwhile
      u = URL.createObjectURL(new Blob([buf]));
      setUrl(u);
    }).catch(() => { if (!gone) setUrl(null); });
    return () => { gone = true; if (u) URL.revokeObjectURL(u); };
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

type Live = Record<string, { x: number; y: number; w: number; h: number; until: number }>;

/** Live drag positions from the edit overlay, kept until the saved layout shows the group there. */
function useLiveDrags(scene: LayerScene | null) {
  const [live, setLive] = useState<Live>({});
  useEffect(() => {
    let off: (() => void) | undefined;
    void desktopLayer.onDrag((d) => setLive((m) => {
      const next = { ...m };
      if ("reset" in d) delete next[d.groupId];
      else next[d.groupId] = { x: d.x, y: d.y, w: d.w, h: d.h, until: Date.now() + 6000 };
      return next;
    })).then((u) => (off = u));
    return () => off?.();
  }, []);
  useEffect(() => {
    if (!scene) return;
    setLive((m) => {
      const next = { ...m };
      for (const [id, v] of Object.entries(m)) {
        const f = scene.frames.find((x) => x.groupId === id);
        if (!f || (f.x === v.x && f.y === v.y && f.w === v.w) || Date.now() > v.until) delete next[id];
      }
      return next;
    });
  }, [scene]);
  return live;
}

/** Clocks with seconds rest while a game or video fills the screen. */
function useFullscreen(active: boolean) {
  const full = useRef(false);
  useEffect(() => {
    if (!active) { full.current = false; return; }
    const t = setInterval(() => void desktopLayer.fullscreen().then((v) => (full.current = v)).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [active]);
  return full;
}

function Panels({ scene, k, edit, live = {} }: { scene: LayerScene; k: number; edit?: boolean; live?: Live }) {
  const full = useFullscreen(!!scene.widgets?.some((w) => w.widget.seconds));
  const st = scene.style;
  // Offset/size change of a group that is being dragged on the desktop (cells -> CSS px).
  const shift = (id: string) => {
    const d = live[id], f = scene.frames.find((x) => x.groupId === id);
    if (!d || !f) return { dx: 0, dy: 0, dw: 0, dh: 0 };
    const a = edgeFit(scene.edges, f, !!f.sizes), b = edgeFit(scene.edges, d, !!f.sizes);
    return { dx: ((d.x - f.x) * scene.spacing.x + b.x - a.x) * k, dy: ((d.y - f.y) * scene.spacing.y + b.y - a.y) * k, dw: ((d.w - f.w) * scene.spacing.x + b.w - a.w) * k, dh: (d.h - f.h) * scene.spacing.y * k };
  };
  const look = (scene.scale ?? 1) * k; // style sizes are defined at 100 % scale
  return (
    <>
      {scene.panels.map((p) => {
        const m = shift(p.groupId);
        const w = p.rect.w * k + m.dw, h = p.rect.h * k + m.dh;
        return (
          <div key={p.groupId} className="dl-panel" data-group={p.groupId}
            style={{ left: p.rect.x * k, top: p.rect.y * k, width: w, height: h, transform: `translate(${m.dx}px, ${m.dy}px)`,
              ...(edit ? {} : panelCss(p.style ?? st, p.color, look, { w, h }, { noBackdrop: scene.transparent })) }} />
        );
      })}
      {scene.widgets?.map(({ widget, rect, style, weather, group }) => {
        const m = shift(widgetKey(widget.id));
        const w = rect.w * k + m.dw, h = rect.h * k + m.dh;
        return (
          <div key={widget.id} className="dl-widget" style={{ left: rect.x * k, top: rect.y * k, width: w, height: h, transform: `translate(${m.dx}px, ${m.dy}px)`,
            ...(widget.plain ? {} : panelCss(style, widget.color, look, { w, h }, { noBackdrop: scene.transparent })) }}>
            <WidgetFace w={widget} weather={weather} group={group} paused={() => full.current} />
          </div>
        );
      })}
      {st.labels && !edit && scene.panels.filter((p) => p.label).map((p) => (
        <div key={p.groupId + "-tag"} className={`dl-tag ${p.icon ? "with-icon" : ""}`} style={{ left: p.label!.x * k, top: p.label!.y * k, transform: `translate(${shift(p.groupId).dx}px, ${shift(p.groupId).dy}px)`, height: p.label!.h * k, ["--c" as string]: panelColor(p.style ?? st, p.color), fontSize: p.label!.h * k * 0.5 }}>
          <GroupGlyph icon={p.icon} />{p.name}
        </div>
      ))}
    </>
  );
}

/** Behind the icons: wallpaper + live glass panels. Receives no input (Explorer's icons are above it). */
/** The main window asks "is there a folder-widget row at this screen point?" after a double-click on the desktop.
 *  The layer covers its monitor, so the point maps straight onto this page. */
function usePortalProbe(scene: LayerScene | null) {
  const ref = useRef(scene);
  ref.current = scene;
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined, gone = false;
    void import("@tauri-apps/api/event").then(async (ev) => {
      const u = await ev.listen<{ req: number; x: number; y: number }>("portal-probe", ({ payload: p }) => {
        const m = ref.current?.monitor;
        if (!m || p.x < m.x || p.y < m.y || p.x >= m.x + m.w || p.y >= m.y + m.h) return;
        const k = m.w / window.innerWidth;
        // Widgets let the mouse through (pointer-events: none), so look at the rows themselves.
        const x = (p.x - m.x) / k, y = (p.y - m.y) / k;
        const el = [...document.querySelectorAll("[data-open]")].find((r) => { const b = r.getBoundingClientRect(); return x >= b.left && x < b.right && y >= b.top && y < b.bottom; });
        const path = el?.getAttribute("data-open") ?? null;
        void ev.emitTo("main", "portal-answer", { req: p.req, path });
      });
      if (gone) u(); else off = u;
    });
    return () => { gone = true; off?.(); };
  }, []);
}

export function LayerView() {
  const scene = useScene();
  usePortalProbe(scene);
  const wall = useWallpaper(scene?.transparent ? null : scene?.wallpaper.path);
  const k = useScale(scene);
  const live = useLiveDrags(scene);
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
      {scene.custom && <WallpaperView wall={scene.custom} screen={scene.monitor} />}
      <Panels scene={scene} k={k} live={live} />
    </div>
  );
}

type Drag = { id: string; mode: "move" | "size"; x0: number; y0: number; dx: number; dy: number };
type Cells = { x: number; y: number; w: number; h: number };

/**
 * Over the desktop while editing. The panel follows the mouse freely, an outline shows where it will land, and the
 * real icons follow live every time the target crosses a grid cell (if that spot is free). On release the panel
 * stays put (no snap-back) and the main window saves the layout in the background.
 */
export function EditView() {
  const scene = useScene();
  const k = useScale(scene);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Optimistic positions/sizes after a drop, kept until the next scene shows the group there.
  const [hold, setHold] = useState<Record<string, { cells: Cells; until: number }>>({});
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const queue = useRef<{ busy: boolean; next: (() => Promise<unknown>) | null; lastKey: string }>({ busy: false, next: null, lastKey: "" });

  useEffect(() => {
    document.documentElement.classList.add("desktop-view", "edit-view");
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") void desktopLayer.closeEdit(); };
    let openedAt = Date.now();
    const onFocus = () => { if (Date.now() - openedAt > 5000) openedAt = Date.now(); setDrag(null); }; // the window is reused: start clean every time it is shown
    // Switching to another window ends edit mode, so the group outlines never linger over (or under) other apps.
    // Short delay + re-check: moving real icons can blip focus, and a drag in progress must never be cut off.
    let blurTimer: ReturnType<typeof setTimeout> | undefined;
    const onBlur = () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (!document.hasFocus() && !dragRef.current) void desktopLayer.closeEdit(false);
      }, Math.max(400, 1500 - (Date.now() - openedAt))); // minimising the other windows can steal focus right after opening
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      clearTimeout(blurTimer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Drop held positions once the real layout caught up (or after a few seconds as a safety net).
  useEffect(() => {
    if (!scene) return;
    setHold((h) => {
      const next = { ...h };
      for (const [id, v] of Object.entries(h)) {
        const f = scene.frames.find((x) => x.groupId === id);
        if (!f || (f.x === v.cells.x && f.y === v.cells.y && f.w === v.cells.w) || Date.now() > v.until) delete next[id];
      }
      return next;
    });
  }, [scene]);

  if (!scene) return <div className="edit-banner">{tr("Loading…")}</div>;
  const sp = scene.spacing;
  const sx = sp.x * k, sy = sp.y * k;
  const g = scene.grid;
  const frames = new Map(scene.frames.map((f) => [f.groupId, f]));
  const head = scene.style.labels ? 1 : 0; // the empty row above a group for its name
  const lo = 0, hi = scene.edges?.cols ?? g?.cols ?? 9999, rows = scene.edges?.rows ?? g?.rows ?? 9999, gap = g?.gap ?? 1;

  /** Where the dragged group would land, in icon cells. */
  const targetOf = (d: Drag): Cells | null => {
    const f = frames.get(d.id);
    if (!f) return null;
    if (d.mode === "move") {
      const x = Math.min(Math.max(lo, f.x + Math.round(d.dx / sx)), hi - f.w);
      const y = Math.min(Math.max(f.sizes ? 0 : head, f.y + Math.round(d.dy / sy)), rows - f.h);
      return { x, y, w: f.w, h: f.h };
    }
    if (f.sizes) { // a widget: the size closest to where the edge was dragged
      const want = f.w + d.dx / sx;
      const best = Object.values(f.sizes).reduce((a, b) => (Math.abs(b.w - want) < Math.abs(a.w - want) ? b : a));
      return { x: Math.max(lo, Math.min(f.x, hi - best.w)), y: Math.max(0, Math.min(f.y, rows - best.h)), ...best }; // at the edge it grows inwards
    }
    const n = scene.members?.[d.id]?.length ?? f.w * f.h;
    const w = Math.max(1, Math.min(n, Math.max(hi - (g?.margin ?? 0), f.x + f.w) - f.x, f.w + Math.round(d.dx / sx)));
    return { x: f.x, y: f.y, w, h: Math.ceil(n / w) };
  };
  /** Would this spot overlap another group (name row included, plus the side gap)? */
  const clashes = (id: string, t: Cells) => {
    const mine = frames.get(id)?.sizes;
    if (t.x < lo || t.x + t.w > hi || t.y + t.h > rows) return true;
    const top = t.y - (mine ? 0 : head); // a group's name row counts too
    if ((scene.avoid ?? []).some((a) => t.x < a.x + a.w && a.x < t.x + t.w && top < a.y + a.h && a.y < t.y + t.h)) return true;
    return scene.frames.some((o) => {
      const side = mine && o.sizes ? 0 : gap; // widgets may touch each other
      return o.groupId !== id && t.x < o.x + o.w + side && o.x < t.x + t.w + side
        && t.y - (mine ? 0 : 1) < o.y + o.h && o.y - (o.sizes ? 0 : 1) < t.y + t.h; // a free row between groups: their name, or just a gap
    });
  };

  const point = (col: number, row: number) => ({ x: g!.ox + (g!.colStart + col) * sp.x, y: g!.oy + (g!.rowStart + row) * sp.y });
  /** Move the group's real icons to the target cells; one request at a time, newest wins. */
  const moveIcons = (id: string, t: Cells) => {
    const ids = scene.members?.[id] ?? [];
    const key = `${id}:${t.x},${t.y},${t.w}`;
    if (key === queue.current.lastKey) return;
    queue.current.lastKey = key;
    void desktopLayer.sendDrag({ groupId: id, ...t }); // the glass panel behind the icons moves in the same step
    if (!g || !ids.length) return;
    const moves = ids.map((iid, i) => ({ id: iid, to: point(t.x + (i % t.w), t.y + Math.floor(i / t.w)) }));
    const job = () => desktopLayer.moveIcons(moves).catch(() => 0);
    const pump = (j: () => Promise<unknown>) => {
      const q = queue.current;
      if (q.busy) { q.next = j; return; }
      q.busy = true;
      void j().finally(() => { q.busy = false; const n = q.next; q.next = null; if (n) pump(n); });
    };
    pump(job);
  };

  const start = (id: string, mode: Drag["mode"]) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    queue.current.lastKey = "";
    setDrag({ id, mode, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };
  const move = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const next = { ...d, dx: e.clientX - d.x0, dy: d.mode === "size" ? 0 : e.clientY - d.y0 };
    setDrag(next);
    const t = targetOf(next);
    if (t && !clashes(d.id, t)) moveIcons(d.id, t);
  };
  /** Windows took the mouse away in the middle of a drag: everything goes back. */
  const cancel = () => {
    const d = dragRef.current, f = d && frames.get(d.id);
    setDrag(null);
    if (!d || !f) return;
    if (!f.sizes) moveIcons(d.id, f);
    void desktopLayer.sendDrag({ groupId: d.id, reset: true });
  };
  const finish = () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    const f = frames.get(d.id);
    const t = targetOf(d);
    if (!f || !t) return;
    if (f.sizes) {
      const size = (Object.keys(f.sizes) as (keyof typeof f.sizes)[]).find((s) => f.sizes![s].w === t.w && f.sizes![s].h === t.h);
      if ((t.x === f.x && t.y === f.y && t.w === f.w && t.h === f.h) || clashes(d.id, t)) { void desktopLayer.sendDrag({ groupId: d.id, reset: true }); return; }
      setHold((h) => ({ ...h, [d.id]: { cells: t, until: Date.now() + 5000 } }));
      void desktopLayer.sendEdit(d.mode === "move" ? { groupId: d.id, pin: { col: t.x, row: t.y } } : { groupId: d.id, pin: { col: t.x, row: t.y }, size });
      return;
    }
    const unchanged = t.x === f.x && t.y === f.y && t.w === f.w;
    if (unchanged || clashes(d.id, t)) { // put the icons (and the glass panel) back where they were
      moveIcons(d.id, f);
      void desktopLayer.sendDrag({ groupId: d.id, reset: true });
      return;
    }
    setHold((h) => ({ ...h, [d.id]: { cells: t, until: Date.now() + 5000 } }));
    void desktopLayer.sendEdit(d.mode === "move" ? { groupId: d.id, pin: { col: t.x, row: t.y - 1 } } : { groupId: d.id, width: t.w });
  };

  return (
    <div className={`edit-root ${drag ? "dragging" : ""}`} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}>
      <div className="edit-banner">
        <span className="edit-dot" /> <b>{tr("Editing desktop")}</b>
        <span className="edit-hint">{tr("Drag a group or widget to move it · drag its right edge to resize")}</span>
        <button className="edit-done" onClick={() => void desktopLayer.closeEdit()}>{tr("Done")} <kbd>Esc</kbd></button>
      </div>
      {[...scene.panels, ...(scene.widgets ?? []).map((w) => ({ groupId: widgetKey(w.widget.id), name: "", color: w.widget.color, icon: null, rect: w.rect, label: null, labelAbove: false, style: w.style }))].map((p) => {
        const f = frames.get(p.groupId);
        if (!f) return null;
        const c = panelColor(p.style ?? scene.style, p.color);
        const mine = drag?.id === p.groupId;
        const held = hold[p.groupId]?.cells;
        const t = mine ? targetOf(drag!) : null;
        const bad = !!(t && clashes(p.groupId, t));
        // Moves in whole cells, at the same moment as the real icons (they can only sit on grid cells).
        const to = t ?? held ?? f, n0 = edgeFit(scene.edges, f, !!f.sizes), n1 = edgeFit(scene.edges, to, !!f.sizes);
        const offX = (to.x - f.x) * sx + (n1.x - n0.x) * k, offY = (to.y - f.y) * sy + (n1.y - n0.y) * k;
        const wCells = mine && drag!.mode === "size" && t ? t.w : held ? held.w : f.w;
        const hCells = mine && drag!.mode === "size" && t ? t.h : held ? held.h : f.h;
        const bw = p.rect.w * k + (wCells - f.w) * sx + (n1.w - n0.w) * k, bh = p.rect.h * k + (hCells - f.h) * sy;
        const left = p.rect.x * k, top = p.rect.y * k;
        // Same box and font as the live layer's tag (.dl-tag) so the edit handle sits exactly on top of it
        // instead of showing as a second, differently sized label.
        const look = (scene.scale ?? 1) * k;
        // Names hidden: there is no name row above the group (it may touch the screen top or the group above),
        // so the handle sits inside the group's top-left corner, where it is always on screen and easy to grab.
        const lab = head ? p.label : undefined;
        const tagH = lab ? lab.h * k : 26 * look;
        const tagTop = lab ? lab.y * k : p.rect.y * k + 6 * look;
        const tagLeft = lab ? lab.x * k : p.rect.x * k + 6 * look;
        return (
          <div key={p.groupId} style={{ ["--c" as string]: c }}>
            <div className={`edit-panel ${mine ? "active" : ""} ${bad ? "bad" : ""}`} onPointerDown={start(p.groupId, "move")}
              style={{ left, top, width: bw, height: bh, borderRadius: cornerRadius(p.style ?? scene.style, bw, bh), transform: `translate(${offX}px, ${offY}px)` }}>
              <div className="edit-size" onPointerDown={start(p.groupId, "size")} title={tr("Drag to resize")} />
            </div>
            {!f.sizes && <div className={`edit-tag ${lab ? "" : "inside"} ${p.icon ? "with-icon" : ""}`} title={tr("Drag to move")} onPointerDown={start(p.groupId, "move")}
              style={{ left: tagLeft, top: tagTop, height: tagH, fontSize: tagH * 0.5,
                transform: `translate(${offX}px, ${offY}px)` }}>
              {lab && <GroupGlyph icon={p.icon} />}{p.name}
            </div>}
          </div>
        );
      })}
    </div>
  );
}
