import { useEffect, useRef, useState } from "react";
import { parseLook } from "../core/look";
import { tools } from "../platform/tools";
import { BOX_SPACE_MAX, BOX_SPACE_MIN, presetOf, STYLE_PRESETS, type PanelStyle } from "../core/style";
import type { LayoutOptions } from "../core/types";
import { LANGS, t } from "../core/i18n";
import { GLASS_TINT, island, showOf, type IslandShow } from "../platform/island";
import { Canvas } from "./Canvas";
import { GroupsPanel } from "./GroupsPanel";
import { Icon, Logo, Mini } from "./icons";
import { Slider, StylePanel } from "./StylePanel";
import { Toggle } from "./Toggle";
import { useStudio, type Studio } from "./useStudio";
import { WallpaperPanel } from "./WallpaperPanel";
import { useUpdate, type Updates } from "./useUpdate";
import { THEMES, isBlack } from "./theme";

type Arrange = { id: string; label: string; hint: string; patch: Partial<LayoutOptions> };
const ARRANGE: Arrange[] = [
  { id: "left", label: "Left", hint: "Columns of groups on the left", patch: { panelArrange: "stack", anchor: "left" } },
  { id: "right", label: "Right", hint: "Columns of groups on the right", patch: { panelArrange: "stack", anchor: "right" } },
  { id: "spread", label: "Spread", hint: "Spread across the whole screen", patch: { panelArrange: "spread" } },
  { id: "board", label: "Board", hint: "Rows along the top, centred", patch: { panelArrange: "board" } },
  { id: "center", label: "Center", hint: "Gathered in the middle", patch: { panelArrange: "center" } },
  { id: "edges", label: "Edges", hint: "Both sides, middle left clear", patch: { panelArrange: "edges" } },
];
const PRESET_SWATCH: Record<string, string> = {
  glass: "linear-gradient(140deg, rgba(255,255,255,.55), rgba(120,160,255,.25))",
  clear: "linear-gradient(140deg, rgba(255,255,255,.25), rgba(255,255,255,.05))",
  frosted: "linear-gradient(140deg, rgba(255,255,255,.85), rgba(200,215,240,.6))",
  dark: "linear-gradient(140deg, #2a2f3a, #0e1016)",
  color: "linear-gradient(140deg, #3d8bff, #c678dd)",
  folders: "linear-gradient(180deg, rgba(255,255,255,.75) 0 28%, rgba(140,170,255,.35) 28%)",
  mono: "linear-gradient(140deg, rgba(160,170,190,.6), rgba(70,78,96,.5))",
  pastel: "linear-gradient(140deg, #ffb3ba, #bae1ff 55%, #d7baff)",
  neon: "linear-gradient(140deg, #00e5ff, #ff2bd6 60%, #a6ff00)",
  sunset: "linear-gradient(140deg, #ff7e5f, #feb47b 50%, #c471ed)",
};

/** The preset that matches the shared look, if any. */
function lookId(st: PanelStyle) {
  return presetOf(st)?.id;
}

function arrangeId(o: LayoutOptions) {
  const a = o.panelArrange ?? "stack";
  return a === "stack" ? (o.anchor === "right" ? "right" : "left") : a;
}

function StatusPill({ s }: { s: Studio }) {
  const text: Record<Studio["status"], string> = {
    loading: t("Reading your desktop…"),
    error: t("Can't read the desktop"),
    preview: t("Preview with sample icons"),
    applying: t("Arranging…"),
    live: t("Live on your desktop"),
    paused: t("Not arranging icons"),
    "needs-arrange": t("{n} icons out of place", { n: s.outOfPlace }),
  };
  return (
    <div className={`status ${s.status}`}>
      <span className="status-dot" />
      <span>{text[s.status]}</span>
      {s.status === "paused" && <button className="link" onClick={() => s.setPaused(false)}>{t("Turn on")}</button>}
      {s.status === "needs-arrange" && !s.blocker && <button className="link" onClick={s.arrange}>{t("Arrange")}</button>}
    </div>
  );
}

const UPDATE_TEXT: Record<Updates["phase"], string> = {
  idle: "New versions are also found automatically",
  checking: "Checking…",
  latest: "You have the latest version",
  ready: "A new version is ready to install",
  installing: "Installing…",
  failed: "Could not check. Are you online?",
};

/** Saves the look; in a plain browser it is downloaded instead. Returns a short note for the Settings menu. */
async function saveLook(s: Studio): Promise<string | null> {
  const text = s.lookText();
  if (!text) return null;
  if (!tools.available()) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "Desktop Studio look.json" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return t("Look saved");
  }
  try { await tools.saveLook(text); return t("Look saved in Documents, Desktop Studio folder"); } catch (e) { s.setError(t("The look could not be saved: {e}", { e: String(e) })); return null; }
}

async function loadLookFile(s: Studio, f: File): Promise<string | null> {
  const look = f.size < 2_000_000 ? parseLook(await f.text()) : null;
  if (!look) { s.setError(t("This is not a Desktop Studio look file.")); return null; }
  s.loadLook(look);
  return t("Look loaded");
}

function Settings({ s, up, onClose }: { s: Studio; up: Updates; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const [sureReset, setSureReset] = useState(false);
  const [lookMsg, setLookMsg] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A click on the Settings button itself is left to the button, which toggles the box closed.
    const off = (e: MouseEvent) => { const el = e.target as Element; if (box.current && !box.current.contains(el) && !el.closest?.("[data-settings-btn]")) onClose(); };
    const t = setTimeout(() => window.addEventListener("mousedown", off));
    return () => { clearTimeout(t); window.removeEventListener("mousedown", off); };
  }, [onClose]);
  return (
    <div className="popover settings" ref={box} role="dialog" aria-label={t("Settings")}>
      <h3 className="set-head">{t("General")}</h3>
      <label className="lang-row"><span className="toggle-text"><b>{t("Language")}</b></span>
        <select value={s.langPref} onChange={(e) => s.setLangPref(e.target.value as typeof s.langPref)} aria-label={t("Language")}>
          <option value="auto">{t("Windows language")}</option>
          {LANGS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      <div className="theme-row"><span className="toggle-text"><b>{t("App color")}</b></span>
        <div className="theme-swatches" role="radiogroup" aria-label={t("App color")}>
          {THEMES.map((th) => (
            <button key={th.id} role="radio" aria-checked={s.theme === th.id} aria-label={t(th.label)} title={t(th.label)}
              className={`${s.theme === th.id ? "on" : ""} ${isBlack(th.id) ? "black" : ""}`} style={{ ["--sw" as string]: isBlack(th.id) ? "#000" : `hsl(${th.hue} 85% 55%)` }} onClick={() => s.setTheme(th.id)} />
          ))}
        </div>
      </div>
      {s.autostart !== null && <Toggle on={!!s.autostart} onChange={(v) => void s.setAutostart(v)} label={t("Start with Windows")} hint={t("Needed to keep your organized desktop after a restart")} />}

      {s.isLive && <>
        <h3 className="set-head">{t("Desktop")}</h3>
        <Toggle on={!s.paused} onChange={(v) => s.setPaused(!v)} label={t("Arrange icons")} hint={t("Off = your icons stay where you put them")} />
        <Toggle on={s.features.groups} onChange={(groups) => s.setFeature({ groups })} label={t("Group panels")} hint={t("The glass and names behind your icons")} />
        <Toggle on={s.features.widgets} onChange={(widgets) => s.setFeature({ widgets })} label={t("Widgets")} hint={t("Clock, calendar and weather")} />
        <Toggle on={s.widgetsOn} onChange={(v) => void s.setWidgetsOn(v)} label={t("Live layer behind icons")}
          hint={s.weActive ? t("Working with Wallpaper Engine (clear glass over your live wallpaper)") : t("Needed for widgets and wallpapers. Off = panels are drawn into the Windows wallpaper")} />
      </>}
      {s.widgetError && <p className="note">{s.widgetError}</p>}

      {s.isLive && <>
        <h3 className="set-head">{t("Shortcuts")}</h3>
        <Toggle on={s.shortcut} onChange={s.setShortcut} label={t("Edit shortcut")} hint={t("Ctrl+Alt+E opens desktop editing from anywhere in Windows")} />
        <Toggle on={s.searchKeys} onChange={s.setSearchKeys} label={t("Quick search shortcut")} hint={t("Ctrl+Alt+F finds anything on your desktop and opens it")} />
        <Toggle on={s.noteKeys} onChange={s.setNoteKeys} label={t("Quick note shortcut")} hint={t("Ctrl+Alt+N opens a new note from anywhere")} />
        {s.searchKeys && <Toggle on={s.searchApps} onChange={s.setSearchApps} label={t("Also find apps")} hint={t("Apps from the Start menu show up after your desktop")} />}
        {s.searchKeys && <button className="menu-btn sub" onClick={() => { s.openSearch(); onClose(); }}>{t("Search your desktop")}<small>Ctrl+Alt+F</small></button>}
        <Toggle on={s.cleanKeys} onChange={s.setCleanKeys} label={t("Clean screen shortcut")} hint={t("Ctrl+Alt+H hides icons, taskbar, groups, widgets and the island. Press it again to bring them back.")} />
        {s.cleanKeys && <button className="menu-btn sub" onClick={s.toggleClean}>{s.cleanOn ? t("Show everything again") : t("Clean screen now")}<small>Ctrl+Alt+H</small></button>}
      </>}

      <h3 className="set-head">{t("Look file")}</h3>
      <button className="menu-btn" onClick={() => void saveLook(s).then(setLookMsg)}>{t("Save look to a file")}<small>{t("Colours, panels, widgets, notch and wallpaper. Not where your icons are.")}</small></button>
      <label className="menu-btn file-btn">{t("Load a look")}<small>{lookMsg ?? t("From a look file you saved or were sent")}</small>
        <input type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadLookFile(s, f).then(setLookMsg); }} />
      </label>

      {up.available && <>
        <h3 className="set-head">{t("Updates")}</h3>
        <Toggle on={up.auto} onChange={up.setAuto} label={t("Find updates automatically")} />
        <button className="menu-btn" disabled={up.phase === "checking" || up.phase === "installing"} onClick={up.check}>{t("Check for updates")}<small>{up.phase === "idle" && !up.auto ? t("Only when you press this") : t(UPDATE_TEXT[up.phase])}{up.phase === "latest" && up.version ? ` (${up.version})` : ""}</small></button>
      </>}

      <h3 className="set-head">{t("Fix and reset")}</h3>
      <button className="menu-btn" onClick={() => { s.resetGroups(); onClose(); }}>{t("Re-sort icons into groups")}<small>{t("Start the groups over automatically")}</small></button>
      {sureReset ? (
        <div className="confirm-row">
          <span>{t("Put layout, look, island and wallpaper back to the defaults? Your groups and widgets stay.")}</span>
          <button className="btn danger" onClick={() => { s.resetSettings(); onClose(); }}>{t("Reset")}</button>
          <button className="btn ghost" onClick={() => setSureReset(false)}>{t("Cancel")}</button>
        </div>
      ) : (
        <button className="menu-btn" onClick={() => setSureReset(true)}>{t("Reset to default settings")}<small>{t("Layout, look, island and wallpaper")}</small></button>
      )}
      {s.isLive && (sure ? (
        <div className="confirm-row">
          <span>{t("Put the desktop back as it was before Desktop Studio? Every icon goes back to its place, with your icon settings and Windows wallpaper. Arranging, widgets and the notch switch off; your groups are kept.")}</span>
          <button className="btn danger" onClick={() => { void s.restoreOriginal(); onClose(); }}>{t("Restore")}</button>
          <button className="btn ghost" onClick={() => setSure(false)}>{t("Cancel")}</button>
        </div>
      ) : (
        <button className="menu-btn" onClick={() => setSure(true)}>{t("Restore my original desktop")}<small>{t("Icons, icon settings and wallpaper as before the first run")}</small></button>
      ))}

      <div className="sep" />
      {s.isLive && <button className="menu-btn" onClick={() => { const text = s.reportText(); if (text) void tools.saveReport(text).then(() => setLookMsg(null)).catch((e) => s.setError(String(e))); }}>{t("Save a problem report")}<small>{t("If icons are not arranged right. Saved in Documents, Desktop Studio folder, for you to send. No file names in it.")}</small></button>}
      <button className="menu-btn" onClick={() => void tools.feedback("idea").catch((e) => s.setError(String(e)))}>{t("Send feedback")}<small>{t("Report a problem or suggest an idea")}</small></button>
    </div>
  );
}

function ConsentDialog({ s }: { s: Studio }) {
  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-labelledby="consent-title">
      <div className="dialog">
        <Logo size={44} />
        <h2 id="consent-title">{t("Let Desktop Studio arrange your desktop?")}</h2>
        <p>{t("From now on, changes you make here move your desktop icons right away. You only need to allow this once.")}</p>
        <ul>
          <li>{t("Only icon positions change. Files are never moved, renamed or deleted.")}</li>
          <li>{t("Every change can be undone, and a restore point is saved first.")}</li>
          <li>{t("You can pause this anytime in Settings.")}</li>
        </ul>
        <div className="dialog-actions">
          <button className="btn ghost" onClick={s.notNow}>{t("Not now")}</button>
          <button className="btn primary" autoFocus onClick={s.allow}>{t("Allow")}</button>
        </div>
      </div>
    </div>
  );
}

/** A profile's daily switch time; empty = off. */
function TimeBox({ s, id, at }: { s: Studio; id: string; at?: string }) {
  return <input type="time" className={`prof-time ${at ? "set" : ""}`} value={at ?? ""} aria-label={t("Switch at")} title={t("Switch to this profile every day at this time")}
    onChange={(e) => s.setProfileTime(id, e.target.value)} />;
}

function ProfileMenu({ s }: { s: Studio }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null); // the name being typed for a new profile
  const [sure, setSure] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = () => { setOpen(false); setName(null); setSure(null); };
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("mousedown", off); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", off); window.removeEventListener("keydown", esc); };
  }, [open]);
  const { active, list } = s.profiles;
  const stuck = s.busy || s.editing;
  return (
    <div className="anchor" ref={box}>
      <button className={`btn ghost ${open ? "on" : ""}`} aria-expanded={open} title={t("Switch between whole desktop set-ups")} onClick={() => setOpen((v) => !v)}>
        <Icon name="profiles" size={17} /><span className="prof-now" dir="auto">{list.find((p) => p.id === active)?.name ?? t("Profiles")}</span><Icon name="down" size={14} />
      </button>
      {open && (
        <div className="popover profiles" role="dialog" aria-label={t("Profiles")}>
          {list.length < 2 && <p className="note">{t("Save different set-ups, for example Gaming and Work. Each keeps its own groups, widgets, look, wallpaper and island.")}</p>}
          {list.map((p) => sure === p.id ? (
            <div className="confirm-row" key={p.id}>
              <span>{t("Remove “{name}”? Your desktop and files stay as they are.", { name: "\u2068" + p.name + "\u2069" })}</span>
              <button className="btn danger" onClick={() => { s.removeProfile(p.id); setSure(null); }}>{t("Remove")}</button>
              <button className="btn ghost" onClick={() => setSure(null)}>{t("Cancel")}</button>
            </div>
          ) : (
            <div className={`prof ${p.id === active ? "on" : ""}`} key={p.id}>
              {p.id === active
                ? <><span className="prof-dot" aria-label={t("Active")}><Icon name="check" size={16} /></span><input key={p.name} dir="auto" aria-label={t("Profile name")} title={t("Click to rename")} maxLength={30} defaultValue={p.name}
                    onBlur={(e) => s.renameProfile(p.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /><TimeBox s={s} id={p.id} at={p.at} /></>
                : <><button className="prof-go" disabled={stuck} onClick={() => { s.switchProfile(p.id); setOpen(false); }}><span className="prof-dot" /><span dir="auto">{p.name}</span></button>
                  <TimeBox s={s} id={p.id} at={p.at} />
                  <button className="icon-btn" aria-label={`${t("Remove")} ${p.name}`} title={t("Remove")} onClick={() => setSure(p.id)}><Icon name="close" size={15} /></button></>}
            </div>
          ))}
          {list.length > 1 && <p className="prof-hint">{t("Set a time and the desktop switches to that profile by itself every day. It waits while a game or other full-screen app is open.")}</p>}
          {name === null
            ? <button className="menu-btn" disabled={stuck} onClick={() => setName("")}>{t("+ New profile")}<small>{t("Starts as a copy of your desktop now")}</small></button>
            : <form className="prof-new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { s.addProfile(name); setName(null); } }}>
                <input autoFocus dir="auto" aria-label={t("New profile name")} placeholder={t("Name, e.g. Gaming")} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
                <button className="btn primary" disabled={!name.trim() || stuck}>{t("Create")}</button>
              </form>}
        </div>
      )}
    </div>
  );
}

export function App() {
  const s = useStudio();
  const up = useUpdate();
  const [drawer, setDrawer] = useState<null | "style" | "wallpaper" | "notch">(null);
  const [scope, setScope] = useState("all"); // what Customize edits: all groups, one group or one widget
  const [settings, setSettings] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [startupHidden, setStartupHidden] = useState(() => localStorage.getItem("desktop-studio.startup-note") === "off");
  const [editTipHidden, setEditTipHidden] = useState(() => localStorage.getItem("desktop-studio.edit-tip") === "off");
  const hideEditTip = () => { localStorage.setItem("desktop-studio.edit-tip", "off"); setEditTipHidden(true); };
  const o = s.opts;
  // The bar's two pop-ups: closed by a click outside the bar or Esc.
  const [menu, setMenu] = useState<null | "layout" | "look">(null);
  const barRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: MouseEvent) => { if (!barRef.current?.contains(e.target as Node)) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [menu]);
  const arrange = ARRANGE.find((a) => a.id === arrangeId(o));
  const look = STYLE_PRESETS.find((p) => p.id === lookId(s.style));
  const swatch = (id: string) => `${PRESET_SWATCH[id]}, linear-gradient(160deg, #3f8df0, #5a3fc0 55%, #16244a)`;
  const openDrawer = (d: "style" | "wallpaper" | "notch") => { setMenu(null); setDrawer((v) => (v === d ? null : d)); };

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><Logo size={30} />Desktop Studio</div>
        <StatusPill s={s} />
        <span className="grow" />
        <ProfileMenu s={s} />
        <button className="btn ghost" disabled={!s.canUndo || s.busy} onClick={s.undo} title={t("Undo the last change")}><Icon name="undo" size={17} />{t("Undo")}</button>
        {s.isLive && (
          <button className="btn primary" onClick={() => void (s.editing ? s.closeEdit() : s.openEdit())} title={t("Drag and resize groups right on your desktop (Ctrl+Alt+E)")}>
            <Icon name={s.editing ? "check" : "edit"} size={17} />{s.editing ? t("Done editing") : t("Edit on desktop")}
            {!s.editing && s.shortcut && <kbd className="kbd">Ctrl+Alt+E</kbd>}
          </button>
        )}
        <div className="anchor">
          <button className={`icon-btn ${settings ? "on" : ""}`} data-settings-btn aria-label={t("Settings")} title={t("Settings")} aria-expanded={settings} onClick={() => setSettings((v) => !v)}><Icon name="settings" size={20} /></button>
          {settings && <Settings s={s} up={up} onClose={() => setSettings(false)} />}
        </div>
      </header>

      {s.isLive && s.shortcut && !editTipHidden && !s.editing && (
        <div className="toast edit-tip" role="status">
          <Icon name="edit" size={17} />
          <span>{t("Tip: press")} <kbd className="kbd">Ctrl+Alt+E</kbd> {t("anywhere in Windows to move and resize your groups right on the desktop. Press Esc when you are done.")}</span>
          <button className="btn primary small" onClick={() => { hideEditTip(); void s.openEdit(); }}>{t("Try it")}</button>
          <button className="link" onClick={hideEditTip}>{t("Got it")}</button>
        </div>
      )}
      {s.isLive && s.autostart === false && !startupHidden && (
        <div className="toast startup-note" role="status">
          <span>{t("To keep your desktop organized after you restart the computer, Desktop Studio has to start with Windows. Without it, the groups and panels disappear until you open the app again.")}</span>
          <button className="btn primary small" onClick={() => void s.setAutostart(true)}>{t("Turn on")}</button>
          <button className="link" onClick={() => { localStorage.setItem("desktop-studio.startup-note", "off"); setStartupHidden(true); }}>{t("Not now")}</button>
        </div>
      )}

      {(up.phase === "ready" || up.phase === "installing") && (
        <div className="toast startup-note" role="status">
          <span>{up.note ? t("The update could not be installed ({note}). Try again, or download it from the website.", { note: up.note }) : t("Version {v} is ready. Your groups and settings are kept.", { v: up.version ?? "" })}</span>
          <button className="btn primary small" disabled={up.phase === "installing"} onClick={up.install}>{up.phase === "installing" ? t("Installing…") : t("Update now")}</button>
        </div>
      )}

      {s.blocker && <div className="toast" role="status">{s.blocker}</div>}

      {s.error && (
        <div className="toast" role="status">
          {s.error}
          <button className="link" onClick={() => s.setError(null)}>{t("Dismiss")}</button>
        </div>
      )}

      <main className="main">
        <GroupsPanel s={s} onStyle={(id) => { setScope(id); setDrawer("style"); }} />
        <section className="stage">
          <Canvas s={s} selected={selected} onSelect={setSelected} />
          <footer className="bar" ref={barRef}>
            {/* Layout and look: the current choice shows, the rest opens above the bar. */}
            <div className="bar-group">
              <div className="anchor">
                <button className={`pick choice ${menu === "layout" ? "on" : ""}`} aria-haspopup="true" aria-expanded={menu === "layout"} title={t("Layout")} onClick={() => setMenu((m) => (m === "layout" ? null : "layout"))}>
                  <Mini id={arrange?.id ?? "left"} /><span>{t(arrange?.label ?? "Layout")}</span><Icon name="down" size={13} />
                </button>
                {menu === "layout" && (
                  <div className="bar-pop">
                    <h3>{t("Layout")}</h3>
                    <div className="bar-pop-grid" role="group" aria-label={t("Layout")}>
                      {ARRANGE.map((a) => (
                        <button key={a.id} title={t(a.hint)} className={`pick ${arrange?.id === a.id ? "on" : ""}`} aria-pressed={arrange?.id === a.id} onClick={() => s.setArrange({ ...a.patch, panelSpacing: "compact" })}><Mini id={a.id} />{t(a.label)}</button>
                      ))}
                    </div>
                    <Slider label={t("Icons per row")} value={o.panelWidth} min={2} max={8} step={1} fmt={(v) => String(v)} onChange={s.setIconsPerRow} />
                    <Slider label={t("Space between boxes")} value={s.style.boxSpace} min={BOX_SPACE_MIN} max={BOX_SPACE_MAX} step={2} fmt={(v) => `${v} px`} onChange={(v) => s.setStyle({ boxSpace: v })} />
                  </div>
                )}
              </div>
              <div className="anchor">
                <button className={`pick choice look ${menu === "look" ? "on" : ""}`} aria-haspopup="true" aria-expanded={menu === "look"} title={t("Look")} onClick={() => setMenu((m) => (m === "look" ? null : "look"))}>
                  <i style={{ background: swatch(look?.id ?? "glass") }} /><span>{look ? t(look.label) : t("Look")}</span><Icon name="down" size={13} />
                </button>
                {menu === "look" && (
                  <div className="bar-pop">
                    <h3>{t("Look")}</h3>
                    <div className="bar-pop-grid" role="group" aria-label={t("Look")}>
                      {STYLE_PRESETS.map((p) => (
                        <button key={p.id} title={t(p.label)} className={`pick look ${look?.id === p.id ? "on" : ""}`} aria-pressed={look?.id === p.id} onClick={() => s.applyPreset(p)}><i style={{ background: swatch(p.id) }} />{t(p.label)}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <button className="pick choice" title={t("Put every group back in its place, in neat rows. Forgets groups you moved or resized")} disabled={s.busy || s.editing} onClick={() => { setMenu(null); s.tidyUp(); }}>
                <Icon name="tidy" size={17} /><span>{t("Tidy up")}</span>
              </button>
            </div>
            {/* The three big parts of the app get the most room. */}
            <div className="bar-group more">
              <button className={`feature ${drawer === "style" ? "on" : ""}`} aria-expanded={drawer === "style"} onClick={() => openDrawer("style")}><Icon name="sliders" size={20} />{t("Customize")}</button>
              <button className={`feature ${drawer === "wallpaper" ? "on" : ""}`} aria-expanded={drawer === "wallpaper"} onClick={() => openDrawer("wallpaper")}><Icon name="image" size={20} />{t("Wallpaper")}</button>
              {s.isLive && <button className={`feature ${drawer === "notch" ? "on" : ""}`} aria-expanded={drawer === "notch"} onClick={() => openDrawer("notch")}><Icon name="notch" size={20} />{t("Notch")}</button>}
            </div>
          </footer>
        </section>
        {drawer && (
          <aside className="drawer" aria-label={drawer === "style" ? t("Customize") : drawer === "notch" ? t("Notch and island") : t("Wallpaper")}>
            <div className="drawer-head">
              <h2>{drawer === "style" ? t("Customize") : drawer === "notch" ? t("Notch and island") : t("Wallpaper")}</h2>
              <button className="icon-btn" aria-label={t("Close")} onClick={() => setDrawer(null)}><Icon name="close" /></button>
            </div>
            {drawer === "style" ? <StylePanel s={s} scope={scope} setScope={setScope} /> : drawer === "notch" ? <NotchPanel s={s} /> : <WallpaperPanel s={s} />}
          </aside>
        )}
      </main>

      {s.askConsent && <ConsentDialog s={s} />}
    </div>
  );
}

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

function NotchPanel({ s }: { s: Studio }) {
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
            {[false, true].map((g) => <button key={String(g)} className={!!s.islandLook.glass === g ? "on" : ""} aria-pressed={!!s.islandLook.glass === g}
              onClick={() => { if (!!s.islandLook.glass !== g) s.setIslandLook({ ...s.islandLook, glass: g, opacity: g ? GLASS_TINT : 1 }); }}>{g ? t("Glass") : t("Solid")}</button>)}
          </div>
          <label><input type="color" value={s.islandLook.color} onChange={(e) => s.setIslandLook({ ...s.islandLook, color: e.target.value })} />{t("Color")}</label>
          <label><input type="color" value={s.islandLook.text} onChange={(e) => s.setIslandLook({ ...s.islandLook, text: e.target.value })} />{t("Text")}</label>
          <label>{s.islandLook.glass ? t("Tint") : t("Opacity")}<input type="range" min={s.islandLook.glass ? 0 : 0.1} max={1} step={0.01} value={s.islandLook.opacity} onChange={(e) => s.setIslandLook({ ...s.islandLook, opacity: +e.target.value })} /></label>
        </div>
      )}
      {s.islandMode !== "off" && <NotchExtras s={s} />}
      {s.islandMode !== "off" && (
        <div className="notch-extras">
          <Toggle on={s.islandTop.on} onChange={(on) => s.setIslandTop({ ...s.islandTop, on })} label={t("Above open apps")}
            hint={t("Stays on top, even over full-screen videos. Ctrl+Alt+I hides it over the app in use; press again to bring it back. Games in exclusive full screen always hide it")} />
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
  return (
    <div className="notch-extras">
      {battery && <Toggle on={show.battery} onChange={(battery) => set({ battery })} label={t("Battery")} hint={t("Charge level; shown at the top when low or when you plug in. Hidden on PCs without a battery")} />}
      <Toggle on={show.privacy} onChange={(privacy) => set({ privacy })} label={t("Microphone and camera")} hint={t("A dot while an app uses them, and a button to mute the microphone")} />
      <Toggle on={show.timer} onChange={(timer) => set({ timer })} label={t("Timer")} hint={t("5, 15 or 25 minutes from the notch; the time left shows at the top")} />
    </div>
  );
}
