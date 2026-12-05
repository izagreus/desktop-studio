import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { groupRect, widgetRect } from "../core/glass";
import { WIDGET_GAP, panelColor, panelCss } from "../core/style";
import { UNSORTED } from "../core/layout";
import type { DesktopItem, Rect } from "../core/types";
import { t } from "../core/i18n";
import { clampCell, noGlass, weatherKey } from "../core/widgets";
import type { Studio } from "./useStudio";
import { WallpaperView } from "./WallpaperView";
import { WidgetFace } from "./WidgetFace";
import { GroupGlyph } from "./icons";

const KIND_GLYPH: Record<DesktopItem["kind"], string> = {
  system: "◆", shortcut: "↗", internetShortcut: "◎", application: "▣", folder: "▭", file: "≡",
};

function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

/** Live preview of the desktop: the layout as it is (or is about to be) on the real desktop. */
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
  const o = cur.view.origin;
  const sp = cur.view.spacing;
  const tileW = sp.x * scale;
  const tileH = sp.y * scale;
  const showLabels = tileW >= 44;
  const glyph = Math.max(8, Math.min(tileW * 0.5, 34));
  const groupOf = (id: string) => s.workspace!.groups.find((g) => g.id === s.workspace!.assignments[id]) ?? UNSORTED;
  const positions = mode === "after" ? s.targetPositions : Object.fromEntries(cur.items.map((i) => [i.id, i.position]));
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
  const onDrop = (groupId: string, before: string | null = null) => (e: React.DragEvent) => {
    const id = e.dataTransfer.getData("text/item-id");
    if (id) { e.preventDefault(); if (id !== before) s.assignItem(id, groupId, before); }
  };

  return (
    <div className="canvas-wrap" ref={box} onClick={() => onSelect(null)}>
      {cur.monitors.map((m) => {
        const active = m.id === s.monitor?.id;
        return (
          <div key={m.id} className={`monitor ${active ? "active" : ""}`}
            style={{ left: vx(m.bounds.x), top: vy(m.bounds.y), width: m.bounds.w * scale, height: m.bounds.h * scale }}
            onClick={(e) => { e.stopPropagation(); if (m.id !== s.opts.monitorId) s.setArrange({ monitorId: m.id }); }}>
            {active && s.wallpaper && <WallpaperView still wall={s.wallpaper} screen={{ w: Math.max(1, Math.round(m.bounds.w * scale * devicePixelRatio)), h: Math.max(1, Math.round(m.bounds.h * scale * devicePixelRatio)) }} />}
            <div className="taskbar" style={{ top: (m.work.y + m.work.h - m.bounds.y) * scale, height: Math.max(0, (m.bounds.y + m.bounds.h - (m.work.y + m.work.h)) * scale) }} />
            <span className="monitor-tag">{m.primary ? `${t("Primary")} · ` : ""}{m.bounds.w}×{m.bounds.h} · {Math.round((m.dpi / 96) * 100)}%</span>
          </div>
        );
      })}

      {s.grid && s.layout?.frames.map((f) => {
        const mine = drag?.id === f.groupId, box0 = place(f.cells, mine, false), fs = s.styleFor(f.groupId);
        // Folder look: the box also covers the name row above, with the name inside its top.
        const folder = panelsMode && fs.folder, bare = panelsMode && !folder; // only the folder shape has a name
        // Folder look: room for the name; names off: a strip for the grip (the free row is there on the desktop too).
        const head = folder ? Math.round(Math.min(tileH * 0.42, 22)) + 8 : bare ? 14 : 0;
        const box = head ? { ...box0, top: box0.top - head, height: box0.height + head } : box0;
        return (
          <div key={f.groupId} className={`frame ${panelsMode ? "panel" : ""} ${folder ? "folder" : ""} ${mine ? "dragging" : ""}`}
            title={panelsMode ? `${f.name} · ${t("drag to move the whole group · drop an icon here to add it")}` : `${f.name} · ${t("drop an icon here to move it into this group")}`}
            onDragOver={(e) => e.preventDefault()} onDrop={onDrop(f.groupId)}
            onClick={(e) => e.stopPropagation()}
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
            style={{ ...(s.features.groups ? panelCss(s.styleFor(f.groupId), f.color, Math.max(0.2, scale * (s.monitor?.dpi ?? 96) / 96), { w: box.width, h: box.height }) : {}), ...box, ["--c" as string]: panelColor(s.styleFor(f.groupId), f.color),
              ["--tag" as string]: `${Math.round(Math.min(tileH * 0.42, 22))}px` }}>
            {(folder || bare) && <span className="frame-grip" title={t("Drag to move")} />}
            {(!panelsMode || folder) && <span className={`frame-label ${f.icon ? "with-icon" : ""}`}><GroupGlyph icon={f.icon} />{f.name}</span>}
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

      {s.grid && s.features.widgets && s.layout?.widgets?.map(({ widget, cells }) => {
        const id = "w:" + widget.id, mine = drag?.id === id, box = place(cells, mine, true);
        return (
          <div key={id} className={`pv-widget ${mine ? "dragging" : ""}`} title={t("Drag to move")} onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
              setDrag({ id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
            }}
            onPointerMove={(e) => { if (mine) setDrag({ ...drag!, dx: e.clientX - drag!.x0, dy: e.clientY - drag!.y0 }); }}
            onPointerUp={() => {
              if (!mine) return;
              const dc = Math.round(drag!.dx / tileW), dr = Math.round(drag!.dy / tileH);
              setDrag(null);
              if (dc || dr) s.placeWidget(widget.id, { cell: { col: cells.x + dc, row: cells.y + dr } });
            }}
            onPointerCancel={() => setDrag(null)}
            style={{ ...(noGlass(widget) ? {} : panelCss(s.styleFor(id), widget.color, Math.max(0.2, scale * (s.monitor?.dpi ?? 96) / 96), { w: box.width, h: box.height })), ...box }}>
            <WidgetFace w={widget} weather={widget.place && s.weather[weatherKey(widget.place)]} />
          </div>
        );
      })}

      {cur.items.map((it) => {
        const p = positions[it.id] ?? it.position;
        const g = groupOf(it.id);
        const moved = mode === "after" && (p.x !== it.position.x || p.y !== it.position.y);
        const off = drag && mode === "after" && g.id === drag.id && s.layout?.placements[it.id] ? snapOff : { x: 0, y: 0 };
        return (
          <button key={it.id} className={`tile ${selected === it.id ? "selected" : ""} ${it.hidden ? "hidden-item" : ""} ${moved ? "moved" : ""} ${off.x || off.y ? "dragging" : ""}`}
            draggable onDragStart={(e) => e.dataTransfer.setData("text/item-id", it.id)}
            onDragOver={(e) => e.preventDefault()} onDrop={g.id === UNSORTED.id ? undefined : onDrop(g.id, it.id)}
            title={`${it.name}\n${it.parsingPath}\n${t("Group")}: ${g.id === UNSORTED.id ? t(g.name) : g.name}`}
            onClick={(e) => { e.stopPropagation(); onSelect(it.id); }}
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
