// Widgets page: the Gallery (every widget, with a preview and an Add button) and "On your desktop" (the ones added,
// each with its live face and settings). Two separate views; "Add widget" from anywhere opens the Gallery.
import { useEffect } from "react";
import { useApp } from "../../app/context";
import { usePageState, usePageStateWriter } from "../../app/pageState";
import { widgetKey } from "../../platform/desktopLayer";
import { t } from "../../core/i18n";
import { fold } from "../../core/search";
import { weatherKey, type WidgetKind } from "../../core/widgets";
import { Badge, Button, EmptyState, SearchBox, Seg } from "../../shared/ui";
import { PageHead, toTop, useJumpTarget } from "../../shared/ui/page";
import { Icon } from "../../ui/icons";
import { WidgetFace } from "../../ui/WidgetFace";
import { KINDS, widgetLabel, WidgetSettings } from "../../ui/WidgetsPanel";
import { panelCss } from "../../core/style";
import { noGlass, previewBox } from "../../core/widgets";
import "../pages.css";
import { openOwnLook } from "../appearance/openLook";
import { CAT_OF, CATS, type Cat } from "./widgetCats";
import { LivePreview, useRevealOnChange } from "../../shared/ui/preview";
import { useHeroShot } from "../wallpapers/useHeroShot";

/** What each widget does, for the Gallery. */
const ABOUT: Record<WidgetKind, string> = {
  clock: "The time, in five faces, or another city's time",
  calendar: "This month, with the Hijri date if you like",
  weather: "Weather for a place you choose",
  folder: "The files of a folder, sorted your way; folds to a bar",
  note: "A note or a checklist on your desktop",
  usage: "Processor, memory, graphics, disk and network use",
  specs: "Your PC's hardware: processor, graphics, memory, disks",
  mixer: "The volume of each app that plays sound",
};

/** A drawn sketch of each widget, shaped like the real one: shapes only, no made-up numbers, so a preview never looks
 *  like real data. Cheap on purpose: no live widget runs in the gallery. */
function Sketch({ kind }: { kind: WidgetKind }) {
  const w = (i: number) => ({ ["--w" as string]: `${[72, 46, 88, 58, 34, 66][i % 6]}%` });
  const rows = (k: number, row: (i: number) => JSX.Element) => Array.from({ length: k }, (_, i) => row(i));
  return (
    <div className={`wg-sketch wg-${kind}`} aria-hidden>
      {kind === "calendar" ? (
        <div className="wk-cal"><i className="wk-bar" style={w(1)} /><div className="wk-days">{Array.from({ length: 35 }, (_, i) => <i key={i} className={i === 17 ? "on" : undefined} />)}</div></div>
      ) : kind === "weather" ? (
        <div className="wk-weather"><div className="wk-now"><Icon name="weather" size={34} /><span><i className="wk-big" /><i className="wk-bar" style={w(4)} /></span></div>
          <div className="wk-week">{rows(4, (i) => <span key={i}><i className="wk-dot" /><i className="wk-bar" /></span>)}</div></div>
      ) : kind === "folder" ? (
        <div className="wk-list"><div className="wk-head"><Icon name="folder" size={14} /><i className="wk-bar" style={w(1)} /></div>
          {rows(4, (i) => <div key={i} className="wk-row"><i className="wk-file" /><i className="wk-bar" style={w(i)} /></div>)}</div>
      ) : kind === "usage" ? (
        <div className="wk-list">{rows(4, (i) => <div key={i} className="wk-row"><i className="wk-label" /><i className="wk-track"><b style={w(i + 2)} /></i></div>)}</div>
      ) : kind === "specs" ? (
        <div className="wk-list">{rows(3, (i) => <div key={i} className="wk-row"><i className="wk-chip" /><span className="wk-two"><i className="wk-bar" style={w(i + 2)} /><i className="wk-bar wk-dim" style={w(i + 4)} /></span></div>)}</div>
      ) : kind === "mixer" ? (
        <div className="wk-list">{rows(3, (i) => <div key={i} className="wk-row"><i className="wk-app" /><i className="wk-track"><b style={w(i)} /><u style={w(i)} /></i></div>)}</div>
      ) : <Icon name={kind} size={30} />}
    </div>
  );
}

/** What each widget lets you change, shown under its description (names of its settings, as on its settings page). */
const OPTIONS: Record<WidgetKind, string[]> = {
  clock: ["Clock face", "Seconds", "Time in another city"],
  calendar: ["Hijri date"],
  weather: ["City", "Fahrenheit"],
  folder: ["Folder", "Sort by"],
  note: ["Checklist", "Text color"],
  usage: ["Update every"],
  specs: ["Copy all"],
  mixer: ["Choose apps"],
};

/** Live faces that read nothing from the PC are shown as they are; the others as a sketch. */
const LIVE_PREVIEW: WidgetKind[] = ["clock", "note"];

export default function WidgetsPage() {
  const { s, ui, nav } = useApp();
  const [tab, setTab] = usePageState<"gallery" | "active">("widgets", "tab", "gallery");
  const [q, setQ] = usePageState("widgets", "q", "");
  const [cat, setCat] = usePageState<Cat>("widgets", "cat", "all");
  const [sel, setSel] = usePageState<string | null>("widgets", "sel", null);
  // "Add widget" from anywhere (quick action, search, menus) always lands on the Gallery.
  const write = usePageStateWriter();
  const toGallery = nav.target === "widgets-gallery";
  useEffect(() => { if (toGallery && tab !== "gallery") setTab("gallery"); }, [toGallery, tab, setTab]);
  useEffect(() => { if (toGallery) setCat("all"); }, [toGallery, setCat]); // "Add widget" from anywhere shows every widget
  useJumpTarget(!toGallery || tab === "gallery");
  const words = fold(q).split(/\s+/).filter(Boolean);
  const kinds = KINDS.filter((k) => cat === "all" || CAT_OF[k.id] === cat).filter((k) => !words.length || words.every((w) => fold(`${t(k.label)} ${k.label} ${t(ABOUT[k.id])} ${ABOUT[k.id]}`).includes(w)));
  const current = s.widgets.find((w) => w.id === sel) ?? s.widgets[0] ?? null;
  // At the size it has on the desktop (the preview zooms it to fit; "1:1" shows it at that size).
  const live = current ? previewBox(current, { w: 4000, h: 4000 }) : { w: 0, h: 0 };
  const shot = useHeroShot(s.wallpaper, s.weActive);
  useRevealOnChange(tab === "active" ? current?.id : null, () => document.querySelector("[data-list='widgets'] [aria-selected='true']"));
  useEffect(() => { if (tab === "active" && current && current.id !== sel) setSel(current.id); }, [tab, current, sel, setSel]);

  const add = (kind: WidgetKind) => {
    const id = s.addWidget(kind);
    if (!id) return;
    setSel(id); setTab("active"); toTop();
    ui.note(t("{w} added to your desktop. Ctrl+Z undoes it.", { w: t(KINDS.find((k) => k.id === kind)!.label) }));
  };

  return (
    <div className="sh-page">
      <PageHead title={t("Widgets")} desc={t("Add widgets to your desktop, then change or remove them here. Move them on the Desktop page.")}
        actions={<Seg tabs value={tab} label={t("Widgets view")} onChange={(v) => { setTab(v); toTop(); }} options={[{ id: "gallery", label: t("Gallery") }, { id: "active", label: `${t("On your desktop")} (${s.widgets.length})` }]} />} />
      {tab === "gallery" ? (
        <section className="ds-section" data-section="widgets-gallery" aria-label={t("Gallery")}>
          <div className="wg-tools"><SearchBox value={q} onChange={setQ} label={t("Search widgets")} /></div>
          <div className="wg-cats" role="tablist" aria-label={t("Widget categories")}>
            {CATS.filter(([id]) => id === "all" || KINDS.some((k) => CAT_OF[k.id] === id)).map(([id, label]) => (
              <button key={id} type="button" role="tab" className="ds-chip" aria-selected={cat === id} onClick={() => setCat(id)}>{t(label)}</button>
            ))}
          </div>
          {kinds.length ? (
            <div className="wg-grid">
              {kinds.map((k) => {
                const n = s.widgets.filter((w) => w.kind === k.id).length;
                const sample = { id: "preview-" + k.id, kind: k.id, cell: { col: 0, row: 0 }, size: "m" as const, color: "#3d8bff", lang: "en" as const, face: "digital" as const, title: t("Note"), note: "" };
                return (
                  <article key={k.id} className="wg-card">
                    <div className="wg-prev" style={k.id === "note" ? undefined : panelCss(s.style, "#3d8bff", 1, { w: 220, h: 120 })}>
                      {LIVE_PREVIEW.includes(k.id) ? <div className="wg-face"><WidgetFace w={sample} /></div> : <Sketch kind={k.id} />}
                      <span className="wg-prev-tag">{t("Preview")}</span>
                    </div>
                    <div className="wg-body">
                      <div className="wg-title"><h3 className="ds-t-section">{t(k.label)}</h3>{n > 0 && <Badge kind="success"><Icon name="check" size={12} />{t("{n} on desktop", { n })}</Badge>}</div>
                      <p className="ds-t-desc">{t(ABOUT[k.id])}</p>
                      <ul className="wg-opts" aria-label={t("Settings")}>{["Size", "Color", ...OPTIONS[k.id]].map((o) => <li key={o}>{t(o)}</li>)}</ul>
                      <Button kind={n ? "default" : "primary"} icon="plus" onClick={() => add(k.id)} disabled={s.busy}>{n ? t("Add another") : t("Add")}</Button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : <EmptyState icon="search" title={t("No widget matches “{q}”.", { q: q.trim() })}><Button kind="subtle" onClick={() => { setQ(""); setCat("all"); }}>{t("Clear search")}</Button></EmptyState>}
        </section>
      ) : s.widgets.length && current ? (
        <div className="sh-split">
          <div className="sh-side">
            <div className="ds-list" data-list="widgets" role="listbox" aria-label={t("Widgets on your desktop")}>
              {s.widgets.map((w) => (
                <button key={w.id} type="button" role="option" aria-selected={w.id === current.id} className="sh-item" style={{ ["--c" as string]: w.color }} onClick={() => setSel(w.id)}>
                  <span className="sh-item-ico"><Icon name={w.kind} size={16} /></span>
                  <span className="sh-item-txt"><span className="sh-item-name">{widgetLabel(w)}</span><span className="ds-t-meta">{t(w.size === "s" ? "Small" : w.size === "m" ? "Medium" : "Large")}</span></span>
                </button>
              ))}
            </div>
            <Button icon="plus" onClick={() => { setQ(""); setTab("gallery"); }}>{t("Add widget")}</Button>
          </div>
          <div className="sh-detail">
            <div className="sh-detail-head"><span className="sh-item-ico" style={{ ["--c" as string]: current.color }}><Icon name={current.kind} size={20} /></span><h2 className="ds-t-panel ds-grow">{widgetLabel(current)}</h2></div>
            <div className="sh-work"><div className="sh-work-in">
              {/* The face at its desktop proportions (a folded folder is one row), with the widget's own look. key: a
                  new widget never shows the last one's face for a moment. */}
              <LivePreview page="widgets" natural={live} background={shot?.kind === "image" ? { backgroundImage: `url("${shot.url}")` } : undefined} video={shot?.kind === "video" ? shot.url : undefined}>
                {/* inert: a picture only. Its sliders, rows and buttons never change the sound or open a file. */}
                <div key={current.id} className="wg-live-box" {...{ inert: "" }} style={{ width: live.w, height: live.h, ...(noGlass(current) ? {} : panelCss(s.styleFor("w:" + current.id), current.color, 1, live)) }}>
                  <WidgetFace w={current} preview weather={current.place && s.weather[weatherKey(current.place)]} />
                </div>
              </LivePreview>
              <div className="sh-edit sh-legacy">
                <WidgetSettings s={s} w={current} onStyle={() => openOwnLook(write, nav.go, widgetKey(current.id))} onRemoved={() => setSel(null)} />
              </div>
            </div></div>
          </div>
        </div>
      ) : (
        <EmptyState icon="widget" title={t("No widgets on your desktop yet.")}><Button kind="primary" onClick={() => { setQ(""); setTab("gallery"); }}>{t("Open the gallery")}</Button></EmptyState>
      )}
    </div>
  );
}
