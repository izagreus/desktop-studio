// The sound mixer widget: the apps playing sound, each with its own volume and mute. On the desktop it is drawn in
// its own small window over the widget (PinView), so the sliders and buttons take the mouse there.
import { useEffect, useRef, useState } from "react";
import type { Widget } from "../core/widgets";
import { t } from "../core/i18n";
import { mixer, type MixApp, type OutDevice } from "../platform/mixer";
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

/** Speaker with an arrow: where this app's sound goes. */
function OutGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="10" height="16" rx="2" /><circle cx="8" cy="14" r="2.5" /><path d="M8 8h.01M16 9l4 3-4 3M20 12h-6" />
    </svg>
  );
}
const Tick = () => <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

export function MixerFace({ w, paused, every = 3000 }: { w: Widget; paused?: () => boolean; every?: number }) {
  const read = useMixApps(paused, every);
  // While a slider is held, its row keeps the user's value, not one read back a moment earlier.
  const held = useRef<Set<string>>(new Set());
  const [local, setLocal] = useState<Record<string, Partial<MixApp>>>({});
  useEffect(() => { setLocal((l) => Object.fromEntries(Object.entries(l).filter(([k]) => held.current.has(k)))); }, [read]);
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  // Every app with sound: rows keep their size and the list scrolls when there are more than fit (on any size).
  const apps = (read ?? []).filter((a) => !w.onlyApps || w.onlyApps.includes(a.key)).map((a) => ({ ...a, ...local[a.key] }));
  const level = (a: MixApp, v: number) => {
    held.current.add(a.key);
    const unmute = v > 0 && a.muted;
    setLocal((l) => ({ ...l, [a.key]: { ...l[a.key], volume: v, ...(unmute ? { muted: false } : {}) } }));
    void mixer.set(a.key, { volume: v, ...(unmute ? { mute: false } : {}) });
  };
  const mute = (a: MixApp) => { setLocal((l) => ({ ...l, [a.key]: { ...l[a.key], muted: !a.muted } })); void mixer.set(a.key, { mute: !a.muted }); };
  // Where an app's sound goes: Windows' default output unless one is picked here (Windows remembers it for the app).
  const [menu, setMenu] = useState<{ app: MixApp; devices: OutDevice[] | null } | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const routed = (read ?? []).some((a) => a.output);
  useEffect(() => {
    if (!routed) return;
    void mixer.devices().then((d) => setNames(Object.fromEntries(d.map((x) => [x.id, x.name])))).catch(() => {});
  }, [routed]);
  const openOut = (a: MixApp) => {
    setMenu({ app: a, devices: null });
    void mixer.devices().then((d) => { setNames(Object.fromEntries(d.map((x) => [x.id, x.name]))); setMenu((m) => (m && m.app.key === a.key ? { ...m, devices: d } : m)); }).catch(() => setMenu(null));
  };
  const pick = (a: MixApp, id: string) => {
    setMenu(null);
    setLocal((l) => ({ ...l, [a.key]: { ...l[a.key], output: id } }));
    void mixer.output(a.key, id).catch(() => setLocal((l) => ({ ...l, [a.key]: { ...l[a.key], output: a.output } })));
  };
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (!(e.target instanceof Element && e.target.closest(".mx-menu, .mx-out"))) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", esc);
    const blur = () => setMenu(null);
    window.addEventListener("blur", blur);
    return () => { document.removeEventListener("pointerdown", close, true); document.removeEventListener("keydown", esc); window.removeEventListener("blur", blur); };
  }, [menu]);
  // The menu is outside the scrolling list, so it stays in view whatever is scrolled.
  return (<>
    <div className={`mx-face ${w.size}`} dir={dir} style={{ ["--mx" as string]: w.color }}>
      {read && !apps.length && <div className="w-empty">{t("No app is playing sound.", undefined, w.lang)}</div>}
      {apps.map((a) => (
        <div key={a.key} className={`mx-row${a.muted ? " muted" : ""}${a.playing ? " on" : ""}`}>
          <AppIcon a={a} />
          <div className="mx-mid">
            <b title={a.name}>{a.name}</b>
            <input type="range" min={0} max={100} value={Math.round(a.volume * 100)} dir="ltr" aria-label={t("Volume of {app}", { app: a.name }, w.lang)}
              style={{ ["--v" as string]: `${a.muted ? 0 : Math.round(a.volume * 100)}%` }}
              onChange={(e) => level(a, Number(e.target.value) / 100)} onPointerUp={() => held.current.delete(a.key)} onKeyUp={() => held.current.delete(a.key)} />
          </div>
          <button className={`mx-out ${a.output ? "set" : ""}`} aria-haspopup="menu" aria-expanded={menu?.app.key === a.key}
            title={a.output ? names[a.output] ?? tr("Output", w.lang) : tr("Output", w.lang)} aria-label={t("Output of {app}", { app: a.name }, w.lang)}
            onClick={() => (menu?.app.key === a.key ? setMenu(null) : openOut(a))} onDoubleClick={(e) => e.stopPropagation()}><OutGlyph /></button>
          <button className="mx-mute" aria-pressed={a.muted} aria-label={a.muted ? t("Unmute {app}", { app: a.name }, w.lang) : t("Mute {app}", { app: a.name }, w.lang)} onClick={() => mute(a)}><MuteGlyph muted={a.muted} /></button>
        </div>
      ))}
    </div>
      {menu && (
        <div className="w-menu mx-menu" role="menu" aria-label={t("Output of {app}", { app: menu.app.name }, w.lang)} onDoubleClick={(e) => e.stopPropagation()}>
          <div className="w-menu-title">{t("Output of {app}", { app: menu.app.name }, w.lang)}</div>
          {!menu.devices ? <div className="w-menu-title">…</div> : <>
            {(() => {
              const cur = local[menu.app.key]?.output ?? menu.app.output;
              const def = menu.devices.find((d) => d.default);
              return <>
                <button type="button" role="menuitemradio" aria-checked={!cur} className="w-menu-item" onClick={() => pick(menu.app, "")}>
                  <span className="w-menu-tick">{!cur && <Tick />}</span><span className="mx-menu-name">{t("Windows default", undefined, w.lang)}{def && <small> · {def.name}</small>}</span>
                </button>
                <hr />
                {menu.devices.map((d) => (
                  <button key={d.id} type="button" role="menuitemradio" aria-checked={cur === d.id} className="w-menu-item" onClick={() => pick(menu.app, d.id)}>
                    <span className="w-menu-tick">{cur === d.id && <Tick />}</span><span className="mx-menu-name">{d.name}</span>
                  </button>
                ))}
              </>;
            })()}
          </>}
        </div>
      )}
  </>);
}
const tr = (key: string, lang: Widget["lang"]) => t(key, undefined, lang);
