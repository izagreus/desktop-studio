// The sound mixer widget: the apps playing sound, each with its own volume and mute. On the desktop it is drawn in
// its own small window over the widget (PinView), so the sliders and buttons take the mouse there.
import { useEffect, useRef, useState } from "react";
import type { Widget } from "../core/widgets";
import { t } from "../core/i18n";
import { mixer, type MixApp } from "../platform/mixer";
import { iconOf, loadIcons } from "./shellIcons";

/** Read every 1.5 s while shown; not while a full-screen app runs (paused). */
function useMixApps(paused?: () => boolean, every = 1500) {
  const [apps, setApps] = useState<MixApp[] | null>(null);
  const [, redraw] = useState(0);
  // The latest "paused" check, without restarting the timer when the caller passes a new function.
  const pausedNow = useRef(paused);
  useEffect(() => { pausedNow.current = paused; }, [paused]);
  useEffect(() => {
    let gone = false;
    const read = () => { if (pausedNow.current?.()) return; void mixer.apps().then((a) => { if (gone) return; setApps(a); void loadIcons(a.map((x) => x.path).filter(Boolean)).then((n) => n && !gone && redraw((k) => k + 1)); }).catch(() => {}); };
    read();
    const id = setInterval(read, every);
    return () => { gone = true; clearInterval(id); };
  }, [every]);
  return apps;
}

function AppIcon({ a }: { a: MixApp }) {
  const src = a.path ? iconOf(a.path) : undefined;
  return src ? <img className="mx-ico" src={src} alt="" /> : <span className="mx-ico mx-letter" aria-hidden>{a.name.slice(0, 1).toUpperCase()}</span>;
}
function MuteGlyph({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
      {muted ? <path d="m15.5 9.5 5 5m0-5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
    </svg>
  );
}

export function MixerFace({ w, paused }: { w: Widget; paused?: () => boolean }) {
  const read = useMixApps(paused, 1000);
  // While a slider is held, its row keeps the user's value, not one read back a moment earlier.
  const held = useRef<Set<string>>(new Set());
  const [local, setLocal] = useState<Record<string, Partial<MixApp>>>({});
  useEffect(() => { setLocal((l) => Object.fromEntries(Object.entries(l).filter(([k]) => held.current.has(k)))); }, [read]);
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  const max = w.size === "s" ? 3 : w.size === "m" ? 4 : 6;
  const apps = (read ?? []).filter((a) => !w.onlyApps || w.onlyApps.includes(a.key)).slice(0, max).map((a) => ({ ...a, ...local[a.key] }));
  const level = (a: MixApp, v: number) => {
    held.current.add(a.key);
    const unmute = v > 0 && a.muted;
    setLocal((l) => ({ ...l, [a.key]: { ...l[a.key], volume: v, ...(unmute ? { muted: false } : {}) } }));
    void mixer.set(a.key, { volume: v, ...(unmute ? { mute: false } : {}) });
  };
  const mute = (a: MixApp) => { setLocal((l) => ({ ...l, [a.key]: { ...l[a.key], muted: !a.muted } })); void mixer.set(a.key, { mute: !a.muted }); };
  return (
    <div className={`mx-face ${w.size}`} dir={dir} style={{ ["--mx" as string]: w.color }}>
      {read && !apps.length && <div className="w-empty">{t("No app is playing sound.", undefined, w.lang)}</div>}
      {apps.map((a) => (
        <div key={a.key} className={`mx-row${a.muted ? " muted" : ""}${a.playing ? " on" : ""}`}>
          <AppIcon a={a} />
          <div className="mx-mid">
            <b>{a.name}</b>
            <input type="range" min={0} max={100} value={Math.round(a.volume * 100)} dir="ltr" aria-label={t("Volume of {app}", { app: a.name }, w.lang)}
              style={{ ["--v" as string]: `${a.muted ? 0 : Math.round(a.volume * 100)}%` }}
              onChange={(e) => level(a, Number(e.target.value) / 100)} onPointerUp={() => held.current.delete(a.key)} onKeyUp={() => held.current.delete(a.key)} />
          </div>
          <button className="mx-mute" aria-pressed={a.muted} aria-label={a.muted ? t("Unmute {app}", { app: a.name }, w.lang) : t("Mute {app}", { app: a.name }, w.lang)} onClick={() => mute(a)}><MuteGlyph muted={a.muted} /></button>
        </div>
      ))}
    </div>
  );
}
