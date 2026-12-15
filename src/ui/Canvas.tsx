import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { groupRect, widgetRect } from "../core/glass";
import { WIDGET_GAP, panelColor, panelCss } from "../core/style";
import { UNSORTED } from "../core/layout";
import type { DesktopItem, Rect } from "../core/types";
import { t } from "../core/i18n";
import { clampCell, noGlass, weatherKey } from "../core/widgets";
import { wallFor } from "../core/wallpapers";
import { screenKey } from "../platform/desktopLayer";
import type { Studio } from "./useStudio";
import { WallpaperView } from "./WallpaperView";
import { WidgetFace } from "./WidgetFace";
import { GroupGlyph } from "./icons";
import { membersOf } from "./GroupsPanel";
import { iconOf, loadIcons } from "./shellIcons";
import { Icon, type IconName } from "./icons";

/** Until the real Windows icon arrives (or in the browser preview): a neutral line icon for the item's kind. */
const KIND_ICON: Record<DesktopItem["kind"], IconName> = { system: "monitor", shortcut: "arrow", internetShortcut: "search", application: "widget", folder: "folder", file: "note" };

/** Optional editor behaviour (the Desktop page): zoom, selecting icons, menus. Without it the preview works as before. */
export interface CanvasEditor {
  /** 1 = fit the window; more = bigger (the box scrolls). */
  zoom?: number;
  /** Selected icons (item ids). */
  items?: string[];
  /** Click on an icon: plain = only it, additive (Ctrl/Shift) = add or remove it. */
  onItem?: (id: string, additive: boolean) => void;
  /** Right-click (or the menu key) on an icon, a group or a widget. */
  onMenu?: (e: { clientX: number; clientY: number; preventDefault?: () => void }, target: { kind: "item"; id: string } | { kind: "group"; id: string } | { kind: "widget"; id: string } | { kind: "empty" }) => void;
  /** A drop that cannot land (not on a group). */
  onBadDrop?: () => void;
}

/** Live preview of the desktop: the layout as it is (or is about to be) on the real desktop. `selected` is the picked group, or "w:" + a widget id. */
export function Canvas({ s, selected, onSelect, editor }: { s: Studio; selected: string | null; onSelect: (id: string | null) => void; editor?: CanvasEditor }) {
  const mode = "after" as const;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 480 });
  const [drag, setDrag] = useState<{ id: string; x0: number; y0: number; dx: number; dy: number } | null>(null);
  const resizeRef = useRef<{ id: string; x0: number; w0: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cur = s.state;
  const [, iconsArrived] = useState(0);
  const pathsKey = cur?.items.map((i) => i.parsingPath).join("\u0001") ?? "";
  useEffect(() => {
    if (!pathsKey) return;
    let live = true;
    void loadIcons(pathsKey.split("\u0001"), 32).then((got) => { if (got && live) iconsArrived((n) => n + 1); });
    return () => { live = false; };
  }, [pathsKey]);
  const zoom = editor?.zoom ?? 1;
  const picked = new Set(editor?.items ?? []);
  const union = useMemo(() => {
    if (!cur?.monitors.length) return { x: 0, y: 0, w: 1920, h: 1080 };
    const xs = cur.monitors.flatMap((m) => [m.bounds.x, m.bounds.x + m.bounds.w]);
    const ys = cur.monitors.flatMap((m) => [m.bounds.y, m.bounds.y + m.bounds.h]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }, [cur]);

  if (!cur || !s.workspace) return <div className="canvas-wrap" ref={box}><div className="empty">{t("Reading your desktop…")}</div></div>;

  const pad = 8;
  // Zoomed in, the drawing is bigger than the box and the box scrolls (see .canvas-zoom).
  const W = size.w * zoom, H = size.h * zoom;
  const scale = Math.min((W - pad * 2) / union.w, (H - pad * 2) / union.h);
  const offX = (W - union.w * scale) / 2;
  const offY = (H - union.h * scale) / 2;
  const vx = (x: number) => offX + (x - union.x) * scale; // virtual-screen -> canvas
  const vy = (y: number) => offY + (y - union.y) * scale;
  /** The mouse as a point on the real screens (physical px). */
  const toScreen = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: Math.round(union.x + (e.clientX - r.left - offX) / scale), y: Math.round(union.y + (e.clientY - r.top - offY) / scale) }; };
  const o = cur.view.origin;
  const sp = cur.view.spacing;
  const tileW = sp.x * scale;
  const tileH = sp.y * scale;
  // The Desktop page editor is read at a small scale: bigger pictures, names from a smaller cell, readable group titles.
  // The desktop edit mode (no editor) keeps the real sizes.
  const showLabels = tileW >= (editor ? 34 : 44);
  const glyph = editor ? Math.max(10, Math.min(tileW * 0.7, 40)) : Math.max(8, Math.min(tileW * 0.5, 34));
  const tag = editor ? Math.max(18, Math.min(tileH * 0.42, 24)) : Math.min(tileH * 0.42, 22);
  const groupOf = (id: string) => s.workspace!.groups.find((g) => g.id === s.workspace!.assignments[id]) ?? UNSORTED;
  // Icons not arranged (or groups off): the preview shows the desktop as it really is, without the planned groups.
  const arranging = s.panelsOn; // off: the preview is the desktop as it really is, without the planned groups
  const positions = mode === "after" && arranging ? s.targetPositions : Object.fromEntries(cur.items.map((i) => [i.id, i.position]));
  const panelsMode = true;
  // While dragging a group, show it snapped to whole grid cells.
  const moveBy = drag ? { col: Math.round(drag.dx / tileW), row: Math.round(drag.dy / tileH) } : { col: 0, row: 0 };
  /** Where a group or widget is drawn: the same box as on the real desktop. */
  const place = (cells: Rect, mine: boolean, widget: boolean) => {
    const to = mine ? clampCell({ col: cells.x + moveBy.col, row: cells.y + moveBy.row }, cells, s.grid!) : { col: cells.x, row: cells.y };
    const r = widget ? widgetRect(cur, s.grid!, { ...cells, x: to.col, y: to.row }, Math.min(s.style.boxSpace, WIDGET_GAP)) : groupRect(cur, s.grid!, { ...cells, x: to.col, y: to.row }), b = s.grid!.monitor.bounds;
    return { left: vx(b.x + r.x), top: vy(b.y + r.y), width: r.w * scale, height: r.h * scale };
  };
  // Windows gives the top left of the icon picture; its name is centred under it, one cell wide.
  const iconPx = Math.round((cur.view.iconSize || 32) * (s.monitor?.dpi ?? 96) / 96);
  const tileX = ((iconPx - sp.x) / 2) * scale, tileY = -4 * ((s.monitor?.dpi ?? 96) / 96) * scale;
  const dragged = drag && s.layout?.frames.find((f) => f.groupId === drag.id)?.cells;
  const stop = dragged && s.grid ? clampCell({ col: dragged.x + moveBy.col, row: dragged.y + moveBy.row }, dragged, s.grid) : null;
  const snapOff = dragged && stop ? { x: (stop.col - dragged.x) * tileW, y: (stop.row - dragged.y) * tileH } : { x: 0, y: 0 };

  /** On a group, or on one of its icons (then it lands in front of that icon). */
  const framed = new Set(s.layout?.frames.map((f) => f.groupId));
  const emptyGroups = (s.workspace?.groups ?? []).filter((g) => !framed.has(g.id) && !membersOf(s, g).length);
  const onDrop = (groupId: string, before: string | null = null) => (e: React.DragEvent) => {
    const many = e.dataTransfer.getData("text/item-ids");
    const id = e.dataTransfer.getData("text/item-id");
    // Several selected icons dragged together: all of them move (one Undo step: the updates compose).
    if (many) { e.preventDefault(); many.split("\n").filter((x) => x && x !== before).forEach((x) => s.assignItem(x, groupId, before)); return; }
    if (id) { e.preventDefault(); if (id !== before) s.assignItem(id, groupId, before); }
  };

  return (
    <div className={`canvas-wrap ${editor ? "is-editor" : ""}`} ref={box} onClick={() => onSelect(null)}
      onContextMenu={editor?.onMenu && ((e) => { if (e.target === e.currentTarget || (e.target as Element).classList.contains("monitor")) editor.onMenu!(e, { kind: "empty" }); })}>
      <div className="canvas-zoom" style={zoom !== 1 ? { width: W, height: H } : undefined}>
      {cur.monitors.map((m) => {
        const active = m.id === s.monitor?.id;
        // Screens that touch: their frames (drawn outside the box) would overlap there, so that side of the frame is cut off.
        const b = m.bounds, G = 60;
        const near = (o: typeof b, vert: boolean) => (vert ? o.y < b.y + b.h && o.y + o.h > b.y : o.x < b.x + b.w && o.x + o.w > b.x);
        const others = cur.monitors.filter((o) => o.id !== m.id).map((o) => o.bounds);
        const gl = others.some((o) => o.x + o.w === b.x && near(o, true)) ? G : 0, gr = others.some((o) => o.x === b.x + b.w && near(o, true)) ? G : 0;
        const gt = others.some((o) => o.y + o.h === b.y && near(o, false)) ? G : 0, gb = others.some((o) => o.y === b.y + b.h && near(o, false)) ? G : 0;
        return (
          <div key={m.id} className={`monitor ${active ? "active" : ""}`}
            style={{ left: vx(b.x), top: vy(b.y), width: b.w * scale, height: b.h * scale, clipPath: gl || gr || gt || gb ? `inset(${gt ? 0 : -G}px ${gr ? 0 : -G}px ${gb ? 0 : -G}px ${gl ? 0 : -G}px)` : undefined }}
            onClick={(e) => { e.stopPropagation(); if (m.id !== s.opts.monitorId) s.setArrange({ monitorId: m.id }); }}>
            {(() => { const wp = wallFor(screenKey(m.id), active, s.wallpaper, s.wallScreens); return wp && <WallpaperView still wall={wp} screen={{ w: Math.max(1, Math.round(m.bounds.w * scale * devicePixelRatio)), h: Math.max(1, Math.round(m.bounds.h * scale * devicePixelRatio)) }} />; })()}
            <div className="taskbar" style={{ top: (m.work.y + m.work.h - m.bounds.y) * scale, height: Math.max(0, (m.bounds.y + m.bounds.h - (m.work.y + m.work.h)) * scale) }} />
            {s.islandMode !== "off" && m.id === s.islandScreen && <span className={`pv-notch ${s.islandMode}`} title={t("Notch and island")} />}
            <span className="monitor-tag">{m.primary ? `${t("Primary")} · ` : ""}{m.bounds.w}×{m.bounds.h} · {Math.round((m.dpi / 96) * 100)}%</span>
          </div>
        );
      })}

      {s.grid && arranging && s.layout?.frames.map((f) => {
        const mine = drag?.id === f.groupId, box0 = place(f.cells, mine, false), fs = s.styleFor(f.groupId);
        // Folder look: the box also covers the name row above, with the name inside its top.
        const folder = panelsMode && fs.folder, bare = panelsMode && !folder; // only the folder shape has a name
        // Folder look: room for the name; names off: a strip for the grip (the free row is there on the desktop too).
        const head = folder ? Math.round(Math.min(tileH * 0.42, 22)) + 8 : bare ? 14 : 0;
        const box = head ? { ...box0, top: box0.top - head, height: box0.height + head } : box0;
        return (
          <div key={f.groupId} className={`frame ${panelsMode ? "panel" : ""} ${folder ? "folder" : ""} ${mine ? "dragging" : ""} ${selected === f.groupId ? "picked" : ""}`}
            title={panelsMode ? `${f.name} · ${t("drag to move the whole group · drop an icon here to add it")}` : `${f.name} · ${t("drop an icon here to move it into this group")}`}
            onDragOver={(e) => e.preventDefault()} onDrop={onDrop(f.groupId)}
            onClick={(e) => { e.stopPropagation(); onSelect(f.groupId); }}
            onContextMenu={editor?.onMenu && ((e) => { e.stopPropagation(); onSelect(f.groupId); editor.onMenu!(e, { kind: "group", id: f.groupId }); })}
            onPointerDown={(e) => {
              if (!panelsMode || e.button !== 0) return;
              e.preventDefault();
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture is a nicety; dragging still works */ }
              setDrag({ id: f.groupId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
            }}
            onPointerMove={(e) => { if (mine) setDrag({ ...drag!, dx: e.clientX - drag!.x0, dy: e.clientY - drag!.y0 }); }}
            onPointerUp={() => {
              if (!mine) return;
              const dc = Math.round(drag!.dx / tileW), dr = Math.round(drag!.dy / tileH);
              setDrag(null);
              if (dc || dr) s.pinGroup(f.groupId, { col: f.cells.x + dc, row: f.cells.y - 1 + dr });
            }}
            onPointerCancel={() => setDrag(null)}
            tabIndex={0} role="button" aria-label={`${f.name} · ${t("Arrow keys move the group, Shift+arrow keys change its width")}`}
            onFocus={() => onSelect(f.groupId)}
            onKeyDown={(e) => {
              const k = e.key, d = k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : 0, v = k === "ArrowUp" ? -1 : k === "ArrowDown" ? 1 : 0;
              if (!d && !v) return;
              e.preventDefault();
              if (e.shiftKey) { if (d) s.resizeGroup(f.groupId, Math.max(1, f.cells.w + d)); }
              else s.pinGroup(f.groupId, { col: f.cells.x + d, row: f.cells.y - 1 + v });
            }}
            style={{ ...(s.features.groups ? panelCss(s.styleFor(f.groupId), f.color, Math.max(0.2, scale * (s.monitor?.dpi ?? 96) / 96), { w: box.width, h: box.height }) : {}), ...box, ["--c" as string]: panelColor(s.styleFor(f.groupId), f.color),
              ["--tag" as string]: `${Math.round(tag)}px`, ...(f.iconColor ? { ["--gc" as string]: f.iconColor } : {}) }}>
            {(folder || bare) && <span className="frame-grip" title={t("Drag to move")} />}
            {<span className={`frame-label ${f.icon ? "with-icon" : ""} ${!panelsMode || folder ? "" : "ghost"}`}><GroupGlyph icon={f.icon} />{f.name}</span>}
            {panelsMode && (
              <span className="resize-handle" title={t("Drag to resize: wider spreads icons into rows, narrower stacks them in a column")}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation(); // don't start moving the group
                  try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
                  resizeRef.current = { id: f.groupId, x0: e.clientX, w0: f.cells.w };
                }}
                onPointerMove={(e) => {
                  const r = resizeRef.current;
                  if (!r || r.id !== f.groupId) return;
                  e.stopPropagation();
                  const w = Math.max(1, Math.round((r.w0 * tileW + (e.clientX - r.x0)) / tileW));
                  if (w !== f.cells.w) s.resizeGroup(f.groupId, w);
                }}
                onPointerUp={(e) => { e.stopPropagation(); resizeRef.current = null; }}
                onPointerCancel={() => { resizeRef.current = null; }}
              />
            )}
          </div>
        );
      })}

      {s.features.widgets && s.sideScenes.flatMap((x) => (x.scene.widgets ?? []).map(({ widget, rect, weather }) => {
        // On another screen: dragged like the others, onto any screen.
        const id = "w:" + widget.id, mine = drag?.id === id;
        return (
          <div key={id} className={`pv-widget side ${mine ? "dragging" : ""} ${selected === id ? "picked" : ""}`} title={t("Drag to move")} onClick={(e) => { e.stopPropagation(); onSelect(id); }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
              setDrag({ id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
            }}
            onPointerMove={(e) => { if (mine) setDrag({ ...drag!, dx: e.clientX - drag!.x0, dy: e.clientY - drag!.y0 }); }}
            onPointerUp={(e) => {
              if (!mine) return;
              const d = drag!;
              setDrag(null);
              if (Math.abs(d.dx) + Math.abs(d.dy) < 3) return;
              s.dropWidget(widget.id, { x: Math.round(x.bounds.x + rect.x + d.dx / scale), y: Math.round(x.bounds.y + rect.y + d.dy / scale) }, toScreen(e));
            }}
            onPointerCancel={() => setDrag(null)}
            style={{ ...(noGlass(widget) ? {} : panelCss(s.styleFor(id), widget.color, Math.max(0.2, scale), { w: rect.w * scale, h: rect.h * scale })), left: vx(x.bounds.x + rect.x), top: vy(x.bounds.y + rect.y), width: rect.w * scale, height: rect.h * scale, transform: mine ? `translate(${drag!.dx}px, ${drag!.dy}px)` : undefined }}>
            <WidgetFace w={widget} weather={weather} />
          </div>
        );
      }))}

      {s.grid && s.features.widgets && s.layout?.widgets?.map(({ widget, cells }) => {
        const id = "w:" + widget.id, mine = drag?.id === id, box = place(cells, mine, true);
        return (
          <div key={id} className={`pv-widget ${mine ? "dragging" : ""} ${selected === id ? "picked" : ""}`} title={t("Drag to move")} onClick={(e) => { e.stopPropagation(); onSelect(id); }}
            onContextMenu={editor?.onMenu && ((e) => { e.stopPropagation(); onSelect(id); editor.onMenu!(e, { kind: "widget", id: widget.id }); })}
            tabIndex={editor ? 0 : undefined} role={editor ? "button" : undefined} aria-label={editor ? `${t("Widget")}: ${t(widget.kind)}` : undefined}
            onKeyDown={editor && ((e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(id); } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); editor.onMenu!({ clientX: r.left + 8, clientY: r.bottom }, { kind: "widget", id: widget.id }); } })}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
              setDrag({ id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
            }}
            onPointerMove={(e) => { if (mine) setDrag({ ...drag!, dx: e.clientX - drag!.x0, dy: e.clientY - drag!.y0 }); }}
            onPointerUp={(e) => {
              if (!mine) return;
              const dc = Math.round(drag!.dx / tileW), dr = Math.round(drag!.dy / tileH), d = drag!;
              setDrag(null);
              // Let go over another screen: it moves there.
              const p = toScreen(e), b = s.grid!.monitor.bounds;
              if (p.x < b.x || p.y < b.y || p.x >= b.x + b.w || p.y >= b.y + b.h) {
                const r = widgetRect(cur, s.grid!, cells, Math.min(s.style.boxSpace, WIDGET_GAP));
                s.dropWidget(widget.id, { x: Math.round(b.x + r.x + d.dx / scale), y: Math.round(b.y + r.y + d.dy / scale) }, p);
                return;
              }
              if (dc || dr) s.placeWidget(widget.id, { cell: { col: cells.x + dc, row: cells.y + dr } });
            }}
            onPointerCancel={() => setDrag(null)}
            style={{ ...(noGlass(widget) ? {} : panelCss(s.styleFor(id), widget.color, Math.max(0.2, scale * (s.monitor?.dpi ?? 96) / 96), { w: box.width, h: box.height })), ...box }}>
            <WidgetFace w={widget} weather={widget.place && s.weather[weatherKey(widget.place)]} />
          </div>
        );
      })}

      {arranging && emptyGroups.length > 0 && (
        <div className="empty-groups" onClick={(e) => e.stopPropagation()}>
          <span>{t("Empty groups: drag icons onto one")}</span>
          {emptyGroups.map((g) => (
            <button key={g.id} className={`empty-group ${selected === g.id ? "picked" : ""}`} style={{ ["--c" as string]: g.color }}
              onDragOver={(e) => e.preventDefault()} onDrop={onDrop(g.id)} onClick={() => onSelect(g.id)}
              aria-label={`${g.name} · ${t("empty group, drop icons here")}`}>{g.name}</button>
          ))}
        </div>
      )}

      {cur.items.map((it) => {
        const p = positions[it.id] ?? it.position;
        const g = groupOf(it.id);
        const moved = mode === "after" && (p.x !== it.position.x || p.y !== it.position.y);
        const off = drag && mode === "after" && g.id === drag.id && s.layout?.placements[it.id] ? snapOff : { x: 0, y: 0 };
        return (
          <button key={it.id} className={`tile ${selected === g.id ? "in-picked" : ""} ${picked.has(it.id) ? "is-selected" : ""} ${it.hidden ? "hidden-item" : ""} ${moved ? "moved" : ""} ${off.x || off.y ? "dragging" : ""}`}
            data-item={it.id} aria-pressed={editor ? picked.has(it.id) : undefined}
            draggable onDragStart={(e) => { e.dataTransfer.setData("text/item-id", it.id); if (picked.has(it.id) && picked.size > 1) e.dataTransfer.setData("text/item-ids", [...picked].join("\n")); e.dataTransfer.effectAllowed = "move"; }}
            onContextMenu={editor?.onMenu && ((e) => { e.stopPropagation(); if (!picked.has(it.id)) editor.onItem?.(it.id, false); editor.onMenu!(e, { kind: "item", id: it.id }); })}
            onKeyDown={editor && ((e) => {
              if (e.key === "Enter" || e.key === " ") { e.preventDefault(); editor.onItem?.(it.id, e.ctrlKey || e.shiftKey); }
              else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); editor.onMenu!({ clientX: r.left + 8, clientY: r.bottom }, { kind: "item", id: it.id }); }
              else if (e.key.startsWith("Arrow")) { e.preventDefault(); focusNear(e.currentTarget, e.key); }
            })}
            onDragOver={(e) => e.preventDefault()} onDrop={g.id === UNSORTED.id ? undefined : onDrop(g.id, it.id)}
            title={`${it.name}\n${it.parsingPath}\n${t("Group")}: ${g.id === UNSORTED.id ? t(g.name) : g.name}`}
            onClick={(e) => { e.stopPropagation(); if (editor?.onItem) editor.onItem(it.id, e.ctrlKey || e.metaKey || e.shiftKey); else onSelect(g.id); }}
            style={{ width: tileW, height: tileH, transform: `translate(${vx(p.x + o.x) + tileX + off.x}px, ${vy(p.y + o.y) + tileY + off.y}px)`, ["--c" as string]: g.color }}>
            <span className={`glyph ${iconOf(it.parsingPath) ? "real" : ""}`} style={{ width: glyph, height: glyph }}>
              {iconOf(it.parsingPath) ? <img src={iconOf(it.parsingPath)} alt="" draggable={false} /> : <Icon name={KIND_ICON[it.kind] ?? "note"} size={Math.round(glyph * 0.7)} />}
            </span>
            {showLabels && <span className="tile-name">{it.name}</span>}
          </button>
        );
      })}
      </div>
    </div>
  );
}

/** Arrow keys between icons: the nearest icon in that direction on screen. */
function focusNear(from: HTMLElement, key: string) {
  const r = from.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const dx = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0, dy = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
  let best: HTMLElement | null = null, bestD = Infinity;
  from.parentElement?.querySelectorAll<HTMLElement>(".tile").forEach((el) => {
    if (el === from) return;
    const q = el.getBoundingClientRect(), x = q.left + q.width / 2 - cx, y = q.top + q.height / 2 - cy;
    const along = x * dx + y * dy;
    if (along <= 1) return;
    const d = along + Math.abs(x * dy + y * dx) * 2;
    if (d < bestD) { bestD = d; best = el; }
  });
  (best as HTMLElement | null)?.focus();
}
