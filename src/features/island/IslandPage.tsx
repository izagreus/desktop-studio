// Notch & Island page: the settings beside a Live Preview that draws the REAL notch component (ui/IslandView) with the
// notch's own info (the same object its window gets: shape, colours, glass, time format, language, weather) over a
// still of the wallpaper. "Try what it shows" swaps in sample readings (previewApi): the examples are drawn here,
// never read from the PC, and every button in the preview does nothing.
import { useMemo, useState } from "react";
import { useApp } from "../../app/context";
import { t } from "../../core/i18n";
import { Badge } from "../../shared/ui";
import { PageHead, useJumpTarget } from "../../shared/ui/page";
import { LivePreview } from "../../shared/ui/preview";
import { Icon, type IconName } from "../../ui/icons";
import { IslandApiCtx, IslandView } from "../../ui/IslandView";
import { DEMOS, type Demo } from "./demos";
import { NotchPanel } from "../../ui/NotchPanel";
import { useHeroShot } from "../wallpapers/useHeroShot";
import { previewApi, previewState } from "./previewApi";
import "../pages.css";

/** The slice of the screen the preview shows: the top middle, where the notch sits. */
const STAGE = { w: 460, h: 230 };

export default function IslandPage() {
  const { s } = useApp();
  const [demo, setDemo] = useState<Demo>("idle");
  useJumpTarget();
  const mode = s.islandMode;
  const info = s.islandInfo;
  const shot = useHeroShot(s.wallpaper, s.weActive);
  const infoKey = JSON.stringify(info);
  // A new source and a fresh notch whenever the example or a setting changes (the component reads its info once).
  const api = useMemo(() => (info ? previewApi(info, demo) : null), [infoKey, demo]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useMemo(() => previewState(demo), [demo]);
  return (
    <div className="sh-page">
      <PageHead title={t("Notch & Island")} desc={t("Time, weather and the song that is playing, at the top of your screen.")}
        actions={mode !== "off" ? <Badge kind="success">{t(mode === "notch" ? "Notch" : "Island")}</Badge> : <Badge>{t("Off")}</Badge>} />
      <div className="sh-work" data-section="island-shape"><div className="sh-work-in">
        <LivePreview page="island" natural={STAGE} wide tag={demo === "idle" ? t("Preview") : t("Example")}
          background={shot?.kind === "image" ? { backgroundImage: `url("${shot.url}")` } : undefined} video={shot?.kind === "video" ? shot.url : undefined}>
          <div className={`is-pv is-${mode}`} data-demo={demo} {...{ inert: "" }}>
            {mode === "off" || !info || !api ? <p className="is-off">{t("Nothing at the top")}</p> : (
              <IslandApiCtx.Provider value={api}>
                <IslandView key={`${infoKey}|${demo}`} preview={state} />
              </IslandApiCtx.Provider>
            )}
          </div>
        </LivePreview>
        <div className="sh-edit">
          {mode !== "off" && <section className="is-tools">
            <span className="ds-t-desc">{t("Try what it shows when something happens. This only changes the preview.")}</span>
            <div className="is-demos" role="radiogroup" aria-label={t("Try what it shows")}>
              {DEMOS.map((d) => (
                <button key={d.id} type="button" role="radio" className="ds-chip" aria-checked={demo === d.id} onClick={() => setDemo(d.id)}>
                  <Icon name={d.icon as IconName} size={14} />{t(d.label)}
                </button>
              ))}
            </div>
          </section>}
          {!s.isLive && <p className="ds-t-desc">{t("The notch and island work in the app on Windows.")}</p>}
          <section className="ds-section sh-legacy" data-section="island-settings"><NotchPanel s={s} /></section>
        </div>
      </div></div>
    </div>
  );
}
