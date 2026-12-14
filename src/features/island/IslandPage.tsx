// Notch & Island page: a large stage that draws the chosen shape (notch joined to the top edge, or a floating island)
// in the chosen colours over a still of the wallpaper, then the real settings. The stage's "expanded" view is a local
// demo only: it never reads or writes real state.
import { useEffect, useState } from "react";
import { useApp } from "../../app/context";
import { t } from "../../core/i18n";
import { Badge, Button } from "../../shared/ui";
import { PageHead, useJumpTarget } from "../../shared/ui/page";
import { Icon } from "../../ui/icons";
import { NotchPanel } from "../../ui/NotchPanel";
import { wallShot } from "../wallpapers/wallShot";
import "../pages.css";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  // One tick a minute, only while this page is open.
  useEffect(() => { const id = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(id); }, []);
  return now;
}

export default function IslandPage() {
  const { s } = useApp();
  const [open, setOpen] = useState(false);
  const now = useClock();
  useJumpTarget();
  const look = s.islandLook;
  const mode = s.islandMode;
  const bg = look.clear ? "transparent" : look.glass ? `color-mix(in srgb, ${look.color} ${Math.round(look.opacity * 100)}%, transparent)` : look.color;
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="sh-page">
      <PageHead title={t("Notch & Island")} desc={t("Time, weather and the song that is playing, at the top of your screen.")}
        actions={mode !== "off" ? <Badge kind="success">{t(mode === "notch" ? "Notch" : "Island")}</Badge> : <Badge>{t("Off")}</Badge>} />
      <section className="ds-section" data-section="island-shape">
        <div className={`is-stage is-${mode}`} style={wallShot(s.wallpaper)} aria-label={t("Preview")}>
          {mode === "off" ? <p className="is-off">{t("Nothing at the top")}</p> : (
            <div className={`is-shape ${open ? "is-open" : ""} ${look.glass ? "is-glass" : ""}`} style={{ ["--is-bg" as string]: bg, ["--is-fg" as string]: look.text }}>
              <span className="is-time">{time}</span>
              {open && <span className="is-demo"><Icon name="mixer" size={16} />{t("A song that is playing shows here")}</span>}
              <span className="is-dot" />
            </div>
          )}
          <span className="wg-prev-tag">{t("Preview")}</span>
        </div>
        {mode !== "off" && <div className="is-tools"><Button kind="subtle" icon={open ? "close" : "arrow"} onClick={() => setOpen((v) => !v)}>{open ? t("Close the preview") : t("Show it open")}</Button>
          <span className="ds-t-desc">{t("On the desktop it opens when you hover over it.")}</span></div>}
      </section>
      {!s.isLive && <p className="ds-t-desc">{t("The notch and island work in the app on Windows.")}</p>}
      <section className="ds-section sh-legacy" data-section="island-settings"><NotchPanel s={s} /></section>
    </div>
  );
}
