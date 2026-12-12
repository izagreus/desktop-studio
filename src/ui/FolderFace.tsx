// Folder widget: the newest things in a folder (Downloads unless another is chosen), read only. On the desktop a
// double-click on a row opens it (the app finds the row with data-open, see DesktopViews).
// `live`: drawn in its own window on the widget (PinView), where it takes clicks: the name opens the folder, a
// double-click opens a file, a row drags out to a folder or an app, and each row has a copy button (the file itself,
// as Explorer's Copy).
import { useEffect, useRef, useState } from "react";
import { t as tr } from "../core/i18n";
import type { Widget } from "../core/widgets";
import { iconOf, loadIcons } from "./shellIcons";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface Entry { name: string; path: string; dir: boolean; modified: number }
interface Listing { name: string; path: string; entries: Entry[]; total: number }

const ROWS = { s: 4, m: 7, l: 10 } as const;
const EVERY = 8000;

const SAMPLE: Listing = { name: "Downloads", path: "", total: 3, entries: [
  { name: "photo.jpg", path: "a", dir: false, modified: 0 }, { name: "setup.exe", path: "b", dir: false, modified: 0 }, { name: "Projects", path: "c", dir: true, modified: 0 },
] };

export function FolderFace({ w, paused, live }: { w: Widget; paused?: () => boolean; live?: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  // Pressing on a row and moving a few pixels drags the file out (Windows runs the drag, as from Explorer).
  const press = useRef<{ path: string; x: number; y: number } | null>(null);
  const drag = (e: React.PointerEvent, path: string) => {
    const p = press.current;
    if (!p || p.path !== path || !(e.buttons & 1) || Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
    press.current = null;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("drag_file", { path })).catch(() => {});
  };
  const open = (path: string) => { if (path) void import("@tauri-apps/api/core").then(({ invoke }) => invoke("open_item", { path })).catch(() => {}); };
  const copy = (path: string) => {
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("copy_files", { paths: [path] }))
      .then(() => { setCopied(path); setTimeout(() => setCopied((c) => (c === path ? null : c)), 1500); }).catch(() => {});
  };
  const [list, setList] = useState<Listing | null>(isTauri() ? null : SAMPLE);
  const [err, setErr] = useState<string | null>(null);
  const [, bump] = useState(0);
  const rows = ROWS[w.size];
  useEffect(() => {
    if (!isTauri()) return;
    let stop = false;
    const read = async () => {
      if (paused?.()) return;
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const l = await invoke<Listing>("folder_list", { path: w.folder ?? "", limit: rows });
        if (stop) return;
        setList(l); setErr(null);
        if (await loadIcons(l.entries.map((e) => e.path))) bump((n) => n + 1);
      } catch (e) { if (!stop) setErr(String(e)); }
    };
    void read();
    const t = setInterval(read, EVERY);
    return () => { stop = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.folder, rows]);
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  if (err) return <div className="w-empty" dir={dir}>{tr("This folder could not be read", undefined, w.lang)}</div>;
  if (!list) return <div className="w-empty" dir={dir}>{tr("Reading…", undefined, w.lang)}</div>;
  return (
    <div className={`w-folder ${w.size}`} dir={dir}>
      <div className="w-folder-head" title={live ? tr("Open folder", undefined, w.lang) : undefined} onClick={live ? () => open(list.path) : undefined}>
        <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2.2h7.2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" /></svg>
        <b>{list.name}</b>
        <span>{list.total}</span>
      </div>
      <ul>
        {list.entries.map((e) => {
          const url = iconOf(e.path);
          return (
            <li key={e.path} data-open={e.path} title={e.name} onDoubleClick={live ? () => open(e.path) : undefined}
              onPointerDown={live ? (ev) => { press.current = ev.button === 0 && !(ev.target as Element).closest("button") ? { path: e.path, x: ev.clientX, y: ev.clientY } : null; } : undefined}
              onPointerMove={live ? (ev) => drag(ev, e.path) : undefined} onPointerUp={live ? () => { press.current = null; } : undefined}>
              {url ? <img src={url} alt="" draggable={false} /> : <i className={e.dir ? "dir" : ""} />}
              <span dir="auto">{e.name}</span>
              {live && (copied === e.path
                ? <em className="w-folder-done">{tr("Copied ✓", undefined, w.lang)}</em>
                : <button className="w-folder-copy" title={tr("Copy", undefined, w.lang)} aria-label={tr("Copy", undefined, w.lang)} onClick={(ev) => { ev.stopPropagation(); copy(e.path); }} onDoubleClick={(ev) => ev.stopPropagation()}>
                  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></svg>
                </button>)}
            </li>
          );
        })}
        {!list.entries.length && <li className="none">{tr("Nothing here yet", undefined, w.lang)}</li>}
      </ul>
    </div>
  );
}
