// Windows that live on the desktop itself: the widget layer (behind the icons) and the edit overlay.
import { PINNED, pins, type Spot } from "../platform/pins";
import { useEffect, useRef, useState } from "react";
import { edgeFit, panelBox } from "../core/glass";
import { noGlass, WIDGET_SIZES, type Widget } from "../core/widgets";
import { getLang, setLang, t as tr } from "../core/i18n";
import { cornerRadius, panelColor, panelCss } from "../core/style";
import { desktopLayer, widgetKey, type LayerScene } from "../platform/desktopLayer";
import { WallpaperView } from "./WallpaperView";
import { WidgetFace } from "./WidgetFace";
import { GroupGlyph } from "./icons";
import { iconOf, loadIcons } from "./shellIcons";
import { ErrorBoundary } from "./ErrorBoundary";
import "./widgets.css"; // layer and edit windows: their own styles, not by way of WidgetFace

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function useScene() {
  const [scene, setSceneState] = useState<LayerScene | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    // The overlay speaks the app's language (set before the render that uses it).
    const setScene = (s: LayerScene) => { if (s.lang && s.lang !== getLang()) setLang(s.lang, false); setSceneState(s); };
    // A layer on another screen (widgets put there) has a scene of its own.
    const side = new URLSearchParams(location.search).get("side");
    if (side) {
      void desktopLayer.sideScene(side).then((s) => s && setScene(s));
      void desktopLayer.onSideScene(side, setScene).then((u) => (off = u));
    } else {
      void desktopLayer.scene().then((s) => s && setScene(s));
      void desktopLayer.onScene(setScene).then((u) => (off = u));
    }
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
        const m = shift(p.groupId), ps = p.style ?? st, b = panelBox(p, ps);
        const w = b.w * k + m.dw, h = b.h * k + m.dh;
        // Over Wallpaper Engine the glass is clear, like the notch: the live wallpaper shows through.
        const css = edit ? {} : panelCss(ps, p.color, look, { w, h }, { noBackdrop: scene.transparent });
        return [
          <div key={p.groupId} className={`dl-panel ${b.head ? "folder" : ""}`} data-group={p.groupId}
            style={{ left: b.x * k, top: b.y * k, width: w, height: h, transform: `translate(${m.dx}px, ${m.dy}px)`, ["--c" as string]: panelColor(ps, p.color), ...(p.iconColor ? { ["--gc" as string]: p.iconColor } : {}), ...css }}>
            {b.head > 0 && !edit && (
              <div className="dl-fhead" style={{ height: b.head * k, fontSize: Math.min(b.head * 0.3, p.label!.h * 0.62) * k }}>
                <GroupGlyph icon={p.icon} /><b>{p.name}</b>{scene.members?.[p.groupId] && w > 150 && <span>{scene.members[p.groupId].length}</span>}
              </div>
            )}
            {!edit && scene.members && !scene.members[p.groupId]?.length && <div className="dl-empty" style={{ top: b.head * k + 6, fontSize: Math.max(10, 12 * look) }}>{tr("Drop icons here")}</div>}
          </div>,
        ];
      })}
      {scene.widgets?.map(({ widget, rect, style, weather, fit }) => {
        const m = shift(widgetKey(widget.id));
        // A folder or mixer with little in it: the glass ends under its content (not while editing: the full box shows).
        const w = rect.w * k + m.dw, h = (rect.h * k + m.dh) * (!edit && fit && fit < 1 ? fit : 1);
        return [
          <div key={widget.id} className="dl-widget" style={{ left: rect.x * k, top: rect.y * k, width: w, height: h, transform: `translate(${m.dx}px, ${m.dy}px)`,
            ...(noGlass(widget) ? {} : panelCss(style, widget.color, look, { w, h }, { noBackdrop: scene.transparent })) }}>
            <WidgetFace w={widget} weather={weather} paused={() => full.current} pinned={!edit && isTauri() && PINNED.has(widget.kind)} />
          </div>,
        ];
      })}
    </>
  );
}

/** A folder folded to its bar opens to its full height: downwards, or upwards when that would run under the taskbar.
 *  `top`/`bottom` are the room on the screen: once its window knows its files, the list takes their height (pins.rs). */
function dropOf(widget: Widget, rect: { x: number; y: number; w: number; h: number }, m: { x: number; y: number; w: number; h: number }, scene: LayerScene): Spot["drop"] {
  if (widget.kind !== "folder" || !widget.collapsed) return undefined;
  const rows = WIDGET_SIZES.folder[widget.size].h;
  const h = Math.round(rect.h + (rows - 1) * scene.spacing.y);
  const bottom = m.h - 56 * (scene.scale ?? 1); // the taskbar's room
  const up = rect.y + h > bottom && rect.y + rect.h - h >= 0;
  return { y: Math.round(m.y + (up ? rect.y + rect.h - h : rect.y)), h, up, top: Math.round(m.y), bottom: Math.round(m.y + bottom) };
}

/** Widgets used with the mouse get their own window on top of them (pins.rs): tell where they are, on every change. */
function usePins(scene: LayerScene | null) {
  const sent = useRef("");
  useEffect(() => {
    if (!scene || !isTauri()) return;
    const m = scene.monitor;
    const spots: Spot[] = (scene.widgets ?? []).filter((x) => PINNED.has(x.widget.kind))
      .map(({ widget, rect }) => ({ id: widget.id, x: Math.round(m.x + rect.x), y: Math.round(m.y + rect.y), w: Math.round(rect.w), h: Math.round(rect.h), widget, drop: dropOf(widget, rect, m, scene) }));
    const key = JSON.stringify(spots);
    if (key === sent.current) return;
    sent.current = key;
    void pins.report(spots).catch(() => {});
  }, [scene]);
}

/** Behind the icons: wallpaper + live glass panels. Receives no input (Explorer's icons are above it). */
/** The main window asks "is there a folder-widget row or a note at this screen point?" after a double-click on the desktop.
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
        let path = el?.getAttribute("data-open") ?? null;
        // Not a row or a note: a group's box or a widget opens edit mode with it picked out.
        if (!path) {
          const sc = ref.current!, px = p.x - m.x, py = p.y - m.y;
          const inside = (r: { x: number; y: number; w: number; h: number }, top = r.y) => px >= r.x && px < r.x + r.w && py >= top && py < r.y + r.h;
          const w = sc.widgets?.find((x) => inside(x.rect));
          const g = w ? null : sc.panels.find((x) => inside(x.rect, x.fold ?? x.label?.y ?? x.rect.y));
          path = w ? `edit:${widgetKey(w.widget.id)}` : g ? `edit:${g.groupId}` : null;
        }
        // A note opens its edit box right over itself: send where it is (physical screen px).
        const box = path?.startsWith("note:") ? el!.getBoundingClientRect() : undefined; // the paper itself, so the box grows from it exactly
        const rect = box && { x: Math.round(m.x + box.left * k), y: Math.round(m.y + box.top * k), w: Math.round(box.width * k), h: Math.round(box.height * k) };
        void ev.emitTo("main", "portal-answer", { req: p.req, path, rect });
      });
      // While its edit box is open the note hides here: the box is the same sheet, grown.
      const css = document.head.appendChild(document.createElement("style"));
      // While the box is dragged, the note shows faded with a dashed edge at the spot (and size) it will land on.
      let editing: string | null = null;
      const hide = (id: string) => `[data-open="note:${CSS.escape(id)}"] { visibility: hidden; }`;
      const u2 = await ev.listen<{ id: string | null }>("note-editing", ({ payload: p }) => {
        editing = p.id;
        css.textContent = p.id ? hide(p.id) : "";
      });
      const u3 = await desktopLayer.onDrag((d) => {
        if (!editing || d.groupId !== widgetKey(editing)) return;
        css.textContent = "reset" in d ? hide(editing) : `[data-open="note:${CSS.escape(editing)}"] { opacity: .55; outline: 2px dashed rgba(255, 255, 255, .9); outline-offset: 3px; }`;
      });
      const both = () => { u(); u2(); u3(); css.remove(); };
      if (gone) both(); else off = both;
    });
    return () => { gone = true; off?.(); };
  }, []);
}

export function LayerView() {
  const scene = useScene();
  usePins(scene);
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
      {scene.custom && <ErrorBoundary name="layer:wallpaper"><WallpaperView wall={scene.custom} screen={scene.monitor} playing={scene.playing} side={scene.side} pauseAny={scene.pauseAny} /></ErrorBoundary>}
      <ErrorBoundary name="layer:groups-and-widgets"><Panels scene={scene} k={k} live={live} /></ErrorBoundary>
    </div>
  );
}

/** cx, cy: where the mouse is now (page px; past the window's edge while it is over another screen). */
type Drag = { id: string; mode: "move" | "size"; x0: number; y0: number; dx: number; dy: number; cx: number; cy: number };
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
  const wall = useWallpaper(scene?.transparent ? null : scene?.wallpaper.path);
  // Opened by a double-click on a group or widget: that one is picked out for a moment.
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined, gone = false, timer = 0;
    void import("@tauri-apps/api/event").then((ev) => ev.listen<{ id: string }>("edit-focus", ({ payload }) => {
      setFocus(payload.id);
      clearTimeout(timer);
      timer = window.setTimeout(() => setFocus(null), 2600);
    })).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); clearTimeout(timer); };
  }, []);
  const [, setIcons] = useState(0);
  // The pictures of the icons, drawn inside a group while it is dragged (Explorer does not repaint mid-drag).
  useEffect(() => {
    const paths = Object.values(scene?.items ?? {}).map((i) => i.path);
    if (paths.length) void loadIcons(paths, Math.min(128, Math.round(48 * (scene?.scale ?? 1)))).then((n) => n && setIcons((x) => x + 1));
  }, [scene?.items, scene?.scale]);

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
        if (document.hasFocus() || dragRef.current) return;
        // Clicking over to the edit overlay on another screen keeps edit mode open.
        void desktopLayer.editFocused().catch(() => false).then((ours) => { if (!ours && !document.hasFocus() && !dragRef.current) void desktopLayer.closeEdit(false); });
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
  const multi = !!scene.screens && scene.screens > 1;
  const sp = scene.spacing;
  const sx = sp.x * k, sy = sp.y * k;
  const g = scene.grid;
  const frames = new Map(scene.frames.map((f) => [f.groupId, f]));
  const head = 1; // the free row above a group (its name, its folder top, or the gap the boxes share), always kept
  const lo = 0, hi = scene.edges?.cols ?? g?.cols ?? 9999, rows = scene.edges?.rows ?? g?.rows ?? 9999, gap = g?.gap ?? 1;
  // A group or widget the user drags may go right to the screen edge, as in the app's preview (the layout keeps it
  // where it was put); only automatic places keep the free side column.
  const side = (_f?: { sizes?: unknown }) => 0;
  const loOf = (f?: { sizes?: unknown }) => lo + side(f), hiOf = (f?: { sizes?: unknown }) => Math.max(lo + side(f) + 1, hi - side(f));

  /** Where the dragged group would land, in icon cells. */
  const targetOf = (d: Drag): Cells | null => {
    const f = frames.get(d.id);
    if (!f) return null;
    if (d.mode === "move") {
      const x = Math.min(Math.max(loOf(f), f.x + Math.round(d.dx / sx)), hiOf(f) - f.w);
      const y = Math.min(Math.max(f.sizes ? 0 : head, f.y + Math.round(d.dy / sy)), rows - f.h);
      return { x, y, w: f.w, h: f.h };
    }
    if (f.sizes) { // a widget: the size closest to where the edge was dragged
      const want = f.w + d.dx / sx;
      const best = Object.values(f.sizes).reduce((a, b) => (Math.abs(b.w - want) < Math.abs(a.w - want) ? b : a));
      return { x: Math.max(lo, Math.min(f.x, hi - best.w)), y: Math.max(0, Math.min(f.y, rows - best.h)), ...best }; // at the edge it grows inwards
    }
    const n = scene.members?.[d.id]?.length ?? f.w * f.h;
    const w = Math.max(1, Math.min(n, hi - f.x, f.w + Math.round(d.dx / sx)));
    return { x: f.x, y: f.y, w, h: Math.ceil(n / w) };
  };
  /** Would this spot overlap another group (name row included, plus the side gap)? */
  const clashes = (id: string, t: Cells) => {
    const mine = frames.get(id)?.sizes, me = frames.get(id) ?? {};
    if (t.x < loOf(me) || t.x + t.w > hiOf(me) || t.y + t.h > rows) return true;
    const top = t.y - (mine ? 0 : head); // a group's name row counts too
    if ((scene.avoid ?? []).some((a) => t.x < a.x + a.w && a.x < t.x + t.w && top < a.y + a.h && a.y < t.y + t.h)) return true;
    return scene.frames.some((o) => {
      // Widgets may touch each other, and so may two groups (the layout keeps one free column between them); a group and
      // a widget keep that one column too, like two groups.
      const side = !!mine === !!o.sizes ? 0 : Math.min(gap, 1);
      return o.groupId !== id && t.x < o.x + o.w + side && o.x < t.x + t.w + side
        && t.y - (mine ? 0 : 1) < o.y + o.h && o.y - (o.sizes ? 0 : 1) < t.y + t.h; // a free row between groups: their name, or just a gap
    });
  };

  const point = (col: number, row: number) => ({ x: g!.ox + (g!.colStart + col) * sp.x, y: g!.oy + (g!.rowStart + row) * sp.y });
  /** Move the group's real icons (and the glass behind them) to these cells. Called once, on the drop: Explorer does not
   *  repaint moved icons while the mouse is dragging, so during the drag the overlay draws them itself. */
  const moveIcons = (id: string, t: Cells) => {
    const ids = scene.members?.[id] ?? [];
    const key = `${id}:${t.x},${t.y},${t.w}`;
    if (key === queue.current.lastKey) return;
    queue.current.lastKey = key;
    void desktopLayer.sendDrag({ groupId: id, ...t }); // the glass panel behind the icons moves in the same step
    if (!g || !ids.length) return;
    const moves = ids.map((iid, i) => ({ id: iid, to: point(t.x + (i % t.w), t.y + Math.floor(i / t.w)) }));
    // A group moved a little lands partly on its own icons. Windows 10 bumps an icon sent onto another one, so the
    // icons that would land on a spot still held go last: moving down or right, the last icons move first.
    const f = frames.get(id);
    if (f && (t.y > f.y || (t.y === f.y && t.x > f.x))) moves.reverse();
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
    setDrag({ id, mode, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, cx: e.clientX, cy: e.clientY });
  };
  const move = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const next = { ...d, dx: e.clientX - d.x0, dy: d.mode === "size" ? 0 : e.clientY - d.y0, cx: e.clientX, cy: e.clientY };
    setDrag(next);
  };
  /** Windows took the mouse away in the middle of a drag: everything goes back. */
  const cancel = () => {
    const d = dragRef.current, f = d && frames.get(d.id);
    setDrag(null);
    if (!d || !f) return;
    void desktopLayer.sendDrag({ groupId: d.id, reset: true }); // nothing real moved yet
  };
  const finish = () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    const f = frames.get(d.id);
    if (!f) return;
    // A widget let go over another screen: the main window moves it there (the box's top-left and the mouse, physical
    // px). Where the mouse really is comes from Windows: once the mouse is over another screen this window may not have
    // seen its last moves, so the release can carry an old spot.
    const m = scene.monitor, box = f.sizes && d.mode === "move" && scene.widgets?.find((x) => widgetKey(x.widget.id) === d.id)?.rect;
    if (box) {
      void desktopLayer.cursor().catch(() => null).then((c) => {
        const mouse = c ?? { x: Math.round(m.x + d.cx / k), y: Math.round(m.y + d.cy / k) };
        const away = mouse.x < m.x || mouse.y < m.y || mouse.x >= m.x + m.w || mouse.y >= m.y + m.h;
        if (!away) { land(d, f, c ? { ...d, dx: (mouse.x - m.x) * k - d.x0, dy: (mouse.y - m.y) * k - d.y0 } : d); return; }
        void desktopLayer.sendDrag({ groupId: d.id, reset: true });
        // The box keeps the same offset from the mouse as when it was picked up.
        void desktopLayer.sendEdit({ groupId: d.id, at: { x: Math.round(mouse.x - d.x0 / k + box.x), y: Math.round(mouse.y - d.y0 / k + box.y) }, point: mouse });
      });
      return;
    }
    land(d, f, d);
  };
  /** Drop on this screen. */
  const land = (d: Drag, f: NonNullable<ReturnType<typeof frames.get>>, at: Drag) => {
    const t = targetOf(at);
    if (!t) return;
    if (f.sizes) {
      const size = (Object.keys(f.sizes) as (keyof typeof f.sizes)[]).find((s) => f.sizes![s].w === t.w && f.sizes![s].h === t.h);
      if ((t.x === f.x && t.y === f.y && t.w === f.w && t.h === f.h) || clashes(d.id, t)) { void desktopLayer.sendDrag({ groupId: d.id, reset: true }); return; }
      setHold((h) => ({ ...h, [d.id]: { cells: t, until: Date.now() + 5000 } }));
      void desktopLayer.sendEdit(d.mode === "move" ? { groupId: d.id, pin: { col: t.x, row: t.y } } : { groupId: d.id, pin: { col: t.x, row: t.y }, size });
      return;
    }
    const unchanged = t.x === f.x && t.y === f.y && t.w === f.w;
    if (unchanged || clashes(d.id, t)) { void desktopLayer.sendDrag({ groupId: d.id, reset: true }); return; } // nothing real moved yet
    queue.current.lastKey = "";
    moveIcons(d.id, t);
    setHold((h) => ({ ...h, [d.id]: { cells: t, until: Date.now() + 5000 } }));
    void desktopLayer.sendEdit(d.mode === "move" ? { groupId: d.id, pin: { col: t.x, row: t.y - 1 } } : { groupId: d.id, width: t.w });
  };

  return (
    <div className={`edit-root ${drag ? "dragging" : ""}`} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}
      onDoubleClick={(e) => { if (e.target === e.currentTarget && !dragRef.current) void desktopLayer.closeEdit(); }}>
      <div className="edit-banner">
        <span className="edit-dot" /> <b>{tr("Editing desktop")}</b>
        <span className="edit-hint">{tr("Drag a group or widget to move it · drag its right edge to resize · double-click an empty spot to finish")}</span>
        {multi && <span className="edit-hint">{tr("Drag a widget onto another screen to move it there.")}</span>}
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
        const box = f.sizes ? { ...p.rect, head: 0 } : panelBox(p, p.style ?? scene.style); // folder look: the name row is part of the box
        const bw = box.w * k + (wCells - f.w) * sx + (n1.w - n0.w) * k, bh = box.h * k + (hCells - f.h) * sy;
        const left = box.x * k, top = box.y * k;
        // While moving, the box stays right under the mouse; a dashed outline shows the cells it will land on (the real
        // icons and the glass follow that outline, since icons can only sit on grid cells).
        const free = mine && drag!.mode === "move";
        const px = free ? drag!.dx : offX, py = free ? drag!.dy : offY;
        // Same box and font as the live layer's tag (.dl-tag) so the edit handle sits exactly on top of it
        // instead of showing as a second, differently sized label.
        const look = (scene.scale ?? 1) * k;
        // Names hidden: there is no name row above the group (it may touch the screen top or the group above),
        // so the handle sits inside the group's top-left corner, where it is always on screen and easy to grab.
        const lab = head ? p.label : undefined;
        const tagH = lab ? lab.h * k : 26 * look;
        const tagTop = lab ? lab.y * k : p.rect.y * k + 6 * look;
        const tagLeft = lab ? lab.x * k : p.rect.x * k + 6 * look;
        // While a group is dragged its real icons stay put (Explorer repaints them only after the drop), so the overlay
        // covers the old spot with the wallpaper and draws the icons inside the moving box. One real move on release.
        const ghost = mine && !f.sizes && !!g;
        const ids = ghost ? scene.members?.[p.groupId] ?? [] : [];
        let patch: React.CSSProperties | undefined;
        if (ghost) {
          const x0 = Math.min(left, lab ? lab.x * k : left) - 2, y0 = Math.min(top, lab ? lab.y * k : top) - 2;
          const x1 = Math.max(left + box.w * k, lab ? (lab.x + lab.w) * k : 0) + 2, y1 = top + box.h * k + 2;
          patch = {
            clipPath: `inset(${y0}px ${window.innerWidth - x1}px ${window.innerHeight - y1}px ${x0}px round ${cornerRadius(p.style ?? scene.style, x1 - x0, y1 - y0)}px)`,
            ...(scene.transparent || (!wall && !scene.custom) ? { background: "rgba(14, 16, 22, .88)" } : {
              backgroundColor: scene.wallpaper.color, backgroundImage: wall ? `url(${wall})` : undefined,
              backgroundSize: FIT[scene.wallpaper.mode] ?? "cover", backgroundRepeat: scene.wallpaper.mode === 1 ? "repeat" : "no-repeat", backgroundPosition: "center",
            }),
          };
        }
        const cols = Math.max(1, wCells);
        return (
          <div key={p.groupId} style={{ ["--c" as string]: c }}>
            {patch && <div className="edit-cover" style={patch}>{scene.custom && !scene.transparent && <WallpaperView wall={scene.custom} screen={scene.monitor} playing={scene.playing} side={scene.side} pauseAny={scene.pauseAny} />}</div>}
            {free && t && <div className={`edit-slot ${bad ? "bad" : ""}`} style={{ left, top, width: bw, height: bh, borderRadius: cornerRadius(p.style ?? scene.style, bw, bh), transform: `translate(${offX}px, ${offY}px)` }} />}
            <div className={`edit-panel ${mine ? "active" : ""} ${free ? "free" : ""} ${bad ? "bad" : ""} ${focus === p.groupId && !drag ? "focus" : ""}`} onPointerDown={start(p.groupId, "move")}
              style={{ left, top, width: bw, height: bh, borderRadius: cornerRadius(p.style ?? scene.style, bw, bh), transform: `translate(${px}px, ${py}px)` }}>
              <div className="edit-size" onPointerDown={start(p.groupId, "size")} title={tr("Drag to resize")} />
              {ids.map((id, i) => {
                const it = scene.items?.[id];
                if (!it) return null;
                const q = point(f.x + (i % cols), f.y + Math.floor(i / cols)), src = iconOf(it.path);
                return (
                  <div key={id} className="edit-icon" style={{ left: q.x * k - left, top: q.y * k - top, width: sx, height: sy, fontSize: 12 * look }}>
                    {src ? <img src={src} alt="" style={{ width: 48 * look, height: 48 * look }} /> : <span style={{ width: 48 * look, height: 48 * look }} />}
                    <span>{it.name}</span>
                  </div>
                );
              })}
            </div>
            {!f.sizes && !box.head && <div className={`edit-tag ${lab ? "" : "inside"} ${p.icon ? "with-icon" : ""}`} title={tr("Drag to move")} onPointerDown={start(p.groupId, "move")}
              style={{ left: tagLeft, top: tagTop, height: tagH, fontSize: tagH * 0.5,
                transform: `translate(${px}px, ${py}px)` }} data-free={free || undefined}>
              {lab && <GroupGlyph icon={p.icon} />}{p.name}
            </div>}
          </div>
        );
      })}
    </div>
  );
}
