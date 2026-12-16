// The notch / floating island: time and weather, and the playing song with its buttons while the mouse is on it.
import { createContext, useContext, useEffect, useRef, useState, type WheelEvent } from "react";
import { degrees, inZone, skyOf } from "../core/widgets";
import { t as tr, type Lang } from "../core/i18n";
import { island, isTauri, showOf, type Art, type Keys, type IslandInfo, type IslandStatus, type IslandVolume, type Media, tuckDelay } from "../platform/island";
import { rgba } from "../core/style";
import { IslandGlass } from "./IslandGlass";
import { clockParts, SkyIcon, useNow } from "./WidgetFace";
import "./widgets.css"; // the island's .isl-* styles live here: imported directly, not by way of WidgetFace

/** Where the notch reads and sends everything. The real window uses the PC (platform/island); the Studio's preview
 *  passes sample readings and commands that do nothing, so the same component draws both without touching the PC. */
export type IslandApi = typeof island;
export const IslandApiCtx = createContext<IslandApi>(island);

/** Room beside the shape for the notch's curved shoulders. */
const EAR = 14;
/** Height of the song's seek row (see .isl-seek). */
const SEEK_H = 18;
/** Notch: a wide black piece hanging from the screen edge, empty in the middle. Island: a small pill floating below it. */
/** extra: height of the rows under the song while open (tools). wide: something extra shows while closed. */
function shapeOf(mode: "notch" | "island", open: boolean, media: Media | null, weather: boolean, cover: boolean, extra = 0, wide = 0) {
  if (mode === "notch") return open ? { w: 440, h: (media ? (cover ? 128 : media.artist ? 122 : 116) : 70) + extra, top: 0 } : { w: 290 + wide, h: 32, top: 0 };
  return open ? { w: 320, h: (weather || !media ? 74 : 54) + (media ? (cover ? 108 : media.artist ? 80 : 64) : 0) + extra, top: 10 } : { w: (media?.playing ? (cover ? 250 : 230) : weather ? 138 : 84) + wide, h: 38, top: 10 };
}

const TIMER_KEY = "desktop-studio.timer";
const left = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

const ICON = {
  prev: "M6 5h2v14H6zM19 5v14L9 12z", next: "M16 5h2v14h-2zM5 5v14l10-7z",
  play: "M7 4v16l13-8z", mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0h-2a4 4 0 0 1-8 0zM11 18h2v3h-2z",
  micOff: "M3.3 2 2 3.3l6 6V12a4 4 0 0 0 6 3.4l1.5 1.5A6 6 0 0 1 6 11H4a8 8 0 0 0 7 7.9V21h2v-2.1a8 8 0 0 0 3.9-1.6l3.8 3.8 1.3-1.3zM16 11V6a4 4 0 0 0-7.7-1.5L16 12.2q0-.6 0-1.2zm2 0q0 1-.3 2l1.6 1.6A8 8 0 0 0 20 11z",
  timer: "M9 1h6v2H9zm3 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 8.4-3.3 2-1-1.7 2.3-1.4V8h2z", stop: "M6 6h12v12H6z",
  bolt: "M13 2 4 14h6l-1 8 9-12h-6z", caps: "M12 3 3 12h5v5h8v-5h5zM8 19h8v2H8z", speaker: "M4 9h4l5-4v14l-5-4H4z",
  keyboard: "M2 6h20v12H2zm2 2v2h2V8zm3 0v2h2V8zm3 0v2h2V8zm3 0v2h2V8zm3 0v2h2V8zM4 11v2h2v-2zm3 0v2h2v-2zm3 0v2h2v-2zm3 0v2h2v-2zm3 0v2h2v-2zM7 14v2h10v-2z", pause: "M6 4h4v16H6zM14 4h4v16h-4z", note: "M9 18a3 3 0 1 1-2-2.8V5l11-2v11a3 3 0 1 1-2-2.8V7L9 8.2z",
};
const Icon = ({ d }: { d: keyof typeof ICON }) => <svg viewBox="0 0 24 24" aria-hidden><path d={ICON[d]} fill="currentColor" /></svg>;

/** Moves with the sound the PC is playing. Set directly on the elements: 30 times a second is too often for React. */
function Bars() {
  const api = useContext(IslandApiCtx);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const off = api.onLevels((v) => v.forEach((x, i) => { const el = box.current?.children[i] as HTMLElement | undefined; if (el) el.style.transform = `scaleY(${0.16 + 0.84 * x})`; }));
    let gone = false;
    void off.then(() => { if (!gone) return api.levels(true); }).catch(() => {});
    return () => { gone = true; void off.then((f) => f()); void api.levels(false); };
  }, [api]);
  return <span className="isl-bars" ref={box} aria-hidden><i /><i /><i /><i /></span>;
}

/** Speaker with as many sound waves as the volume is high; crossed out when muted. */
function Speaker({ level, muted }: { level: number; muted: boolean }) {
  const waves = muted || level === 0 ? 0 : level < 0.34 ? 1 : level < 0.67 ? 2 : 3;
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M3.5 9.2v5.6h3.8l4.9 4.2V5L7.3 9.2z" fill="currentColor" />
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <>
          <path d="M15.2 9.6a3.4 3.4 0 0 1 0 4.8" opacity={waves >= 1 ? 1 : 0.25} />
          <path d="M17.6 7.4a6.6 6.6 0 0 1 0 9.2" opacity={waves >= 2 ? 1 : 0.25} />
          <path d="M20 5.2a9.8 9.8 0 0 1 0 13.6" opacity={waves >= 3 ? 1 : 0.25} />
        </>}
      </g>
    </svg>
  );
}

/** The PC's volume: a thin line that grows thicker under the mouse, dragged or clicked anywhere along it. Changes go
 *  to Windows as you drag (one at a time, the newest wins), so it follows the finger without flooding. */
function VolumeRow({ vol, setVol, lang }: { vol: IslandVolume; setVol: (v: IslandVolume) => void; lang: Lang }) {
  const api = useContext(IslandApiCtx);
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const level = vol.muted ? 0 : vol.level;
  const at = (x: number) => { const r = track.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left) / r.width)); };
  const change = (l: number) => { const v = { level: Math.round(l * 100) / 100, muted: false }; setVol(v); sendVolume(v.level, api); };
  return (
    <div className={`isl-vol ${drag ? "drag" : ""} ${vol.muted ? "muted" : ""}`}>
      <button className="isl-vol-btn" aria-label={vol.muted ? tr("Unmute sound", undefined, lang) : tr("Mute sound", undefined, lang)}
        onClick={() => { const v = { ...vol, muted: !vol.muted }; setVol(v); void api.setVolume(null, v.muted); }}>
        <Speaker level={vol.level} muted={vol.muted} />
      </button>
      <div ref={track} className="isl-vol-track" dir="ltr" role="slider" tabIndex={0} aria-label={tr("Volume", undefined, lang)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}
        style={{ ["--v" as string]: `${level * 100}%` }}
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); change(at(e.clientX)); }}
        onPointerMove={(e) => { if (drag) change(at(e.clientX)); }}
        onPointerUp={() => setDrag(false)} onPointerCancel={() => setDrag(false)}
        onKeyDown={(e) => { const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.02 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.02 : 0; if (d) { e.preventDefault(); change(Math.min(1, Math.max(0, level + d))); } }}>
        <i className="fill" /><i className="knob" />
      </div>
      <bdi className="isl-vol-pct" dir="ltr">{Math.round(level * 100)}</bdi>
    </div>
  );
}
/** 3:07, or 1:02:07 for an hour or more. */
export function songTime(secs: number) {
  const s = Math.max(0, Math.floor(secs)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(x).padStart(2, "0")}`;
}

/** Where the song is: elapsed and total time at the ends of a thin solid line with a small upright handle (unlike the
 *  volume's glowing line and round knob). Dragged or clicked when the app allows it; the song moves on release. */
function SeekRow({ at, length, seekable, onSeek, lang }: { at: number; length: number; seekable: boolean; onSeek: (secs: number) => void; lang: Lang }) {
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? at;
  const part = length ? Math.min(1, Math.max(0, shown / length)) : 0;
  const pick = (x: number) => { const r = track.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left) / r.width)) * length; };
  return (
    <div className={`isl-seek ${seekable ? "can" : ""} ${drag !== null ? "drag" : ""}`} dir="ltr">
      <bdi className="isl-seek-time">{songTime(shown)}</bdi>
      <div ref={track} className="isl-seek-track" role="slider" tabIndex={seekable ? 0 : -1} aria-label={tr("Song position", undefined, lang)} aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(shown)} aria-valuetext={songTime(shown)} aria-disabled={!seekable}
        style={{ ["--p" as string]: `${part * 100}%` }}
        onPointerDown={(e) => { if (!seekable || e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag(pick(e.clientX)); }}
        onPointerMove={(e) => { if (drag !== null) setDrag(pick(e.clientX)); }}
        onPointerUp={() => { if (drag !== null) { onSeek(drag); setDrag(null); } }} onPointerCancel={() => setDrag(null)}
        onKeyDown={(e) => { if (!seekable) return; const d = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0; if (d) { e.preventDefault(); onSeek(Math.min(length, Math.max(0, at + d))); } }}>
        <i className="done" /><i className="hand" />
      </div>
      <bdi className="isl-seek-time end">{songTime(length)}</bdi>
    </div>
  );
}

let volBusy = false, volNext: number | null = null;
function sendVolume(level: number, api: IslandApi) {
  if (volBusy) { volNext = level; return; }
  volBusy = true;
  void api.setVolume(level).catch(() => {}).finally(() => { volBusy = false; if (volNext !== null) { const n = volNext; volNext = null; sendVolume(n, api); } });
}

/** One example state the Studio's preview asks for (the notch's own window never passes this). */
export interface IslandPreview { open: boolean; pop?: { kind: "lang"; lang: string } | { kind: "caps"; on: boolean } | { kind: "vol"; level: number; muted: boolean }; timerEnd?: number | null }

export function IslandView({ preview }: { preview?: IslandPreview } = {}) {
  const api = useContext(IslandApiCtx);
  const [info, setInfo] = useState<IslandInfo | null>(null);
  const [media, setMedia] = useState<Media | null>(null);
  const [openHere, setOpenHere] = useState(false);
  // In the preview, open or closed is the example's, not the mouse's.
  const open = preview ? preview.open : openHere;
  const setOpen = (v: boolean) => { if (!preview) setOpenHere(v); };
  const [hidden, setHidden] = useState(false);
  const [over, setOver] = useState(false); // an app window is under the notch: solid (glass would show the desktop), may tuck away
  const [tucked, setTucked] = useState(false);
  const [wake, setWake] = useState(0); // the mouse touched the top edge: come back, tuck again later if not used
  const [status, setStatus] = useState<IslandStatus | null>(null);
  const [timerEnd, setTimerEnd] = useState<number | null>(() => { if (preview) return preview.timerEnd ?? null; const v = Number(localStorage.getItem(TIMER_KEY)); return v > Date.now() ? v : null; });
  const [ring, setRing] = useState(false); // the timer just ended
  const [plugFlash, setPlugFlash] = useState(false);
  // A moment in the closed notch when the keyboard language, Caps Lock or the volume changes.
  type Pop = { kind: "lang"; lang: string } | { kind: "caps"; on: boolean } | { kind: "vol"; level: number; muted: boolean };
  const [popHere, setPop] = useState<(Pop & { n: number }) | null>(null);
  const pop = preview ? (preview.pop ? { ...preview.pop, n: 1 } : null) : popHere;
  const popTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flash = (p: Pop) => { clearTimeout(popTimer.current); setPop((o) => ({ ...p, n: (o?.n ?? 0) + 1 })); popTimer.current = setTimeout(() => setPop(null), 1500); };
  const [vol, setVol] = useState<IslandVolume | null>(null);
  const volHeld = useRef(0); // just changed here: the next reads may still show the old value
  const now = useNow(timerEnd !== null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!preview) document.documentElement.classList.add("desktop-view");
    const offs = [api.onInfo(setInfo), api.onHidden(setHidden), api.onOver(setOver), api.onLeave(() => setOpen(false))];
    void api.info().then(setInfo);
    return () => offs.forEach((o) => void o.then((f) => f()));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount (the preview remounts it for a new example)
  }, []);

  // Tucked away after some quiet time: over apps after a few seconds, on the desktop after the delay the user picked.
  // The mouse at the top edge brings it back (a thin strip stays). Never while it is open, ringing, timing or showing news.
  const busy = open || ring || !!timerEnd || !!pop;
  const hideAfter = info ? tuckDelay({ busy, over, autoHide: info.autoHide, deskHide: info.deskHide }) : 0;
  useEffect(() => {
    setTucked(false);
    if (!hideAfter) return;
    const id = setTimeout(() => setTucked(true), hideAfter);
    return () => clearTimeout(id);
  }, [hideAfter, wake]);
  const show = info ? showOf(info.look) : null;
  const wantStatus = !!show && (show.battery || show.privacy);
  const askStatus = () => void api.status(!!show?.battery, !!show?.privacy).then((v) => setStatus((old) => {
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
    const t = setTimeout(() => { startTimer(null); setRing(true); }, Math.max(0, timerEnd - Date.now()));
    return () => clearTimeout(t);
  }, [timerEnd]);
  // "Time's up" shows for 15 s (a new timer ends it sooner).
  useEffect(() => { if (!ring) return; const t = setTimeout(() => setRing(false), 15000); return () => clearTimeout(t); }, [ring]);
  // The volume is read while it is open (it also changes from the keyboard's volume keys and the taskbar).
  const setVolHere = (v: IslandVolume) => { volHeld.current = Date.now(); setVol(v); };
  useEffect(() => {
    if (!open || hidden) return;
    const get = () => { if (Date.now() - volHeld.current > 1200) void api.volume().then(setVol).catch(() => {}); };
    get();
    const t = setInterval(get, 700);
    return () => clearInterval(t);
  }, [open, hidden, api]);
  // Keyboard language, Caps Lock and the volume: one light Rust thread watches them and says when one changes; the
  // closed notch shows a moment. A volume change made here (slider, wheel) is not shown again.
  const wantKeys = !!show?.keys, wantVol = !!show?.volumePop;
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (hidden || (!wantKeys && !wantVol)) return;
    let last: Keys | null = null, lastVol: IslandVolume | null = null;
    // The language each window had when last seen. Switching with Win+Space or Alt+Shift moves the focus to Windows'
    // language list for a moment, so the change arrives with another window: still shown, unless that window simply
    // had this language before (moving between apps when each app keeps its own language).
    const byWin = new Map<number, string>();
    const seen = (k: Keys) => {
      const before = k.win === last?.win ? last?.lang : byWin.get(k.win ?? 0);
      if (wantKeys && last && k.lang && last.lang && k.lang !== last.lang && k.lang !== before) flash({ kind: "lang", lang: k.lang });
      else if (wantKeys && last && k.caps !== last.caps) flash({ kind: "caps", on: k.caps });
      if (k.lang) byWin.set(k.win ?? 0, k.lang);
      last = { lang: k.lang || last?.lang || "", caps: k.caps, win: k.win };
    };
    const heard = (vol: IslandVolume) => {
      const moved = lastVol && (Math.abs(vol.level - lastVol.level) > 0.004 || vol.muted !== lastVol.muted);
      if (wantVol && moved && !openRef.current && Date.now() - volHeld.current > 1200) flash({ kind: "vol", level: vol.level, muted: vol.muted });
      lastVol = vol;
    };
    const offs = [api.onKeys(seen), api.onVolume(heard)];
    let stop = false;
    if (isTauri()) void api.keysWatch(true, wantVol);
    else {
      // Browser preview: sample readings from the address.
      const get = () => { if (stop) return; void api.keys().then(seen).catch(() => {}); if (wantVol) void api.volume().then((x) => x && heard(x)).catch(() => {}); };
      get();
      const t = setInterval(get, 250);
      return () => { stop = true; clearInterval(t); offs.forEach((o) => void o.then((f) => f())); };
    }
    return () => { stop = true; void api.keysWatch(false); offs.forEach((o) => void o.then((f) => f())); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, wantKeys, wantVol]);
  useEffect(() => () => clearTimeout(popTimer.current), []);
  // When the song's position was read, so it moves on between readings (and a seek shows at once).
  const mediaAt = useRef(0);
  const seekHeld = useRef<{ secs: number; at: number } | null>(null);
  const ask = () => void api.media().then((m) => { mediaAt.current = Date.now(); setMedia(m); }).catch(() => setMedia(null));
  const [, tick] = useState(0);
  const moving = open && !!media?.playing && (media?.duration ?? 0) > 0;
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [moving]);
  useEffect(() => {
    if (hidden) return; // a game is running: no polling
    ask();
    const t = setInterval(ask, open ? 1000 : 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ask reads through api, fixed per mount
  }, [hidden, open]);

  // The cover often arrives a moment after the title, so it is asked for again. It is shown only for its own song.
  const [art, setArt] = useState<Art | null>(null);
  const track = media ? `${media.title}
${media.artist}` : "";
  useEffect(() => {
    if (!track || hidden) return;
    let stop = false;
    const get = () => void api.art().then((a) => { if (!stop) setArt((old) => (a && a.url === old?.url && a.title === old.title && a.artist === old.artist ? old : a)); }).catch(() => {});
    get();
    const ts = [1000, 3000, 8000].map((t) => setTimeout(get, t));
    return () => { stop = true; ts.forEach(clearTimeout); };
  }, [track, hidden, api]);
  const coverUrl = art && media && art.title === media.title && art.artist === media.artist ? art.url : null;

  const mode = info?.mode ?? "island";
  const timerOn = !!show?.timer;
  const bat = show?.battery ? status?.battery ?? null : null;
  const mic = show?.privacy ? status?.mic ?? [] : [], cam = show?.privacy ? status?.camera ?? [] : [];
  const micKnown = !!show?.privacy && status?.micMuted !== null && status?.micMuted !== undefined;
  // While closed, one small thing at most: the timer, low or charging battery.
  const batAlert = bat && ((bat.percent <= 20 && !bat.plugged) || plugFlash) ? bat : null;
  const badge = ring ? "ring" : pop ? "pop" : timerEnd ? "timer" : batAlert ? "battery" : null;
  const charging = !!plugFlash && !!bat?.plugged; // just plugged in: a green sweep across the notch
  // Asked for: the charge stays in the closed notch too (the badge above takes its place while it shows).
  const batKeep = !open && !badge && !!show?.batteryAlways && bat ? bat : null;
  const tools = timerOn || micKnown || !!bat;
  // The notch's grid puts an 8 px gap before the row, the island's column does not: measured row height.
  const extra = (open && tools ? (mode === "notch" ? 46 : 40) : 0) + (open && vol ? 34 : 0) + (open && media && media.duration > 0 ? (mode === "notch" ? SEEK_H + 8 : SEEK_H + 6) : 0);
  // Closed notch, something playing: its title in the middle, as the island shows it (the notch grows to make room).
  const notchSong = mode === "notch" && !open && !badge && !!media?.playing && !!media.title;
  const shape = shapeOf(mode, open, media, !!info?.weather, !!coverUrl, extra, (badge ? 64 : batKeep ? 62 : 0) + (notchSong ? 150 : 0));
  // The window is cut to the shape (clicks beside it reach the desktop): wider before the animation, tight again after it.
  const win = useRef({ w: 0, h: 0 });
  const hasInfo = !!info;
  useEffect(() => {
    if (!hasInfo) return;
    // Tucked: the window itself shrinks to a thin see-through strip, so nothing of the notch can stay on screen.
    const need = { w: shape.w + EAR * 2, h: tucked ? 4 : shape.h + shape.top + 2 };
    const set = (w: number, h: number) => { win.current = { w, h }; void api.size(w, h); };
    clearTimeout(timer.current);
    set(Math.max(need.w, win.current.w), Math.max(need.h, win.current.h));
    timer.current = setTimeout(() => set(need.w, need.h), 420);
    return () => clearTimeout(timer.current);
  }, [hasInfo, shape.w, shape.h, shape.top, tucked, api]);
  useEffect(() => { if (hidden) setOpen(false); }, [hidden]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!info) return null;
  const here = inZone(now, info.tz); // the picked clock's city, else this PC's time
  const t = clockParts(here, info.hour12);
  const w = info.weather;
  const press = (k: "prev" | "toggle" | "next") => void api.press(k).then(() => setTimeout(ask, 300));
  const time = <b dir="ltr">{t.h}:{t.m}</b>;
  const sky = w && <span className="isl-sky"><SkyIcon sky={skyOf(w.code)} day={w.day} />{degrees(w.temp, info.fahrenheit)}</span>;
  const bars = media?.playing && !hidden && <Bars />;
  const date = <span className="isl-date" dir="auto">{new Intl.DateTimeFormat(`${info.lang}-u-nu-latn`, { weekday: "long", day: "numeric", month: "long" }).format(here)}</span>;
  const day = <span className="isl-date" dir="auto">{new Intl.DateTimeFormat(`${info.lang}-u-nu-latn`, { weekday: "short", day: "numeric", month: "short" }).format(here)}</span>;
  const place = w && <div className="isl-place" dir="auto">{info.place}{w.days[0] && <> · <bdi dir="ltr">{degrees(w.days[0].max, info.fahrenheit)} / {degrees(w.days[0].min, info.fahrenheit)}</bdi></>}</div>;
  const cover = coverUrl && <img className="isl-art" src={coverUrl} alt="" draggable={false} onError={() => setArt(null)} />;
  const song = media && (
    <div className={`isl-media ${cover ? "with-art" : ""}`}>
      {cover}
      <div className="isl-text"><strong dir="auto">{media.title}</strong>{media.artist && <small dir="auto">{media.artist}</small>}</div>
      {(cover || mode === "notch") && bars}
      <div className="isl-btns">
        <button aria-label={tr("Previous", undefined, info.lang)} onClick={() => press("prev")}><Icon d="prev" /></button>
        <button aria-label={media.playing ? tr("Pause", undefined, info.lang) : tr("Play", undefined, info.lang)} onClick={() => press("toggle")}><Icon d={media.playing ? "pause" : "play"} /></button>
        <button aria-label={tr("Next", undefined, info.lang)} onClick={() => press("next")}><Icon d="next" /></button>
      </div>
    </div>
  );
  const dots = (mic.length > 0 || cam.length > 0) && <span className="isl-dots" title={[...mic.map((a) => `${tr("Microphone", undefined, info.lang)}: ${a}`), ...cam.map((a) => `${tr("Camera", undefined, info.lang)}: ${a}`)].join("\n")}>{mic.length > 0 && <i className="mic" />}{cam.length > 0 && <i className="cam" />}</span>;
  const popEl = pop && (pop.kind === "lang" ? <span className="isl-badge key" key={pop.n}><Icon d="keyboard" /><b dir="auto">{pop.lang === "ar" ? "ع" : pop.lang.toUpperCase()}</b></span>
    : pop.kind === "caps" ? <span className={`isl-badge caps ${pop.on ? "on" : ""}`} key={pop.n}><Icon d="caps" /><b>{pop.on ? "CAPS" : "caps"}</b></span>
    : <span className={`isl-badge vol ${pop.muted ? "muted" : ""}`} key={pop.n}><Icon d="speaker" /><i style={{ ["--v" as string]: `${pop.muted ? 0 : Math.round(pop.level * 100)}%` }} /></span>);
  const badgeEl = badge === "pop" ? popEl : badge === "ring" ? <span className="isl-badge ring"><Icon d="timer" />{tr("Time's up", undefined, info.lang)}</span>
    : badge === "timer" ? <span className="isl-badge"><Icon d="timer" /><bdi dir="ltr">{left(timerEnd! - now.getTime())}</bdi></span>
    : badge === "battery" ? <span className={`isl-badge ${batAlert!.plugged ? "charge" : "low"}`}>{batAlert!.plugged && <Icon d="bolt" />}<bdi dir="ltr">{batAlert!.percent}%</bdi></span> : null;
  const batView = (b: NonNullable<typeof bat>) => <span className={`isl-bat ${b.percent <= 20 && !b.plugged ? "low" : ""}`} title={b.plugged ? tr("Charging", undefined, info.lang) : ""}><i style={{ ["--p" as string]: `${b.percent}%` }} />{b.plugged && <Icon d="bolt" />}<bdi dir="ltr">{b.percent}%</bdi></span>;
  const toolRow = open && tools && (
    <div className="isl-tools">
      {bat && batView(bat)}
      {micKnown && <button className={`isl-tool ${status!.micMuted ? "off" : ""} ${mic.length ? "live" : ""}`} title={mic.length ? mic.join(", ") : ""}
        aria-label={status!.micMuted ? tr("Unmute microphone", undefined, info.lang) : tr("Mute microphone", undefined, info.lang)}
        onClick={() => void api.micMute(!status!.micMuted).then(() => askStatus())}><Icon d={status!.micMuted ? "micOff" : "mic"} /></button>}
      {timerOn && (timerEnd
        ? <button className="isl-tool wide" aria-label={tr("Stop timer", undefined, info.lang)} onClick={() => startTimer(null)}><Icon d="stop" /><bdi dir="ltr">{left(timerEnd - now.getTime())}</bdi></button>
        : <span className="isl-timers"><Icon d="timer" />{[5, 15, 25].map((m) => <button key={m} className="isl-tool" onClick={() => startTimer(m)}><bdi dir="ltr">{m}</bdi></button>)}</span>)}
    </div>
  );
  const volRow = open && vol && <VolumeRow vol={vol} setVol={setVolHere} lang={info.lang} />;
  // The song's position: as last read plus the time since while playing; right after a seek, the new point (the app
  // reports it a moment later).
  const sincePlay = (from: number) => (media?.playing ? (Date.now() - from) / 1000 : 0);
  const held = seekHeld.current && Date.now() - seekHeld.current.at < 2500 ? seekHeld.current : null;
  const songAt = media ? Math.min(media.duration, held ? held.secs + sincePlay(held.at) : media.position + sincePlay(mediaAt.current)) : 0;
  const seek = (secs: number) => { seekHeld.current = { secs, at: Date.now() }; tick((n) => n + 1); void api.seek(secs).then(() => setTimeout(ask, 400)).catch(() => {}); };
  const seekRow = open && media && media.duration > 0 && <SeekRow at={songAt} length={media.duration} seekable={media.seekable} onSeek={seek} lang={info.lang} />;
  // The mouse wheel over the open notch / island turns the sound up or down.
  const onWheel = (e: WheelEvent) => { if (!open || !vol) return; const l = Math.min(1, Math.max(0, (vol.muted ? 0 : vol.level) - Math.sign(e.deltaY) * 0.02)); setVolHere({ level: l, muted: false }); sendVolume(l, api); };
  const glass = info.look.glass && !over;
  const clear = !!info.look.clear && !over; // over an app, no background would lose the text: solid instead // over an app, glass would show the desktop behind it: solid instead
  const quiet = !w && !media && <div className="isl-place" dir="auto">{tr("Nothing playing", undefined, info.lang)}</div>;
  return (<>
    {tucked && <div className="isl-reveal" onMouseEnter={() => setWake((n) => n + 1)} />}
    <div className={`isl ${mode} ${open ? "open" : ""} ${glass ? "glass" : ""} ${clear ? "clear" : ""} ${ring ? "ringing" : ""} ${tucked ? "tucked" : ""} ${charging ? "charging" : ""}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onWheel={onWheel}
      // Glass over an app turns solid: its colour then covers fully (its own opacity is only the tint strength).
      style={{ ["--isl" as string]: clear ? "transparent" : rgba(info.look.color, (info.look.glass || info.look.clear) && !glass ? 1 : info.look.opacity), ["--t" as string]: glass ? info.look.opacity : 1, ["--top" as string]: `${-shape.top}px`, color: info.look.text, width: shape.w, height: shape.h, marginTop: shape.top }}>
      {mode === "island" && <i className="isl-gap" aria-hidden />}
      {glass && <IslandGlass backdrop={info.backdrop ?? null} />}
      {charging && <span className="isl-charge" aria-hidden />}
      <div className="isl-in" key={mode + open}>
        {!open && mode === "notch" && <><span className="isl-side">{dots}{time}</span>{notchSong && <span className="isl-song mid"><em dir="auto">{media!.title}</em></span>}<span className="isl-side end">{badgeEl}{batKeep && batView(batKeep)}{bars}{bars && cover}{!badgeEl && (sky || (!bars && day))}</span></>}
        {!open && mode === "island" && <>{dots}{media?.playing && cover}{time}{batKeep && batView(batKeep)}{badgeEl ?? (media?.playing ? <span className="isl-song"><em dir="auto">{media.title}</em></span> : sky)}{bars}</>}
        {open && mode === "notch" && <><div className="isl-col">{time}{date}</div><div className="isl-col end">{sky}{place}{quiet}</div>{song}{seekRow}{volRow}{toolRow}</>}
        {open && mode === "island" && <><div className="isl-row">{dots}{time}{date}{sky}</div>{place}{quiet}{song}{seekRow}{volRow}{toolRow}</>}
      </div>
    </div>
  </>);
}
