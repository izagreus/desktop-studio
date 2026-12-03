import { useEffect, useRef, useState } from "react";
import { STYLE_PRESETS, type PanelStyle } from "../core/style";
import type { LayoutOptions } from "../core/types";
import { LANGS, t } from "../core/i18n";
import { GLASS_TINT } from "../platform/island";
import { Canvas } from "./Canvas";
import { GroupsPanel } from "./GroupsPanel";
import { Icon, Logo, Mini } from "./icons";
import { StylePanel } from "./StylePanel";
import { Toggle } from "./Toggle";
import { useStudio, type Studio } from "./useStudio";
import { WallpaperPanel } from "./WallpaperPanel";
import { useUpdate, type Updates } from "./useUpdate";

type Arrange = { id: string; label: string; hint: string; patch: Partial<LayoutOptions> };
const ARRANGE: Arrange[] = [
  { id: "left", label: "Left", hint: "Columns of groups on the left", patch: { panelArrange: "stack", anchor: "left" } },
  { id: "right", label: "Right", hint: "Columns of groups on the right", patch: { panelArrange: "stack", anchor: "right" } },
  { id: "spread", label: "Spread", hint: "Spread across the whole screen", patch: { panelArrange: "spread" } },
  { id: "board", label: "Board", hint: "Rows along the top, centred", patch: { panelArrange: "board" } },
  { id: "center", label: "Center", hint: "Gathered in the middle", patch: { panelArrange: "center" } },
  { id: "edges", label: "Edges", hint: "Both sides, middle left clear", patch: { panelArrange: "edges" } },
];
const SPACING: { id: NonNullable<LayoutOptions["panelSpacing"]>; label: string }[] = [
  { id: "compact", label: "Tight" },
  { id: "comfortable", label: "Normal" },
  { id: "airy", label: "Airy" },
];
const PRESET_SWATCH: Record<string, string> = {
  glass: "linear-gradient(140deg, rgba(255,255,255,.55), rgba(120,160,255,.25))",
  clear: "linear-gradient(140deg, rgba(255,255,255,.25), rgba(255,255,255,.05))",
  frosted: "linear-gradient(140deg, rgba(255,255,255,.85), rgba(200,215,240,.6))",
  dark: "linear-gradient(140deg, #2a2f3a, #0e1016)",
  color: "linear-gradient(140deg, #3d8bff, #c678dd)",
};

/** The preset that matches the shared look, if any. */
function lookId(st: PanelStyle) {
  return STYLE_PRESETS.find((p) => (Object.keys(p.style) as (keyof PanelStyle)[]).every((k) => p.style[k] === st[k]))?.id;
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

function Settings({ s, up, onClose }: { s: Studio; up: Updates; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const [sureReset, setSureReset] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    const t = setTimeout(() => window.addEventListener("mousedown", off));
    return () => { clearTimeout(t); window.removeEventListener("mousedown", off); };
  }, [onClose]);
  return (
    <div className="popover settings" ref={box} role="dialog" aria-label={t("Settings")}>
      <label className="lang-row"><span className="toggle-text"><b>{t("Language")}</b></span>
        <select value={s.langPref} onChange={(e) => s.setLangPref(e.target.value as typeof s.langPref)} aria-label={t("Language")}>
          <option value="auto">{t("Windows language")}</option>
          {LANGS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      {s.autostart !== null && <Toggle on={!!s.autostart} onChange={(v) => void s.setAutostart(v)} label={t("Start with Windows")} hint={t("Needed to keep your organized desktop after a restart")} />}
      {s.isLive && <Toggle on={!s.paused} onChange={(v) => s.setPaused(!v)} label={t("Arrange icons")} hint={t("Off = your icons stay where you put them")} />}
      {s.isLive && <Toggle on={s.features.groups} onChange={(groups) => s.setFeature({ groups })} label={t("Group panels")} hint={t("The glass and names behind your icons")} />}
      {s.isLive && <Toggle on={s.features.widgets} onChange={(widgets) => s.setFeature({ widgets })} label={t("Widgets")} hint={t("Clock, calendar and weather")} />}
      {s.isLive && <Toggle on={s.widgetsOn} onChange={(v) => void s.setWidgetsOn(v)} label={t("Live layer behind icons")}
        hint={s.weActive ? t("Working with Wallpaper Engine (clear glass over your live wallpaper)") : t("Needed for widgets and wallpapers. Off = panels are drawn into the Windows wallpaper")} />}
      {s.isLive && (
        <div className="isl-set">
          <span className="toggle-text"><b>{t("Top of the screen")}</b><small>{t("Time, weather and music. On the desktop, behind open apps")}</small></span>
          <div className="seg small" role="group" aria-label={t("Top of the screen")}>
            {(["off", "notch", "island"] as const).map((m) => <button key={m} className={s.islandMode === m ? "on" : ""} aria-pressed={s.islandMode === m} onClick={() => s.setIslandMode(m)}>{t(m[0].toUpperCase() + m.slice(1))}</button>)}
          </div>
        </div>
      )}
      {s.isLive && s.islandMode !== "off" && (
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
      {s.widgetError && <p className="note">{s.widgetError}</p>}
      <div className="sep" />
      {s.isLive && <Toggle on={s.shortcut} onChange={s.setShortcut} label="Ctrl+Alt+E" hint={t("Edit the desktop from anywhere")} />}
      {up.available && <Toggle on={up.auto} onChange={up.setAuto} label={t("Find updates automatically")} />}
      {up.available && <button className="menu-btn" disabled={up.phase === "checking" || up.phase === "installing"} onClick={up.check}>{t("Check for updates")}<small>{up.phase === "idle" && !up.auto ? t("Only when you press this") : t(UPDATE_TEXT[up.phase])}{up.phase === "latest" && up.version ? ` (${up.version})` : ""}</small></button>}
      <button className="menu-btn" onClick={() => { s.tidyUp(); onClose(); }}>{t("Tidy up")}<small>{t("Forget moved and resized groups")}</small></button>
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
          <span>{t("Put every icon back where it was before Desktop Studio?")}</span>
          <button className="btn danger" onClick={() => { void s.restoreOriginal(); onClose(); }}>{t("Restore")}</button>
          <button className="btn ghost" onClick={() => setSure(false)}>{t("Cancel")}</button>
        </div>
      ) : (
        <button className="menu-btn" onClick={() => setSure(true)}>{t("Restore my original desktop")}<small>{t("Icons go back; your groups are kept")}</small></button>
      ))}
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
                    onBlur={(e) => s.renameProfile(p.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></>
                : <><button className="prof-go" disabled={stuck} onClick={() => { s.switchProfile(p.id); setOpen(false); }}><span className="prof-dot" /><span dir="auto">{p.name}</span></button>
                  <button className="icon-btn" aria-label={`${t("Remove")} ${p.name}`} title={t("Remove")} onClick={() => setSure(p.id)}><Icon name="close" size={15} /></button></>}
            </div>
          ))}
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
  const [drawer, setDrawer] = useState<null | "style" | "wallpaper">(null);
  const [scope, setScope] = useState("all"); // what Customize edits: all groups, one group or one widget
  const [settings, setSettings] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [startupHidden, setStartupHidden] = useState(() => localStorage.getItem("desktop-studio.startup-note") === "off");
  const o = s.opts;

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
          </button>
        )}
        <div className="anchor">
          <button className={`icon-btn ${settings ? "on" : ""}`} aria-label={t("Settings")} title={t("Settings")} onClick={() => setSettings((v) => !v)}><Icon name="settings" size={20} /></button>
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
        <GroupsPanel s={s} onStyle={(id) => { setScope(id); setDrawer("style"); }} />
        <section className="stage">
          <Canvas s={s} selected={selected} onSelect={setSelected} />
          <footer className="bar">
            <div className="bar-row">
            <div className="bar-group" role="group" aria-label={t("Layout")}>
              {ARRANGE.map((a) => (
                <button key={a.id} title={t(a.hint)} className={`pick ${arrangeId(o) === a.id ? "on" : ""}`} aria-pressed={arrangeId(o) === a.id} onClick={() => s.setArrange(a.patch)}><Mini id={a.id} />{t(a.label)}</button>
              ))}
            </div>
            <div className="bar-group" role="group" aria-label={t("Spacing")}>
              {SPACING.map((a) => (
                <button key={a.id} title={t(a.label)} className={`pick ${(o.panelSpacing ?? "comfortable") === a.id ? "on" : ""}`} aria-pressed={(o.panelSpacing ?? "comfortable") === a.id} onClick={() => s.setArrange({ panelSpacing: a.id })}><Mini id={a.id} />{t(a.label)}</button>
              ))}
            </div>
            </div>
            <div className="bar-row">
            <div className="bar-group" role="group" aria-label={t("Look")}>
              {STYLE_PRESETS.map((p) => (
                <button key={p.id} title={t(p.label)} className={`pick look ${lookId(s.style) === p.id ? "on" : ""}`} aria-pressed={lookId(s.style) === p.id} onClick={() => s.setStyle(p.style)}><i style={{ background: `${PRESET_SWATCH[p.id]}, linear-gradient(160deg, #3f8df0, #5a3fc0 55%, #16244a)` }} />{t(p.label)}</button>
              ))}
            </div>
            <div className="bar-group more">
              <button className={`pick ${drawer === "style" ? "on" : ""}`} aria-expanded={drawer === "style"} onClick={() => setDrawer((v) => (v === "style" ? null : "style"))}><Icon name="sliders" size={19} />{t("Customize")}</button>
              <button className={`pick ${drawer === "wallpaper" ? "on" : ""}`} aria-expanded={drawer === "wallpaper"} onClick={() => setDrawer((v) => (v === "wallpaper" ? null : "wallpaper"))}><Icon name="image" size={19} />{t("Wallpaper")}</button>
            </div>
            </div>
          </footer>
        </section>
        {drawer && (
          <aside className="drawer" aria-label={drawer === "style" ? t("Customize") : t("Wallpaper")}>
            <div className="drawer-head">
              <h2>{drawer === "style" ? t("Customize") : t("Wallpaper")}</h2>
              <button className="icon-btn" aria-label={t("Close")} onClick={() => setDrawer(null)}><Icon name="close" /></button>
            </div>
            {drawer === "style" ? <StylePanel s={s} scope={scope} setScope={setScope} /> : <WallpaperPanel s={s} />}
          </aside>
        )}
      </main>

      {s.askConsent && <ConsentDialog s={s} />}
    </div>
  );
}
