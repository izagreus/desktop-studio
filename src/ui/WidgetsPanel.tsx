import { useEffect, useRef, useState } from "react";
import { tools } from "../platform/tools";
import { LANGS, t } from "../core/i18n";
import { CLOCK_FACES, NOTE_TEXT_MAX, NOTE_TITLE_MAX, noGlass, type Widget, type WidgetKind, type WidgetSize } from "../core/widgets";
import { widgetKey } from "../platform/desktopLayer";
import { searchPlaces } from "../platform/weather";
import { Icon } from "./icons";
import { SWATCHES, type Studio } from "./useStudio";

const KINDS: { id: WidgetKind; label: string }[] = [{ id: "clock", label: "Clock" }, { id: "calendar", label: "Calendar" }, { id: "weather", label: "Weather" }, { id: "folder", label: "Folder" }, { id: "note", label: "Note" }];
const SIZES: { id: WidgetSize; label: string }[] = [{ id: "s", label: "Small" }, { id: "m", label: "Medium" }, { id: "l", label: "Large" }];

function Seg<T extends string>({ label, value, options, onPick, raw }: { label: string; value: T; options: { id: T; label: string }[]; onPick: (v: T) => void; raw?: boolean }) {
  return (
    <div className="seg small" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} className={o.id === value ? "on" : ""} aria-pressed={o.id === value} onClick={() => onPick(o.id)}>{raw ? o.label : t(o.label)}</button>)}
    </div>
  );
}

function Check({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{t(label)}</label>;
}

function CityPicker({ w, set }: { w: Widget; set: (p: Partial<Widget>) => void }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof searchPlaces>> | null>(null);
  const [note, setNote] = useState("");
  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return;
    setNote(t("Searching…")); setFound(null);
    try {
      const r = await searchPlaces(text, /[\u0600-\u06ff]/.test(text) ? "ar" : w.lang);
      setFound(r); setNote(r.length ? "" : t("No city found"));
    } catch { setNote(t("Could not search. Are you online?")); }
  };
  return (
    <>
      <form onSubmit={search}><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={w.place ? t("{city}. Change city", { city: w.place.name }) : t("City, then Enter")} aria-label={t("City")} dir="auto" /></form>
      {note && <p className="hint">{note}</p>}
      {found && <div className="wid-places">{found.map((p) => (
        <button key={`${p.lat},${p.lon}`} dir="auto" onClick={() => { set({ place: { name: p.name, lat: p.lat, lon: p.lon } }); setFound(null); setText(""); }}>{p.name} <small>{p.detail}</small></button>
      ))}</div>}
      <p className="hint">{t("Weather data by Open-Meteo.com (CC BY 4.0)")}</p>
    </>
  );
}

/** Clock: another city's time. Uses the same city search as the weather (its results carry the time zone). */
function ZonePicker({ w, set }: { w: Widget; set: (p: Partial<Widget>) => void }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof searchPlaces>> | null>(null);
  const [note, setNote] = useState("");
  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return;
    setNote(t("Searching…")); setFound(null);
    try {
      const r = (await searchPlaces(text, /[\u0600-\u06ff]/.test(text) ? "ar" : w.lang)).filter((p) => p.tz);
      setFound(r); setNote(r.length ? "" : t("No city found"));
    } catch { setNote(t("Could not search. Are you online?")); }
  };
  return (
    <div className="wid-zone">
      <span>{t("Time in another city")}</span>
      <form onSubmit={search}><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={w.zone ? t("{city}. Change city", { city: w.zone.name }) : t("City, then Enter")} aria-label={t("Time in another city")} dir="auto" /></form>
      {note && <p className="hint">{note}</p>}
      {found && <div className="wid-places">{found.map((p) => (
        <button key={`${p.lat},${p.lon}`} dir="auto" onClick={() => { set({ zone: { name: p.name, tz: p.tz! } }); setFound(null); setText(""); }}>{p.name} <small>{p.detail}</small></button>
      ))}</div>}
      {w.zone && <button className="link" onClick={() => set({ zone: undefined })}>{t("This PC's time")}</button>}
    </div>
  );
}

/** The note's text: saved a moment after typing stops, so each key press is not an Undo step. */
function NoteEditor({ w, set }: { w: Widget; set: (p: Partial<Widget>) => void }) {
  const [v, setV] = useState({ title: w.title ?? "", note: w.note ?? "" });
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const last = useRef(v);
  last.current = v;
  const flush = () => { clearTimeout(timer.current); const c = last.current; if (c.title !== (w.title ?? "") || c.note !== (w.note ?? "")) set(c); };
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (p: Partial<typeof v>) => { const n = { ...last.current, ...p }; setV(n); last.current = n; clearTimeout(timer.current); timer.current = setTimeout(flush, 500); };
  return (
    <div className="wid-note-box">
      <input className="wid-note-title" dir="auto" maxLength={NOTE_TITLE_MAX} value={v.title} placeholder={t("Title")} aria-label={t("Title")} onChange={(e) => change({ title: e.target.value })} onBlur={flush} />
      <textarea className="wid-note" dir="auto" rows={4} maxLength={NOTE_TEXT_MAX} value={v.note} placeholder={t("Write a note…")} aria-label={t("Note")} onChange={(e) => change({ note: e.target.value })} onBlur={flush} />
      <small className="wid-note-hint"><span>{t("Double-click the note on the desktop to change it there.")}</span><span className={v.note.length >= NOTE_TEXT_MAX ? "full" : ""}>{v.note.length}/{NOTE_TEXT_MAX}</span></small>
    </div>
  );
}

/** Widgets under the groups list: add, click to change, remove. */
const folderName = (f?: string) => (f ? f.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || f : t("Downloads"));

export function WidgetsPanel({ s, onStyle }: { s: Studio; onStyle: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="wid-head">
        <h2>{t("Widgets")}</h2>
        {adding ? (
          <div className="wid-kinds">
            {KINDS.map((k) => <button key={k.id} className="btn" onClick={() => { setAdding(false); setOpen(s.addWidget(k.id)); }}><Icon name={k.id} size={20} />{t(k.label)}</button>)}
          </div>
        ) : <button className="btn wid-new" onClick={() => setAdding(true)}><Icon name="plus" size={17} />{t("Add widget")}</button>}
        {adding && <button className="link wid-cancel" onClick={() => setAdding(false)}>{t("Cancel")}</button>}
      </div>
      {s.widgets.length > 0 && (
        <ul className="wid-list">
          {s.widgets.map((w) => {
            const set = (p: Partial<Widget>) => s.setWidget(w.id, p);
            const label = t(KINDS.find((k) => k.id === w.kind)!.label);
            const isOpen = open === w.id;
            return (
              <li key={w.id} className={`grp ${isOpen ? "open" : ""}`} style={{ ["--c" as string]: w.color }}>
                <button className="grp-row wid-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : w.id)}>
                  <span className="grp-dot kind-dot"><Icon name={w.kind} size={16} /></span><span className="grp-name">{label}{w.place ? ` · ${w.place.name}` : ""}{w.zone ? ` · ${w.zone.name}` : ""}{w.kind === "folder" ? ` · ${folderName(w.folder)}` : ""}{w.kind === "note" && (w.title?.trim() || w.note?.trim()) ? ` · ${(w.title?.trim() || w.note!.trim().split("\n")[0]).slice(0, 24)}` : ""}</span>
                </button>
                {isOpen && (
                  <div className="wid-set">
                    {w.kind === "clock" && <Seg label={t("Clock face")} value={w.face ?? "digital"} options={CLOCK_FACES} onPick={(face) => set({ face })} />}
                    {w.kind === "weather" && <CityPicker w={w} set={set} />}
                    {w.kind === "clock" && <ZonePicker w={w} set={set} />}
                    {w.kind === "folder" && (
                      <div className="wid-folder">
                        <span title={w.folder ?? ""}>{folderName(w.folder)}</span>
                        {tools.available() && <button className="btn small" onClick={() => void tools.pickFolder().then((f) => { if (f) set({ folder: f }); }).catch((e) => s.setError(String(e)))}>{t("Choose folder…")}</button>}
                        {w.folder && <button className="link" onClick={() => set({ folder: undefined })}>{t("Downloads")}</button>}
                        <small>{t("Double-click a file on the desktop to open it.")}</small>
                      </div>
                    )}
                    {w.kind === "note" && <NoteEditor w={w} set={set} />}
                    <Seg label={t("Size")} value={w.size} options={SIZES} onPick={(size) => s.placeWidget(w.id, { size })} />
                    <Seg raw label={t("Language")} value={w.lang} options={LANGS.map((l) => ({ id: l.id, label: l.name }))} onPick={(lang) => set({ lang })} />
                    {w.kind === "clock" && (w.face === "digital" || w.face === "flip") && <Check label="12-hour" on={!!w.hour12} set={(hour12) => set({ hour12 })} />}
                    {w.kind === "clock" && w.face !== "words" && <Check label="Seconds" on={!!w.seconds} set={(seconds) => set({ seconds })} />}
                    {w.kind === "calendar" && <Check label="Hijri date" on={!!w.hijri} set={(hijri) => set({ hijri })} />}
                    {w.kind === "calendar" && w.hijri && (
                      <label className="check">{t("Hijri correction")}
                        <select value={w.hijriShift ?? 0} onChange={(e) => set({ hijriShift: +e.target.value })}>{[-2, -1, 0, 1, 2].map((n) => <option key={n} value={n}>{n > 0 ? `+${n}` : n} {Math.abs(n) === 1 ? t("day") : t("days")}</option>)}</select>
                      </label>
                    )}
                    {w.kind === "weather" && <Check label="Fahrenheit" on={!!w.fahrenheit} set={(fahrenheit) => set({ fahrenheit })} />}
                    {w.kind !== "note" && <Check label="Glass background" on={!w.plain} set={(v) => set({ plain: !v })} />}
                    <div className="looks">{SWATCHES.map((c) => <button key={c} className={`sw ${c === w.color ? "on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => set({ color: c })} />)}
                      <label className="sw any" title={t("Any color")}><input type="color" value={w.color} onChange={(e) => set({ color: e.target.value })} aria-label={t("Any color")} /></label></div>
                    <div className="wid-colors">
                      <label><input type="color" value={w.text ?? "#ffffff"} onChange={(e) => set({ text: e.target.value })} />{t("Text color")}</label>
                      {!noGlass(w) && <button className="btn small" onClick={() => onStyle(widgetKey(w.id))}>{t("Style…")}</button>}
                    </div>
                    <div className="wid-foot"><button className="link danger" onClick={() => s.removeWidget(w.id)}>{t("Remove")}</button></div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {s.isLive && s.widgets.length > 0 && !s.widgetsOn && <p className="wid-empty">{t("Widgets need “Live layer behind icons”. Turn it on in Settings.")}</p>}
    </>
  );
}
