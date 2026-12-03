// The notch / floating island: time and weather, and the playing song with its buttons while the mouse is on it.
import { useEffect, useRef, useState } from "react";
import { degrees, skyOf } from "../core/widgets";
import { t as tr } from "../core/i18n";
import { island, type Art, type IslandInfo, type Media } from "../platform/island";
import { rgba } from "../core/style";
import { IslandGlass } from "./IslandGlass";
import { clockParts, SkyIcon, useNow } from "./WidgetFace";

/** Room beside the shape for the notch's curved shoulders. */
const EAR = 14;
/** Notch: a wide black piece hanging from the screen edge, empty in the middle. Island: a small pill floating below it. */
function shapeOf(mode: "notch" | "island", open: boolean, media: Media | null, weather: boolean, cover: boolean) {
  if (mode === "notch") return open ? { w: 440, h: media ? (cover ? 128 : media.artist ? 122 : 116) : 70, top: 0 } : { w: 290, h: 32, top: 0 };
  return open ? { w: 320, h: (weather || !media ? 74 : 54) + (media ? (cover ? 108 : media.artist ? 80 : 64) : 0), top: 10 } : { w: media?.playing ? (cover ? 250 : 230) : weather ? 138 : 84, h: 38, top: 10 };
}

const ICON = {
  prev: "M6 5h2v14H6zM19 5v14L9 12z", next: "M16 5h2v14h-2zM5 5v14l10-7z",
  play: "M7 4v16l13-8z", pause: "M6 4h4v16H6zM14 4h4v16h-4z", note: "M9 18a3 3 0 1 1-2-2.8V5l11-2v11a3 3 0 1 1-2-2.8V7L9 8.2z",
};
const Icon = ({ d }: { d: keyof typeof ICON }) => <svg viewBox="0 0 24 24" aria-hidden><path d={ICON[d]} fill="currentColor" /></svg>;

/** Moves with the sound the PC is playing. Set directly on the elements: 30 times a second is too often for React. */
function Bars() {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const off = island.onLevels((v) => v.forEach((x, i) => { const el = box.current?.children[i] as HTMLElement | undefined; if (el) el.style.transform = `scaleY(${0.16 + 0.84 * x})`; }));
    let gone = false;
    void off.then(() => { if (!gone) return island.levels(true); }).catch(() => {});
    return () => { gone = true; void off.then((f) => f()); void island.levels(false); };
  }, []);
  return <span className="isl-bars" ref={box} aria-hidden><i /><i /><i /><i /></span>;
}

export function IslandView() {
  const [info, setInfo] = useState<IslandInfo | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const now = useNow(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    document.documentElement.classList.add("desktop-view");
    const offs = [island.onInfo(setInfo), island.onHidden(setHidden)];
    void island.info().then(setInfo);
    return () => offs.forEach((o) => void o.then((f) => f()));
  }, []);

  const ask = () => void island.media().then(setMedia).catch(() => setMedia(null));
  useEffect(() => {
    if (hidden) return; // a game is running: no polling
    ask();
    const t = setInterval(ask, open ? 1000 : 4000);
    return () => clearInterval(t);
  }, [hidden, open]);

  // The cover often arrives a moment after the title, so it is asked for again. It is shown only for its own song.
  const [art, setArt] = useState<Art | null>(null);
  const track = media ? `${media.title}
${media.artist}` : "";
  useEffect(() => {
    if (!track || hidden) return;
    let stop = false;
    const get = () => void island.art().then((a) => { if (!stop) setArt((old) => (a && a.url === old?.url && a.title === old.title && a.artist === old.artist ? old : a)); }).catch(() => {});
    get();
    const ts = [1000, 3000, 8000].map((t) => setTimeout(get, t));
    return () => { stop = true; ts.forEach(clearTimeout); };
  }, [track, hidden]);
  const coverUrl = art && media && art.title === media.title && art.artist === media.artist ? art.url : null;

  const mode = info?.mode ?? "island";
  const shape = shapeOf(mode, open, media, !!info?.weather, !!coverUrl);
  // The window is cut to the shape (clicks beside it reach the desktop): wider before the animation, tight again after it.
  const win = useRef({ w: 0, h: 0 });
  useEffect(() => {
    if (!info) return;
    const need = { w: shape.w + EAR * 2, h: shape.h + shape.top + 2 };
    const set = (w: number, h: number) => { win.current = { w, h }; void island.size(w, h); };
    clearTimeout(timer.current);
    set(Math.max(need.w, win.current.w), Math.max(need.h, win.current.h));
    timer.current = setTimeout(() => set(need.w, need.h), 420);
    return () => clearTimeout(timer.current);
  }, [!!info, shape.w, shape.h, shape.top]);
  useEffect(() => { if (hidden) setOpen(false); }, [hidden]);

  if (!info) return null;
  const t = clockParts(now, info.hour12);
  const w = info.weather;
  const press = (k: "prev" | "toggle" | "next") => void island.press(k).then(() => setTimeout(ask, 300));
  const time = <b dir="ltr">{t.h}:{t.m}</b>;
  const sky = w && <span className="isl-sky"><SkyIcon sky={skyOf(w.code)} day={w.day} />{degrees(w.temp, info.fahrenheit)}</span>;
  const bars = media?.playing && !hidden && <Bars />;
  const date = <span className="isl-date" dir="auto">{new Intl.DateTimeFormat(`${info.lang}-u-nu-latn`, { weekday: "long", day: "numeric", month: "long" }).format(now)}</span>;
  const day = <span className="isl-date" dir="auto">{new Intl.DateTimeFormat(`${info.lang}-u-nu-latn`, { weekday: "short", day: "numeric", month: "short" }).format(now)}</span>;
  const place = w && <div className="isl-place" dir="auto">{info.place}{w.days[0] && <> · <bdi dir="ltr">{degrees(w.days[0].max, info.fahrenheit)} / {degrees(w.days[0].min, info.fahrenheit)}</bdi></>}</div>;
  const cover = coverUrl && <img className="isl-art" src={coverUrl} alt="" draggable={false} onError={() => setArt(null)} />;
  const song = media && (
    <div className={`isl-media ${cover ? "with-art" : ""}`}>
      {cover}
      <div className="isl-text"><strong dir="auto">{media.title}</strong>{media.artist && <small dir="auto">{media.artist}</small>}</div>
      {(cover || mode === "notch") && bars}
      <div className="isl-btns">
        <button aria-label={tr("Previous")} onClick={() => press("prev")}><Icon d="prev" /></button>
        <button aria-label={media.playing ? tr("Pause") : tr("Play")} onClick={() => press("toggle")}><Icon d={media.playing ? "pause" : "play"} /></button>
        <button aria-label={tr("Next")} onClick={() => press("next")}><Icon d="next" /></button>
      </div>
    </div>
  );
  const quiet = !w && !media && <div className="isl-place" dir="auto">{tr("Nothing playing", undefined, info.lang)}</div>;
  return (
    <div className={`isl ${mode} ${open ? "open" : ""} ${info.look.glass ? "glass" : ""}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      style={{ ["--isl" as string]: rgba(info.look.color, info.look.opacity), ["--top" as string]: `${-shape.top}px`, color: info.look.text, width: shape.w, height: shape.h, marginTop: shape.top }}>
      {info.look.glass && <IslandGlass backdrop={info.backdrop ?? null} />}
      <div className="isl-in" key={mode + open}>
        {!open && mode === "notch" && <><span className="isl-side">{time}</span><span className="isl-side end">{bars}{bars && cover}{sky || (!bars && day)}</span></>}
        {!open && mode === "island" && <>{media?.playing && cover}{time}{media?.playing ? <span className="isl-song"><em dir="auto">{media.title}</em></span> : sky}{bars}</>}
        {open && mode === "notch" && <><div className="isl-col">{time}{date}</div><div className="isl-col end">{sky}{place}{quiet}</div>{song}</>}
        {open && mode === "island" && <><div className="isl-row">{time}{date}{sky}</div>{place}{quiet}{song}</>}
      </div>
    </div>
  );
}
