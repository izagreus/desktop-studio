import { useEffect, useRef, useState } from "react";
import { parseLook } from "../core/look";
import { tools } from "../platform/tools";
import { LANGS, t } from "../core/i18n";
import { Canvas } from "./Canvas";
import { Confirm } from "./Confirm";
import { Icon, Logo } from "./icons";
import { DESKTOP, Inspector, type Pick } from "./Inspector";
import { KINDS } from "./WidgetsPanel";
import { Toggle } from "./Toggle";
import { useStudio, type Studio } from "./useStudio";
import { useUpdate, type Updates } from "./useUpdate";
import { THEMES, isBlack } from "./theme";
import { ErrorBoundary } from "./ErrorBoundary";

/** Arranging on or off, as one switch; other states (reading, icons out of place) show as a small note. */
function ArrangeSwitch({ s }: { s: Studio }) {
  if (!s.isLive || !["live", "paused"].includes(s.status)) return <StatusPill s={s} />;
  return (
    <button className={`arrange-switch ${s.paused ? "" : "on"}`} role="switch" aria-checked={!s.paused} title={t("Off = your icons stay where you put them")} onClick={() => s.setPaused(!s.paused)}>
      <i /><span>{t("Arrange icons")}</span>
    </button>
  );
}

/** The + Add menu: every widget and a new group, in one place. */
function AddMenu({ s, onAdded }: { s: Studio; onAdded: (p: Pick) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("mousedown", off); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", off); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="anchor" ref={box}>
      <button className="btn primary" aria-expanded={open} onClick={() => setOpen((v) => !v)}><Icon name="plus" size={17} />{t("Add")}</button>
      {open && (
        <div className="popover add-menu" role="menu" aria-label={t("Add")}>
          <h3>{t("Widgets")}</h3>
          <div className="add-grid">
            {KINDS.map((k) => <button key={k.id} role="menuitem" onClick={() => { setOpen(false); const id = s.addWidget(k.id); if (id) onAdded({ kind: "widget", id }); }}><Icon name={k.id} size={22} />{t(k.label)}{k.id === "note" && s.isLive && s.noteKeys && <kbd>Ctrl+Alt+N</kbd>}</button>)}
          </div>
          <h3>{t("Group")}</h3>
          <button className="add-row" role="menuitem" onClick={() => { setOpen(false); onAdded({ kind: "group", id: s.addGroup() }); }}><Icon name="group" size={18} />{t("New empty group")}</button>
        </div>
      )}
    </div>
  );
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
      <Confirm ask={t("Start all groups over? Your groups, their names and colours are replaced by new ones sorted by type, and icons move on the desktop. Undo puts them back.")} yes={t("Start over")} onYes={() => { s.resetGroups(); onClose(); }}>
        {(open) => <button className="menu-btn" onClick={open}>{t("Re-sort icons into groups")}<small>{t("Start the groups over automatically")}</small></button>}
      </Confirm>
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
  const [pick, setPick] = useState<Pick>(DESKTOP);
  const [settings, setSettings] = useState(false);
  const [startupHidden, setStartupHidden] = useState(() => localStorage.getItem("desktop-studio.startup-note") === "off");
  // The preview and the side panel agree on what is picked: a group, a widget, or nothing (the desktop).
  const picked = pick.kind === "group" ? pick.id : pick.kind === "widget" ? "w:" + pick.id : pick.kind === "look" && pick.back.kind !== "desktop" ? (pick.back.kind === "group" ? pick.back.id : pick.back.kind === "widget" ? "w:" + pick.back.id : null) : null;
  const onPick = (id: string | null) => setPick(!id ? DESKTOP : id.startsWith("w:") ? { kind: "widget", id: id.slice(2) } : { kind: "group", id });

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><Logo size={30} />Desktop Studio</div>
        <ArrangeSwitch s={s} />
        <span className="grow" />
        <ProfileMenu s={s} />
        <button className="btn ghost" disabled={!s.canUndo || s.busy} onClick={s.undo} title={t("Undo the last change")}><Icon name="undo" size={17} />{t("Undo")}</button>
        {s.editing && <button className="btn" onClick={() => void s.closeEdit()}><Icon name="check" size={17} />{t("Done editing")}</button>}
        <AddMenu s={s} onAdded={setPick} />
        <div className="anchor">
          <button className={`icon-btn ${settings ? "on" : ""}`} data-settings-btn aria-label={t("Settings")} title={t("Settings")} aria-expanded={settings} onClick={() => setSettings((v) => !v)}><Icon name="settings" size={20} /></button>
          {settings && <Settings s={s} up={up} onClose={() => setSettings(false)} />}
        </div>
      </header>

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
        <section className="stage">
          <ErrorBoundary name="studio:preview"><Canvas s={s} selected={picked} onSelect={onPick} /></ErrorBoundary>
          <p className="stage-hint">
            {t("Click a group or widget to change it, drag it to move it.")}
            {s.isLive && <> {t("On your desktop, double-click one to move it there.")} {!s.editing && <button className="link" onClick={() => void s.openEdit()}>{t("Edit on desktop")}</button>}</>}
          </p>
        </section>
        <ErrorBoundary name="studio:settings" resetKey={pick}><Inspector s={s} pick={pick} setPick={setPick} /></ErrorBoundary>
      </main>

      {s.askConsent && <ConsentDialog s={s} />}
    </div>
  );
}
