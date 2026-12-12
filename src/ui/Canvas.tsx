import { useLayoutEffect, useMemo, useRef, useState } from "react";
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

const KIND_GLYPH: Record<DesktopItem["kind"], string> = {
  system: "◆", shortcut: "↗", internetShortcut: "◎", application: "▣", folder: "▭", file: "≡",
};

function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

/** Live preview of the desktop: the layout as it is (or is about to be) on the real desktop. `selected` is the picked group, or "w:" + a widget id. */
export function Canvas({ s, selected, onSelect }: { s: Studio; selected: string | null; onSelect: (id: string | null) => void }) {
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
  const union = useMemo(() => {
    if (!cur?.monitors.length) return { x: 0, y: 0, w: 1920, h: 1080 };
    const xs = cur.monitors.flatMap((m) => [m.bounds.x, m.bounds.x + m.bounds.w]);
    const ys = cur.monitors.flatMap((m) => [m.bounds.y, m.bounds.y + m.bounds.h]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }, [cur]);

  if (!cur || !s.workspace) return <div className="canvas-wrap" ref={box}><div className="empty">{t("Reading your desktop…")}</div></div>;

  const pad = 8;
  const scale = Math.min((size.w - pad * 2) / union.w, (size.h - pad * 2) / union.h);
  const offX = (size.w - union.w * scale) / 2;
  const offY = (size.h - union.h * scale) / 2;
  const vx = (x: number) => offX + (x - union.x) * scale; // virtual-screen -> canvas
  const vy = (y: number) => offY + (y - union.y) * scale;
  /** The mouse as a point on the real screens (physical px). */
  const toScreen = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: Math.round(union.x + (e.clientX - r.left - offX) / scale), y: Math.round(union.y + (e.clientY - r.top - offY) / scale) }; };
  const o = cur.view.origin;
  const sp = cur.view.spacing;
  const tileW = sp.x * scale;
  const tileH = sp.y * scale;
  const showLabels = tileW >= 44;
  const glyph = Math.max(8, Math.min(tileW * 0.5, 34));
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
    const id = e.dataTransfer.getData("text/item-id");
    if (id) { e.preventDefault(); if (id !== before) s.assignItem(id, groupId, before); }
  };

  return (
    <div className="canvas-wrap" ref={box} onClick={() => onSelect(null)}>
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
              ["--tag" as string]: `${Math.round(Math.min(tileH * 0.42, 22))}px` }}>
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
          <button key={it.id} className={`tile ${selected === g.id ? "in-picked" : ""} ${it.hidden ? "hidden-item" : ""} ${moved ? "moved" : ""} ${off.x || off.y ? "dragging" : ""}`}
            draggable onDragStart={(e) => e.dataTransfer.setData("text/item-id", it.id)}
            onDragOver={(e) => e.preventDefault()} onDrop={g.id === UNSORTED.id ? undefined : onDrop(g.id, it.id)}
            title={`${it.name}\n${it.parsingPath}\n${t("Group")}: ${g.id === UNSORTED.id ? t(g.name) : g.name}`}
            onClick={(e) => { e.stopPropagation(); onSelect(g.id); }}
            style={{ width: tileW, height: tileH, transform: `translate(${vx(p.x + o.x) + tileX + off.x}px, ${vy(p.y + o.y) + tileY + off.y}px)`, ["--c" as string]: g.color }}>
            <span className="glyph" style={{ width: glyph, height: glyph, fontSize: Math.max(6, Math.min(glyph * 0.42, 13)) }}>
              {glyph >= 14 && initials(it.name)}
              {glyph >= 22 && <i className="kind">{KIND_GLYPH[it.kind]}</i>}
            </span>
            {showLabels && <span className="tile-name">{it.name}</span>}
          </button>
        );
      })}
    </div>
  );
}
