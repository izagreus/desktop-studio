// Settings: ten sections, a search over every setting (and the feature pages that hold their own settings).
// Feature settings live on their feature page; this page holds the app-wide ones. Recovery sits apart and asks first.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp } from "../../app/context";
import type { PageId } from "../../app/nav";
import { usePageState } from "../../app/pageState";
import { getLang, LANGS, t } from "../../core/i18n";
import { buildIndex, searchIndex, type SearchEntry } from "../../core/settingsSearch";
import { appVersion } from "../../platform/api";
import { tools } from "../../platform/tools";
import { Button, Callout, EmptyState, Kbd, SearchBox, Seg, Select, SettingRow, Switch } from "../../shared/ui";
import { PageHead, useJumpTarget } from "../../shared/ui/page";
import { setAppMode, setMotion, storedMotion, useAppLook, type AppMode } from "../../shared/hooks/useAppLook";
import { Icon, type IconName } from "../../ui/icons";
import { isBlack, THEMES } from "../../ui/theme";
import { loadLookFile, saveLook } from "./lookFile";
import { layerErrorText } from "../layer/layerError";

export const SECTIONS = [
  { id: "general", label: "General", icon: "settings" },
  { id: "integration", label: "Desktop Integration", icon: "monitor" },
  { id: "app", label: "App Appearance", icon: "palette" },
  { id: "keys", label: "Keyboard Shortcuts", icon: "keyboard" },
  { id: "perf", label: "Performance", icon: "gauge" },
  { id: "io", label: "Import & Export", icon: "download" },
  { id: "updates", label: "Updates", icon: "refresh" },
  { id: "diag", label: "Diagnostics", icon: "activity" },
  { id: "recovery", label: "Recovery", icon: "lifebuoy" },
  { id: "about", label: "About", icon: "info" },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];
type SecId = (typeof SECTIONS)[number]["id"];

/** One setting row. title/desc are English (translated when shown and when indexed); terms are extra search words. */
interface Row { id: string; sec: SecId; title: string; desc?: string; terms?: string[]; control: ReactNode }

/** Feature pages that hold their own settings: search finds them too, and opens the page at the right place. */
export const FEATURE_ENTRIES: { id: string; page: PageId; title: string; section: string; desc: string; terms: string[] }[] = [
  { id: "island-shape", page: "island", title: "Notch or island", section: "Notch & Island", desc: "Time, music and alerts at the top of the screen", terms: ["notch", "island", "music", "timer", "media", "volume", "caps lock", "microphone", "camera", "keyboard language"] },
  { id: "wall-choose", page: "wallpapers", title: "Wallpaper", section: "Wallpapers", desc: "Pictures and moving wallpapers", terms: ["animated", "video", "wallpaper engine", "scene", "background"] },
  { id: "widgets-gallery", page: "widgets", title: "Add widget", section: "Widgets", desc: "Clock, calendar, weather, notes, folder, mixer, usage and specs", terms: ["gallery", "clock", "calendar", "weather", "note", "folder", "mixer", "usage", "specs", "hardware"] },
  { id: "look-themes", page: "appearance", title: "Desktop themes", section: "Appearance", desc: "The look of your groups and widgets", terms: ["glass", "frosted", "dark", "neon", "pastel", "theme", "style"] },
  { id: "look-groups", page: "appearance", title: "Per-group looks", section: "Appearance", desc: "Give one group its own look", terms: ["own look", "group style"] },
  { id: "look-layout", page: "appearance", title: "Layout and spacing", section: "Appearance", desc: "Where the groups sit and how far apart", terms: ["layout", "spacing", "icons per row", "arrange", "left", "right", "board", "center", "edges"] },
  { id: "profiles-list", page: "profiles", title: "Profiles", section: "Profiles", desc: "Saved set-ups like Gaming and Work", terms: ["profile", "switch", "schedule", "gaming", "work"] },
  { id: "groups-list", page: "groups", title: "Groups", section: "Groups", desc: "Rename groups, choose their apps and sorting rules", terms: ["group", "rules", "sort", "rename", "color", "duplicates", "copies"] },
];

export function resultsText(n: number) {
  if (n === 1) return t("1 result");
  if (getLang() === "ar") {
    // Arabic counts: 2 has its own form, 3-10 the plural, 11 and up the singular.
    if (n === 0) return "لا توجد نتائج";
    if (n === 2) return "نتيجتان";
    if (n >= 11) return `${n} نتيجة`;
  }
  return t("{n} results", { n });
}

export default function SettingsPage() {
  const { s, up, nav, ui } = useApp();
  const [sec, setSec] = usePageState<SecId>("settings", "sec", "general");
  const [q, setQ] = usePageState("settings", "q", "");
  const [active, setActive] = useState(0);
  const [lookMsg, setLookMsg] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const look = useAppLook();
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { let live = true; void appVersion().then((v) => { if (live) setVersion(v); }).catch(() => {}); return () => { live = false; }; }, []);

  const sw = (on: boolean, set: (v: boolean) => void, label: string, disabled?: boolean) => <Switch on={on} onChange={set} label={t(label)} disabled={disabled} />;
  const rows: Row[] = [
    { id: "language", sec: "general", title: "Language", terms: ["arabic", "english", "العربية"], control: (
      <Select value={s.langPref} label={t("Language")} onChange={(v) => s.setLangPref(v)} options={[{ id: "auto" as const, label: t("Windows language") }, ...LANGS.map((l) => ({ id: l.id, label: l.name }))]} />) },
    ...(s.autostart !== null ? [{ id: "autostart", sec: "general" as const, title: "Start with Windows", desc: "Needed to keep your organized desktop after a restart", terms: ["startup", "boot", "login"], control: sw(!!s.autostart, (v) => void s.setAutostart(v), "Start with Windows") }] : []),
    { id: "tray", sec: "general", title: "Icon by the clock", desc: "Closing this window keeps Desktop Studio running there. Right-click the icon to switch profile, edit the desktop or quit.", terms: ["tray", "notification area", "minimize", "close", "quit", "exit"], control: null },
    ...(s.isLive ? [
      { id: "arrange", sec: "general" as const, title: "Arrange icons", desc: "Off = your icons stay where you put them", terms: ["organize", "auto arrange", "pause"], control: sw(!s.paused, (v) => s.setPaused(!v), "Arrange icons") },
      { id: "panels", sec: "integration" as const, title: "Group panels", desc: "The glass and names behind your icons", control: sw(s.features.groups, (groups) => s.setFeature({ groups }), "Group panels") },
      { id: "widgets-on", sec: "integration" as const, title: "Widgets", desc: "Clock, calendar and weather", control: sw(s.features.widgets, (widgets) => s.setFeature({ widgets }), "Widgets") },
      { id: "edit-desktop", sec: "integration" as const, title: "Edit on desktop", desc: "Move groups and widgets right on your desktop. Double-click a group or widget there to start.", control: (
        s.editing ? <Button kind="primary" icon="check" onClick={() => void s.closeEdit()}>{t("Done editing")}</Button> : <Button icon="edit" onClick={() => void s.openEdit()}>{t("Edit on desktop")}</Button>) },
      { id: "layer", sec: "perf" as const, title: "Live layer behind icons", terms: ["wallpaper engine", "performance", "memory"],
        desc: s.weActive ? "Working with Wallpaper Engine (clear glass over your live wallpaper)" : "Needed for widgets and wallpapers. Off = panels are drawn into the Windows wallpaper",
        control: sw(s.widgetsOn, (v) => void s.setWidgetsOn(v), "Live layer behind icons") },
    ] : []),
    { id: "app-color", sec: "app", title: "App color", terms: ["theme", "accent", "black", "oled"], control: (
      <div className="ds-swatches" role="radiogroup" aria-label={t("App color")}>
        {THEMES.map((th) => <button key={th.id} type="button" role="radio" className="ds-swatch" aria-checked={s.theme === th.id} aria-label={t(th.label)} data-tip={t(th.label)}
          style={{ ["--sw" as string]: isBlack(th.id) ? "#000" : `hsl(${th.hue} 85% 55%)` }} onClick={() => s.setTheme(th.id)} />)}
      </div>) },
    { id: "app-mode", sec: "app", title: "Light or dark", desc: "Only this window. Groups and widgets have their own look on the Appearance page.", terms: ["dark", "light", "theme", "mode", "system"], control: (
      <Seg<AppMode> value={look.pref} label={t("Light or dark")} onChange={setAppMode} options={[{ id: "system", label: t("Windows setting") }, { id: "dark", label: t("Dark") }, { id: "light", label: t("Light") }]} />) },
    { id: "motion", sec: "app", title: "Animations", desc: "Off = no movement in this window. Windows' own setting is followed too.", terms: ["reduce motion", "animation", "accessibility"], control: sw(storedMotion(), setMotion, "Animations") },
    ...(s.isLive ? [
      { id: "key-search", sec: "keys" as const, title: "Quick search shortcut", desc: "Ctrl+Alt+F finds anything on your desktop and opens it", terms: ["find", "Ctrl+Alt+F"], control: <span className="sh-key-row"><Kbd>Ctrl+Alt+F</Kbd>{sw(s.searchKeys, s.setSearchKeys, "Quick search shortcut")}</span> },
      ...(s.searchKeys ? [{ id: "search-apps", sec: "keys" as const, title: "Also find apps", desc: "Apps from the Start menu show up after your desktop", control: sw(s.searchApps, s.setSearchApps, "Also find apps") },
        { id: "search-now", sec: "keys" as const, title: "Search your desktop", terms: ["find", "open"], control: <Button icon="search" onClick={s.openSearch}>{t("Search your desktop")}</Button> }] : []),
      { id: "key-note", sec: "keys" as const, title: "Quick note shortcut", desc: "Ctrl+Alt+N opens a new note from anywhere", terms: ["note", "Ctrl+Alt+N"], control: <span className="sh-key-row"><Kbd>Ctrl+Alt+N</Kbd>{sw(s.noteKeys, s.setNoteKeys, "Quick note shortcut")}</span> },
      { id: "key-clean", sec: "keys" as const, title: "Clean screen shortcut", desc: "Ctrl+Alt+H hides icons, taskbar, groups, widgets and the island. Press it again to bring them back.", terms: ["hide", "focus", "Ctrl+Alt+H"],
        control: <span className="sh-key-row"><Kbd>Ctrl+Alt+H</Kbd>{sw(s.cleanKeys, s.setCleanKeys, "Clean screen shortcut")}</span> },
      { id: "clean-now", sec: "keys" as const, title: s.cleanOn ? "Show everything again" : "Clean screen now", terms: ["clean", "hide"], control: <Button onClick={s.toggleClean}>{s.cleanOn ? t("Show everything again") : t("Clean screen now")}</Button> },
      { id: "key-edit", sec: "keys" as const, title: "Edit on desktop shortcut", desc: "Ctrl+Alt+E opens editing on your desktop from anywhere", terms: ["edit", "Ctrl+Alt+E"], control: <span className="sh-key-row"><Kbd>Ctrl+Alt+E</Kbd>{sw(s.shortcut, s.setShortcut, "Edit on desktop shortcut")}</span> },
    ] : []),
    { id: "perf-auto", sec: "perf", title: "Lighter effects on small PCs", desc: "On PCs with 4 cores or less, or little memory, blur is replaced by a plain tint. Moving wallpapers pause while a game or full-screen app runs.", terms: ["blur", "lite", "games", "fps"], control: <span className="ds-badge">{document.documentElement.classList.contains("lite") ? t("On") : t("Off")}</span> },
    { id: "look-save", sec: "io", title: "Save look to a file", desc: "Colours, panels, widgets, notch and wallpaper. Not where your icons are.", terms: ["export", "backup"], control: <Button icon="download" onClick={() => void saveLook(s).then(setLookMsg)}>{t("Save…")}</Button> },
    { id: "look-load", sec: "io", title: "Load a look", desc: lookMsg ?? "From a look file you saved or were sent", terms: ["import", "restore"], control: (
      <><Button icon="upload" onClick={() => file.current?.click()}>{t("Load…")}</Button>
        <input ref={file} type="file" hidden accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadLookFile(s, f).then((m) => { setLookMsg(m); if (m) ui.note(m); }); }} /></>) },
    ...(up.available ? [
      { id: "auto-update", sec: "updates" as const, title: "Find updates automatically", terms: ["update", "version"], control: sw(up.auto, up.setAuto, "Find updates automatically") },
      { id: "check-update", sec: "updates" as const, title: "Check for updates", desc: up.phase === "idle" && !up.auto ? "Only when you press this" : UPDATE_TEXT[up.phase] + (up.phase === "latest" && up.version ? ` (${up.version})` : ""),
        control: <Button icon="refresh" disabled={up.phase === "checking" || up.phase === "installing"} onClick={up.check}>{t("Check now")}</Button> },
    ] : [{ id: "updates-store", sec: "updates" as const, title: "Updates", desc: "This version is updated by the Microsoft Store, or by installing a new version from the website.", control: null }]),
    ...(s.isLive ? [{ id: "report", sec: "diag" as const, title: "Save a problem report", desc: "If icons are not arranged right. Saved in Documents, Desktop Studio folder, for you to send. No file names in it.", terms: ["bug", "log", "problem"],
      control: <Button icon="download" onClick={() => { const text = s.reportText(); if (text) void tools.saveReport(text).then(() => ui.note(t("Report saved in Documents, Desktop Studio folder"))).catch((e) => s.setError(String(e))); }}>{t("Save report")}</Button> }] : []),
    { id: "feedback", sec: "diag", title: "Send feedback", desc: "Report a problem or suggest an idea", terms: ["bug", "idea", "contact"], control: <Button onClick={() => void tools.feedback("idea").catch((e) => s.setError(String(e)))}>{t("Send feedback")}</Button> },
    { id: "resort", sec: "recovery", title: "Re-sort icons into groups", desc: "Your groups, their names and colours are replaced by new ones sorted by type, and icons move on the desktop. Undo puts them back.", terms: ["start over", "reset groups"],
      control: <Button kind="danger" icon="refresh" onClick={() => ui.confirm({ title: t("Re-sort icons into groups"), body: t("Start all groups over? Your groups, their names and colours are replaced by new ones sorted by type, and icons move on the desktop. Undo puts them back."), yes: t("Start over"), danger: true, onYes: s.resetGroups })}>{t("Re-sort…")}</Button> },
    { id: "reset", sec: "recovery", title: "Reset to default settings", desc: "Layout, look, island and wallpaper go back to the defaults. Your groups and widgets stay.", terms: ["defaults", "restore"],
      control: <Button kind="danger" icon="refresh" onClick={() => ui.confirm({ title: t("Reset to default settings"), body: t("Put layout, look, island and wallpaper back to the defaults? Your groups and widgets stay."), yes: t("Reset"), danger: true, onYes: s.resetSettings })}>{t("Reset…")}</Button> },
    ...(s.isLive ? [{ id: "restore", sec: "recovery" as const, title: "Restore my original desktop", desc: "Icons, icon settings and wallpaper as before the first run. Arranging, widgets and the notch switch off; your groups are kept.", terms: ["original", "rollback", "uninstall"],
      control: <Button kind="danger" icon="lifebuoy" onClick={() => ui.confirm({ title: t("Restore my original desktop"), body: t("Put the desktop back as it was before Desktop Studio? Every icon goes back to its place, with your icon settings and Windows wallpaper. Arranging, widgets and the notch switch off; your groups are kept."), yes: t("Restore"), danger: true, onYes: () => void s.restoreOriginal() })}>{t("Restore…")}</Button> }] : []),
    { id: "about", sec: "about", title: "Desktop Studio", desc: version ? t("Version {v}", { v: version }) + " · Nezero Studio" : "Nezero Studio", terms: ["version", "about", "nezero"], control: null },
  ];

  // The index is built once per language and set of rows (not per keystroke); a keystroke only scores it.
  // Entries are plain text; their JSON is the memo key, so the index is rebuilt only when a text changes.
  const entries: SearchEntry[] = [
    ...rows.map((r) => ({ id: r.id, page: "settings", section: r.sec, sectionLabel: t(SECTIONS.find((x) => x.id === r.sec)!.label), title: t(r.title), desc: r.desc ? t(r.desc) : undefined,
      terms: [r.title, r.desc ?? "", ...(r.terms ?? [])] })),
    ...SECTIONS.map((x) => ({ id: "sec:" + x.id, page: "settings", section: x.id, sectionLabel: t("Settings"), title: t(x.label), terms: [x.label] })),
    ...FEATURE_ENTRIES.map((f) => ({ id: f.id, page: f.page, section: f.section, sectionLabel: t(f.section), title: t(f.title), desc: t(f.desc), terms: [f.title, f.section, f.desc, ...f.terms] })),
  ];
  const key = JSON.stringify(entries);
  const index = useMemo(() => buildIndex(JSON.parse(key) as SearchEntry[]), [key]);
  const hits = useMemo(() => searchIndex(index, q), [index, q]);
  useEffect(() => setActive(0), [q]);
  useJumpTarget();

  const open = (e: SearchEntry) => {
    setQ("");
    if (e.page !== "settings") { nav.go(e.page as PageId, e.id); return; }
    if (e.id.startsWith("sec:")) { setSec(e.section as SecId); return; }
    setSec(e.section as SecId);
    nav.go("settings", e.id);
  };
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!hits.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length); }
    else if (e.key === "Enter") { e.preventDefault(); open(hits[active]); }
  };
  const cur = SECTIONS.find((x) => x.id === sec) ?? SECTIONS[0];
  const shown = rows.filter((r) => r.sec === cur.id);

  return (
    <div className="sh-page">
      <PageHead title={t("Settings")} desc={t("For the whole app. Groups, widgets, the notch and wallpapers have their own pages.")} />
      <div className="st-wrap">
        <div className="st-side">
          <SearchBox value={q} onChange={setQ} label={t("Search settings")} onKeyDown={keys} role="combobox" aria-expanded={!!q} aria-controls="st-results"
            aria-activedescendant={q && hits.length ? `st-hit-${active}` : undefined} data-test="settings-search" />
          <nav className="st-nav" aria-label={t("Settings categories")}>
            {SECTIONS.map((x) => (
              <button key={x.id} type="button" className={`st-cat ${x.id === "recovery" ? "danger" : ""}`} aria-current={!q && x.id === cur.id ? "page" : undefined} onClick={() => { setQ(""); setSec(x.id); }}>
                <Icon name={x.icon} size={16} /><span>{t(x.label)}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="st-main">
          {q.trim() ? (hits.length ? (
            <div className="st-results">
              <p className="ds-t-desc" role="status">{resultsText(hits.length)}</p>
              <div id="st-results" role="listbox" aria-label={t("Search settings")} className="ds-list">
                {hits.map((h, i) => (
                  <button key={h.id} id={`st-hit-${i}`} type="button" role="option" aria-selected={i === active} className={`st-hit ${i === active ? "is-active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => open(h)}>
                    <Icon name={h.page === "settings" ? SECTIONS.find((x) => x.id === h.section)?.icon ?? "settings" : "arrow"} size={16} />
                    <span className="st-hit-txt"><span className="name">{h.title}</span>{h.desc && <span className="ds-t-desc">{h.desc}</span>}</span>
                    <span className="ds-t-meta">{h.sectionLabel}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState icon="search" title={t("No setting matches “{q}”.", { q: q.trim() })}>
              <span className="ds-t-desc">{t("Try another word, for example “startup”, “theme” or “island”.")}</span>
              <Button kind="subtle" onClick={() => setQ("")}>{t("Clear search")}</Button>
            </EmptyState>
          )) : (
            <section className="st-body" aria-labelledby="st-title">
              <h2 id="st-title" className="ds-t-panel">{t(cur.label)}</h2>
              {/* Why the live layer is off (unsupported Windows build, or it could not come back after Explorer restarted). */}
              {s.widgetError && (cur.id === "perf" || cur.id === "integration") && <Callout kind="danger"><span data-test="layer-error">{layerErrorText(s.widgetError)}</span> <Button size="sm" onClick={() => void s.setWidgetsOn(true)}>{t("Try again")}</Button></Callout>}
              {cur.id === "recovery" && <Callout kind="warn">{t("These actions change many things at once. Each one asks first, and the ones that move icons can be undone.")}</Callout>}
              <div className={cur.id === "recovery" ? "ds-danger-zone" : "st-rows"}>
                {shown.map((r) => <SettingRow key={r.id} anchor={r.id} title={t(r.title)} desc={r.desc && t(r.desc)}>{r.control}</SettingRow>)}
                {!shown.length && <p className="ds-t-desc">{t("Nothing to set here in the browser preview.")}</p>}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

const UPDATE_TEXT: Record<string, string> = {
  idle: "New versions are also found automatically",
  checking: "Checking…",
  latest: "You have the latest version",
  ready: "A new version is ready to install",
  installing: "Installing…",
  failed: "Could not check. Are you online?",
};
