// What a widget looks like. The same component draws the preview in the app and the real one on the desktop: all
// sizes are relative to the box (container units), so both match.
import { useEffect, useState } from "react";
import { getLang, t as tr } from "../core/i18n";
import { ErrorBoundary } from "./ErrorBoundary";
import { degrees, hijriDate, inZone, monthGrid, skyOf, skyText, timeInWords, type Sky, type Weather, type Widget } from "../core/widgets";
import { FolderFace } from "./FolderFace";
import { NoteFace } from "./NoteFace";
import { SpecsFace } from "./SpecsFace";
import { MixerFace } from "./MixerFace";
import { UsageFace } from "./UsageFace";
import "./widgets.css";

/** The current time, re-rendered on every full second or minute. `paused` is asked before a per-second update. */
export function useNow(seconds: boolean, paused?: () => boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const step = seconds ? 1000 : 60000;
    const plan = () => { t = setTimeout(() => { if (!paused?.()) setNow(new Date()); plan(); }, step - (Date.now() % step) + 15); };
    setNow(new Date());
    plan();
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds]);
  return now;
}

const two = (n: number) => String(n).padStart(2, "0");
export function clockParts(d: Date, hour12?: boolean) {
  const h = d.getHours();
  return { h: hour12 ? String(h % 12 || 12) : two(h), m: two(d.getMinutes()), s: two(d.getSeconds()), pm: h >= 12 };
}

function Analog({ now, w }: { now: Date; w: Widget }) {
  const s = now.getSeconds(), m = now.getMinutes() + s / 60, h = (now.getHours() % 12) + m / 60;
  const bare = w.face === "minimal";
  const hand = (deg: number, len: number, width: number, color = "currentColor") =>
    <line x1="50" y1="50" x2="50" y2={50 - len} stroke={color} strokeWidth={width} strokeLinecap="round" transform={`rotate(${deg} 50 50)`} />;
  return (
    <svg className="w-analog" viewBox="0 0 100 100" aria-hidden>
      {!bare && <circle cx="50" cy="50" r="47" fill="rgba(0,0,0,.18)" stroke="rgba(255,255,255,.35)" strokeWidth="1" />}
      {Array.from({ length: 12 }, (_, i) => bare
        ? i % 3 === 0 && <circle key={i} cx="50" cy="7" r="1.8" fill="currentColor" opacity=".7" transform={`rotate(${i * 30} 50 50)`} />
        : <line key={i} x1="50" y1="6.5" x2="50" y2={i % 3 ? 10 : 12} stroke="currentColor" strokeWidth={i % 3 ? 1 : 2} opacity={i % 3 ? 0.55 : 0.9} transform={`rotate(${i * 30} 50 50)`} />)}
      {!bare && [12, 3, 6, 9].map((n, i) => <text key={n} x={[50, 80, 50, 20][i]} y={[24.5, 54, 83.5, 54][i]} textAnchor="middle" fontSize="11" fontWeight="600" fill="currentColor">{n}</text>)}
      {hand(h * 30, 24, 4)}
      {hand(m * 6, 36, 2.6)}
      {w.seconds && hand(s * 6, 39, 1, w.color)}
      <circle cx="50" cy="50" r="2.8" fill={w.color} />
    </svg>
  );
}

function Clock({ w, now: here }: { w: Widget; now: Date }) {
  const now = inZone(here, w.zone?.tz);
  const city = w.zone && <small className="w-zone" dir="auto">{w.zone.name}</small>;
  if (w.face === "analog" || w.face === "minimal") return w.zone ? <div className="w-analog-zone"><Analog now={now} w={w} />{city}</div> : <Analog now={now} w={w} />;
  if (w.face === "words") {
    const [a, b] = timeInWords(now, w.lang);
    return <div className="w-words" dir={w.lang === "ar" ? "rtl" : "ltr"}>{w.lang === "en" && now.getMinutes() >= 5 ? <><span>{a}</span><b>{b}</b></> : <><b>{a}</b>{b && <span>{b}</span>}</>}{city}</div>;
  }
  const t = clockParts(now, w.hour12);
  const half = w.hour12 ? (w.lang === "ar" ? (t.pm ? "م" : "ص") : w.lang === "zh" ? (t.pm ? "下午" : "上午") : t.pm ? "PM" : "AM") : null;
  if (w.face === "flip") {
    return (
      <div className={`w-flip ${w.seconds ? "three" : ""}`} dir="ltr">
        {[t.h, t.m, ...(w.seconds ? [t.s] : [])].map((v, i) => <span key={i}><b>{v}</b></span>)}
        {half && <i>{half}</i>}
        {city}
      </div>
    );
  }
  // With a city name in front, the short date keeps the line inside the widget.
  const date = new Intl.DateTimeFormat(`${w.lang}-u-nu-latn`, w.zone ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "long", day: "numeric", month: "long" }).format(now);
  return (
    <div className={`w-digital ${w.seconds ? "long" : ""} ${half ? "half" : ""}`}>
      <div className="w-time" dir="ltr">{t.h}:{t.m}{w.seconds && <small>:{t.s}</small>}{half && <small> {half}</small>}</div>
      <div className="w-sub" dir="auto">{w.zone ? `${w.zone.name} · ${date}` : date}</div>
    </div>
  );
}

function Calendar({ w, now }: { w: Widget; now: Date }) {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(`${w.lang}-u-nu-latn`, o).format(now);
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  const hijri = w.hijri ? hijriDate(now, w.lang, w.hijriShift) : null;
  if (w.size === "s") {
    return (
      <div className="w-day" dir={dir}>
        <span style={{ color: `color-mix(in srgb, ${w.color} 55%, #fff)` }}>{f({ weekday: "long" })}</span>
        <b>{now.getDate()}</b>
        <span>{f({ month: "long" })}</span>
        {hijri && <small>{hijri}</small>}
      </div>
    );
  }
  const names = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(w.lang, { weekday: "narrow" }).format(new Date(2024, 8, 1 + i)));
  return (
    <div className="w-month" dir={dir}>
      <div className="w-month-head"><b>{f({ month: "long", year: "numeric" })}</b>{hijri && <small>{hijri}</small>}</div>
      <div className="w-month-grid">
        {names.map((n, i) => <i key={i}>{n}</i>)}
        {monthGrid(now).flat().map((d, i) => <span key={i} style={d === now.getDate() ? { background: w.color, color: "#fff", fontWeight: 700 } : undefined}>{d}</span>)}
      </div>
    </div>
  );
}

export function SkyIcon({ sky, day = true }: { sky: Sky; day?: boolean }) {
  const cloud = <path d="M16 38h19a8 8 0 0 0 1.2-15.9A12 12 0 0 0 13 24.2 7 7 0 0 0 16 38Z" fill="#e9eef7" />;
  const sun = (cx: number, cy: number, r: number) => day
    ? <g fill="#ffcf4d"><circle cx={cx} cy={cy} r={r} />{Array.from({ length: 8 }, (_, i) => <rect key={i} x={cx - 1.2} y={cy - r - 6} width="2.4" height="4" rx="1.2" transform={`rotate(${i * 45} ${cx} ${cy})`} />)}</g>
    : <path d={`M${cx + r * 0.9} ${cy + r * 0.35}A${r} ${r} 0 1 1 ${cx - r * 0.2} ${cy - r}A${r * 0.8} ${r * 0.8} 0 0 0 ${cx + r * 0.9} ${cy + r * 0.35}Z`} fill="#dfe6ff" />;
  return (
    <svg className="w-sky" viewBox="0 0 48 48" aria-hidden>
      {sky === "clear" && sun(24, 24, 10)}
      {sky === "partly" && <>{sun(32, 17, 7)}{cloud}</>}
      {sky !== "clear" && sky !== "partly" && <g transform="translate(0 -5)">{cloud}</g>}
      {sky === "rain" && <g stroke="#6db3ff" strokeWidth="2.6" strokeLinecap="round"><path d="M18 38l-2 5M26 38l-2 5M34 38l-2 5" /></g>}
      {sky === "snow" && <g fill="#fff"><circle cx="17" cy="40" r="1.9" /><circle cx="25" cy="42" r="1.9" /><circle cx="33" cy="40" r="1.9" /></g>}
      {sky === "storm" && <path d="M26 33l-6 8h5l-2 6 7-9h-5l2-5Z" fill="#ffcf4d" />}
      {sky === "fog" && <g stroke="#cfd7e6" strokeWidth="2.6" strokeLinecap="round"><path d="M13 39h22M17 44h16" /></g>}
    </svg>
  );
}

function WeatherFace({ w, data, now }: { w: Widget; data?: Weather; now: Date }) {
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  if (!w.place) return <div className="w-empty" dir={dir}>{tr("Choose a city in the app", undefined, w.lang)}</div>;
  if (!data) return <div className="w-empty" dir={dir}>{w.place.name}<br />{tr("Waiting for weather", undefined, w.lang)}</div>;
  const sky = skyOf(data.code);
  const old = now.getTime() - data.at > 3 * 3600000;
  const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const next = data.days.filter((d) => d.date > today).slice(0, 3);
  return (
    <div className={`w-weather ${w.size}`} dir={dir}>
      <div className="w-now">
        <SkyIcon sky={sky} day={data.day} />
        <b dir="ltr">{degrees(data.temp, w.fahrenheit)}</b>
        <span><strong>{w.place.name}</strong>{old ? tr("Old, offline", undefined, w.lang) : skyText(sky, w.lang)}</span>
      </div>
      {w.size !== "s" && (
        <div className="w-days">
          {next.map((d) => (
            <div key={d.date}>
              <i>{new Intl.DateTimeFormat(w.lang, { weekday: "short" }).format(new Date(d.date + "T12:00"))}</i>
              <SkyIcon sky={skyOf(d.code)} />
              <span dir="ltr">{degrees(d.max, w.fahrenheit)} <em>{degrees(d.min, w.fahrenheit)}</em></span>
            </div>
          ))}
        </div>
      )}
      <small className="w-credit">Open-Meteo</small>
    </div>
  );
}

/** `pinned`: on the live desktop, a widget used with the mouse is drawn by its own window on top (PinView); here only its glass.
 *  `preview`: drawn in the Studio's Live Preview: it reads less often (the desktop window keeps the live one). */
export function WidgetFace({ w: own, weather, paused, pinned, preview }: { w: Widget; weather?: Weather; paused?: () => boolean; pinned?: boolean; preview?: boolean }) {
  // Every widget speaks the app's language (Settings → Language); a language saved on a widget by older versions is ignored.
  const w = { ...own, lang: getLang() };
  const now = useNow(w.kind === "clock" && !!w.seconds && w.face !== "words", paused);
  if (pinned) return <div className="w-face" />;
  return (
    <div className={`w-face ${w.plain ? "plain" : ""}`} style={{ color: w.text }}>
      <ErrorBoundary name={`widget:${w.kind}`} resetKey={own}>
        {w.kind === "clock" ? <Clock w={w} now={now} /> : w.kind === "calendar" ? <Calendar w={w} now={now} /> : w.kind === "folder" ? <FolderFace w={w} paused={paused} /> : w.kind === "note" ? <NoteFace w={w} /> : w.kind === "usage" ? <UsageFace w={w} paused={paused} /> : w.kind === "specs" ? <SpecsFace w={w} /> : w.kind === "mixer" ? <MixerFace w={w} paused={paused} every={preview ? 5000 : undefined} /> : <WeatherFace w={w} data={weather} now={now} />}
      </ErrorBoundary>
    </div>
  );
}
