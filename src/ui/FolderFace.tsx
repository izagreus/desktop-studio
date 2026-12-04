// Folder widget: the newest things in a folder (Downloads unless another is chosen), read only. On the desktop a
// double-click on a row opens it (the app finds the row with data-open, see DesktopViews).
import { useEffect, useState } from "react";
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

export function FolderFace({ w, paused }: { w: Widget; paused?: () => boolean }) {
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
      <div className="w-folder-head">
        <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2.2h7.2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" /></svg>
        <b>{list.name}</b>
        <span>{list.total}</span>
      </div>
      <ul>
        {list.entries.map((e) => {
          const url = iconOf(e.path);
          return (
            <li key={e.path} data-open={e.path} title={e.name}>
              {url ? <img src={url} alt="" /> : <i className={e.dir ? "dir" : ""} />}
              <span dir="auto">{e.name}</span>
            </li>
          );
        })}
        {!list.entries.length && <li className="none">{tr("Nothing here yet", undefined, w.lang)}</li>}
      </ul>
    </div>
  );
}
