// The notch / floating island: time and weather, and the playing song with its buttons while the mouse is on it.
import { useEffect, useRef, useState } from "react";
import { degrees, skyOf } from "../core/widgets";
import { t as tr } from "../core/i18n";
import { island, showOf, type Art, type IslandInfo, type IslandStatus, type Media } from "../platform/island";
import { hhmm, nextPrayer } from "../core/prayer";
import { rgba } from "../core/style";
import { IslandGlass } from "./IslandGlass";
import { clockParts, SkyIcon, useNow } from "./WidgetFace";

/** Room beside the shape for the notch's curved shoulders. */
const EAR = 14;
/** Notch: a wide black piece hanging from the screen edge, empty in the middle. Island: a small pill floating below it. */
/** extra: height of the rows under the song while open (prayer times, tools). wide: something extra shows while closed. */
function shapeOf(mode: "notch" | "island", open: boolean, media: Media | null, weather: boolean, cover: boolean, extra = 0, wide = 0) {
  if (mode === "notch") return open ? { w: 440, h: (media ? (cover ? 128 : media.artist ? 122 : 116) : 70) + extra, top: 0 } : { w: 290 + wide, h: 32, top: 0 };
  return open ? { w: 320, h: (weather || !media ? 74 : 54) + (media ? (cover ? 108 : media.artist ? 80 : 64) : 0) + extra, top: 10 } : { w: (media?.playing ? (cover ? 250 : 230) : weather ? 138 : 84) + wide, h: 38, top: 10 };
}

const PRAYER_LABEL = { fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" } as const;
const TIMER_KEY = "desktop-studio.timer";
const left = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

const ICON = {
  prev: "M6 5h2v14H6zM19 5v14L9 12z", next: "M16 5h2v14h-2zM5 5v14l10-7z",
  play: "M7 4v16l13-8z", mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0h-2a4 4 0 0 1-8 0zM11 18h2v3h-2z",
  micOff: "M3.3 2 2 3.3l6 6V12a4 4 0 0 0 6 3.4l1.5 1.5A6 6 0 0 1 6 11H4a8 8 0 0 0 7 7.9V21h2v-2.1a8 8 0 0 0 3.9-1.6l3.8 3.8 1.3-1.3zM16 11V6a4 4 0 0 0-7.7-1.5L16 12.2q0-.6 0-1.2zm2 0q0 1-.3 2l1.6 1.6A8 8 0 0 0 20 11z",
  timer: "M9 1h6v2H9zm3 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 8.4-3.3 2-1-1.7 2.3-1.4V8h2z", stop: "M6 6h12v12H6z",
  bolt: "M13 2 4 14h6l-1 8 9-12h-6z", pause: "M6 4h4v16H6zM14 4h4v16h-4z", note: "M9 18a3 3 0 1 1-2-2.8V5l11-2v11a3 3 0 1 1-2-2.8V7L9 8.2z",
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
  const [status, setStatus] = useState<IslandStatus | null>(null);
  const [timerEnd, setTimerEnd] = useState<number | null>(() => { const v = Number(localStorage.getItem(TIMER_KEY)); return v > Date.now() ? v : null; });
  const [ring, setRing] = useState(false); // the timer just ended
  const [plugFlash, setPlugFlash] = useState(false);
  const now = useNow(timerEnd !== null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    document.documentElement.classList.add("desktop-view");
    const offs = [island.onInfo(setInfo), island.onHidden(setHidden)];
    void island.info().then(setInfo);
    return () => offs.forEach((o) => void o.then((f) => f()));
  }, []);

  const show = info ? showOf(info.look) : null;
  const wantStatus = !!show && (show.battery || show.privacy);
  const askStatus = () => void island.status(!!show?.battery, !!show?.privacy).then((v) => setStatus((old) => {
    if (v.battery?.plugged && old?.battery && !old.battery.plugged) { setPlugFlash(true); setTimeout(() => setPlugFlash(false), 4000); }
    return v;
  })).catch(() => {});
  useEffect(() => {
    if (hidden || !wantStatus) { if (!wantStatus) setStatus(null); return; }
    askStatus();
    const t = setInterval(askStatus, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, wantStatus, show?.battery, show?.privacy]);
  // Timer: the end time is kept, so it survives the island being rebuilt.
  const startTimer = (min: number | null) => {
    const end = min ? Date.now() + min * 60000 : null;
    setTimerEnd(end); setRing(false);
    if (end) localStorage.setItem(TIMER_KEY, String(end)); else localStorage.removeItem(TIMER_KEY);
  };
  useEffect(() => {
    if (timerEnd === null) return;
    const t = setTimeout(() => { startTimer(null); setRing(true); setTimeout(() => setRing(false), 15000); }, Math.max(0, timerEnd - Date.now()));
    return () => clearTimeout(t);
  }, [timerEnd]);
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
  const pray = show?.prayer && info?.coords ? nextPrayer(now, info.coords.lat, info.coords.lon, info.look.prayerMethod ?? "mwl") : null;
  const timerOn = !!show?.timer;
  const bat = show?.battery ? status?.battery ?? null : null;
  const mic = show?.privacy ? status?.mic ?? [] : [], cam = show?.privacy ? status?.camera ?? [] : [];
  const micKnown = !!show?.privacy && status?.micMuted !== null && status?.micMuted !== undefined;
  // While closed, one small thing at most: the timer, a prayer that is near, low or charging battery.
  const soon = pray && ((pray.next && pray.next.inMinutes <= 15) || pray.now) ? pray : null;
  const batAlert = bat && ((bat.percent <= 20 && !bat.plugged) || plugFlash) ? bat : null;
  const badge = ring ? "ring" : timerEnd ? "timer" : soon ? "prayer" : batAlert ? "battery" : null;
  const tools = timerOn || micKnown || !!bat;
  const extra = (open && pray && pray.today.length ? 34 : 0) + (open && tools ? 40 : 0);
  const shape = shapeOf(mode, open, media, !!info?.weather, !!coverUrl, extra, badge ? 64 : 0);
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
  const dots = (mic.length > 0 || cam.length > 0) && <span className="isl-dots" title={[...mic.map((a) => `${tr("Microphone", undefined, info.lang)}: ${a}`), ...cam.map((a) => `${tr("Camera", undefined, info.lang)}: ${a}`)].join("\n")}>{mic.length > 0 && <i className="mic" />}{cam.length > 0 && <i className="cam" />}</span>;
  const pname = (p: keyof typeof PRAYER_LABEL) => tr(PRAYER_LABEL[p], undefined, info.lang);
  const badgeEl = badge === "ring" ? <span className="isl-badge ring"><Icon d="timer" />{tr("Time's up", undefined, info.lang)}</span>
    : badge === "timer" ? <span className="isl-badge"><Icon d="timer" /><bdi dir="ltr">{left(timerEnd! - now.getTime())}</bdi></span>
    : badge === "prayer" ? <span className="isl-badge pray">{soon!.now ? pname(soon!.now.name) : <>{pname(soon!.next!.name)} <bdi dir="ltr">{soon!.next!.inMinutes}m</bdi></>}</span>
    : badge === "battery" ? <span className={`isl-badge ${batAlert!.plugged ? "charge" : "low"}`}>{batAlert!.plugged && <Icon d="bolt" />}<bdi dir="ltr">{batAlert!.percent}%</bdi></span> : null;
  const prayRow = open && pray && pray.today.length > 0 && (
    <div className="isl-pray">
      {pray.today.map((p) => <span key={p.name} className={pray.next?.name === p.name && pray.next.at < 1440 ? "next" : pray.now?.name === p.name ? "now" : ""}><small>{pname(p.name)}</small><bdi dir="ltr">{hhmm(p.at, info.hour12)}</bdi></span>)}
    </div>
  );
  const toolRow = open && tools && (
    <div className="isl-tools">
      {bat && <span className={`isl-bat ${bat.percent <= 20 && !bat.plugged ? "low" : ""}`} title={bat.plugged ? tr("Charging", undefined, info.lang) : ""}><i style={{ ["--p" as string]: `${bat.percent}%` }} />{bat.plugged && <Icon d="bolt" />}<bdi dir="ltr">{bat.percent}%</bdi></span>}
      {micKnown && <button className={`isl-tool ${status!.micMuted ? "off" : ""} ${mic.length ? "live" : ""}`} title={mic.length ? mic.join(", ") : ""}
        aria-label={status!.micMuted ? tr("Unmute microphone", undefined, info.lang) : tr("Mute microphone", undefined, info.lang)}
        onClick={() => void island.micMute(!status!.micMuted).then(() => askStatus())}><Icon d={status!.micMuted ? "micOff" : "mic"} /></button>}
      {timerOn && (timerEnd
        ? <button className="isl-tool wide" aria-label={tr("Stop timer", undefined, info.lang)} onClick={() => startTimer(null)}><Icon d="stop" /><bdi dir="ltr">{left(timerEnd - now.getTime())}</bdi></button>
        : <span className="isl-timers"><Icon d="timer" />{[5, 15, 25].map((m) => <button key={m} className="isl-tool" onClick={() => startTimer(m)}><bdi dir="ltr">{m}</bdi></button>)}</span>)}
    </div>
  );
  const quiet = !w && !media && <div className="isl-place" dir="auto">{tr("Nothing playing", undefined, info.lang)}</div>;
  return (
    <div className={`isl ${mode} ${open ? "open" : ""} ${info.look.glass ? "glass" : ""} ${ring ? "ringing" : ""}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      style={{ ["--isl" as string]: rgba(info.look.color, info.look.opacity), ["--top" as string]: `${-shape.top}px`, color: info.look.text, width: shape.w, height: shape.h, marginTop: shape.top }}>
      {info.look.glass && <IslandGlass backdrop={info.backdrop ?? null} />}
      <div className="isl-in" key={mode + open}>
        {!open && mode === "notch" && <><span className="isl-side">{dots}{time}</span><span className="isl-side end">{badgeEl}{bars}{bars && cover}{!badgeEl && (sky || (!bars && day))}</span></>}
        {!open && mode === "island" && <>{dots}{media?.playing && cover}{time}{badgeEl ?? (media?.playing ? <span className="isl-song"><em dir="auto">{media.title}</em></span> : sky)}{bars}</>}
        {open && mode === "notch" && <><div className="isl-col">{time}{date}</div><div className="isl-col end">{sky}{place}{quiet}</div>{song}{prayRow}{toolRow}</>}
        {open && mode === "island" && <><div className="isl-row">{dots}{time}{date}{sky}</div>{place}{quiet}{song}{prayRow}{toolRow}</>}
      </div>
    </div>
  );
}
