// The small window that sits on a widget used with the mouse (the sound mixer, the PC parts list, a folder), above the icons
// and behind apps. It draws only the widget's content: the desktop layer underneath draws its glass.
import { useEffect, useRef, useState } from "react";
import { fitOf } from "../core/widgetFit";
import type { Widget } from "../core/widgets";
import { getLang } from "../core/i18n";
import { pins, type Spot } from "../platform/pins";
import { MixerFace } from "./MixerFace";
import { SpecsFace } from "./SpecsFace";
import { FolderFace } from "./FolderFace";
import { ErrorBoundary } from "./ErrorBoundary";
// Its own window loads only its own code (main.tsx splits per view): the widget styles must come with it.
import "./widgets.css";

export function PinView() {
  const [spot, setSpot] = useState<Spot | null>(null);
  useEffect(() => { document.documentElement.classList.add("pin-view"); return pins.watch(setSpot); }, []);
  const w: Widget | null = spot?.widget ?? null;
  // A folder or mixer with little in it: tell the app how tall its content really is, so the glass under it ends there.
  // Not while a folded folder's list is dropped down (the window is bigger then) and not for the folded bar.
  const face = useRef<HTMLDivElement>(null);
  const sent = useRef<number | null>(null);
  const fits = !!w && (w.kind === "mixer" || (w.kind === "folder" && !w.collapsed));
  useEffect(() => {
    if (!w) return;
    const id = w.id;
    // Sent again every few seconds even when unchanged: these windows can start before the app's main window
    // listens, and a lost first message would leave the glass full until the content changed.
    let lastAt = 0;
    const tell = (fit: number) => {
      if (sent.current !== null && Math.abs(sent.current - fit) < 0.015 && Date.now() - lastAt < 15000) return; // the same value again every 15 s (a lost first message is caught up)
      sent.current = fit;
      lastAt = Date.now();
      void import("@tauri-apps/api/event").then((ev) => ev.emitTo("main", "widget-fit", { id, fit })).catch(() => {});
    };
    if (!fits) { if (sent.current !== null && sent.current < 1) tell(1); return; }
    const measure = () => { const el = face.current?.firstElementChild as HTMLElement | null; if (el) tell(fitOf(el)); };
    measure();
    const t = setInterval(measure, 1000);
    return () => clearInterval(t);
  }, [w?.id, fits]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!w) return null;
  const own = { ...w, lang: getLang() };
  // PC parts: a click on a part (or on "Copy all") copies it, and every copy of the widget ticks it.
  const copy = (e: React.MouseEvent) => {
    const text = (e.target as Element).closest("[data-open^='copy:']")?.getAttribute("data-open")?.slice(5);
    if (!text) return;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("copy_text", { text }))
      .then(() => import("@tauri-apps/api/event")).then((ev) => ev.emit("specs-copied", { text })).catch(() => {});
  };
  // A double-click on an empty spot (not a slider, button or part) opens edit mode with this widget picked, as on any widget.
  const edit = (e: React.MouseEvent) => {
    if ((e.target as Element).closest("input, button, [data-open], .w-folder-head, .w-menu")) return;
    void import("@tauri-apps/api/event").then((ev) => ev.emitTo("main", "pin-edit", { id: w.id })).catch(() => {});
  };
  return (
    <div ref={face} className={`w-face pin ${w.plain ? "plain" : ""} ${fits ? "fit" : ""}`} style={{ color: w.text, ["--h0" as string]: spot?.drop ? `${spot.drop.h / devicePixelRatio}px` : undefined }} onClick={w.kind === "specs" ? copy : undefined} onDoubleClick={edit}>
      <ErrorBoundary name={`pin:${w.kind}`} resetKey={own}>
        {w.kind === "mixer" ? <MixerFace w={own} /> : w.kind === "specs" ? <SpecsFace w={own} /> : w.kind === "folder" ? <FolderFace w={own} live drop={spot?.drop} /> : null}
      </ErrorBoundary>
    </div>
  );
}
