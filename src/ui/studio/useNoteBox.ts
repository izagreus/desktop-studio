// The note box and the widget windows' events: double-click on a note (or Ctrl+Alt+N) opens the note box; it asks for
// the note when ready and sends edits, deletes and moves back; folder widgets send their sort and fold changes.
import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { sortOf } from "../../core/folderView";
import { clampNote, type FolderSort, type NoteItem, type Widget, type WidgetKind, type WidgetSize } from "../../core/widgets";
import { tools } from "../../platform/tools";

type Spot = { id: string; dx: number; dy: number; size?: WidgetSize };
/** The studio actions the note box uses, read through a ref so the listeners are set up once. */
export interface NoteBoxActions {
  workspace: { widgets?: Widget[] } | null;
  addWidget: (kind: WidgetKind) => string | null;
  setWidget: (id: string, patch: Partial<Widget>) => void;
  placeWidget: (id: string, o: { patch: Partial<Widget> }) => unknown;
  removeWidget: (id: string) => void;
  moveNote: (p: Spot) => void;
  noteDrag: (p: Spot) => void;
}
type Rect = { x: number; y: number; w: number; h: number };

export function useNoteBox(ref: MutableRefObject<NoteBoxActions>, lastAdded: MutableRefObject<Widget | null>) {
  const noteOpen = useRef<string | null>(null);
  const noteRect = useRef<Rect | null>(null); // where the note is (physical px): the box grows out of it
  const noteFresh = useRef(false); // made by the shortcut: closed empty, it goes away again
  const sendNote = useCallback((made?: Widget) => {
    const w = made ?? ref.current.workspace?.widgets?.find((x) => x.id === noteOpen.current);
    if (w) void import("@tauri-apps/api/event").then((ev) => ev.emitTo("note", "note-load", {
      id: w.id, title: w.title ?? "", note: w.note ?? "", list: !!w.list, items: w.items ?? [], lang: w.lang, color: w.color, size: w.size,
      from: noteRect.current, fresh: noteFresh.current,
    })).catch(() => {});
  }, [ref]);
  /** A double-click on a note on the desktop: the box opens over it (Rust), then gets the note. */
  const openNote = useCallback((id: string, rect: Rect | null) => {
    noteOpen.current = id; noteRect.current = rect; noteFresh.current = false;
    sendNote();
  }, [sendNote]);
  /** Ctrl+Alt+N: the box is already open in the middle of the screen (Rust); make the note and fill it. */
  const quickNote = useCallback(() => {
    const id = ref.current.addWidget("note");
    const w = id ? lastAdded.current : null;
    if (!w) { void tools.noteHide().catch(() => {}); return; }
    noteOpen.current = w.id; noteRect.current = null; noteFresh.current = true;
    sendNote(w);
  }, [ref, sendNote, lastAdded]);
  useEffect(() => {
    if (!tools.available()) return;
    const offs = import("@tauri-apps/api/event").then((ev) => Promise.all([
      ev.listen("note-ready", () => sendNote()),
      ev.listen("note-quick", () => quickNote()),
      ev.listen<{ id: string; title: string; note: string; list?: boolean; items?: NoteItem[] }>("note-save", ({ payload: p }) => ref.current.setWidget(p.id, clampNote(p))),
      // Folder widget: "Sort by" picked in its own window, kept with the widget.
      ev.listen<{ id: string; sort: Partial<FolderSort> }>("folder-sort", ({ payload: p }) => ref.current.setWidget(p.id, { sort: sortOf(p.sort) })),
      // Folded to its bar (frees its other rows), or back to full size (placed like a resize: it may need another spot).
      ev.listen<{ id: string; collapsed: boolean }>("folder-fold", ({ payload: p }) => {
        if (p.collapsed) ref.current.setWidget(p.id, { collapsed: true });
        else ref.current.placeWidget(p.id, { patch: { collapsed: false } });
      }),
      // Folder widget: kept open (pinned from its own header) or back to opening and closing.
      ev.listen<{ id: string; pinned: boolean }>("folder-pin", ({ payload: p }) => ref.current.setWidget(p.id, { collapsed: true, pinned: p.pinned })),
      ev.listen<{ id: string }>("note-delete", ({ payload: p }) => ref.current.removeWidget(p.id)),
      ev.listen<Spot>("note-place", ({ payload: p }) => ref.current.moveNote(p)),
      ev.listen<Spot>("note-drag", ({ payload: p }) => ref.current.noteDrag(p)),
    ]));
    return () => void offs.then((l) => l.forEach((u) => u()));
  }, [ref, sendNote, quickNote]);
  return { openNote };
}
