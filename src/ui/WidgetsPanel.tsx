import { useEffect, useRef, useState } from "react";
import { tools } from "../platform/tools";
import { sortOf } from "../core/folderView";
import type { FolderSortBy } from "../core/widgets";
import { t } from "../core/i18n";
import { Confirm } from "./Confirm";
import { USAGE_EVERY, USAGE_PARTS, usageShows, type UsagePart, clampNote, CLOCK_FACES, itemsToText, NOTE_ITEMS_MAX, NOTE_TEXT_MAX, NOTE_TITLE_MAX, noGlass, textToItems, type NoteItem, type Widget, type WidgetKind, type WidgetSize } from "../core/widgets";
import { searchPlaces } from "../platform/weather";
import { allText, specs } from "../platform/specs";
import { mixer, type MixApp } from "../platform/mixer";
import { SWATCHES, type Studio } from "./useStudio";

export const KINDS: { id: WidgetKind; label: string }[] = [{ id: "clock", label: "Clock" }, { id: "calendar", label: "Calendar" }, { id: "weather", label: "Weather" }, { id: "folder", label: "Folder" }, { id: "note", label: "Note" }, { id: "usage", label: "PC usage" }, { id: "specs", label: "PC parts" }, { id: "mixer", label: "Sound mixer" }];
const SIZES: { id: WidgetSize; label: string }[] = [{ id: "s", label: "Small" }, { id: "m", label: "Medium" }, { id: "l", label: "Large" }];

function Seg<T extends string>({ label, value, options, onPick, raw }: { label: string; value: T; options: { id: T; label: string }[]; onPick: (v: T) => void; raw?: boolean }) {
  return (
    <div className="seg small" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} className={o.id === value ? "on" : ""} aria-pressed={o.id === value} onClick={() => onPick(o.id)}>{raw ? o.label : t(o.label)}</button>)}
    </div>
  );
}

const USAGE_LABELS: Record<UsagePart, string> = { cpu: "Processor (CPU)", gpu: "Graphics card (GPU)", ram: "Memory (RAM)", vram: "Graphics memory", disk: "Disk activity", net: "Network speed", temps: "Temperatures", graph: "Graph of the last minute", apps: "Busiest apps" };

function Check({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{t(label)}</label>;
}

/** Sound mixer: which apps the widget shows. Every app with sound until some are unticked; from then on only the
 *  ticked ones, when they run (a new app does not join by itself). Ticked apps stay listed here while closed. */
function MixerApps({ w, set }: { w: Widget; set: (p: Partial<Widget>) => void }) {
  const [apps, setApps] = useState<MixApp[]>([]);
  useEffect(() => {
    let gone = false;
    const read = () => void mixer.apps().then((a) => !gone && setApps(a)).catch(() => {});
    read();
    const id = setInterval(read, 2000);
    return () => { gone = true; clearInterval(id); };
  }, []);
  const only = w.onlyApps;
  const rows = [...apps.map((a) => ({ key: a.key, name: a.name })), ...(only ?? []).filter((k) => !apps.some((a) => a.key === k)).map((k) => ({ key: k, name: k.replace(/\.exe$/, "") }))];
  const shown = (key: string) => !only || only.includes(key);
  const toggle = (key: string, on: boolean) => {
    const base = only ?? rows.map((r) => r.key);
    set({ onlyApps: on ? [...base.filter((k) => k !== key), key] : base.filter((k) => k !== key) });
  };
  return (
    <div className="insp-sec"><h3>{t("Show")} {only && <button className="link" onClick={() => set({ onlyApps: undefined })}>{t("All apps")}</button>}</h3>
      {rows.length ? rows.map((r) => <label key={r.key} className="check"><input type="checkbox" checked={shown(r.key)} onChange={(e) => toggle(r.key, e.target.checked)} />{r.name}</label>)
        : <small>{t("No app is playing sound.")}</small>}
      <small>{only ? t("Only the ticked apps show, while they run.") : t("Every app with sound shows. Untick the ones you do not want.")}</small>
    </div>
  );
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

type NoteDraft = { title: string; note: string; list: boolean; items: NoteItem[] };
const draftOf = (w: Widget): NoteDraft => ({ title: w.title ?? "", note: w.note ?? "", list: !!w.list, items: w.items ?? [] });

/**
 * The note in the side panel, as text or a checklist (the same two modes as the note box on the desktop). What is typed
 * is saved a moment after the last key (and when leaving the field), so the preview follows while typing and each
 * pause is one Undo step. A change from elsewhere (Undo, the desktop note box) replaces the draft.
 */
function NoteEditor({ w, set }: { w: Widget; set: (p: Partial<Widget>) => void }) {
  const [v, setV] = useState<NoteDraft>(() => draftOf(w));
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const last = useRef(v), sent = useRef(JSON.stringify(draftOf(w)));
  last.current = v;
  const incoming = JSON.stringify(draftOf(w));
  useEffect(() => { if (incoming !== sent.current) { clearTimeout(timer.current); sent.current = incoming; setV(draftOf(w)); } }, [incoming]); // eslint-disable-line react-hooks/exhaustive-deps
  const flush = () => {
    clearTimeout(timer.current);
    const c = clampNote(last.current), j = JSON.stringify(c);
    if (j !== sent.current) { sent.current = j; set(c); }
  };
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (p: Partial<NoteDraft>) => { const n = { ...last.current, ...p }; setV(n); last.current = n; clearTimeout(timer.current); timer.current = setTimeout(flush, 350); };
  const room = NOTE_TEXT_MAX - (v.list ? v.items.reduce((n, i) => n + i.text.length, 0) : v.note.length);
  const mode = (list: boolean) => {
    if (list === v.list) return;
    change(list ? { list, items: textToItems(v.note, v.items) } : { list, note: itemsToText(v.items).slice(0, NOTE_TEXT_MAX) });
    setTimeout(flush, 0);
  };
  const setItem = (i: number, p: Partial<NoteItem>) => change({ items: v.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (
    <div className="wid-note-box">
      <div className="seg small" role="group" aria-label={t("Note type")}>
        <button className={!v.list ? "on" : ""} aria-pressed={!v.list} onClick={() => mode(false)}>{t("Text")}</button>
        <button className={v.list ? "on" : ""} aria-pressed={v.list} onClick={() => mode(true)}>{t("Checklist")}</button>
      </div>
      <input className="wid-note-title" dir="auto" maxLength={NOTE_TITLE_MAX} value={v.title} placeholder={t("Title")} aria-label={t("Title")} onChange={(e) => change({ title: e.target.value })} onBlur={flush} />
      {v.list ? (
        <ul className="wid-note-list">
          {[...v.items, null].map((it, i) => (it || v.items.length < NOTE_ITEMS_MAX) && (
            <li key={i}>
              <input type="checkbox" checked={!!it?.done} disabled={!it} aria-label={it ? `${t("Done")}: ${it.text}` : t("Done")} onChange={(e) => { if (it) { setItem(i, { done: e.target.checked }); setTimeout(flush, 0); } }} />
              <input dir="auto" value={it?.text ?? ""} placeholder={it ? "" : t("Add item")} aria-label={it ? t("Item") : t("Add item")} maxLength={(it?.text.length ?? 0) + Math.max(0, room)} onBlur={flush}
                onChange={(e) => (it ? setItem(i, { text: e.target.value }) : e.target.value && change({ items: [...v.items, { text: e.target.value, done: false }] }))}
                onKeyDown={(e) => { if (e.key === "Backspace" && it && !it.text) { e.preventDefault(); change({ items: v.items.filter((_, j) => j !== i) }); } }} />
            </li>
          ))}
        </ul>
      ) : (
        <textarea className="wid-note" dir="auto" rows={4} maxLength={NOTE_TEXT_MAX} value={v.note} placeholder={t("Write a note…")} aria-label={t("Note")} onChange={(e) => change({ note: e.target.value })} onBlur={flush} />
      )}
      <small className="wid-note-hint"><span>{t("Saved as you type. Double-click the note on the desktop to change it there.")}</span><span className={room <= 0 ? "full" : ""}>{NOTE_TEXT_MAX - Math.max(0, room)}/{NOTE_TEXT_MAX}</span></small>
    </div>
  );
}

export const folderName = (f?: string) => (f ? f.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || f : t("Downloads"));

/** A widget's name in lists and the side panel: kind, then its city, folder or note title. */
export function widgetLabel(w: Widget) {
  const label = t(KINDS.find((k) => k.id === w.kind)!.label);
  const more = w.place?.name ?? w.zone?.name ?? (w.kind === "folder" ? folderName(w.folder) : w.kind === "note" ? (w.title?.trim() || w.note?.trim().split(/\r?\n/)[0] || "").slice(0, 24) : "");
  return more ? `${label} · ${more}` : label;
}

/** One widget, in the side panel. */
/** Which screen the widget is on: shown only with more than one screen. Unplugging a screen brings its widgets to the
 *  main screen until it is back. */
function ScreenPicker({ s, w }: { s: Studio; w: Widget }) {
  const at = s.screenOfWidget(w);
  const away = !!w.display && at === s.mainScreen && w.display.id !== s.mainScreen;
  return (
    <div className="insp-sec">
      <h3>{t("Screen")}</h3>
      <Seg raw label={t("Screen")} value={at} onPick={(id) => s.setWidgetScreen(w.id, id)}
        options={s.screens.map((m, i) => ({ id: m.id, label: `${i + 1}${m.primary ? ` · ${t("Main")}` : ""} · ${m.bounds.w}×${m.bounds.h}` }))} />
      {away && <small>{t("Its screen is not connected, so it is on the main screen for now. It goes back when the screen returns.")}</small>}
    </div>
  );
}

export function WidgetSettings({ s, w, onStyle, onRemoved }: { s: Studio; w: Widget; onStyle: () => void; onRemoved: () => void }) {
  const set = (p: Partial<Widget>) => s.setWidget(w.id, p);
  return (
    <div className="insp-body wid-set">
      {s.screens.length > 1 && <ScreenPicker s={s} w={w} />}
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
      {w.kind === "folder" && <FolderSortPicker w={w} set={set} />}
      {w.kind === "note" && <NoteEditor key={w.id} w={w} set={set} />}
      <div className="insp-sec"><h3>{t("Size")}</h3><Seg label={t("Size")} value={w.size} options={SIZES} onPick={(size) => s.placeWidget(w.id, { size })} /></div>
      {w.kind === "clock" && (w.face === "digital" || w.face === "flip") && <Check label="12-hour" on={!!w.hour12} set={(hour12) => set({ hour12 })} />}
      {w.kind === "clock" && w.face !== "words" && <Check label="Seconds" on={!!w.seconds} set={(seconds) => set({ seconds })} />}
      {w.kind === "calendar" && <Check label="Hijri date" on={!!w.hijri} set={(hijri) => set({ hijri })} />}
      {w.kind === "calendar" && w.hijri && (
        <label className="check">{t("Hijri correction")}
          <select value={w.hijriShift ?? 0} onChange={(e) => set({ hijriShift: +e.target.value })}>{[-2, -1, 0, 1, 2].map((n) => <option key={n} value={n}>{n > 0 ? `+${n}` : n} {Math.abs(n) === 1 ? t("day") : t("days")}</option>)}</select>
        </label>
      )}
      {w.kind === "weather" && <Check label="Fahrenheit" on={!!w.fahrenheit} set={(fahrenheit) => set({ fahrenheit })} />}
      {w.kind === "usage" && (
        <div className="insp-sec"><h3>{t("Show")}</h3>
          {USAGE_PARTS.map((p) => <Check key={p} label={USAGE_LABELS[p]} on={usageShows(w, p)} set={(v) => set({ show: { ...w.show, [p]: v } })} />)}
          {!w.size.startsWith("l") && <small>{t("A bigger size fits more of them.")}</small>}
          <label className="insp-range">{t("Update every")} <b dir="ltr">{t("{n} s", { n: w.every ?? USAGE_EVERY })}</b>
            <input type="range" min={1} max={10} step={0.5} value={w.every ?? USAGE_EVERY} onChange={(e) => set({ every: +e.target.value === USAGE_EVERY ? undefined : +e.target.value })} /></label>
          <small>{t("Quicker readings use a little more of the processor.")}</small>
          {usageShows(w, "temps") && <p className="hint">{t("Windows does not give the processor's temperature. It shows here while HWiNFO runs with Shared Memory Support on.")}</p>}
        </div>
      )}
      {w.kind === "specs" && <SpecsCopy onError={s.setError} />}
      {w.kind === "mixer" && <MixerApps w={w} set={set} />}
      {w.kind !== "note" && <Check label="Glass background" on={!w.plain} set={(v) => set({ plain: !v })} />}
      <div className="insp-sec"><h3>{t("Color")}</h3>
        {w.kind !== "note" && <Check label="Colours from the wallpaper" on={!!w.fromWall} set={(v) => set({ fromWall: v || undefined })} />}
        {w.fromWall && !s.wallPalette && <p className="hint">{t("This wallpaper has no colours to take.")}</p>}
        {!w.fromWall && <div className="insp-swatches">{SWATCHES.map((c) => <button key={c} className={`sw ${c === w.color ? "on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => set({ color: c })} />)}
          <label className="sw any" title={t("Any color")}><input type="color" value={w.color} onChange={(e) => set({ color: e.target.value })} aria-label={t("Any color")} /></label></div>}
        <div className="wid-colors"><label><input type="color" value={w.text ?? "#ffffff"} onChange={(e) => set({ text: e.target.value })} />{t("Text color")}</label></div>
      </div>
      {!noGlass(w) && <button className="insp-row" onClick={onStyle}><span>{t("Its own look")}</span><em>{w.style && Object.keys(w.style).length ? t("On") : t("Same as all groups")} ›</em></button>}
      {s.isLive && !s.widgetsOn && <p className="hint">{t("Widgets need “Live layer behind icons”. Turn it on in Settings.")}</p>}
      <Confirm ask={w.kind === "note" ? t("Remove this note? Its text goes with it. Undo brings it back.") : t("Remove this widget? Undo brings it back.")} yes={t("Remove")} onYes={() => { s.removeWidget(w.id); onRemoved(); }}>
        {(open) => <button className="insp-danger" onClick={open}>{t("Remove widget")}</button>}
      </Confirm>
    </div>
  );
}

/** PC parts: copies the whole list from here too, not only by clicking the widget. */
function SpecsCopy({ onError }: { onError: (e: string) => void }) {
  const [done, setDone] = useState(false);
  const copy = () => void specs.read().then((p) => specs.copy(allText(p))).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); }).catch((e) => onError(String(e)));
  return (
    <>
      <button className="btn small" onClick={copy}>{done ? t("Copied ✓") : t("Copy all")}</button>
      <p className="hint">{t("Click a part on the desktop to copy it, or the title to copy them all.")}</p>
    </>
  );
}

const SORT_BY: { id: FolderSortBy; label: string }[] = [
  { id: "name", label: "Name" }, { id: "modified", label: "Date modified" }, { id: "created", label: "Date created" }, { id: "size", label: "Size" }, { id: "type", label: "Type" },
];
/** The folder widget's order, the same choices as its own "Sort by" menu (right-click on the widget). */
function FolderSortPicker({ w, set }: { w: Widget; set: (p: Partial<Widget>) => void }) {
  const cur = sortOf(w.sort);
  return (
    <div className="insp-sec"><h3>{t("Sort by")}</h3>
      <label className="check">{t("Sort by")}
        <select value={cur.by} onChange={(e) => set({ sort: { ...cur, by: e.target.value as FolderSortBy } })}>{SORT_BY.map((o) => <option key={o.id} value={o.id}>{t(o.label)}</option>)}</select>
      </label>
      <Check label="Descending" on={cur.desc} set={(desc) => set({ sort: { ...cur, desc } })} />
      <Check label="Folders first" on={cur.foldersFirst} set={(foldersFirst) => set({ sort: { ...cur, foldersFirst } })} />
    </div>
  );
}
