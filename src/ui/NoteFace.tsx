// Note widget: a title and some text, or a checklist. On the desktop a double-click on it opens a small box to change
// or delete it (the face carries data-open="note:<id>", which the desktop layer reports back, see DesktopViews).
import { t as tr } from "../core/i18n";
import type { Widget } from "../core/widgets";

export function NoteFace({ w }: { w: Widget }) {
  const title = (w.title ?? "").trim(), text = (w.note ?? "").trim();
  const items = w.list ? (w.items ?? []).filter((i) => i.text.trim()) : [];
  const empty = !title && (w.list ? !items.length : !text);
  return (
    <div className={`w-note ${w.size}`} dir="auto" data-open={`note:${w.id}`} style={{ ["--paper" as string]: w.color, color: w.text ?? "#2a2418" }}>
      {title && <b className="w-note-title">{title}</b>}
      {w.list ? (
        items.length > 0 && (
          <ul className="w-note-list">
            {items.map((i, k) => <li key={k} className={i.done ? "done" : ""}><i /><span>{i.text}</span></li>)}
          </ul>
        )
      ) : text && <span className="w-note-text">{text}</span>}
      {empty && <span className="w-note-empty">{tr("Double-click to write a note", undefined, w.lang)}</span>}
    </div>
  );
}
