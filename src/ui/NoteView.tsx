// The box that opens over a note on the desktop (double-click it), or in the middle of the screen for a new note
// (Ctrl+Alt+N): change the title and text, or tick off a checklist, or delete the note.
// It only shows one note; the main window keeps them and saves. Esc or clicking elsewhere saves and closes.
// The box grows out of the note (which hides meanwhile) and shrinks back into it on close, so it reads as one sheet.
import { useEffect, useRef, useState, type KeyboardEvent as KeyEv } from "react";
import { setLang, storedLangPref, t, type Lang } from "../core/i18n";
import { itemsToText, NOTE_ITEMS_MAX, NOTE_TEXT_MAX, NOTE_TITLE_MAX, textToItems, type NoteItem } from "../core/widgets";
import { applyTheme, storedTheme } from "./theme";
import "./note.css";

type Rect = { x: number; y: number; w: number; h: number };
type Size = "s" | "m" | "l";
type Note = { id: string; title: string; note: string; list: boolean; items: NoteItem[]; lang: Lang; color: string; size?: Size; from?: Rect | null; fresh?: boolean };
const win = async () => (await import("@tauri-apps/api/window")).getCurrentWindow();
const ev = () => import("@tauri-apps/api/event");
const invoke = async (cmd: string) => (await import("@tauri-apps/api/core")).invoke(cmd);
const MS = 220;
const keyOf = (c: Note) => JSON.stringify([c.id, c.title, c.note, c.list, c.items]);
const used = (c: Note) => (c.list ? c.items.reduce((n, i) => n + i.text.length, 0) : c.note.length);
const empty = (c: Note) => !c.title.trim() && (c.list ? !c.items.some((i) => i.text.trim()) : !c.note.trim());

export function NoteView() {
  const [n, setN] = useState<Note | null>(null);
  const [phase, setPhase] = useState<"from" | "open" | "closing">("from");
  const cur = useRef<Note | null>(null);
  const sent = useRef("");
  const body = useRef<HTMLTextAreaElement>(null);
  const rows = useRef<(HTMLInputElement | null)[]>([]);
  const focusRow = useRef<number | null>(null); // a checklist line to focus after the next render
  const box = useRef<HTMLDivElement>(null);
  const shut = useRef(false);
  const gone = useRef(false);
  const pos0 = useRef<{ x: number; y: number } | null>(null); // where the window opened: moving it moves the note
  const size0 = useRef<Size | undefined>(undefined);
  const [from, setFrom] = useState<string | undefined>();
  const [shrink, setShrink] = useState<{ origin: string; scale: string } | null>(null); // while the box is dragged
  const held = useRef<{ sx: number; sy: number; wx: number; wy: number; x: number; y: number; raf: number } | null>(null);
  const winAt = useRef<{ x: number; y: number } | null>(null); // the window's position now (physical px)
  const corner = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef<{ dx: number; dy: number } | null>(null); // where the note was dragged to, from its old spot
  /** How far the (shrunk) note is from where it sits on the desktop, physical px. */
  const noteAt = () => {
    const f = cur.current?.from, c = corner.current, w = winAt.current;
    return f && c && w ? { dx: Math.round(w.x + c.x * devicePixelRatio - f.x), dy: Math.round(w.y + c.y * devicePixelRatio - f.y) } : null;
  };
  cur.current = n;

  useEffect(() => {
    if (focusRow.current === null) return;
    const el = rows.current[focusRow.current];
    focusRow.current = null;
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });

  const save = () => {
    const c = cur.current;
    if (!c) return;
    const key = keyOf(c);
    if (key === sent.current) return;
    sent.current = key;
    void ev().then((e) => e.emitTo("main", "note-save", { id: c.id, title: c.title, note: c.note, list: c.list, items: c.items.filter((i) => i.text.trim()) }));
  };
  /** Shrink back into the note, then hide the window and show the note on the desktop again. Moved or resized: the
   *  note lands where the box was let go (the main window picks the nearest free spot), and the box just fades. */
  const finish = async (deleted: boolean) => {
    if (shut.current) return;
    shut.current = true;
    const c = cur.current;
    if (c?.fresh && empty(c)) deleted = true; // a new note closed without writing anything: no empty sheet left behind
    let placed = false;
    if (!deleted && c && pos0.current && !c.fresh) {
      const now = await win().then((w) => w.outerPosition()).catch(() => pos0.current!);
      const { dx, dy } = moved.current ?? { dx: now.x - pos0.current.x, dy: now.y - pos0.current.y };
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6 || c.size !== size0.current) {
        placed = true;
        void ev().then((e) => e.emitTo("main", "note-place", { id: c.id, dx, dy, size: c.size }));
      }
    } else if (!deleted && c?.fresh && c.size !== size0.current) {
      void ev().then((e) => e.emitTo("main", "note-place", { id: c.id, dx: 0, dy: 0, size: c.size }));
    }
    gone.current = deleted || placed || !!c?.fresh;
    if (deleted && c) void ev().then((e) => e.emitTo("main", "note-delete", { id: c.id })); // a deleted note fades out here instead
    setPhase("closing");
    setTimeout(() => {
      void invoke("note_hide");
      void ev().then((e) => e.emit("note-editing", { id: null }));
      cur.current = null;
      setN(null);
    }, gone.current ? 160 : MS);
  };
  const close = () => { save(); void finish(false); };
  const remove = () => void finish(true);

  // Where the note sits inside this window: the box starts there at the note's size.
  const measure = async (p: Note) => {
    const el = box.current;
    let pos = { x: window.screenX * devicePixelRatio, y: window.screenY * devicePixelRatio };
    try { pos = await (await win()).outerPosition(); } catch { /* fall back */ }
    pos0.current = { x: pos.x, y: pos.y };
    winAt.current = { x: pos.x, y: pos.y };
    if (!el || !p.from) return setFrom(undefined);
    const k = devicePixelRatio, b = { left: 8, top: 8, width: el.offsetWidth, height: el.offsetHeight };
    const fx = (p.from.x - pos.x) / k, fy = (p.from.y - pos.y) / k, fw = p.from.w / k, fh = p.from.h / k;
    setFrom(`translate(${fx - b.left}px, ${fy - b.top}px) scale(${fw / b.width}, ${fh / b.height})`);
  };

  useEffect(() => {
    document.documentElement.classList.add("note-view");
    setLang(storedLangPref(), false);
    applyTheme(storedTheme());
    let offs: (() => void)[] = [];
    void ev().then(async (e) => {
      offs = [
        await e.listen<Note>("note-load", ({ payload }) => {
          const p = { ...payload, list: !!payload.list, items: payload.items ?? [] };
          sent.current = keyOf(p);
          shut.current = false;
          gone.current = false;
          setPhase("from");
          setN(p);
          size0.current = p.size;
          pos0.current = null;
          winAt.current = null; corner.current = null; moved.current = null; held.current = null;
          setShrink(null);
          void e.emit("note-editing", { id: p.id });
          // Measure once it is laid out, then let it grow (two frames so the start transform is painted first).
          requestAnimationFrame(() => void measure(p).then(() => requestAnimationFrame(() => requestAnimationFrame(() => setPhase("open")))));
          // A new note can be typed into at once; an old one once it has grown.
          setTimeout(() => {
            if (p.list) { focusRow.current = p.items.length; setN((x) => (x ? { ...x } : x)); return; }
            body.current?.focus(); const l = body.current?.value.length ?? 0; body.current?.setSelectionRange(l, l);
          }, p.fresh ? 0 : MS);
        }),
      ];
      void e.emitTo("main", "note-ready", {});
    });
    const onKey = (k: KeyboardEvent) => { if (k.key === "Escape") close(); };
    // Clicking anywhere else closes it (after saving).
    const onBlur = () => setTimeout(() => { if (!document.hasFocus() && cur.current) close(); }, 150);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    // Typing saves on its own, a moment after the last key.
    const timer = setInterval(save, 800);
    return () => { offs.forEach((u) => u()); window.removeEventListener("keydown", onKey); window.removeEventListener("blur", onBlur); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!n) return null;
  const set = (p: Partial<Note>) => setN((x) => (x ? { ...x, ...p } : x));
  const room = NOTE_TEXT_MAX - used(n);
  /** Text and checklist share what was written: switching keeps it (one line = one item). */
  const setList = (list: boolean) => {
    if (list === n.list) return;
    if (list) { const items = textToItems(n.note, n.items); set({ list, items }); focusRow.current = items.length; }
    else { set({ list, note: itemsToText(n.items).slice(0, NOTE_TEXT_MAX) }); setTimeout(() => body.current?.focus(), 0); }
  };
  const setItem = (i: number, p: Partial<NoteItem>) => set({ items: n.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const addAfter = (i: number, text = "") => {
    if (n.items.length >= NOTE_ITEMS_MAX) return;
    const items = [...n.items]; items.splice(i + 1, 0, { text, done: false });
    set({ items }); focusRow.current = i + 1;
  };
  const rowKey = (i: number) => (k: KeyEv<HTMLInputElement>) => {
    const isNew = i === n.items.length;
    if (k.key === "Enter") {
      k.preventDefault();
      if (isNew) { if (k.currentTarget.value.trim()) addAfter(i - 1, k.currentTarget.value); return; }
      addAfter(i);
    } else if (k.key === "Backspace" && !isNew && !n.items[i].text) {
      k.preventDefault();
      set({ items: n.items.filter((_, j) => j !== i) }); focusRow.current = Math.max(0, i - 1);
    } else if (k.key === "ArrowDown") { k.preventDefault(); rows.current[i + 1]?.focus(); }
    else if (k.key === "ArrowUp") { k.preventDefault(); rows.current[i - 1]?.focus(); }
  };
  /** Dragging the box: it shrinks to the note's real size under the mouse, the window follows the mouse (moved here,
   *  not by Windows' own move loop, which stalls the moving wallpaper), and the desktop shows where the note will land. */
  const grab = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !box.current || !winAt.current) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const r = box.current.getBoundingClientRect(), f = n.from;
    const sx = f ? Math.min(1, f.w / devicePixelRatio / r.width) : 1, sy = f ? Math.min(1, f.h / devicePixelRatio / r.height) : 1;
    const ox = e.clientX - r.left, oy = e.clientY - r.top;
    held.current = { sx: e.screenX, sy: e.screenY, wx: winAt.current.x, wy: winAt.current.y, x: winAt.current.x, y: winAt.current.y, raf: 0 };
    corner.current = { x: r.left + ox * (1 - sx), y: r.top + oy * (1 - sy) }; // the shrunk note's corner in the window (CSS px)
    setShrink({ origin: `${ox}px ${oy}px`, scale: `scale(${sx}, ${sy})` });
  };
  const drag = (e: React.PointerEvent) => {
    const h = held.current;
    if (!h) return;
    h.x = Math.round(h.wx + (e.screenX - h.sx) * devicePixelRatio);
    h.y = Math.round(h.wy + (e.screenY - h.sy) * devicePixelRatio);
    if (h.raf) return;
    h.raf = requestAnimationFrame(() => {
      h.raf = 0;
      void win().then(async (w) => w.setPosition(new (await import("@tauri-apps/api/dpi")).PhysicalPosition(h.x, h.y)));
      winAt.current = { x: h.x, y: h.y };
      const c = cur.current, at = noteAt();
      if (c && at && !c.fresh) void ev().then((x) => x.emitTo("main", "note-drag", { id: c.id, ...at, size: c.size }));
    });
  };
  const drop = () => {
    const h = held.current;
    if (!h) return;
    cancelAnimationFrame(h.raf);
    winAt.current = { x: h.x, y: h.y };
    void win().then(async (w) => w.setPosition(new (await import("@tauri-apps/api/dpi")).PhysicalPosition(h.x, h.y)));
    moved.current = noteAt();
    held.current = null;
    setShrink(null);
  };
  const small = phase !== "open";
  return (
    <div ref={box} className={`nb ${phase}`} style={{ ["--paper" as string]: n.color, transform: gone.current ? "scale(.92)" : small ? from : shrink?.scale, transformOrigin: shrink && !small ? shrink.origin : undefined, opacity: gone.current || (small && !from) ? 0 : 1 }} dir="auto">
      <div className="nb-grip" title={t("Drag to move")} onPointerDown={grab} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} />
      <div className="nb-head">
        <input className="nb-title" dir="auto" value={n.title} maxLength={NOTE_TITLE_MAX} placeholder={t("Title")} aria-label={t("Title")} onChange={(e) => set({ title: e.target.value })} />
        <div className="nb-kind" role="group" aria-label={t("Note type")}>
          <button className={!n.list ? "on" : ""} title={t("Note")} aria-pressed={!n.list} onClick={() => setList(false)}>
            <svg viewBox="0 0 16 16" width="14" height="14"><path d="M3 4h10M3 8h10M3 12h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" /></svg>
          </button>
          <button className={n.list ? "on" : ""} title={t("Checklist")} aria-pressed={n.list} onClick={() => setList(true)}>
            <svg viewBox="0 0 16 16" width="14" height="14"><path d="M2.5 4.5l1.5 1.5 2.5-3M2.5 11l1.5 1.5 2.5-3M9 5h5M9 11.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          </button>
        </div>
      </div>
      {n.list ? (
        <ul className="nb-list">
          {[...n.items, null].map((it, i) => (it || n.items.length < NOTE_ITEMS_MAX) && (
            <li key={i} className={it?.done ? "done" : ""}>
              <button className="nb-check" aria-label={t("Done")} aria-pressed={!!it?.done} disabled={!it} onClick={() => it && setItem(i, { done: !it.done })}>
                {it?.done && <svg viewBox="0 0 12 12" width="11" height="11"><path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>}
              </button>
              <input ref={(el) => { rows.current[i] = el; }} dir="auto" value={it?.text ?? ""} placeholder={it ? "" : t("Add item")} aria-label={it ? t("Item") : t("Add item")}
                maxLength={(it?.text.length ?? 0) + Math.max(0, room)}
                onChange={(e) => (it ? setItem(i, { text: e.target.value }) : e.target.value && (set({ items: [...n.items, { text: e.target.value, done: false }] }), (focusRow.current = i)))}
                onKeyDown={rowKey(i)} />
            </li>
          ))}
        </ul>
      ) : (
        <textarea ref={body} className="nb-text" dir="auto" value={n.note} maxLength={NOTE_TEXT_MAX} placeholder={t("Write a note…")} aria-label={t("Note")} onChange={(e) => set({ note: e.target.value })} />
      )}
      <div className="nb-bar">
        <button className="nb-del" onClick={remove}>{t("Delete note")}</button>
        <div className="nb-size" role="group" aria-label={t("Size")}>
          {(["s", "m", "l"] as Size[]).map((z) => <button key={z} className={n.size === z ? "on" : ""} onClick={() => set({ size: z })}>{z.toUpperCase()}</button>)}
        </div>
        <span className={`nb-count ${room <= 0 ? "full" : ""}`}>{used(n)}/{NOTE_TEXT_MAX}</span>
        <button className="nb-done" onClick={close}>{t("Done")}</button>
      </div>
    </div>
  );
}
