import { useEffect, useState } from "react";
import { t } from "../core/i18n";
import { DESK_HIDE, DESK_HIDE_LABEL, GLASS_TINT, island, showOf, type IslandShow } from "../platform/island";
import { Toggle } from "./Toggle";
import type { Studio } from "./useStudio";

/** A small picture of the top of the screen for each choice, so "notch" and "island" need no explaining. */
function NotchPic({ mode }: { mode: "off" | "notch" | "island" }) {
  return (
    <svg viewBox="0 0 120 56" aria-hidden className="notch-pic">
      <rect x="1" y="1" width="118" height="54" rx="7" className="np-screen" />
      {mode === "notch" && <path d="M40 1h40v9a7 7 0 0 1-7 7H47a7 7 0 0 1-7-7Z" className="np-shape" />}
      {mode === "island" && <rect x="40" y="6" width="40" height="13" rx="6.5" className="np-shape" />}
      {mode !== "off" && <><rect x="46" y="9" width="12" height="3" rx="1.5" className="np-text" /><circle cx="72" cy="10.5" r="2" className="np-text" /></>}
      {mode === "off" && <path d="M48 28h24" className="np-off" />}
    </svg>
  );
}

export function NotchPanel({ s }: { s: Studio }) {
  return (
    <div className="drawer-body notch-panel">
      <p className="note">{s.islandMode !== "off" && s.islandTop.on ? t("Time, weather and the song that is playing, at the top of your screen, above open apps.") : t("Time, weather and the song that is playing, at the top of your screen. It sits on the desktop, behind open apps.")}</p>
      <div className="notch-cards" role="radiogroup" aria-label={t("Notch and island")}>
        {(["off", "notch", "island"] as const).map((m) => (
          <button key={m} role="radio" aria-checked={s.islandMode === m} className={`notch-card ${s.islandMode === m ? "on" : ""}`} onClick={() => s.setIslandMode(m)}>
            <NotchPic mode={m} />
            <b>{t(m === "off" ? "Off" : m === "notch" ? "Notch" : "Island")}</b>
            <small>{t(m === "off" ? "Nothing at the top" : m === "notch" ? "Joined to the top edge" : "Floating, with a gap")}</small>
          </button>
        ))}
      </div>
      {s.islandMode !== "off" && (
        <div className="isl-look">
          <div className="seg small" role="group" aria-label={t("Material")}>
            {(["solid", "glass", "clear"] as const).map((m) => { const cur = s.islandLook.clear ? "clear" : s.islandLook.glass ? "glass" : "solid";
              return <button key={m} className={cur === m ? "on" : ""} aria-pressed={cur === m}
                onClick={() => { if (cur !== m) s.setIslandLook({ ...s.islandLook, glass: m === "glass", clear: m === "clear" || undefined, opacity: m === "glass" ? GLASS_TINT : 1 }); }}>{t(m === "glass" ? "Glass" : m === "clear" ? "Transparent" : "Solid")}</button>; })}
          </div>
          {!s.islandLook.clear && <label className="check"><input type="checkbox" checked={!!s.islandLook.fromWall} onChange={(e) => s.setIslandLook({ ...s.islandLook, fromWall: e.target.checked || undefined })} />{t("Colours from the wallpaper")}</label>}
          {!s.islandLook.fromWall && !s.islandLook.clear && <label><input type="color" value={s.islandLook.color} onChange={(e) => s.setIslandLook({ ...s.islandLook, color: e.target.value })} />{t("Color")}</label>}
          <label><input type="color" value={s.islandLook.text} onChange={(e) => s.setIslandLook({ ...s.islandLook, text: e.target.value })} />{t("Text")}</label>
          {!s.islandLook.clear && <label>{s.islandLook.glass ? t("Tint") : t("Opacity")}<input type="range" min={s.islandLook.glass ? 0 : 0.1} max={1} step={0.01} value={s.islandLook.opacity} onChange={(e) => s.setIslandLook({ ...s.islandLook, opacity: +e.target.value })} /></label>}
        </div>
      )}
      {s.islandMode !== "off" && s.screens.length > 1 && (
        <div className="insp-sec">
          <h3>{t("Screen")}</h3>
          <div className="seg small wide" role="group" aria-label={t("Screen")}>
            {s.screens.map((m, i) => (
              <button key={m.id} className={s.islandScreen === m.id ? "on" : ""} aria-pressed={s.islandScreen === m.id} onClick={() => s.setIslandScreen(m.id)}>
                {`${i + 1}${m.primary ? ` · ${t("Main")}` : ""} · ${m.bounds.w}×${m.bounds.h}`}
              </button>
            ))}
          </div>
          {!!s.islandLook.screen && !s.screens.some((m) => m.id === s.islandScreen && !m.primary) && <small>{t("Its screen is not connected, so it is on the main screen for now. It goes back when the screen returns.")}</small>}
        </div>
      )}
      {s.islandMode !== "off" && <NotchExtras s={s} />}
      {s.islandMode !== "off" && (
        <div className="notch-extras">
          <Toggle on={s.islandTop.on} onChange={(on) => s.setIslandTop({ ...s.islandTop, on })} label={t("Above open apps")}
            hint={t("Stays on top, even over full-screen videos. Ctrl+Alt+I hides it over the app in use; press again to bring it back. Games in exclusive full screen always hide it")} />
          {s.islandTop.on && <Toggle on={!!s.islandTop.hide} onChange={(hide) => s.setIslandTop({ ...s.islandTop, hide })} label={t("Tuck away over apps")} hint={t("Slides up after a few seconds over an open app; move the mouse to the top edge to bring it back. Over apps it turns solid.")} />}
          <Toggle on={!!s.islandTop.deskHide} onChange={(on) => s.setIslandTop({ ...s.islandTop, deskHide: on ? 30 : undefined })} label={t("Tuck away on the desktop")}
            hint={t("Slides up when you have not used it for a while on the desktop; move the mouse to the top edge to bring it back.")} />
          {!!s.islandTop.deskHide && (
            <div className="seg small" role="group" aria-label={t("Tuck away after")}>
              {DESK_HIDE.map((n) => <button key={n} className={s.islandTop.deskHide === n ? "on" : ""} aria-pressed={s.islandTop.deskHide === n} onClick={() => s.setIslandTop({ ...s.islandTop, deskHide: n })}>{t(DESK_HIDE_LABEL[n])}</button>)}
            </div>
          )}
          {s.islandTop.on && s.islandTop.skip.length > 0 && (
            <button className="link" onClick={() => s.setIslandTop({ ...s.islandTop, skip: [] })}>{t("Show it over every app again ({n} hidden)", { n: String(s.islandTop.skip.length) })}</button>
          )}
        </div>
      )}
      {s.islandMode !== "off" && <p className="note">{t("Hover over it on the desktop to see more. Groups keep a gap around it.")}</p>}
    </div>
  );
}

/** What the notch shows besides time, weather and music: each with its own switch. */
function NotchExtras({ s }: { s: Studio }) {
  const show = showOf(s.islandLook);
  const set = (part: Partial<IslandShow>) => s.setIslandLook({ ...s.islandLook, show: { ...show, ...part } });
  // A desktop PC has no battery: its switch is not shown at all.
  const [battery, setBattery] = useState(false);
  useEffect(() => { void island.status(true, false).then((v) => setBattery(!!v.battery)).catch(() => setBattery(false)); }, []);
  const skies = s.widgets.filter((w) => w.kind === "weather" && w.place);
  const sky = s.islandLook.weatherFrom === "home" ? "home" : (skies.find((w) => w.id === s.islandLook.weatherFrom) ?? skies[0])?.id;
  const all = s.widgets.filter((w) => w.kind === "clock");
  const clocks = all.filter((w) => w.zone); // a clock without a city shows this PC's time, the "This PC" choice
  const first = all[0]?.zone ? all[0].id : "home";
  const clock = s.islandLook.clockFrom === "home" ? "home" : clocks.find((w) => w.id === s.islandLook.clockFrom)?.id ?? first;
  return (
    <div className="notch-extras">
      {clocks.length > 0 && (
        <label className="check">{t("Time in the notch")}
          <select value={clock} onChange={(e) => s.setIslandLook({ ...s.islandLook, clockFrom: e.target.value })}><option value="home">{t("This PC")}</option>{clocks.map((w) => <option key={w.id} value={w.id}>{w.zone?.name}</option>)}</select>
        </label>
      )}
      {skies.length > 0 && (
        <label className="check">{t("Weather in the notch")}
          <select value={sky} onChange={(e) => s.setIslandLook({ ...s.islandLook, weatherFrom: e.target.value })}><option value="home">{t("This PC")}</option>{skies.map((w) => <option key={w.id} value={w.id}>{w.place?.name}</option>)}</select>
        </label>
      )}
      {battery && <Toggle on={show.battery} onChange={(battery) => set({ battery })} label={t("Battery")} hint={t("Charge level; shown at the top when low or when you plug in. Hidden on PCs without a battery")} />}
      {battery && show.battery && <Toggle on={!!show.batteryAlways} onChange={(batteryAlways) => set({ batteryAlways })} label={t("Always show the charge")} hint={t("The charge stays in the closed notch, not only when it is low")} />}
      <Toggle on={show.privacy} onChange={(privacy) => set({ privacy })} label={t("Microphone and camera")} hint={t("A dot while an app uses them, and a button to mute the microphone")} />
      <Toggle on={!!show.keys} onChange={(keys) => set({ keys })} label={t("Keyboard language and Caps Lock")} hint={t("Shows for a moment when you switch the keyboard language or turn Caps Lock on or off")} />
      <Toggle on={!!show.volumePop} onChange={(volumePop) => set({ volumePop })} label={t("Volume")} hint={t("Shows for a moment when the volume changes, from the keyboard keys or the taskbar")} />
      <Toggle on={show.timer} onChange={(timer) => set({ timer })} label={t("Timer")} hint={t("5, 15 or 25 minutes from the notch; the time left shows at the top")} />
    </div>
  );
}
