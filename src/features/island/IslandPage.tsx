// Notch & Island page: a large stage that draws the chosen shape (notch joined to the top edge, or a floating island)
// in the chosen colours over a still of the wallpaper, then the real settings. "Try what it shows" is a local demo
// only: the examples are drawn here, never read from the PC, and nothing is written.
import { useEffect, useState } from "react";
import { useApp } from "../../app/context";
import { t } from "../../core/i18n";
import { Badge } from "../../shared/ui";
import { PageHead, useJumpTarget } from "../../shared/ui/page";
import { Icon, type IconName } from "../../ui/icons";
import { DEMOS, type Demo } from "./demos";
import { NotchPanel } from "../../ui/NotchPanel";
import { useHeroShot } from "../wallpapers/useHeroShot";
import "../pages.css";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  // One tick a minute, only while this page is open.
  useEffect(() => { const id = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(id); }, []);
  return now;
}

/** One example state, drawn from fixed sample text: clearly an example, never the PC's real state. */
function DemoBody({ demo }: { demo: Demo }) {
  const bar = (pct: number) => <span className="is-bar"><i style={{ width: `${pct}%` }} /></span>;
  switch (demo) {
    case "music": return <><span className="is-art" /><span className="is-txt">{t("A song that is playing shows here")}</span><span className="is-eq" aria-hidden><i /><i /><i /><i /></span></>;
    case "media": return <><span className="is-art big" /><span className="is-media"><span className="is-txt">{t("A song that is playing shows here")}</span>{bar(40)}</span>
      <span className="is-ctl" aria-hidden><span className="is-skip" /><span className="is-play" /><span className="is-skip next" /></span></>;
    case "volume": return <><Icon name="mixer" size={16} />{bar(60)}<span className="is-txt">60</span></>;
    case "mic": return <><span className="is-live orange" /><span className="is-txt">{t("Microphone in use")}</span></>;
    case "camera": return <><span className="is-live green" /><span className="is-txt">{t("Camera in use")}</span></>;
    case "lang": return <><Icon name="keyboard" size={16} /><span className="is-txt">{t("Keyboard language")}: English</span></>;
    case "caps": return <><Icon name="keyboard" size={16} /><span className="is-txt">{t("Caps Lock on")}</span></>;
    case "timer": return <><Icon name="clock" size={16} /><span className="is-txt is-mono">05:00</span>{bar(35)}</>;
    case "weather": return <><Icon name="weather" size={18} /><span className="is-txt">{t("Weather for a place you choose")}</span></>;
    default: return null;
  }
}

export default function IslandPage() {
  const { s } = useApp();
  const [demo, setDemo] = useState<Demo>("idle");
  const now = useClock();
  useJumpTarget();
  const look = s.islandLook;
  const mode = s.islandMode;
  const bg = look.clear ? "transparent" : look.glass ? `color-mix(in srgb, ${look.color} ${Math.round(look.opacity * 100)}%, transparent)` : look.color;
  // The app's language, not the browser's (Arabic digits in Arabic).
  const time = now.toLocaleTimeString(document.documentElement.lang || undefined, { hour: "2-digit", minute: "2-digit" });
  const big = demo !== "idle";
  const shot = useHeroShot(s.wallpaper, s.weActive);
  return (
    <div className="sh-page">
      <PageHead title={t("Notch & Island")} desc={t("Time, weather and the song that is playing, at the top of your screen.")}
        actions={mode !== "off" ? <Badge kind="success">{t(mode === "notch" ? "Notch" : "Island")}</Badge> : <Badge>{t("Off")}</Badge>} />
      <section className="ds-section" data-section="island-shape">
        <div className={`is-stage is-${mode}`} style={shot?.kind === "image" ? { backgroundImage: `url("${shot.url}")` } : undefined} aria-label={t("Preview")}>
          {shot?.kind === "video" && <video className="is-stage-video" src={`${shot.url}#t=0.5`} muted preload="metadata" aria-hidden />}
          {mode === "off" ? <p className="is-off">{t("Nothing at the top")}</p> : (
            <div className={`is-shape ${big ? "is-open" : ""} ${demo === "media" ? "is-tall" : ""} ${look.glass ? "is-glass" : ""}`} style={{ ["--is-bg" as string]: bg, ["--is-fg" as string]: look.text }} data-demo={demo}>
              {demo === "idle" ? <><span className="is-time">{time}</span><span className="is-dot" /></> : <DemoBody demo={demo} />}
            </div>
          )}
          <span className="wg-prev-tag">{big ? t("Example") : t("Preview")}</span>
        </div>
        {mode !== "off" && <div className="is-tools">
          <span className="ds-t-desc">{t("Try what it shows when something happens. This only changes the preview.")}</span>
          <div className="is-demos" role="radiogroup" aria-label={t("Try what it shows")}>
            {DEMOS.map((d) => (
              <button key={d.id} type="button" role="radio" className="ds-chip" aria-checked={demo === d.id} onClick={() => setDemo(d.id)}>
                <Icon name={d.icon as IconName} size={14} />{t(d.label)}
              </button>
            ))}
          </div>
        </div>}
      </section>
      {!s.isLive && <p className="ds-t-desc">{t("The notch and island work in the app on Windows.")}</p>}
      <section className="ds-section sh-legacy" data-section="island-settings"><NotchPanel s={s} /></section>
    </div>
  );
}
