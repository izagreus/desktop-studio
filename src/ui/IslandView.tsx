// The notch / floating island: time and weather, and the playing song with its buttons while the mouse is on it.
import { useEffect, useRef, useState } from "react";
import { degrees, skyOf } from "../core/widgets";
import { island, type IslandInfo, type Media } from "../platform/island";
import { rgba } from "../core/style";
import { clockParts, SkyIcon, useNow } from "./WidgetFace";

const SMALL = { w: 220, h: 34 };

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

  // The window grows first and shrinks last, so the animation is never cut off.
  const big = { w: 340, h: media ? 132 : 72 };
  useEffect(() => {
    clearTimeout(timer.current);
    if (open) void island.size(big.w, big.h);
    else timer.current = setTimeout(() => void island.size(SMALL.w, SMALL.h), 220);
    return () => clearTimeout(timer.current);
  }, [open, big.h]);
  useEffect(() => { if (hidden) setOpen(false); }, [hidden]);

  if (!info) return null;
  const t = clockParts(now, info.hour12);
  const w = info.weather, sky = w && <SkyIcon sky={skyOf(w.code)} day={w.day} />;
  const press = (k: "prev" | "toggle" | "next") => void island.press(k).then(() => setTimeout(ask, 300));
  const ar = info.lang === "ar";
  return (
    <div className={`isl ${info.mode} ${open ? "open" : ""}`} style={{ background: rgba(info.look.color, info.look.opacity), color: info.look.text, width: open ? big.w : SMALL.w, height: open ? big.h : SMALL.h }}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <div className="isl-row">
        <b dir="ltr">{t.h}:{t.m}</b>
        {open && <span className="isl-date" dir="auto">{new Intl.DateTimeFormat(`${info.lang}-u-nu-latn`, { weekday: "long", day: "numeric", month: "long" }).format(now)}</span>}
        {!open && media?.playing && <span className="isl-song"><Icon d="note" /><em dir="auto">{media.title}</em></span>}
        {w && <span className="isl-sky">{sky}{degrees(w.temp, info.fahrenheit)}</span>}
      </div>
      {open && w && <div className="isl-place" dir="auto">{info.place}{w.days[0] && <> · <bdi dir="ltr">{degrees(w.days[0].max, info.fahrenheit)} / {degrees(w.days[0].min, info.fahrenheit)}</bdi></>}</div>}
      {open && !w && !media && <div className="isl-place" dir="auto">{ar ? "ماكو شي مشتغل" : "Nothing playing"}</div>}
      {open && media && (
        <div className="isl-media">
          <div className="isl-text"><strong dir="auto">{media.title}</strong><small dir="auto">{media.artist}</small></div>
          <button aria-label="Previous" onClick={() => press("prev")}><Icon d="prev" /></button>
          <button aria-label={media.playing ? "Pause" : "Play"} onClick={() => press("toggle")}><Icon d={media.playing ? "pause" : "play"} /></button>
          <button aria-label="Next" onClick={() => press("next")}><Icon d="next" /></button>
        </div>
      )}
    </div>
  );
}
