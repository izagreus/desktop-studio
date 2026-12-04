// Note widget (text you write in the app) and group widget (one group's icons in a box, like the folder widget).
// On the desktop a double-click on an icon in a group widget opens it (rows carry data-open, see DesktopViews).
import { useEffect, useState } from "react";
import { t as tr } from "../core/i18n";
import type { GroupContents, Widget } from "../core/widgets";
import { GroupGlyph } from "./icons";
import { groupIconOf } from "../core/groupIcons";
import { iconOf, loadIcons } from "./shellIcons";

export function NoteFace({ w }: { w: Widget }) {
  const text = (w.note ?? "").trim();
  return (
    <div className={`w-note ${w.size}`} dir="auto">
      {text ? text : <span className="w-note-empty">{tr("Write your note in the app", undefined, w.lang)}</span>}
    </div>
  );
}

const SAMPLE: GroupContents = { name: "Games", color: "#7c5cff", items: [{ name: "Steam", path: "a" }, { name: "Epic Games", path: "b" }, { name: "Minecraft", path: "c" }, { name: "Valorant", path: "d" }] };
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function GroupFace({ w, group }: { w: Widget; group?: GroupContents | null }) {
  const g = group ?? (isTauri() ? null : SAMPLE);
  const [, bump] = useState(0);
  const key = g?.items.map((i) => i.path).join("|") ?? "";
  useEffect(() => {
    if (!g || !isTauri()) return;
    let stop = false;
    void loadIcons(g.items.map((i) => i.path)).then((n) => { if (n && !stop) bump((k) => k + 1); });
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  if (!g) return <div className="w-empty" dir={dir}>{tr("Pick a group for this widget", undefined, w.lang)}</div>;
  const icon = groupIconOf(g);
  return (
    <div className={`w-folder w-group ${w.size} ${w.grid ? "grid" : ""}`} dir={dir} style={{ ["--g" as string]: g.color }}>
      <div className="w-folder-head">
        {icon ? <GroupGlyph icon={icon} /> : <i className="w-group-dot" />}
        <b dir="auto">{g.name}</b>
        <span>{g.items.length}</span>
      </div>
      <ul>
        {g.items.map((e) => {
          const url = iconOf(e.path);
          return (
            <li key={e.path} data-open={e.path} title={e.name}>
              {url ? <img src={url} alt="" /> : <i />}
              <span dir="auto">{e.name}</span>
            </li>
          );
        })}
        {!g.items.length && <li className="none">{tr("This group is empty", undefined, w.lang)}</li>}
      </ul>
    </div>
  );
}
