import { useState } from "react";
import { CLOCK_FACES, type Widget, type WidgetKind, type WidgetSize } from "../core/widgets";
import { widgetKey } from "../platform/desktopLayer";
import { searchPlaces } from "../platform/weather";
import { SWATCHES, type Studio } from "./useStudio";

const KINDS: { id: WidgetKind; label: string }[] = [{ id: "clock", label: "Clock" }, { id: "calendar", label: "Calendar" }, { id: "weather", label: "Weather" }];
const SIZES: { id: WidgetSize; label: string }[] = [{ id: "s", label: "Small" }, { id: "m", label: "Medium" }, { id: "l", label: "Large" }];

function Seg<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: { id: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <div className="seg small" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} className={o.id === value ? "on" : ""} aria-pressed={o.id === value} onClick={() => onPick(o.id)}>{o.label}</button>)}
    </div>
  );
}

function KindIcon({ kind }: { kind: WidgetKind }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {kind === "clock" ? <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>
        : kind === "calendar" ? <><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>
        : <><path d="M8 19h8.5a3.8 3.8 0 0 0 .4-7.6A5.6 5.6 0 0 0 6.2 12.6 3.3 3.3 0 0 0 8 19Z" /><path d="M9.5 4.5v-1M5.2 6.3l-.7-.7M3.5 10.500h-1" /></>}
    </svg>
  );
}

function Check({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>;
}

function CityPicker({ w, set }: { w: Widget; set: (p: Partial<Widget>) => void }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof searchPlaces>> | null>(null);
  const [note, setNote] = useState("");
  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 2) return;
    setNote("Searching…"); setFound(null);
    try {
      const r = await searchPlaces(text, /[\u0600-\u06ff]/.test(text) ? "ar" : w.lang);
      setFound(r); setNote(r.length ? "" : "No city found");
    } catch { setNote("Could not search. Are you online?"); }
  };
  return (
    <>
      <form onSubmit={search}><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={w.place ? `${w.place.name}. Change city` : "City, then Enter"} aria-label="City" dir="auto" /></form>
      {note && <p className="hint">{note}</p>}
      {found && <div className="wid-places">{found.map((p) => (
        <button key={`${p.lat},${p.lon}`} dir="auto" onClick={() => { set({ place: { name: p.name, lat: p.lat, lon: p.lon } }); setFound(null); setText(""); }}>{p.name} <small>{p.detail}</small></button>
      ))}</div>}
      <p className="hint">Weather data by Open-Meteo.com (CC BY 4.0)</p>
    </>
  );
}

/** Widgets under the groups list: add, click to change, remove. */
export function WidgetsPanel({ s, onStyle }: { s: Studio; onStyle: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="wid-head">
        <h2>Widgets</h2>
        {adding ? (
          <div className="wid-kinds">
            {KINDS.map((k) => <button key={k.id} className="btn" onClick={() => { setAdding(false); setOpen(s.addWidget(k.id)); }}><KindIcon kind={k.id} />{k.label}</button>)}
          </div>
        ) : <button className="btn wid-new" onClick={() => setAdding(true)}>＋ Add widget</button>}
      </div>
      {s.widgets.length > 0 && (
        <ul className="wid-list">
          {s.widgets.map((w) => {
            const set = (p: Partial<Widget>) => s.setWidget(w.id, p);
            const label = KINDS.find((k) => k.id === w.kind)!.label;
            const isOpen = open === w.id;
            return (
              <li key={w.id} className={`grp ${isOpen ? "open" : ""}`} style={{ ["--c" as string]: w.color }}>
                <button className="grp-row wid-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : w.id)}>
                  <span className="grp-dot" /><span className="grp-name">{label}{w.place ? ` · ${w.place.name}` : ""}</span>
                </button>
                {isOpen && (
                  <div className="wid-set">
                    {w.kind === "clock" && <Seg label="Clock face" value={w.face ?? "digital"} options={CLOCK_FACES} onPick={(face) => set({ face })} />}
                    {w.kind === "weather" && <CityPicker w={w} set={set} />}
                    <Seg label="Size" value={w.size} options={SIZES} onPick={(size) => s.placeWidget(w.id, { size })} />
                    <Seg label="Language" value={w.lang} options={[{ id: "en", label: "English" }, { id: "ar", label: "العربية" }]} onPick={(lang) => set({ lang })} />
                    {w.kind === "clock" && (w.face === "digital" || w.face === "flip") && <Check label="12-hour" on={!!w.hour12} set={(hour12) => set({ hour12 })} />}
                    {w.kind === "clock" && w.face !== "words" && <Check label="Seconds" on={!!w.seconds} set={(seconds) => set({ seconds })} />}
                    {w.kind === "calendar" && <Check label="Hijri date" on={!!w.hijri} set={(hijri) => set({ hijri })} />}
                    {w.kind === "calendar" && w.hijri && (
                      <label className="check">Hijri correction
                        <select value={w.hijriShift ?? 0} onChange={(e) => set({ hijriShift: +e.target.value })}>{[-2, -1, 0, 1, 2].map((n) => <option key={n} value={n}>{n > 0 ? `+${n}` : n} {Math.abs(n) === 1 ? "day" : "days"}</option>)}</select>
                      </label>
                    )}
                    {w.kind === "weather" && <Check label="Fahrenheit" on={!!w.fahrenheit} set={(fahrenheit) => set({ fahrenheit })} />}
                    <Check label="Glass background" on={!w.plain} set={(v) => set({ plain: !v })} />
                    <div className="looks">{SWATCHES.map((c) => <button key={c} className={`sw ${c === w.color ? "on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => set({ color: c })} />)}
                      <label className="sw any" title="Any color"><input type="color" value={w.color} onChange={(e) => set({ color: e.target.value })} aria-label="Any color" /></label></div>
                    <div className="wid-colors">
                      <label><input type="color" value={w.text ?? "#ffffff"} onChange={(e) => set({ text: e.target.value })} />Text color</label>
                      {!w.plain && <button className="btn small" onClick={() => onStyle(widgetKey(w.id))}>Style…</button>}
                    </div>
                    <div className="wid-foot"><button className="link danger" onClick={() => s.removeWidget(w.id)}>Remove</button></div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {s.isLive && s.widgets.length > 0 && !s.widgetsOn && <p className="wid-empty">Widgets need “Live panels behind icons”. Turn it on in Settings.</p>}
    </>
  );
}
