// The Live Preview beside (or above) the settings while editing a widget, a group or the notch. It stays in view:
// on a wide window it is a sticky column next to the settings; on a narrow one a compact sticky strip on top that can
// be folded away. It only draws what it is given (the same faces as the desktop, with the item's own settings):
// it never reads the PC or sends a command itself.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { t } from "../../core/i18n";
import type { PageId } from "../../app/nav";
import { usePageState } from "../../app/pageState";
import { IconButton } from "./index";

export type Zoom = "fit" | number;
const STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];

/** The scale for a zoom choice: "fit" fills the stage (never above 1.5x), a number is that scale. */
export function scaleOf(zoom: Zoom, natural: { w: number; h: number }, box: { w: number; h: number }, pad = 24): number {
  if (zoom !== "fit") return zoom;
  if (!natural.w || !natural.h || box.w <= pad || box.h <= pad) return 1;
  return Math.min(1.5, (box.w - pad) / natural.w, (box.h - pad) / natural.h);
}

/** The next zoom step up or down from the scale shown now (from "fit" it starts at the fitted scale). */
export function stepZoom(now: number, dir: 1 | -1): number {
  if (dir > 0) return STEPS.find((s) => s > now + 0.001) ?? STEPS[STEPS.length - 1];
  return [...STEPS].reverse().find((s) => s < now - 0.001) ?? STEPS[0];
}

export function LivePreview({ page, natural, children, background, video, tag, label, wide }: {
  /** Keeps its zoom and folded state per page while the window is open. */
  page: PageId;
  /** The size of what is drawn at actual size (px). */
  natural: { w: number; h: number };
  children: ReactNode;
  /** The stage behind it (the wallpaper still, or a gradient). */
  background?: CSSProperties;
  /** A video wallpaper: one paused frame of it behind the item. */
  video?: string;
  /** "Preview", or "Example" for a made-up state. */
  tag?: string;
  label?: string;
  /** A wide, low thing (the notch's strip of the screen): the stage is as tall as the content at full width, not a
   *  fixed height with the content floating in its middle. */
  wide?: boolean;
}) {
  const [zoom, setZoom] = usePageState<Zoom>(page, "previewZoom", "fit");
  const [open, setOpen] = usePageState<boolean>(page, "previewOpen", true);
  const stage = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const read = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);
  const scale = scaleOf(zoom, natural, box);
  // A new item (another size): back to fit, so it is never shown cut off or tiny from the last one's zoom.
  const sizeKey = `${natural.w}x${natural.h}`;
  const lastKey = useRef(sizeKey);
  useEffect(() => { if (lastKey.current !== sizeKey) { lastKey.current = sizeKey; if (zoom !== "fit") setZoom("fit"); } }, [sizeKey, zoom, setZoom]);
  const pct = Math.round(scale * 100);
  return (
    <aside className={`lp ${open ? "" : "folded"}`} aria-label={label ?? t("Preview")}>
      <div className="lp-bar">
        <span className="lp-title">{tag ?? t("Preview")}</span>
        {open && <>
          <span className="lp-pct" aria-live="polite">{pct}%</span>
          <IconButton icon="zoomOut" size="sm" label={t("Zoom out")} onClick={() => setZoom(stepZoom(scale, -1))} disabled={scale <= STEPS[0] + 0.001} />
          <IconButton icon="zoomIn" size="sm" label={t("Zoom in")} onClick={() => setZoom(stepZoom(scale, 1))} disabled={scale >= STEPS[STEPS.length - 1] - 0.001} />
          <IconButton icon="fit" size="sm" label={t("Fit to view")} pressed={zoom === "fit"} onClick={() => setZoom("fit")} />
          <button type="button" className="lp-actual" aria-pressed={zoom === 1} onClick={() => setZoom(1)} title={t("Actual size")}>1:1</button>
        </>}
        <IconButton icon="down" size="sm" className="lp-fold" label={open ? t("Hide preview") : t("Show preview")} pressed={!open} onClick={() => setOpen(!open)} />
      </div>
      {open && (
        <div ref={stage} className="lp-stage" style={wide && box.w ? { ...background, height: Math.round(natural.h * Math.min(1.5, (box.w - 24) / natural.w)) + 24 } : background}>
          {video && <video className="lp-video" src={`${video}#t=0.5`} muted preload="metadata" aria-hidden />}
          <div className="lp-scroll">
            <div className="lp-size" style={{ width: natural.w * scale, height: natural.h * scale }}>
              <div className="lp-content" style={{ width: natural.w, height: natural.h, transform: `scale(${scale})` }}>{children}</div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

/** When the selected item changes: the settings start from their top (the preview stays in view) and the item is
 *  scrolled into view in its list. Not on the first draw (the page keeps where it was when coming back). */
export function useRevealOnChange(key: string | null | undefined, listItem: () => Element | null | undefined) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const main = document.getElementById("studio-main");
    const detail = document.querySelector<HTMLElement>(".sh-detail");
    if (main && detail) {
      const top = detail.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - 12;
      if (main.scrollTop > top) main.scrollTo({ top: Math.max(0, top) });
    }
    listItem()?.scrollIntoView({ block: "nearest" });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
