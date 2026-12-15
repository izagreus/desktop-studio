// Folder widget: what is in a folder (Downloads unless another is chosen), read only, in the order the user picked
// (newest first unless changed). On the desktop a double-click on a row opens it (the app finds the row with data-open,
// see DesktopViews).
// `live`: drawn in its own window on the widget (PinView), where it takes clicks: the name opens the folder, a
// double-click opens a file, a row drags out to a folder or an app, each row has a copy button (the file itself, as
// Explorer's Copy), the list scrolls, and a right-click (or the sort button) opens "Sort by".
// A folder can hold thousands of things: only the rows in view are drawn, and the list is sent again only when the
// folder changed (folders.rs).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t as tr } from "../core/i18n";
import type { FolderSort, FolderSortBy, Widget } from "../core/widgets";
import { joinPath, pickBy, rowWindow, sameSort, SORT_BYS, sortOf, sortSample, type SampleEntry } from "../core/folderView";
import { iconOf, loadIcons } from "./shellIcons";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface Entry { name: string; dir: boolean }
interface Listing { name: string; path: string; total: number; stamp: string; entries: Entry[] }
interface Answer { name: string; path: string; total: number; stamp: string; entries: Entry[] | null }

const EVERY = 8000;

const SAMPLE: SampleEntry[] = [
  { name: "photo.jpg", dir: false, modified: 5, created: 2, size: 2_400_000 },
  { name: "setup.exe", dir: false, modified: 4, created: 4, size: 80_000_000 },
  { name: "Projects", dir: true, modified: 3, created: 1, size: 0 },
  { name: "notes 2.txt", dir: false, modified: 2, created: 3, size: 1200 },
  { name: "notes 10.txt", dir: false, modified: 1, created: 5, size: 900 },
];
const sample = (s: FolderSort): Listing => {
  // ?folder=N in the browser preview: a long list, to try the scrolling.
  const n = Number(new URLSearchParams(location.search).get("folder")) || 0;
  const many = n ? Array.from({ length: n }, (_, i) => ({ name: `File ${i + 1}.txt`, dir: i % 9 === 0, modified: i, created: n - i, size: (i * 7919) % 100_000 })) : SAMPLE;
  return { name: "Downloads", path: "C:\\Users\\me\\Downloads", total: many.length, stamp: "", entries: sortSample(many, s) };
};

function byLabel(by: FolderSortBy, lang: Widget["lang"]) {
  if (by === "name") return tr("Name", undefined, lang);
  if (by === "modified") return tr("Date modified", undefined, lang);
  if (by === "created") return tr("Date created", undefined, lang);
  if (by === "size") return tr("Size", undefined, lang);
  return tr("Type", undefined, lang);
}
/** The two directions of a column, in its own words: [ascending, descending]. */
function wayLabels(by: FolderSortBy, lang: Widget["lang"]): [string, string] {
  if (by === "modified" || by === "created") return [tr("Oldest first", undefined, lang), tr("Newest first", undefined, lang)];
  if (by === "size") return [tr("Smallest first", undefined, lang), tr("Largest first", undefined, lang)];
  return [tr("A to Z", undefined, lang), tr("Z to A", undefined, lang)];
}

/** The folder's own name before its first reading (a drive keeps its letter). */
const folderTitle = (path?: string) => (path ? path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path : "Downloads");

const Tick = () => <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

/** `drop`: the widget is folded to its bar and its window can grow to show the list (above the bar when `up`). */
export function FolderFace({ w, paused, live, drop }: { w: Widget; paused?: () => boolean; live?: boolean; drop?: { up: boolean } }) {
  const lang = w.lang;
  const demo = !isTauri();
  const usable = live || demo; // the browser preview also gets the menu and scrolling, to try them
  const [copied, setCopied] = useState<string | null>(null);
  // Pressing on a row and moving a few pixels drags the file out (Windows runs the drag, as from Explorer).
  const press = useRef<{ path: string; x: number; y: number } | null>(null);
  const drag = (e: React.PointerEvent, path: string) => {
    const p = press.current;
    if (!p || p.path !== path || !(e.buttons & 1) || Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
    press.current = null;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("drag_file", { path })).catch(() => {});
  };
  const open = (path: string) => { if (path && !demo) void import("@tauri-apps/api/core").then(({ invoke }) => invoke("open_item", { path })).catch(() => {}); };
  const copy = (path: string) => {
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("copy_files", { paths: [path] }))
      .then(() => { setCopied(path); setTimeout(() => setCopied((c) => (c === path ? null : c)), 1500); }).catch(() => {});
  };

  // The order: the widget's own, shown at once when picked here (the app saves it and sends the widget back).
  const saved = sortOf(w.sort);
  const [sort, setSortState] = useState<FolderSort>(saved);
  useEffect(() => { setSortState((s) => (sameSort(s, saved) ? s : saved)); }, [saved.by, saved.desc, saved.foldersFirst]); // eslint-disable-line react-hooks/exhaustive-deps
  const setSort = (s: FolderSort) => {
    setSortState(s);
    box.current?.scrollTo({ top: 0 });
    if (live) void import("@tauri-apps/api/event").then((ev) => ev.emitTo("main", "folder-sort", { id: w.id, sort: s })).catch(() => {});
  };

  // Folded to its bar: one row on the desktop; "Show files" drops the list over what is below (or above) it until a
  // click elsewhere, "Hide files" or another folder opening (pins.rs keeps one open). Nothing else moves.
  const folded = !!w.collapsed;
  const [dropped, setDropped] = useState(false);
  // Kept open (the pin in its header): the list stays dropped, over what is below, and reserves only the bar's cells.
  const pinned = folded && !!w.pinned;
  const opened = folded && (dropped || pinned) && !!live;
  const bar = folded && !opened;
  // Which side the open list goes (pins.rs decides from the room on the screen and the list's height).
  const [upNow, setUpNow] = useState<boolean | null>(null);
  const setOpen = (on: boolean) => {
    setDropped(on);
    setMenu(null);
    if (live) void import("@tauri-apps/api/core").then(({ invoke }) => invoke<boolean>("pin_open", { open: on })).then((u) => setUpNow(u)).catch(() => {});
  };
  useEffect(() => { if (!folded && dropped) setOpen(false); }, [folded]); // eslint-disable-line react-hooks/exhaustive-deps
  const pin = (on: boolean) => {
    if (!on) setOpen(false);
    void import("@tauri-apps/api/event").then((ev) => ev.emitTo("main", "folder-pin", { id: w.id, pinned: on })).catch(() => {});
  };
  useEffect(() => {
    if (!live) return;
    let off: (() => void) | undefined, gone = false;
    void import("@tauri-apps/api/webviewWindow").then(async ({ getCurrentWebviewWindow }) => {
      const me = getCurrentWebviewWindow().label;
      const ev = await import("@tauri-apps/api/event");
      // Every widget window hears this: only the one it names closes.
      return ev.listen<string>("pin-close", (e) => { if (e.payload === me) { setDropped(false); setMenu(null); } });
    }).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); };
  }, [live]);
  const fold = (on: boolean) => {
    if (dropped) setOpen(false);
    void import("@tauri-apps/api/event").then((ev) => ev.emitTo("main", "folder-fold", { id: w.id, collapsed: on })).catch(() => {});
  };

  const [list, setList] = useState<Listing | null>(demo ? sample(sort) : null);
  const [err, setErr] = useState<string | null>(null);
  const [, bump] = useState(0);
  const stamp = useRef<string | null>(null);
  useEffect(() => {
    if (demo) { setList(sample(sort)); return; }
    let stop = false;
    stamp.current = null;
    const read = async () => {
      if (paused?.()) return;
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const a = await invoke<Answer>("folder_list", { path: w.folder ?? "", sort, known: stamp.current });
        if (stop) return;
        stamp.current = a.stamp;
        setErr(null);
        setList((old) => {
          const entries = a.entries ?? (old?.stamp === a.stamp ? old.entries : null);
          // Our stamp no longer matches what we hold (should not happen): ask again in full next time.
          if (!entries) { stamp.current = null; return old; }
          return { name: a.name, path: a.path, total: a.total, stamp: a.stamp, entries };
        });
      } catch (e) { if (!stop) { stamp.current = null; setErr(String(e)); } }
    };
    void read();
    const t = setInterval(read, EVERY);
    return () => { stop = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.folder, sort.by, sort.desc, sort.foldersFirst]);

  // Only the rows in view are drawn: the row height comes from the stylesheet (it follows the widget's size).
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [view, setView] = useState({ top: 0, h: 0, step: 0 });
  const measure = () => {
    const b = box.current, p = probe.current;
    if (!b || !p) return;
    const next = { top: b.scrollTop, h: b.clientHeight, step: p.getBoundingClientRect().height };
    setView((v) => (v.top === next.top && v.h === next.h && v.step === next.step ? v : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    // The window itself grows when a folded folder opens: measure again then (the row height follows its size).
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    if (rootRef.current) ro.observe(rootRef.current);
    return () => ro.disconnect();
  }, [list !== null, err, bar]); // eslint-disable-line react-hooks/exhaustive-deps
  const frame = useRef(0);
  const onScroll = () => {
    if (menu) setMenu(null);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(measure);
  };

  const entries = list?.entries ?? [];
  // Open from the bar: the window is as tall as its files (up to the room on the screen, then it scrolls). It floats
  // over what is below, so nothing else moves. Sent in physical px; told again only when it changes.
  const askedH = useRef(0);
  useEffect(() => {
    const root = rootRef.current, b = box.current;
    if (!opened || !root || !b || !view.step) return;
    const need = root.offsetHeight - b.clientHeight + Math.max(1, entries.length) * view.step;
    const h = Math.round(need * devicePixelRatio);
    if (Math.abs(h - askedH.current) < 2) return;
    askedH.current = h;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke<boolean>("pin_drop_size", { h })).then((u) => setUpNow(u)).catch(() => {});
  }, [opened, entries.length, view.step]);
  const [from, to] = rowWindow(view.top, view.h, view.step, entries.length);
  const shown = entries.slice(from, to);
  const base = list?.path ?? "";
  // Icons for the rows in view only (each file is asked for once).
  const want = shown.map((e) => joinPath(base, e.name)).join("\n");
  useEffect(() => {
    if (!want) return;
    let stop = false;
    void loadIcons(want.split("\n")).then((got) => { if (got && !stop) bump((n) => n + 1); });
    return () => { stop = true; };
  }, [want]);

  // "Sort by": a small menu inside the widget (its window is the widget itself).
  const [menu, setMenu] = useState<{ x: number; y: number; page: "main" | "sort" } | null>(null);
  const menuEl = useRef<HTMLDivElement>(null);
  const openMenu = (x: number, y: number, page: "main" | "sort") => setMenu({ x, y, page });
  useLayoutEffect(() => {
    // Kept inside the widget: moved left/up when it would run off.
    const m = menuEl.current, root = m?.offsetParent as HTMLElement | null;
    if (!m || !root || !menu) return;
    const x = Math.max(4, Math.min(menu.x, root.clientWidth - m.offsetWidth - 4));
    const y = Math.max(4, Math.min(menu.y, root.clientHeight - m.offsetHeight - 4));
    m.style.left = `${x}px`; m.style.top = `${y}px`; m.style.visibility = "visible";
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => { if (!menuEl.current?.contains(e.target as Node)) setMenu(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", close);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", key); window.removeEventListener("blur", close); };
  }, [menu]);
  const rootRef = useRef<HTMLDivElement>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = rootRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  const dir = lang === "ar" ? "rtl" : "ltr";
  if (err && !bar) return <div className="w-empty" dir={dir}>{tr("This folder could not be read", undefined, lang)}</div>;
  if (!list && !bar) return <div className="w-empty" dir={dir}>{tr("Reading…", undefined, lang)}</div>;
  const [up, down] = wayLabels(sort.by, lang);
  const item = (on: boolean, label: string, act: () => void) => (
    <button type="button" key={label} role="menuitemradio" aria-checked={on} className="w-menu-item" onClick={act}>
      <span className="w-menu-tick">{on && <Tick />}</span><span>{label}</span>
    </button>
  );
  return (
    <div ref={rootRef} className={`w-folder ${w.size} ${bar ? "is-bar" : ""} ${opened ? "open" : ""} ${opened && (upNow ?? drop?.up) ? "up" : ""}`} dir={dir} style={{ ["--wc" as string]: w.color }}
      onContextMenu={usable ? (e) => { e.preventDefault(); if (bar) { if (live) setOpen(true); return; } const p = at(e); openMenu(p.x, p.y, "main"); } : undefined}>
      <div className="w-folder-head">
        <div className="w-folder-name" title={live ? tr("Open folder", undefined, lang) : undefined} onClick={live ? () => open(list?.path ?? w.folder ?? "") : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2.2h7.2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" /></svg>
          <b>{list?.name ?? folderTitle(w.folder)}</b>
        </div>
        <span className="w-folder-count">{list?.total ?? ""}</span>
        {usable && !bar && (
          <button type="button" className="w-folder-sort" title={tr("Sort by", undefined, lang)} aria-label={tr("Sort by", undefined, lang)} aria-haspopup="menu"
            onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), o = rootRef.current!.getBoundingClientRect(); openMenu(r.left - o.left, r.bottom - o.top + 4, "sort"); }}
            onDoubleClick={(e) => e.stopPropagation()}>
            <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4m-3.5 3.5L17 4l3.5 3.5" /></svg>
          </button>
        )}
        {/* Opened from the bar: a pin keeps it open (and lets it close again). */}
        {live && opened && (
          <button type="button" className={`w-folder-sort w-folder-pin ${pinned ? "on" : ""}`} title={tr(pinned ? "Let it close" : "Keep open", undefined, lang)} aria-label={tr("Keep open", undefined, lang)} aria-pressed={pinned}
            onClick={() => pin(!pinned)} onDoubleClick={(e) => e.stopPropagation()}>
            <svg viewBox="0 0 24 24" aria-hidden fill={pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Z" /><path d="M12 14v6" /></svg>
          </button>
        )}
        {live && folded && !pinned && (
          <button type="button" className="w-folder-sort w-folder-drop" title={tr(opened ? "Hide files" : "Show files", undefined, lang)} aria-label={tr(opened ? "Hide files" : "Show files", undefined, lang)} aria-expanded={opened}
            onClick={() => setOpen(!opened)} onDoubleClick={(e) => e.stopPropagation()}>
            <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={opened !== !!drop?.up ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} /></svg>
          </button>
        )}
      </div>
      {!bar && (
      <div ref={box} className={`w-folder-list ${usable ? "scroll" : ""}`} role="list" onScroll={onScroll}>
        <span ref={probe} className="w-folder-probe" aria-hidden />
        <div className="w-folder-track" style={{ height: view.step ? entries.length * view.step : undefined }}>
          {shown.map((e, i) => {
            const path = joinPath(base, e.name);
            const url = iconOf(path);
            return (
              <div role="listitem" className="w-folder-row" key={path} data-open={path} title={e.name}
                style={view.step ? { transform: `translateY(${(from + i) * view.step}px)` } : { position: "relative" }}
                onDoubleClick={live ? () => open(path) : undefined}
                onPointerDown={live ? (ev) => { press.current = ev.button === 0 && !(ev.target as Element).closest("button") ? { path, x: ev.clientX, y: ev.clientY } : null; } : undefined}
                onPointerMove={live ? (ev) => drag(ev, path) : undefined} onPointerUp={live ? () => { press.current = null; } : undefined}>
                {url ? <img src={url} alt="" draggable={false} /> : <i className={e.dir ? "dir" : ""} />}
                <span dir="auto">{e.name}</span>
                {live && (copied === path
                  ? <em className="w-folder-done">{tr("Copied ✓", undefined, lang)}</em>
                  : <button className="w-folder-copy" title={tr("Copy", undefined, lang)} aria-label={tr("Copy", undefined, lang)} onClick={(ev) => { ev.stopPropagation(); copy(path); }} onDoubleClick={(ev) => ev.stopPropagation()}>
                    <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></svg>
                  </button>)}
              </div>
            );
          })}
        </div>
        {!entries.length && <div className="w-folder-row none">{tr("Nothing here yet", undefined, lang)}</div>}
      </div>
      )}
      {menu && (
        <div ref={menuEl} className="w-menu" role="menu" style={{ left: menu.x, top: menu.y, visibility: "hidden" }} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
          {menu.page === "main" ? <>
            {live && <button type="button" role="menuitem" className="w-menu-item" onClick={() => { setMenu(null); open(list?.path ?? ""); }}><span className="w-menu-tick" /><span>{tr("Open folder", undefined, lang)}</span></button>}
            <button type="button" role="menuitem" aria-haspopup="menu" className="w-menu-item more" onClick={() => setMenu({ ...menu, page: "sort" })}>
              <span className="w-menu-tick" /><span>{tr("Sort by", undefined, lang)}</span><span className="w-menu-chev" aria-hidden>›</span>
            </button>
            {live && <hr />}
            {live && <button type="button" role="menuitem" className="w-menu-item" onClick={() => { setMenu(null); if (!folded) fold(true); else pin(!pinned); }}><span className="w-menu-tick" /><span>{tr(pinned ? "Let it close" : "Keep open", undefined, lang)}</span></button>}
          </> : <>
            <div className="w-menu-title">{tr("Sort by", undefined, lang)}</div>
            {SORT_BYS.map((by) => item(sort.by === by, byLabel(by, lang), () => { setMenu(null); setSort(pickBy(sort, by)); }))}
            <hr />
            {item(!sort.desc, up, () => { setMenu(null); setSort({ ...sort, desc: false }); })}
            {item(sort.desc, down, () => { setMenu(null); setSort({ ...sort, desc: true }); })}
            <hr />
            {item(sort.foldersFirst, tr("Folders first", undefined, lang), () => { setMenu(null); setSort({ ...sort, foldersFirst: !sort.foldersFirst }); })}
          </>}
        </div>
      )}
    </div>
  );
}
