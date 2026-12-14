// The small window that sits on a widget used with the mouse (the sound mixer, the PC parts list, a folder), above the icons
// and behind apps. It draws only the widget's content: the desktop layer underneath draws its glass.
import { useEffect, useState } from "react";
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
    <div className={`w-face pin ${w.plain ? "plain" : ""}`} style={{ color: w.text }} onClick={w.kind === "specs" ? copy : undefined} onDoubleClick={edit}>
      <ErrorBoundary name={`pin:${w.kind}`} resetKey={own}>
        {w.kind === "mixer" ? <MixerFace w={own} /> : w.kind === "specs" ? <SpecsFace w={own} /> : w.kind === "folder" ? <FolderFace w={own} live drop={spot?.drop} /> : null}
      </ErrorBoundary>
    </div>
  );
}
