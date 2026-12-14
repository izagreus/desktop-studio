// Appearance page: desktop themes (looks for groups and widgets), per-group looks (fine settings for all groups or
// one), and layout & spacing. App colours and light/dark live in Settings › App Appearance.
import { useEffect } from "react";
import { useApp } from "../../app/context";
import { usePageState } from "../../app/pageState";
import { t } from "../../core/i18n";
import { BOX_SPACE_MAX, BOX_SPACE_MIN, presetOf, STYLE_PRESETS } from "../../core/style";
import { Button, Seg, Slider } from "../../shared/ui";
import { PageHead, toTop, useJumpTarget } from "../../shared/ui/page";
import { Icon, Mini } from "../../ui/icons";
import { StylePanel } from "../../ui/StylePanel";
import { ARRANGE, arrangeId } from "../desktop/DesktopPage";
import "../pages.css";

type Tab = "themes" | "groups" | "layout";
const TAB_OF: Record<string, Tab> = { "look-themes": "themes", "look-groups": "groups", "look-layout": "layout" };

/** The swatch of each preset (as in the old side panel), over the same sky so they compare side by side. */
const SWATCH: Record<string, string> = {
  glass: "linear-gradient(140deg, rgba(255,255,255,.55), rgba(120,160,255,.25))",
  clear: "linear-gradient(140deg, rgba(255,255,255,.25), rgba(255,255,255,.05))",
  see: "linear-gradient(140deg, rgba(255,255,255,.12), rgba(255,255,255,.02))",
  frosted: "linear-gradient(140deg, rgba(255,255,255,.85), rgba(200,215,240,.6))",
  dark: "linear-gradient(140deg, #2a2f3a, #0e1016)",
  color: "linear-gradient(140deg, #3d8bff, #c678dd)",
  mono: "linear-gradient(140deg, rgba(160,170,190,.6), rgba(70,78,96,.5))",
  pastel: "linear-gradient(140deg, #ffb3ba, #bae1ff 55%, #d7baff)",
  neon: "linear-gradient(140deg, #00e5ff, #ff2bd6 60%, #a6ff00)",
  sunset: "linear-gradient(140deg, #ff7e5f, #feb47b 50%, #c471ed)",
};

export default function AppearancePage() {
  const { s, nav, ui } = useApp();
  const [tab, setTab] = usePageState<Tab>("appearance", "tab", "themes");
  const [scope, setScope] = usePageState("appearance", "scope", "all");
  const want = nav.target ? TAB_OF[nav.target] : undefined;
  useEffect(() => { if (want && want !== tab) setTab(want); }, [want, tab, setTab]);
  useJumpTarget(!want || want === tab);
  const look = presetOf(s.style)?.id;
  const groups = s.workspace?.groups ?? [];
  const moved = groups.filter((g) => g.pin || g.width).length;
  const arrange = arrangeId(s.opts);
  return (
    <div className="sh-page">
      <PageHead title={t("Appearance")} desc={t("How your groups and widgets look on the desktop. The app's own colours are in Settings.")}
        actions={<Seg tabs value={tab} label={t("Appearance")} onChange={(v) => { setTab(v); toTop(); }} options={[{ id: "themes", label: t("Desktop themes") }, { id: "groups", label: t("Per-group looks") }, { id: "layout", label: t("Layout and spacing") }]} />} />
      {tab === "themes" && (
        <section className="ds-section" data-section="look-themes">
          <div className="ap-shape">
            <span className="ds-t-desc">{t("Shape")}</span>
            <Seg value={s.style.folder ? "folder" : "panel"} label={t("Shape")} onChange={(v) => s.setStyle({ folder: v === "folder" })} options={[{ id: "panel", label: t("Panel") }, { id: "folder", label: t("Folder") }]} />
          </div>
          <div className="ap-grid" role="radiogroup" aria-label={t("Desktop themes")}>
            {STYLE_PRESETS.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={look === p.id} className={`ap-card ${look === p.id ? "is-on" : ""}`} onClick={() => s.applyPreset(p)}>
                <span className="ap-swatch"><i style={{ background: SWATCH[p.id] ?? "rgba(255,255,255,.2)", backdropFilter: p.style.blur ? "blur(6px)" : undefined }} /></span>
                <span className="ap-name">{t(p.label)}</span>
                {look === p.id && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
          <Button kind="subtle" icon="sliders" onClick={() => setTab("groups")}>{t("More look settings")}</Button>
        </section>
      )}
      {tab === "groups" && (
        <section className="ds-section sh-legacy" data-section="look-groups"><StylePanel s={s} scope={scope} setScope={setScope} /></section>
      )}
      {tab === "layout" && (
        <section className="ds-section" data-section="look-layout">
          <h2 className="ds-t-section">{t("Layout")}</h2>
          <div className="ap-arrange" role="radiogroup" aria-label={t("Layout")}>
            {ARRANGE.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={arrange === a.id} className={`ap-card ${arrange === a.id ? "is-on" : ""}`} onClick={() => s.setArrange({ ...a.patch, panelSpacing: "compact" })}>
                <Mini id={a.id} /><span className="ap-name">{t(a.label)}</span>
              </button>
            ))}
          </div>
          <Slider label={t("Icons per row")} value={s.opts.panelWidth} min={2} max={8} step={1} fmt={(v) => String(v)} onChange={s.setIconsPerRow} />
          <Slider label={t("Space between boxes")} value={s.style.boxSpace} min={BOX_SPACE_MIN} max={BOX_SPACE_MAX} step={2} fmt={(v) => `${v} px`} onChange={(v) => s.setStyle({ boxSpace: v })} />
          <div className="ap-tidy">
            <Button icon="wand" disabled={!moved || s.busy || s.editing}
              onClick={() => ui.confirm({ title: t("Put groups back in rows"), body: t("Put {n} groups back in rows? Their icons move on the desktop. Undo puts them back.", { n: moved }), yes: t("Put back"), onYes: s.tidyUp })}>{t("Put groups back in rows")}</Button>
            <span className="ds-t-desc">{moved ? t("{n} groups you moved or resized go back into neat rows.", { n: moved }) : t("Every group is in its row.")}</span>
          </div>
        </section>
      )}
    </div>
  );
}
