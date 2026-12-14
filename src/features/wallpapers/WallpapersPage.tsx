// Wallpapers page: the current wallpaper large at the top, then every source (built-in scenes, your pictures and
// videos, Wallpaper Engine, the Windows one), the screens and the change-every setting, all from the real panel.
import { useApp } from "../../app/context";
import { t } from "../../core/i18n";
import { wallMoves } from "../../core/wallpapers";
import { Badge } from "../../shared/ui";
import { PageHead, useJumpTarget } from "../../shared/ui/page";
import { Icon } from "../../ui/icons";
import { WallpaperPanel } from "../../ui/WallpaperPanel";
import { wallState } from "./wallShot";
import { useHeroShot } from "./useHeroShot";
import "../pages.css";

export default function WallpapersPage() {
  const { s } = useApp();
  useJumpTarget();
  const w = s.wallpaper;
  const shot = useHeroShot(w, s.weActive);
  return (
    <div className="sh-page">
      <PageHead title={t("Wallpapers")} desc={t("Built-in scenes, your own pictures and videos, or Wallpaper Engine. Groups follow the colours of the wallpaper.")}
        actions={<Badge kind={w ? "success" : undefined}>{t(wallState(w))}</Badge>} />
      <div className="wp-hero" style={shot?.kind === "image" ? { backgroundImage: `url("${shot.url}")` } : undefined}>
        {shot?.kind === "video" && <video className="wp-hero-video" src={`${shot.url}#t=0.5`} muted preload="metadata" aria-hidden />}
        {!shot && <span className="wp-hero-none"><Icon name="image" size={28} />{s.weActive ? t("Wallpaper Engine is in use.") : t("The Windows wallpaper is in use.")}</span>}
        {w && wallMoves(w) && <span className="wg-prev-tag">{t("Moving")}</span>}
        {s.weActive && <span className="wg-prev-tag">{t("Wallpaper Engine")}</span>}
      </div>
      <section className="ds-section sh-legacy" data-section="wall-choose"><WallpaperPanel s={s} /></section>
    </div>
  );
}
