// The notch / floating island: time and weather, and the playing song with its buttons while the mouse is on it.
import { useEffect, useRef, useState } from "react";
import { degrees, skyOf } from "../core/widgets";
import { island, type IslandInfo, type Media } from "../platform/island";
import { rgba } from "../core/style";
import { clockParts, SkyIcon, useNow } from "./WidgetFace";

/** Room beside the shape for the notch's curved shoulders. */
const EAR = 14;
/** Notch: a wide black piece hanging from the screen edge, empty in the middle. Island: a small pill floating below it. */
function shapeOf(mode: "notch" | "island", open: boolean, media: Media | null, weather: boolean) {
  if (mode === "notch") return open ? { w: 440, h: media ? (media.artist ? 122 : 116) : 70, top: 0 } : { w: 290, h: 32, top: 0 };
  return open ? { w: 320, h: (weather || !media ? 74 : 54) + (media ? (media.artist ? 80 : 64) : 0), top: 10 } : { w: media?.playing ? 230 : weather ? 138 : 84, h: 38, top: 10 };
}

const ICON = {
  prev: "M6 5h2v14H6zM19 5v14L9 12z", next: "M16 5h2v14h-2zM5 5v14l10-7z",
  play: "M7 4v16l13-8z", pause: "M6 4h4v16H6zM14 4h4v16h-4z", note: "M9 18a3 3 0 1 1-2-2.8V5l11-2v11a3 3 0 1 1-2-2.8V7L9 8.2z",
};
const Icon = ({ d }: { d: keyof typeof ICON }) => <svg viewBox="0 0 24 24" aria-hidden><path d={ICON[d]} fill="currentColor" /></svg>;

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

  const mode = info?.mode ?? "island";
  const shape = shapeOf(mode, open, media, !!info?.weather);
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
  const w = info.weather, ar = info.lang === "ar";
  const press = (k: "prev" | "toggle" | "next") => void island.press(k).then(() => setTimeout(ask, 300));
  const time = <b dir="ltr">{t.h}:{t.m}</b>;
  const sky = w && <span className="isl-sky"><SkyIcon sky={skyOf(w.code)} day={w.day} />{degrees(w.temp, info.fahrenheit)}</span>;
  const bars = media?.playing && <span className="isl-bars" aria-hidden><i /><i /><i /><i /></span>;
  const date = <span className="isl-date" dir="auto">{new Intl.DateTimeFormat(`${info.lang}-u-nu-latn`, { weekday: "long", day: "numeric", month: "long" }).format(now)}</span>;
  const day = <span className="isl-date" dir="auto">{new Intl.DateTimeFormat(`${info.lang}-u-nu-latn`, { weekday: "short", day: "numeric", month: "short" }).format(now)}</span>;
  const place = w && <div className="isl-place" dir="auto">{info.place}{w.days[0] && <> · <bdi dir="ltr">{degrees(w.days[0].max, info.fahrenheit)} / {degrees(w.days[0].min, info.fahrenheit)}</bdi></>}</div>;
  const song = media && (
    <div className="isl-media">
      <div className="isl-text"><strong dir="auto">{media.title}</strong>{media.artist && <small dir="auto">{media.artist}</small>}</div>
      <div className="isl-btns">
        <button aria-label="Previous" onClick={() => press("prev")}><Icon d="prev" /></button>
        <button aria-label={media.playing ? "Pause" : "Play"} onClick={() => press("toggle")}><Icon d={media.playing ? "pause" : "play"} /></button>
        <button aria-label="Next" onClick={() => press("next")}><Icon d="next" /></button>
      </div>
    </div>
  );
  const quiet = !w && !media && <div className="isl-place" dir="auto">{ar ? "ماكو شي مشتغل" : "Nothing playing"}</div>;
  return (
    <div className={`isl ${mode} ${open ? "open" : ""}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      style={{ ["--isl" as string]: rgba(info.look.color, info.look.opacity), color: info.look.text, width: shape.w, height: shape.h, marginTop: shape.top }}>
      <div className="isl-in" key={mode + open}>
        {!open && mode === "notch" && <><span className="isl-side">{time}</span><span className="isl-side end">{bars}{sky || (!bars && day)}</span></>}
        {!open && mode === "island" && <>{bars}{time}{media?.playing ? <span className="isl-song"><em dir="auto">{media.title}</em></span> : sky}</>}
        {open && mode === "notch" && <><div className="isl-col">{time}{date}</div><div className="isl-col end">{sky}{place}{quiet}</div>{song}</>}
        {open && mode === "island" && <><div className="isl-row">{time}{date}{sky}</div>{place}{quiet}{song}</>}
      </div>
    </div>
  );
}
