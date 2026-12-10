// App state for Desktop Studio. One idea: the desktop is the canvas. After a one-time permission, every change
// the user makes (groups, arrangement, spacing, moving/resizing a group) is applied to the real desktop
// automatically through the apply engine (fresh read, stale check, restore point, verify, rollback).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getLang, isLang, setLang, storedLangPref, t, type LangPref } from "../core/i18n";
import { applyRules, carryRenames, mergeNewItems, parseRules, relabelDefaultGroups, suggestWorkspace } from "../core/categorize";
import { History } from "../core/engine";
import { glassScene, screenEdges, widgetRect } from "../core/glass";
import { monitorGrid, pointToCell } from "../core/grid";
import { normalizeWallpaper, type Wallpaper } from "../core/wallpapers";
import { ALL_ON, normalizeFeatures, type Features, addProfile as withProfile, cleanName, dueProfile, isTime, mapWaiting, NO_PROFILES, normalizeProfiles, switchTo, type ProfileData } from "../core/profiles";
import { computeLayout, DEFAULT_LAYOUT, islandArea, ISLAND_SIZE, PANEL_SPACING, UNSORTED } from "../core/layout";
import { planFromLayout, planFromSnapshot } from "../core/plan";
import { newId, snapshotFromState } from "../core/snapshots";
import { WIDGET_GAP, groupStyle, normalizeStyle, type GroupStyle, type LookPreset, type PanelStyle } from "../core/style";
import type { DesktopState, Group, LayoutOptions, LayoutResult, Plan, Point, Workspace } from "../core/types";
import { clampCell, clampNote, freeWidgetCell, widgetFits, widgetFrames, WIDGET_SIZES, weatherKey, type NoteItem, type Widget, type Place, type WidgetKind, type WidgetSize } from "../core/widgets";
import { homePlace, useWeather } from "../platform/weather";
import { island, ISLAND_LOOK, type IslandLook, type IslandMode, type IslandTop } from "../platform/island";
import { autostartApi, installerLanguage, platform, wallpaperApi, type WallInfo } from "../platform/api";
import { desktopLayer, screenKey, widgetKey, type LayerScene } from "../platform/desktopLayer";
import { displayRef, screenOf, sideGrid } from "../core/displays";
import { originalWallpaper, renderForMonitor, wallMonitorFor } from "./glassService";
import { tools } from "../platform/tools";
import { applyLook, makeLook, type LookFile } from "../core/look";
import { applyTheme, isTheme, storedTheme, type ThemeId } from "./theme";

export const SWATCHES = ["#3d8bff", "#2bb673", "#e5534b", "#c678dd", "#d19a66", "#e2b93d", "#56b6c2", "#8a8f98"];

const pref = {
  get: (k: string) => { try { return localStorage.getItem("desktop-studio." + k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem("desktop-studio." + k, v); } catch { /* ignore */ } },
};

type Config = { workspace: Workspace; opts: LayoutOptions; profile: string };
/** Waits before trying a failed arrange again (ms); after the last one the user gets an Arrange button. */
const UNDO_MAX = 60;
const RETRY_MS = [600, 3000, 10000, 30000, 60000, 120000];
export type Status = "loading" | "error" | "preview" | "applying" | "live" | "paused" | "needs-arrange";

export function useStudio() {
  // Desktop app: the real Explorer desktop. Browser dev mode: the first sample.
  const sourceId = platform.sources[0].id;
  const isLive = platform.sources[0].live;
  const [state, setState] = useState<DesktopState | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [opts, setOpts] = useState<LayoutOptions>(() => {
    try { return { ...DEFAULT_LAYOUT, ...JSON.parse(pref.get("layout") ?? "{}"), kind: "panels", monitorId: "" }; } catch { return DEFAULT_LAYOUT; }
  });
  useEffect(() => { const { monitorId: _m, ...rest } = opts; pref.set("layout", JSON.stringify(rest)); }, [opts]);
  // Two kinds of message: "can't read the desktop" clears itself on the next good read; everything else (a failed
  // arrange, a save problem) must stay until it is solved or dismissed - a re-read follows every arrange.
  const [readError, setReadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false); // the edit overlay is open on the desktop
  const [consent, setConsentState] = useState(() => pref.get("consent") === "yes");
  const [paused, setPausedState] = useState(() => pref.get("paused") === "yes");
  const [islandMode, setIslandMode] = useState<IslandMode>("off");
  const [islandLook, setIslandLook] = useState<IslandLook>(ISLAND_LOOK);
  const [islandTop, setIslandTop] = useState<IslandTop>({ on: false, skip: [] }); // the notch above open apps
  const [wallpaper, setWallpaper] = useState<Wallpaper | null>(null);
  const [features, setFeatures] = useState<Features>(ALL_ON);
  // Ctrl+Alt+E is gone: edit mode opens by double-clicking a group or widget on the desktop (or the button here).
  const [shortcut, setShortcut] = useState(false);
  const [cleanKeys, setCleanKeys] = useState(true); // Ctrl+Alt+H
  const [searchKeys, setSearchKeys] = useState<boolean | null>(null); // Ctrl+Alt+F; null until the saved choice is read
  const [noteKeys, setNoteKeys] = useState<boolean | null>(null); // Ctrl+Alt+N; null until the saved choice is read
  const [searchApps, setSearchApps] = useState(true); // quick search also finds Start menu apps
  const [cleanOn, setCleanOn] = useState(false); // everything is hidden right now
  // Windows' "Show desktop icons": off hides the group panels too (checked lightly, it has no change event).
  const [iconsShown, setIconsShown] = useState(true);
  useEffect(() => {
    if (!isLive || !tools.available()) return;
    let stop = false;
    const check = () => void tools.iconsShown().then((v) => { if (!stop) setIconsShown(v); }).catch(() => {});
    check();
    const id = setInterval(check, 1500);
    return () => { stop = true; clearInterval(id); };
  }, [isLive]);
  /** The group panels are on the desktop: arranging on (and allowed), Group panels on, Windows showing the icons. */
  const panelsOn = features.groups && !paused && (consent || !isLive) && iconsShown;
  const [langPref, setLangPrefState] = useState<LangPref>(storedLangPref);
  // App color theme; applied at once so the window never flashes in the old color.
  const [theme, setTheme] = useState<ThemeId>(() => { const v = storedTheme(); applyTheme(v); return v; });
  useEffect(() => applyTheme(theme), [theme]);
  const setLangPref = (p: LangPref) => {
    setLang(p); setLangPrefState(p);
    setWorkspace((ws) => (ws ? relabelDefaultGroups(ws, getLang()) : ws));
  };
  useEffect(() => { setLang(langPref); /* sets <html lang dir> */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A language picked in the installer wins once, the first time the app sees it (also over the settings file),
  // so a later choice inside the app is not undone by updates. Read at start so new group names use it.
  const installerPicked = useRef(false);
  useEffect(() => {
    void Promise.resolve().then(() => installerLanguage()).then((l) => {
      if (!l || localStorage.getItem("desktop-studio.installer-lang") === l) return;
      localStorage.setItem("desktop-studio.installer-lang", l);
      installerPicked.current = true;
      setLangPref(l);
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [profiles, setProfiles] = useState(NO_PROFILES);
  const loaded = useRef(false);

  // ---------------- scan ----------------
  const scan = useCallback(async () => {
    try {
      const fresh = await platform.adapterFor(sourceId).read();
      const persisted = loaded.current ? null : await platform.load();
      const seen = stateRef.current?.items ?? [];
      setWorkspace((ws) => {
        // Widget kinds that no longer exist (the old group widget: groups have a folder look now) are dropped.
        const saved = persisted?.workspace && { ...persisted.workspace, widgets: persisted.workspace.widgets?.filter((w) => w.kind in WIDGET_SIZES) };
        const base = ws ?? saved ?? null;
        return base ? mergeNewItems(carryRenames(base, seen, fresh.items), fresh.items).workspace : suggestWorkspace(fresh.items);
      });
      const first = !loaded.current;
      if (!first) setProfiles((p) => mapWaiting(p, (ws) => carryRenames(ws, seen, fresh.items)));
      if (first && persisted?.prefs) {
        pref.set("consent", persisted.prefs.consent ? "yes" : "no"); setConsentState(persisted.prefs.consent);
        pref.set("paused", persisted.prefs.paused ? "yes" : "no"); setPausedState(persisted.prefs.paused);
        setIslandMode(persisted.prefs.island ?? "off");
        setIslandLook({ ...ISLAND_LOOK, ...persisted.prefs.islandLook });
        const top = persisted.prefs.islandTop;
        setIslandTop({ on: top?.on === true, hide: top?.hide === true, skip: Array.isArray(top?.skip) ? top.skip.filter((x): x is string => typeof x === "string") : [] });
        setWallpaper(normalizeWallpaper(persisted.prefs.wallpaper));
        setFeatures(normalizeFeatures(persisted.prefs.features));
        setCleanKeys(persisted.prefs.cleanShortcut !== false);
        if (isTheme(persisted.prefs.theme)) setTheme(persisted.prefs.theme);
        if (!installerPicked.current && (persisted.prefs.lang === "auto" || isLang(persisted.prefs.lang))) setLangPref(persisted.prefs.lang);
        setProfiles(normalizeProfiles(persisted.prefs.profiles));
      }
      if (first) setSearchKeys(persisted?.prefs?.searchShortcut !== false);
      if (first) setSearchApps(persisted?.prefs?.searchApps !== false);
      if (first) setNoteKeys(persisted?.prefs?.noteShortcut !== false);
      if (first && persisted?.recovered) {
        setError(persisted.recovered === "backup" ? t("Your settings file was damaged, so the last good copy was used.") : t("Your settings file was damaged, so the groups were started over. The damaged file was kept."));
      }
      loaded.current = true;
      setState(fresh);
      setOpts((o) => {
        // First load: the file's layout choice wins over localStorage (which can lose its last writes).
        const base = first && persisted?.opts ? { ...o, ...persisted.opts, kind: "panels" as const } : o;
        return { ...base, monitorId: fresh.monitors.some((m) => m.id === base.monitorId) ? base.monitorId : (fresh.monitors.find((m) => m.primary) ?? fresh.monitors[0])?.id ?? "" };
      });
      // Start-up (e.g. after a reboot): bring the desktop back in line with the layout if arranging is allowed.
      if (first && persisted?.workspace && pref.get("consent") === "yes" && pref.get("paused") !== "yes") { immediate.current = true; dirty.current = true; setTick((n) => n + 1); }
      setReadError(null);
      return true;
    } catch (e) {
      setReadError((e as Error).message);
      return false;
    }
  }, [sourceId]);

  // First scan; right after Windows sign-in Explorer may still be starting, so retry for about a minute.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (let i = 0; i < 20 && !cancelled; i++) {
        if (await scan()) return;
        await new Promise((r) => setTimeout(r, 3000));
      }
    })();
    return () => { cancelled = true; };
  }, [scan]);

  useEffect(() => {
    if (!workspace || !loaded.current) return;
    const { monitorId: _m, ...keep } = opts;
    // Never lose settings silently: if the file can't be written, say so (the change is still on screen).
    void platform.save({ workspace, baseline: null, opts: keep, prefs: { consent, paused, island: islandMode, islandLook, islandTop, wallpaper, profiles, features, shortcut, lang: langPref, theme, cleanShortcut: cleanKeys, searchShortcut: searchKeys ?? true, searchApps, noteShortcut: noteKeys ?? true } }).catch((e) => setError(t("Your changes could not be saved: {e}", { e: String(e) })));
  }, [workspace, opts, consent, paused, islandMode, islandLook, islandTop, wallpaper, profiles, features, shortcut, langPref, theme, cleanKeys, searchKeys, searchApps, noteKeys]);

  // ---------------- derived layout ----------------
  const monitor = state?.monitors.find((m) => m.id === opts.monitorId) ?? state?.monitors[0];
  const grid = useMemo(() => (state && monitor ? monitorGrid(state, monitor) : null), [state, monitor]);
  // The notch / island sits on the screen picked for it while that is connected, otherwise on Windows' main screen.
  const primaryScreen = state?.monitors.find((m) => m.primary) ?? state?.monitors[0];
  const islandScreen = state?.monitors.find((m) => m.id === screenOf(islandLook.screen, state.monitors, primaryScreen?.id ?? "")) ?? primaryScreen;
  // Groups keep clear of the notch / island when it is on.
  const avoid = useMemo(() => { const a = islandMode !== "off" && state && grid ? islandArea(state, grid, ISLAND_SIZE[islandMode], islandScreen?.id) : null; return a ? [a] : []; }, [islandMode, state, grid, islandScreen?.id]);
  // Widgets put on another screen are laid out there (see sideScenes); the rest, and those whose screen is away, here.
  const mainId = grid?.monitor.id ?? "";
  const screenKeyOf = JSON.stringify(state?.monitors.map((m) => [m.id, m.bounds.w, m.bounds.h]) ?? []);
  const whereOf = (w: Widget) => screenOf(w.display, state?.monitors ?? [], mainId);
  const mainWorkspace = useMemo(() => (workspace?.widgets?.some((w) => w.display)
    ? { ...workspace, widgets: workspace.widgets.filter((w) => whereOf(w) === mainId) } : workspace),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspace, screenKeyOf, mainId]);
  const layout = useMemo(() => (state && mainWorkspace && grid ? computeLayout(state.items, mainWorkspace, grid, opts, avoid) : null), [state, mainWorkspace, grid, opts, avoid]);
  // Big icons on a small screen: some groups have no room and stay where they are. Say so once (per set of groups).
  const noRoom = useMemo(() => {
    if (!layout?.overflow.length || !workspace) return "";
    const ids = new Set(layout.overflow.map((id) => workspace.assignments[id]));
    return workspace.groups.filter((g) => ids.has(g.id)).map((g) => g.name).join(getLang() === "ar" ? "، " : ", ");
  }, [layout, workspace]);
  const toldNoRoom = useRef("");
  useEffect(() => {
    if (noRoom === toldNoRoom.current) return;
    toldNoRoom.current = noRoom;
    if (noRoom) setError(t("Not enough room on the screen for: {g}. Make the desktop icons smaller (hold Ctrl and turn the mouse wheel on the desktop) or the groups narrower.", { g: noRoom }));
  }, [noRoom]);
  const caps = platform.adapterFor(sourceId).capabilities();
  const plan: Plan | null = useMemo(() => (state && grid && layout ? planFromLayout(state, grid, layout, caps) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, grid, layout]);
  const targetPositions = useMemo(() => {
    const out: Record<string, Point> = {};
    if (state) for (const it of state.items) out[it.id] = it.position;
    if (plan) for (const m of plan.moves) out[m.id] = m.to;
    return out;
  }, [state, plan]);
  const tolerance = state ? Math.max(2, Math.floor(state.items.length * 0.1)) : 2;
  const outOfPlace = plan?.moves.length ?? 0;

  // ---------------- permission (asked once) + automatic apply ----------------
  const [askConsent, setAskConsent] = useState(false);
  const dirty = useRef(false);
  const applied = useRef<Config | null>(null); // the configuration currently on the desktop
  const undoStack = useRef<Config[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [tick, setTick] = useState(0); // re-runs the apply effect after a desktop re-read
  const skipUndoPush = useRef(false);
  const history = useRef<History | null>(null);
  const immediate = useRef(false); // next apply without the debounce (drops from the desktop overlay)
  const syncing = useRef(false); // re-reading the desktop after live icon moves; don't plan yet

  const allow = () => { pref.set("consent", "yes"); setConsentState(true); setAskConsent(false); };
  const notNow = () => { setAskConsent(false); dirty.current = false; };
  const setPaused = (p: boolean) => {
    pref.set("paused", p ? "yes" : "no"); setPausedState(p);
    if (!p) { dirty.current = true; immediate.current = true; setTick((n) => n + 1); } // catch up with what moved meanwhile
  };
  const userEdit = useRef(false); // only changes the user made get an Undo step, not automatic repairs
  const retry = useRef<{ n: number; timer?: ReturnType<typeof setTimeout> }>({ n: 0 });
  useEffect(() => { const r = retry.current; return () => clearTimeout(r.timer); }, []);
  /** A failed arrange (Explorer busy at start-up, an icon that would not land) is tried again with growing waits. */
  const tryLater = (msg: string) => {
    const r = retry.current;
    clearTimeout(r.timer);
    const wait = RETRY_MS[r.n];
    if (wait === undefined) { r.n = 0; setError(`${msg} ${t("Press Arrange to try again.")}`); return; }
    r.n++;
    if (r.n > 2) setError(`${msg} ${t("Trying again…")}`); // the first quick retries stay silent
    r.timer = setTimeout(() => { dirty.current = true; immediate.current = true; setTick((n) => n + 1); }, wait);
  };
  /** Add an Undo step if the user changed something since the last arrange. */
  // Undo steps are taken when the user changes something (see `mark`), not when icons move: a change that moves no
  // icon (spacing, a new empty group, a note) is a step of its own, and undoing one never brings back older settings.
  const rememberForUndo = (_prev: Config | null, _now: Config) => {
    userEdit.current = false;
    skipUndoPush.current = false;
  };
  /**
   * Call after every user edit that can move icons. Also bumps `tick`: `dirty` is a ref, so on its own it never
   * re-runs the apply effect when the plan did not change (e.g. picking the layout that is already selected on a
   * desktop that was never arranged). Without this the first clicks did nothing until a different layout was chosen.
   */
  const latest = useRef<Config | null>(null);
  latest.current = workspace ? { workspace, opts, profile: profiles.active } : null;
  const lastMark = useRef({ key: "", at: 0 });
  /**
   * One Undo step: remembers everything as it is just before a user change. Changes with the same key a moment apart
   * (a slider or colour being dragged, a note being typed) are one step.
   */
  const mark = (key = "") => {
    const c = latest.current, now = Date.now();
    if (!c) return;
    if (key && lastMark.current.key === key && now - lastMark.current.at < 1500) { lastMark.current.at = now; return; }
    lastMark.current = { key, at: now };
    if (undoStack.current[undoStack.current.length - 1] === c) return; // several changes from one click: one step
    undoStack.current.push(c);
    if (undoStack.current.length > UNDO_MAX) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
  };
  /** `key`: see `mark`; false = not an Undo step (undo itself, or the step was already taken). */
  const changed = (key: string | false = "") => {
    if (key !== false) mark(key);
    dirty.current = true;
    userEdit.current = true;
    skipUndoPush.current = false;
    retry.current.n = 0;
    clearTimeout(retry.current.timer);
    setTick((n) => n + 1);
  };

  // The desktop already matches: remember this configuration as "applied" (start point for Undo).
  useEffect(() => {
    if (workspace && plan && plan.moves.length === 0 && !applied.current) applied.current = { workspace, opts, profile: profiles.active };
  }, [workspace, opts, plan, profiles.active]);

  // ---------------- glass fallback + wallpaper info ----------------
  const [wallInfo, setWallInfo] = useState<WallInfo | null>(null);
  const refreshWall = useCallback(async () => {
    if (!wallpaperApi.available()) return;
    try { setWallInfo(await wallpaperApi.info()); } catch { setWallInfo(null); }
  }, []);
  useEffect(() => {
    void refreshWall();
    const t = setInterval(() => void refreshWall(), 10000); // notices Wallpaper Engine starting or stopping
    return () => clearInterval(t);
  }, [refreshWall]);
  /** Wallpaper Engine is drawing the desktop: the widgets become a transparent layer above it. */
  const weActive = !!wallInfo?.wallpaperEngine;

  const style = normalizeStyle(workspace?.style);
  /** Look of a group, or of a widget ("w:<id>"), which always keeps its own colour. */
  const styleFor = (groupId: string) => {
    if (!groupId.startsWith("w:")) return groupStyle(style, workspace?.groups.find((g) => g.id === groupId)?.style);
    return { ...groupStyle(style, workspace?.widgets?.find((w) => widgetKey(w.id) === groupId)?.style), perGroupColor: true };
  };

  // ---------------- widgets (live panels behind the icons) ----------------
  const [widgetsOn, setWidgetsOnState] = useState(() => isLive && pref.get("widgets") !== "off");
  const [widgetError, setWidgetError] = useState<string | null>(null);

  const drawIntoWallpaper = async (st: DesktopState, g: NonNullable<typeof grid>, l: NonNullable<typeof layout>) => {
    if (widgetsOn || weActive || !features.groups || !wallpaperApi.available()) return;
    const info = await wallpaperApi.info();
    const slot = wallMonitorFor(info, g);
    if (slot) await wallpaperApi.set(slot.devicePath, await renderForMonitor(st, g, l, info, style, styleFor, undefined, PANEL_SPACING[opts.panelSpacing ?? "comfortable"].h, style.boxSpace)).catch(() => {});
    await refreshWall();
  };
  // Group panels switched on or off while they are drawn into the wallpaper.
  const hadGroups = useRef(true);
  useEffect(() => {
    if (hadGroups.current === features.groups) return;
    hadGroups.current = features.groups;
    if (!isLive || !wallpaperApi.available()) return;
    if (!features.groups) void wallpaperApi.info().then((i) => (i.glassActive ? wallpaperApi.restore().then(refreshWall) : undefined)).catch(() => {});
    else if (consent && !paused && !dirty.current && state && grid && layout && outOfPlace === 0) void drawIntoWallpaper(state, grid, layout).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [features.groups]);

  /** The last few arranging attempts, for the problem report. */
  const applyLog = useRef<{ at: string; status: string; moves: number; failures: number; log: string[] }[]>([]);
  /** Apply the current layout to the real desktop. */
  const applyNow = async (p: Plan) => {
    if (!isLive || !workspace) return;
    setBusy(true);
    const before = applied.current;
    const cfg: Config = { workspace, opts, profile: profiles.active };
    const appliedState = state, appliedGrid = grid, appliedLayout = layout;
    try {
      history.current ??= new History(platform.adapterFor(sourceId), platform.snapshots);
      const r = await history.current.apply(p);
      applyLog.current = [...applyLog.current.slice(-4), { at: new Date().toISOString(), status: r.status, moves: p.moves.length, failures: r.failures.length, log: r.log.slice(-12) }];
      if (r.status === "applied") {
        rememberForUndo(before, cfg);
        applied.current = cfg;
        retry.current.n = 0;
        setError(null);
        // No live widgets (failed or off): draw the panels into the wallpaper instead.
        if (appliedState && appliedGrid && appliedLayout) await drawIntoWallpaper(appliedState, appliedGrid, appliedLayout);
      } else if (r.status === "blocked") {
        dirty.current = true; // Auto arrange was switched on meanwhile: waits until it is off (see `blocker`)
      } else {
        tryLater(r.status === "stale" ? t("Your desktop changed while arranging.")
          : r.status === "rolled-back" ? t("Some icons could not be placed, so the desktop was put back as it was.")
          : t("Some icons could not be placed."));
      }
    } catch (e) {
      tryLater(t("Could not arrange the desktop: {e}.", { e: (e as Error).message }));
    } finally {
      await scan();
      setBusy(false);
    }
  };

  // After a user edit: ask once, then apply automatically (debounced so a slider drag is one change).
  useEffect(() => {
    if (!dirty.current || !plan || busy || !isLive || syncing.current) return;
    if (plan.moves.length === 0) {
      // The icons are already in place (e.g. they moved live while dragging on the desktop): just record it.
      dirty.current = false;
      immediate.current = false;
      if (workspace) {
        const now: Config = { workspace, opts, profile: profiles.active };
        rememberForUndo(applied.current, now);
        applied.current = now;
      }
      return;
    }
    if (paused) return; // arranging is switched off: nothing to ask for either
    if (!consent) { setAskConsent(true); return; }
    if (plan.blockers.length) return;
    // Edits made on the desktop are applied at once; edits in the app wait a moment so a slider drag is one change.
    const delay = immediate.current ? 0 : 600;
    const t = setTimeout(() => { dirty.current = false; immediate.current = false; void applyNow(plan); }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, busy, consent, paused, tick]);

  /** "Arrange" button: bring the desktop in line with the layout (e.g. after new files appeared). */
  const arrange = () => { changed(false); if (consent && plan && !paused) { dirty.current = false; void applyNow(plan); } else if (!consent) setAskConsent(true); };

  const undo = () => {
    const prev = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!prev) return;
    // The step before was a profile switch: go back to that profile as it was left.
    if (prev.profile !== profiles.active) { switchProfile(prev.profile, false); skipUndoPush.current = true; return; }
    // Files that appeared since that step keep a group instead of dropping into "Unsorted".
    setWorkspace(state ? mergeNewItems(prev.workspace, state.items).workspace : prev.workspace);
    setOpts({ ...prev.opts, monitorId: opts.monitorId });
    lastMark.current = { key: "", at: 0 };
    changed(false);
    skipUndoPush.current = true; // after changed(): undoing is not itself an Undo step
  };

  // ---------------- profiles ----------------
  const liveData = (ws: Workspace): ProfileData => {
    const { monitorId: _m, ...keep } = opts;
    return { workspace: ws, opts: keep, island: islandMode, islandLook, wallpaper, features };
  };
  /** Starts as a copy of what is on the desktop now, so nothing moves. */
  const addProfile = (name: string) => {
    if (!workspace || busy) return;
    const id = newId("profile");
    setProfiles(withProfile(profiles, id, name, liveData(workspace)));
    if (applied.current) applied.current = { ...applied.current, profile: id };
  };
  /** A daily time to switch to this profile by itself ("" = never). */
  const setProfileTime = (id: string, at: string) => setProfiles((p) => ({ ...p, list: p.list.map((x) => {
    if (x.id !== id) return x;
    const { at: _old, ...rest } = x;
    return isTime(at) ? { ...rest, at } : rest;
  }) }));
  const renameProfile = (id: string, name: string) => setProfiles((p) => ({ ...p, list: p.list.map((x) => (x.id === id ? { ...x, name: cleanName(name) || x.name } : x)) }));
  /** Only a waiting profile can be removed; the desktop does not change. */
  const removeProfile = (id: string) => {
    if (id === profiles.active) return;
    setProfiles((p) => ({ ...p, list: p.list.filter((x) => x.id !== id) }));
    undoStack.current = undoStack.current.filter((c) => c.profile !== id);
    setUndoCount(undoStack.current.length);
  };
  /** One Undo step. The icons move through the same checked apply as every other change. */
  const wanted = useRef<string | null>(null); // picked in the tray while icons were still moving
  useEffect(() => { const id = wanted.current; if (!busy && id) { wanted.current = null; switchProfile(id); } });
  const switchProfile = (id: string, step = true) => {
    if (busy) { wanted.current = id; return; }
    if (!workspace || editing) return;
    const r = switchTo(profiles, id, liveData(workspace));
    if (!r) return;
    if (step) mark();
    setProfiles(r.profiles);
    setWorkspace(state ? mergeNewItems(r.data.workspace, state.items).workspace : r.data.workspace);
    setOpts((o) => ({ ...DEFAULT_LAYOUT, ...r.data.opts, kind: "panels", monitorId: o.monitorId }));
    setIslandMode(r.data.island);
    setIslandLook({ ...ISLAND_LOOK, ...r.data.islandLook });
    setWallpaper(r.data.wallpaper);
    setFeatures(normalizeFeatures(r.data.features));
    immediate.current = true;
    changed(false);
  };
  // The tray menu lists the profiles too, so switching does not need the window.
  const [trayTick, setTrayTick] = useState(0); // a click there flips the check mark by itself, so every click sends the list again
  const trayKey = JSON.stringify(profiles.list.map((p) => [p.id, p.name, p.id === profiles.active]));
  useEffect(() => {
    if (desktopLayer.available()) void desktopLayer.trayProfiles(profiles.list.map((p) => ({ id: p.id, name: p.name, active: p.id === profiles.active })),
      { open: t("Open Desktop Studio"), edit: t("Edit desktop"), quit: t("Quit (removes the widgets)"), profiles: t("Profiles") }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trayKey, trayTick, langPref]);

  // First run: keep the desktop exactly as it is now (icon places and icon settings) before anything moves, so it can
  // always go back. Saved once; a desktop that was arranged before this existed uses its oldest restore point instead.
  const originalChecked = useRef(false);
  useEffect(() => {
    if (!isLive || !state || originalChecked.current) return;
    originalChecked.current = true;
    void platform.snapshots.list().then((all) => {
      if (all.some((x) => x.kind === "original" || x.kind === "before-apply")) return;
      return platform.snapshots.save(snapshotFromState(state, "Before Desktop Studio", "original"));
    }).catch(() => { originalChecked.current = false; });
  }, [isLive, state]);

  /** Put the desktop back as it was before Desktop Studio: every icon's place, Auto arrange and Align to grid, and the
   *  Windows wallpaper. Arranging, the live layer and the notch are switched off; groups and settings are kept, so it
   *  can be turned on again. */
  const restoreOriginal = async () => {
    if (!state) return;
    const all = await platform.snapshots.list();
    const first = all.find((s) => s.kind === "original") ?? [...all].reverse().find((s) => s.kind === "before-apply");
    if (!first) { setError(t("There is no earlier arrangement to go back to.")); return; }
    setBusy(true);
    try {
      history.current ??= new History(platform.adapterFor(sourceId), platform.snapshots);
      setPaused(true); // don't immediately re-arrange
      const orig = first.view;
      // With Auto arrange on now, Windows ignores icon places: turn it off for a moment, put them back, then set it as it was.
      if (state.view.autoArrange) await desktopLayer.setViewFlags(false, undefined);
      const now = await platform.adapterFor(sourceId).read();
      const r = await history.current.apply(planFromSnapshot(now, first, caps), { ignore: ["no-moves"] });
      if (r.status !== "applied") setError(t("Your original desktop could not be restored: {e}", { e: r.log[r.log.length - 1] ?? r.status }));
      if (orig) await desktopLayer.setViewFlags(orig.autoArrange, orig.snapToGrid);
      if (wallInfo?.glassActive) await wallpaperApi.restore().catch(() => {});
      setIslandMode("off");
      await setWidgetsOn(false);
    } catch (e) {
      setError(t("Your original desktop could not be restored: {e}", { e: (e as Error).message }));
    } finally {
      await scan();
      setBusy(false);
    }
  };

  // ---------------- groups ----------------
  const updateGroups = (fn: (g: Group[]) => Group[], key = "") => { mark(key); editGroups(fn); };
  const editGroups = (fn: (g: Group[]) => Group[]) => setWorkspace((ws) => (ws ? { ...ws, groups: fn(ws.groups.map((g) => ({ ...g }))) } : ws));
  const setGroupIcon = (id: string, icon: string | undefined) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, icon } : g)), "icon:" + id);
  const setGroupRules = (id: string, text: string) => updateGroups((gs) => gs.map((g) => {
    if (g.id !== id) return g;
    const rules = parseRules(text);
    const next: Group = { ...g, rules };
    if (!rules.length) delete next.rules;
    return next;
  }));
  /** Moves icons already on the desktop that a rule fits; returns how many. */
  const sortByRules = (): number => {
    if (!workspace || !state) return 0;
    const r = applyRules(workspace, state.items);
    if (r.moved) { mark(); setWorkspace(r.workspace); }
    return r.moved;
  };
  const renameGroup = (id: string, name: string) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name: name.trim() || g.name } : g)));
  // A colour picked by hand stays, even when a look later gives the other groups their old colours back.
  const recolorGroup = (id: string, color: string) => { mark("color:" + id); setWorkspace((ws) => {
    if (!ws) return ws;
    const { [id]: _mine, ...before } = ws.colorsBefore ?? {};
    return { ...ws, groups: ws.groups.map((g) => (g.id === id ? { ...g, color } : g)), ...(ws.colorsBefore ? { colorsBefore: before } : {}) };
  }); };
  const addGroup = () => {
    const id = newId("group");
    updateGroups((gs) => [...gs, { id, name: t("New group"), color: SWATCHES[gs.length % SWATCHES.length], order: gs.length, itemOrder: [] }]);
    return id;
  };
  const removeGroup = (id: string) => {
    mark();
    setWorkspace((ws) => {
      if (!ws) return ws;
      const assignments = { ...ws.assignments };
      for (const k of Object.keys(assignments)) if (assignments[k] === id) assignments[k] = UNSORTED.id;
      return { ...ws, groups: ws.groups.filter((g) => g.id !== id).map((g, i) => ({ ...g, order: i })), assignments };
    });
    changed(false);
  };
  const moveGroup = (id: string, beforeId: string | null) => {
    updateGroups((gs) => {
      const sorted = [...gs].sort((a, b) => a.order - b.order);
      const g = sorted.find((x) => x.id === id)!;
      const rest = sorted.filter((x) => x.id !== id);
      const at = beforeId ? rest.findIndex((x) => x.id === beforeId) : rest.length;
      rest.splice(at < 0 ? rest.length : at, 0, g);
      return rest.map((x, i) => ({ ...x, order: i }));
    });
    changed(false);
  };
  const assignItem = (itemId: string, groupId: string, beforeItemId: string | null = null) => {
    mark();
    setWorkspace((ws) => {
      if (!ws || !state) return ws;
      const groups = ws.groups.map((g) => {
        const order = g.itemOrder.filter((x) => x !== itemId);
        if (g.id !== groupId) return { ...g, itemOrder: order };
        const members = state.items.filter((i) => i.id !== itemId && ws.assignments[i.id] === g.id).map((i) => i.id);
        const base = [...order, ...members.filter((m) => !order.includes(m))];
        const at = beforeItemId ? base.indexOf(beforeItemId) : base.length;
        base.splice(at < 0 ? base.length : at, 0, itemId);
        return { ...g, itemOrder: base };
      });
      return { ...ws, groups, assignments: { ...ws.assignments, [itemId]: groupId } };
    });
    changed(false);
  };
  const resetGroups = () => {
    if (!state) return;
    mark();
    setWorkspace((ws) => ({ ...suggestWorkspace(state.items), style: ws?.style, widgets: ws?.widgets }));
    changed(false);
  };

  // ---------------- clock, calendar, weather ----------------
  const widgets = workspace?.widgets ?? [];
  const sky = widgets.find((w) => w.kind === "weather" && w.place);
  // The notch shows the weather without a weather widget too: the first weather widget's city, else this PC's city.
  const [homeSky, setHomeSky] = useState<Place | null>(null);
  const notchNeedsPlace = islandMode !== "off" && !sky;
  useEffect(() => {
    if (!notchNeedsPlace || homeSky || !tools.available()) return;
    let stop = false;
    void homePlace(getLang()).then((p) => { if (!stop && p) setHomeSky(p); });
    return () => { stop = true; };
  }, [notchNeedsPlace, homeSky]);
  const notchPlace = sky?.place ?? (notchNeedsPlace ? homeSky : null);
  const weather = useWeather([...widgets.flatMap((w) => (w.kind === "weather" && w.place ? [w.place] : [])), ...(notchPlace ? [notchPlace] : [])]);
  // A weather widget without a city gets the city this PC is in; the user only picks one to see another place.
  const needPlace = widgets.some((w) => w.kind === "weather" && !w.place);
  useEffect(() => {
    if (!needPlace || !tools.available()) return;
    let stop = false;
    void homePlace(getLang()).then((place) => {
      if (stop || !place) return;
      // Not an Undo step: nothing the user did.
      setWorkspace((ws) => (ws ? { ...ws, widgets: (ws.widgets ?? []).map((w) => (w.kind === "weather" && !w.place ? { ...w, place } : w)) } : ws));
    });
    return () => { stop = true; };
  }, [needPlace]);
  // Notch / floating island: speaks the app's language and shows the first weather widget's city.
  const clock = widgets.find((w) => w.kind === "clock");
  // The island sits on its own screen (see islandScreen); the picked wallpaper is drawn only on the layer's screen.
  const top = islandScreen;
  const ownWall = widgetsOn && top && top.id === monitor?.id ? wallpaper : null;
  const backdrop = islandMode === "off" || !islandLook.glass || !state || !top || (weActive && !ownWall) ? null
    : { monitor: top.bounds, wallpaper: originalWallpaper(wallInfo, monitorGrid(state, top)), custom: ownWall };
  const islandInfo = islandMode === "off" ? null : {
    above: islandTop.on, skip: islandTop.skip, autoHide: islandTop.on && !!islandTop.hide, backdrop,
    mode: islandMode, look: islandLook, lang: getLang(), hour12: !!clock?.hour12, screen: islandScreen?.bounds,
    ...(notchPlace ? { weather: weather[weatherKey(notchPlace)], place: notchPlace.name, fahrenheit: sky?.fahrenheit } : {}),
  };
  const islandKey = JSON.stringify(islandInfo);
  useEffect(() => {
    const off = island.onError((e) => setError(t("The island could not be shown: {e}", { e: String(e) })));
    const skip = island.onSkip((list) => setIslandTop((o) => ({ ...o, skip: list })));
    return () => { void off.then((f) => f()); void skip.then((f) => f()); };
  }, []);
  useEffect(() => {
    if (desktopLayer.available()) void island.set(islandInfo).catch((e) => setError(t("The island could not be shown: {e}", { e: String(e) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [islandKey]);
  const updateWidgets = (fn: (w: Widget[]) => Widget[], key = "") => {
    mark(key); // an Undo step; widgets only take free cells, so no icon has to move
    setWorkspace((ws) => (ws ? { ...ws, widgets: fn(ws.widgets ?? []) } : ws));
    if (consent) changed(false);
  };
  const lastAdded = useRef<Widget | null>(null);
  const addWidget = (kind: WidgetKind): string | null => {
    if (!layout || !grid) return null;
    const free = blockers() ?? layout;
    const size = (["m", "s"] as const).find((z) => freeWidgetCell(kind, z, free, grid, opts, avoid));
    const cell = size && freeWidgetCell(kind, size, free, grid, opts, avoid);
    if (!size || !cell) { setError(t("There is no free space on the desktop for another widget.")); return null; }
    const lang = getLang();
    const w: Widget = { id: newId("widget"), kind, cell, size, color: SWATCHES[0], lang, ...(kind === "clock" ? { face: "digital" } : kind === "calendar" ? { hijri: lang === "ar" } : kind === "note" ? { color: "#f5c84c", note: "" } : {}) };
    setFeatures((f) => (f.widgets ? f : { ...f, widgets: true })); // adding one means they should show
    updateWidgets((ws) => [...ws, w]);
    lastAdded.current = w;
    return w.id;
  };
  const removeWidget = (id: string) => updateWidgets((ws) => ws.filter((w) => w.id !== id));
  /** Look and content only; place and size go through placeWidget, which checks for free cells. */
  const setWidget = (id: string, patch: Partial<Omit<Widget, "id" | "kind" | "cell" | "size">>) => {
    const fn = (ws: Widget[]) => ws.map((w) => (w.id === id ? { ...w, ...patch } : w));
    // Colours come in as a stream while the picker is dragged: no Undo step each, same as group colours.
    updateWidgets(fn, `widget:${id}:${Object.keys(patch).sort().join()}`);
  };
  const planned = layout;
  /** What a widget must keep clear of. While icons are not arranged (or groups are off), the planned groups are not on
   *  the desktop: only the icons where they really are block a widget (just their own cells). */
  const blockers = (): LayoutResult | null => {
    if (!planned || !grid || !state) return planned;
    if (panelsOn) return planned;
    const frames = state.items.flatMap((it) => {
      const c = pointToCell(grid, it.position);
      return c.col >= 0 && c.col < grid.cols && c.row >= 0 && c.row < grid.rows ? [{ groupId: `icon:${it.id}`, name: "", color: "", cells: { x: c.col, y: c.row + 1, w: 1, h: 0 } }] : []; // checks take a group's name row too: this is just the icon's own cell
    });
    return { ...planned, frames };
  };
  const placeWidget = (id: string, to: { cell?: { col: number; row: number }; size?: WidgetSize }): boolean => {
    const f = planned?.widgets?.find((x) => x.widget.id === id);
    if (!f || !planned || !grid) return false;
    // While icons are not arranged, the planned groups are not on the desktop: they must not block a widget.
    const layout = blockers()!;
    const size = to.size ?? f.widget.size, now = { col: f.cells.x, row: f.cells.y };
    const span = WIDGET_SIZES[f.widget.kind][size];
    let cell = to.cell ? clampCell(to.cell, span, grid) : now;
    if (!widgetFits(f.widget, cell, size, layout, grid, opts, avoid)) {
      if (to.cell) return false;
      // Growing next to the screen edge or a group: try the spots that still cover the old one, then any free one.
      const s = WIDGET_SIZES[f.widget.kind][size];
      const near = [];
      for (let dx = 0; dx < s.w; dx++) for (let dy = 0; dy < s.h; dy++) near.push({ col: now.col - dx, row: now.row - dy });
      const others = { ...layout, widgets: layout.widgets!.filter((x) => x.widget.id !== id) };
      const found = near.find((c) => widgetFits(f.widget, c, size, layout, grid, opts, avoid)) ?? freeWidgetCell(f.widget.kind, size, others, grid, opts, avoid);
      if (!found) { setError(t("There is no free space for that size.")); return false; }
      cell = found;
    }
    updateWidgets((ws) => ws.map((w) => (w.id === id ? { ...w, cell, size } : w)));
    return true;
  };

  /** The note box was moved and/or resized on the desktop: land the note on the nearest free spot to where it was let go. */
  const moveNote = (p: { id: string; dx: number; dy: number; size?: WidgetSize }) => {
    const f = planned?.widgets?.find((x) => x.widget.id === p.id);
    if (!f || !grid) return;
    const size = p.size ?? f.widget.size;
    const dc = Math.round(p.dx / grid.spacing.x), dr = Math.round(p.dy / grid.spacing.y);
    if (!dc && !dr) { if (size !== f.widget.size) placeWidget(p.id, { size }); else void desktopLayer.sendDrag({ groupId: widgetKey(p.id), reset: true }); return; }
    const spot = noteSpot(p);
    if (spot && placeWidget(p.id, { cell: spot.cell, size })) return;
    void desktopLayer.sendDrag({ groupId: widgetKey(p.id), reset: true });
    setError(t("There is no free space for that size."));
  };
  /** Where a note let go at this offset (physical px) would land: the nearest free spot, without moving it. */
  const noteSpot = (p: { id: string; dx: number; dy: number; size?: WidgetSize }) => {
    const f = planned?.widgets?.find((x) => x.widget.id === p.id);
    if (!f || !planned || !grid) return null;
    const layout = blockers()!;
    const size = p.size ?? f.widget.size, span = WIDGET_SIZES[f.widget.kind][size];
    const base = { col: f.cells.x + Math.round(p.dx / grid.spacing.x), row: f.cells.y + Math.round(p.dy / grid.spacing.y) };
    for (let d = 0; d <= 8; d++) for (let a = -d; a <= d; a++) for (let b = -d; b <= d; b++) {
      if (Math.max(Math.abs(a), Math.abs(b)) !== d) continue;
      let cell = clampCell({ col: base.col + a, row: base.row + b }, span, grid);
      if (widgetFits(f.widget, cell, size, layout, grid, opts, avoid)) return { cell, span };
    }
    return null;
  };
  /** While the note box is dragged, the desktop shows the note where it would land, at its real size. */
  const noteDrag = (p: { id: string; dx: number; dy: number; size?: WidgetSize }) => {
    const s = noteSpot(p);
    void desktopLayer.sendDrag(s ? { groupId: widgetKey(p.id), x: s.cell.col, y: s.cell.row, w: s.span.w, h: s.span.h } : { groupId: widgetKey(p.id), reset: true });
  };

  // ---------------- arrangement ----------------
  const setArrange = (patch: Partial<LayoutOptions>) => {
    updateGroups((gs) => gs.map(({ pin: _p, ...g }) => g)); // let groups follow the new arrangement
    setOpts((o) => ({ ...o, ...patch, kind: "panels" }));
    immediate.current = true; // a button click, not a slider drag: no debounce
    changed(false);
  };
  /** Icons per row for every group: widths set by resizing one group are dropped so all groups match. */
  const setIconsPerRow = (n: number) => {
    const w = Math.max(2, Math.min(8, Math.round(n)));
    updateGroups((gs) => gs.map(({ pin: _p, width: _w, ...g }) => g), "perrow");
    setOpts((o) => ({ ...o, panelWidth: w, kind: "panels" }));
    changed(false);
  };
  /** Moving one group keeps the others where they are. */
  const freezeOthers = (gs: Group[], id: string) =>
    gs.map((g) => {
      if (g.id === id || g.pin) return g;
      const f = layout?.frames.find((x) => x.groupId === g.id);
      return f ? { ...g, pin: { col: f.cells.x, row: f.cells.y - 1 } } : g;
    });
  const pinGroup = (id: string, pin: { col: number; row: number }) => { updateGroups((gs) => freezeOthers(gs, id).map((g) => (g.id === id ? { ...g, pin } : g))); changed(false); };
  const resizeGroup = (id: string, width: number) => { updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, width } : g)), "width:" + id); changed(false); };
  const tidyUp = () => { updateGroups((gs) => gs.map(({ pin: _p, width: _w, ...g }) => g)); changed(false); };

  // ---------------- look (never moves icons) ----------------
  const setStyle = (patch: Partial<PanelStyle>) => { mark("style:" + Object.keys(patch).sort().join()); restyle(patch); };
  const restyle = (patch: Partial<PanelStyle>) => setWorkspace((ws) => (ws ? { ...ws, style: normalizeStyle({ ...normalizeStyle(ws.style), ...patch }) } : ws));
  /** Change the style of one group or widget ("w:<id>"). */
  const editStyle = (id: string, fn: (s: GroupStyle | undefined) => GroupStyle | undefined, key = "style:" + id) => { mark(key); setWorkspace((ws) => (ws ? {
    ...ws,
    groups: ws.groups.map((g) => (g.id === id ? { ...g, style: fn(g.style) } : g)),
    ...(ws.widgets ? { widgets: ws.widgets.map((w) => (widgetKey(w.id) === id ? { ...w, style: fn(w.style) } : w)) } : {}),
  } : ws)); };
  const setGroupStyle = (id: string, patch: GroupStyle) => editStyle(id, (st) => ({ ...(st ?? {}), ...patch }), `style:${id}:${Object.keys(patch).sort().join()}`);
  /** A suggested look in one step (one Undo). For All groups it also clears the groups' own look values, so every
   *  group shows it, and a palette recolours the groups in order; for one group it sets only that group. */
  const applyPreset = (p: LookPreset, groupId?: string) => {
    if (groupId) return editStyle(groupId, (st) => ({ ...(st ?? {}), ...p.style }), "");
    const keys = Object.keys(p.style);
    const clean = <T extends { style?: GroupStyle }>(x: T): T => {
      if (!x.style) return x;
      const rest = Object.fromEntries(Object.entries(x.style).filter(([k]) => !keys.includes(k))) as GroupStyle;
      return { ...x, style: Object.keys(rest).length ? rest : undefined };
    };
    mark();
    setWorkspace((ws) => {
      if (!ws) return ws;
      const order = [...ws.groups].sort((a, b) => a.order - b.order).map((g) => g.id);
      // A palette keeps the groups' own colours aside the first time; a look without one gives them back.
      const before = ws.colorsBefore ?? Object.fromEntries(ws.groups.map((g) => [g.id, g.color]));
      const color = (g: Group) => (p.palette ? p.palette[order.indexOf(g.id) % p.palette.length] : ws.colorsBefore?.[g.id] ?? g.color);
      const { colorsBefore: _old, ...rest } = ws;
      return {
        ...rest,
        ...(p.palette ? { colorsBefore: before } : {}),
        style: normalizeStyle({ ...normalizeStyle(ws.style), ...p.style }),
        groups: ws.groups.map((g) => clean({ ...g, color: color(g) })),
        ...(ws.widgets ? { widgets: ws.widgets.map(clean) } : {}),
      };
    });
  };
  const resetGroupStyle = (groupId: string, keys?: (keyof PanelStyle)[]) =>
    editStyle(groupId, (st) => {
      if (!keys) return undefined;
      const next = { ...(st ?? {}) } as Record<string, unknown>;
      for (const k of keys) delete next[k];
      return next as GroupStyle;
    });

  /** Layout, look, island and wallpaper as on the first day. Groups, their icons and the widgets stay. */
  const resetSettings = () => {
    mark();
    setWorkspace((ws) => (ws ? {
      ...ws, style: undefined,
      groups: ws.groups.map(({ pin: _p, width: _w, style: _s, ...g }) => g),
      ...(ws.widgets ? { widgets: ws.widgets.map(({ style: _s, text: _t, plain: _p, ...w }) => w) } : {}),
    } : ws));
    setOpts((o) => ({ ...DEFAULT_LAYOUT, monitorId: o.monitorId }));
    setIslandMode("off"); setIslandLook(ISLAND_LOOK); setWallpaper(null); setFeatures(ALL_ON);
    immediate.current = true;
    changed(false);
  };

  // ---------------- widgets: scene + lifecycle ----------------
  const lastScene = useRef<Omit<LayerScene, "style"> | null>(null);
  const appliedScene = useMemo(() => {
    if (!isLive || !state || !grid || !layout || !plan || plan.moves.length > tolerance) return null;
    const sc = glassScene(state, grid, layout, PANEL_SPACING[opts.panelSpacing ?? "comfortable"].h, style.boxSpace, (id) => !styleFor(id).folder);
    const positions: Record<string, Point> = {};
    const items: Record<string, { name: string; path: string }> = {}; // the edit overlay draws them while a group is dragged
    for (const id of Object.keys(layout.placements)) { const it = state.items.find((i) => i.id === id); if (it) { positions[id] = it.position; items[id] = { name: it.name, path: it.parsingPath }; } }
    return {
      monitor: grid.monitor.bounds, panels: sc.panels,
      frames: layout.frames.map((f) => ({ groupId: f.groupId, name: f.name, x: f.cells.x, y: f.cells.y, w: f.cells.w, h: f.cells.h })),
      spacing: grid.spacing, scale: sc.scale, positions, items, wallpaper: originalWallpaper(wallInfo, grid),
      grid: {
        ox: grid.origin.x, oy: grid.origin.y, colStart: grid.colStart, rowStart: grid.rowStart, cols: grid.cols, rows: grid.rows,
        margin: grid.cols >= 8 ? (opts.edgeMargin ?? 1) : 0, gap: PANEL_SPACING[opts.panelSpacing ?? "comfortable"].h,
      },
      avoid,
      members: Object.fromEntries(layout.frames.map((f) => [f.groupId, Object.entries(layout.placements)
        .filter(([, c]) => c.col >= f.cells.x && c.col < f.cells.x + f.cells.w && c.row >= f.cells.y && c.row < f.cells.y + f.cells.h)
        .sort(([, a], [, b]) => a.row - b.row || a.col - b.col).map(([id]) => id)])),
    };
  }, [isLive, state, grid, layout, plan, wallInfo, tolerance, opts.edgeMargin, opts.panelSpacing, avoid, style.boxSpace, style.folder, workspace]);

  /** Widgets are drawn even while icons are out of place. */
  const widgetScene = useMemo(() => {
    if (!isLive || !state || !grid || !layout?.widgets) return { widgets: [], frames: [] };
    return {
      edges: screenEdges(state, grid),
      widgets: layout.widgets.map((f) => ({ widget: f.widget, rect: widgetRect(state, grid, f.cells, Math.min(style.boxSpace, WIDGET_GAP)), style: styleFor(widgetKey(f.widget.id)), weather: f.widget.place && weather[weatherKey(f.widget.place)] })),
      frames: layout.widgets.map((f) => ({ groupId: widgetKey(f.widget.id), name: f.widget.kind, ...f.cells, sizes: WIDGET_SIZES[f.widget.kind] })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, state, grid, layout, weather, workspace]);
  /** Widgets on the other screens: one scene per screen that has any (no groups there). */
  const sideScenes = useMemo(() => {
    if (!state || !grid || !workspace) return [];
    const out: { key: string; bounds: Point & { w: number; h: number }; scene: Omit<LayerScene, "style"> }[] = [];
    for (const m of state.monitors) {
      if (m.id === mainId) continue;
      const mine = widgets.filter((w) => whereOf(w) === m.id);
      if (!mine.length) continue;
      const side = sideGrid(state, m, grid.monitor.dpi);
      const frames = widgetFrames({ ...workspace, widgets: mine }, side.grid, opts);
      out.push({ key: screenKey(m.id), bounds: m.bounds, scene: {
        monitor: m.bounds, panels: [], frames: [], spacing: side.grid.spacing, scale: m.dpi / 96, edges: screenEdges(side.state, side.grid),
        wallpaper: originalWallpaper(wallInfo, side.grid),
        widgets: frames.map((f) => ({ widget: f.widget, rect: widgetRect(side.state, side.grid, f.cells, Math.min(style.boxSpace, WIDGET_GAP)), style: styleFor(widgetKey(f.widget.id)), weather: f.widget.place && weather[weatherKey(f.widget.place)] })),
      } });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, state, grid, workspace, weather, wallInfo, style.boxSpace]);
  const [sideGen, setSideGen] = useState(0); // Explorer restarted: the other screens' layers are made again
  useEffect(() => {
    if (!desktopLayer.available() || !isLive) return;
    const list = widgetsOn && features.widgets ? sideScenes : [];
    void desktopLayer.sideKeep(list.map((x) => x.key)).catch(() => {});
    for (const x of list) {
      const scene: LayerScene = { ...x.scene, style, transparent: weActive, custom: null, lang: getLang() };
      void desktopLayer.sideShow(x.key, x.bounds, weActive).then(() => desktopLayer.sideUpdate(x.key, scene)).catch(() => {});
    }
  }, [sideScenes, widgetsOn, features.widgets, weActive, style, sideGen, isLive]);

  /** The complete scene: every panel with its own style, plus the wallpaper. */
  const dressed = (b: Omit<LayerScene, "style">): LayerScene => ({
    ...b, transparent: weActive && !wallpaper, custom: wallpaper, style, lang: getLang(),
    // Group panels only while icons are arranged, the panels are on, and Windows shows the desktop icons.
    panels: panelsOn ? b.panels.map((p) => ({ ...p, style: styleFor(p.groupId) })) : [],
    widgets: features.widgets ? b.widgets : [],
    // What can be dragged on the desktop. Dragging a group moves its icons, so not while arranging is off.
    frames: b.frames.filter((f) => (f.sizes ? features.widgets : panelsOn)),
  });
  const withWidgets = <T extends Omit<LayerScene, "style">>(b: T): T => ({ ...b, widgets: widgetScene.widgets, edges: widgetScene.edges, frames: [...b.frames, ...widgetScene.frames] });

  useEffect(() => {
    if (!desktopLayer.available()) return;
    if (appliedScene) lastScene.current = appliedScene;
    else if (lastScene.current?.positions && state) {
      const at = new Map(state.items.map((i) => [i.id, i.position]));
      const off = Object.entries(lastScene.current.positions).filter(([id, p]) => { const q = at.get(id); return !q || q.x !== p.x || q.y !== p.y; }).length;
      if (off > tolerance) lastScene.current = { ...lastScene.current, panels: [], frames: [], positions: {} };
    }
    const groups = lastScene.current ?? (grid ? { monitor: grid.monitor.bounds, panels: [], frames: [], spacing: grid.spacing, wallpaper: originalWallpaper(wallInfo, grid) } : null);
    const base = groups && withWidgets(groups as Omit<LayerScene, "style">);
    if (base) void desktopLayer.update(dressed(base)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedScene, widgetScene, style, grid, wallInfo, state, workspace, weActive, wallpaper, features, paused, panelsOn]);

  const shown = useRef<string | null>(null); // what the layer was last created for
  const layerKey = JSON.stringify([weActive, grid?.monitor.bounds]);
  const setWidgetsOn = async (on: boolean) => {
    setWidgetError(null);
    pref.set("widgets", on ? "on" : "off");
    if (!on) { setWidgetsOnState(false); await desktopLayer.hide().catch(() => {}); return; }
    if (!grid) return;
    shown.current = layerKey;
    try {
      await desktopLayer.show(grid.monitor.bounds, weActive);
      setWidgetsOnState(true);
    } catch (e) {
      setWidgetsOnState(false);
      setWidgetError(`Live panels are not supported on this Windows build, so they are drawn into the wallpaper instead. (${String(e)})`);
    }
  };
  const layerBooted = useRef(false);
  // Wallpaper Engine started or stopped, another resolution, or another screen chosen: re-create the layer to match.
  useEffect(() => {
    if (!widgetsOn || !layerBooted.current || shown.current === null || !grid || shown.current === layerKey) return;
    void setWidgetsOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerKey, widgetsOn]);
  useEffect(() => {
    if (layerBooted.current || !widgetsOn || !grid || !isLive) return;
    layerBooted.current = true;
    void setWidgetsOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetsOn, grid, isLive]);

  // ---------------- edit on the desktop ----------------
  const openEdit = async () => {
    if (!isLive || !grid) return;
    if (!panelsOn && !(features.widgets && widgets.length)) {
      setError(t("There is nothing to edit on the desktop. Turn on “Arrange icons” and “Group panels” in Settings, or add a widget."));
      return;
    }
    if (!consent && !paused) { setAskConsent(true); return; }
    changed(false); // bring the desktop in line with the layout first (not an Undo step)
    await desktopLayer.openEdit(grid.monitor.bounds).catch((e) => setError(String(e)));
  };
  const closeEdit = () => desktopLayer.closeEdit().catch(() => {});
  const ref = useRef({ openEdit, closeEdit, editing, pinGroup, resizeGroup, scan, placeWidget, withWidgets, dressed, switchProfile, workspace, setWidget, removeWidget, moveNote, noteDrag, addWidget });
  ref.current = { openEdit, closeEdit, editing, pinGroup, resizeGroup, scan, placeWidget, withWidgets, dressed, switchProfile, workspace, setWidget, removeWidget, moveNote, noteDrag, addWidget };
  // Profiles with a switch time: checked every half minute. Moving icons waits while a game or other full-screen
  // app runs, while editing, and while icons are still moving; a profile picked by hand afterwards stays.
  const profRef = useRef(profiles);
  profRef.current = profiles;
  const scheduled = profiles.list.some((p) => p.at);
  useEffect(() => {
    if (!isLive || !scheduled) return;
    let since = Date.now();
    const tick = async () => {
      const now = Date.now();
      const id = dueProfile(profRef.current.list, since, now);
      if (!id) { since = now; return; }
      if (ref.current.editing || await desktopLayer.fullscreen().catch(() => false)) return; // try again next time
      since = now;
      if (id !== profRef.current.active) ref.current.switchProfile(id);
    };
    const t = setInterval(() => void tick(), 30_000);
    return () => clearInterval(t);
  }, [isLive, scheduled]);
  useEffect(() => {
    if (!desktopLayer.available()) return;
    const offs = [
      desktopLayer.onEdit((c) => {
        if (c.groupId.startsWith("w:")) { ref.current.placeWidget(c.groupId.slice(2), { cell: c.pin, size: c.size }); return; }
        // The overlay already moved the icons live: update the layout, re-read the desktop, then save at once.
        syncing.current = true;
        immediate.current = true;
        if (c.pin) ref.current.pinGroup(c.groupId, c.pin);
        if (c.width) ref.current.resizeGroup(c.groupId, c.width);
        void ref.current.scan().finally(() => { syncing.current = false; dirty.current = true; setTick((n) => n + 1); });
      }),
      desktopLayer.onEditToggle(() => void (ref.current.editing ? ref.current.closeEdit() : ref.current.openEdit())),
      desktopLayer.onProfile((id) => { ref.current.switchProfile(id); setTrayTick((n) => n + 1); }),
      desktopLayer.onEditState(setEditing),
      desktopLayer.onRestored(() => {
        setWidgetError(null);
        setSideGen((n) => n + 1);
        if (lastScene.current) void desktopLayer.update(ref.current.dressed(ref.current.withWidgets(lastScene.current))).catch(() => {});
      }),
      desktopLayer.onFailed((reason) => {
        setWidgetsOnState(false);
        setWidgetError(`The live panels could not come back after Explorer restarted (${reason}). Switch them on again in Settings.`);
      }),
    ];
    return () => { offs.forEach((p) => void p.then((off) => off())); };
  }, []);

  // ---------------- keep the desktop in shape ----------------
  // The app used to work from the last scan only, so anything that changed the desktop behind its back (a refresh
  // that re-laid icons, a new file, a manual drag) went unnoticed: it showed "Live" with icons out of place, and a
  // click on the current layout did nothing because the stale plan had no moves. Now the desktop is re-read every
  // couple of seconds; when it differs, the state is refreshed and, if arranging is allowed, the layout is put
  // back (new files land in their group). Never while editing on the desktop, and at most 4 repairs a minute so it
  // can't fight something that keeps moving icons.
  const watch = useRef({ busy, editing, consent, paused });
  watch.current = { busy, editing, consent, paused };
  useEffect(() => {
    if (!isLive) return;
    const key = (d: DesktopState) =>
      d.items.map((i) => `${i.id}@${i.position.x},${i.position.y}`).sort().join("|") +
      `#${d.view.spacing.x},${d.view.spacing.y},${d.view.autoArrange},${d.view.snapToGrid}#` + d.monitors.map((m) => `${m.bounds.x},${m.bounds.y},${m.bounds.w},${m.bounds.h}`).join(";");
    let stopped = false, running = false;
    let owed = false; // a repair that had to wait for the per-minute limit: done later, never forgotten
    const repairs: number[] = [];
    const repair = () => {
      const now = Date.now();
      while (repairs.length && now - repairs[0] > 60000) repairs.shift();
      if (repairs.length >= 4) { owed = true; return; }
      owed = false;
      repairs.push(now); immediate.current = true; dirty.current = true; setTick((n) => n + 1);
    };
    const t = setInterval(() => {
      const w = watch.current;
      if (running || w.busy || w.editing || syncing.current || !stateRef.current) return;
      running = true;
      void platform.adapterFor(sourceId).read().then((fresh) => {
        const prev = stateRef.current;
        if (stopped || !prev || watch.current.busy || watch.current.editing) return;
        const same = key(prev) === key(fresh);
        if (!same) {
          setWorkspace((ws) => (ws ? mergeNewItems(carryRenames(ws, prev.items, fresh.items), fresh.items).workspace : ws));
          setProfiles((p) => mapWaiting(p, (ws) => carryRenames(ws, prev.items, fresh.items)));
          setState(fresh);
        }
        if (w.consent && !w.paused && (!same || owed)) repair();
      }).catch(() => { /* Explorer restarting: try again next tick */ }).finally(() => { running = false; });
    }, 2500);
    return () => { stopped = true; clearInterval(t); };
  }, [isLive, sourceId]);

  const shortcutSet = useRef(false); // not registered when the app starts any more
  useEffect(() => {
    if (shortcutSet.current === shortcut || !desktopLayer.available()) return;
    shortcutSet.current = shortcut;
    void desktopLayer.shortcut(shortcut).catch((e) => setError(t("Ctrl+Alt+E could not be changed: {e}", { e: String(e) })));
  }, [shortcut]);

  const cleanSet = useRef(true); // registered when the app starts
  useEffect(() => {
    if (cleanSet.current === cleanKeys || !desktopLayer.available()) return;
    cleanSet.current = cleanKeys;
    void desktopLayer.cleanShortcut(cleanKeys).catch((e) => setError(t("Ctrl+Alt+H could not be changed: {e}", { e: String(e) })));
  }, [cleanKeys]);
  // Double-clicks on the desktop: open files in folder widgets, edit notes, and open edit mode on a group or widget.
  // Only listened for while there is something of ours on the desktop.
  const portals = !!(workspace?.widgets?.length || workspace?.groups?.length);
  useEffect(() => {
    if (!isLive || !tools.available()) return;
    void tools.desktopClicks(portals).catch(() => {});
  }, [isLive, portals]);
  useEffect(() => {
    if (!isLive || !tools.available()) return;
    let off: (() => void) | undefined, gone = false;
    void tools.onDesktopDblClick(async ({ x, y }) => {
      const hit = await tools.probePortal(x, y).catch(() => null);
      if (!hit) return;
      if (hit.path.startsWith("note:")) {
        noteOpen.current = hit.path.slice(5);
        noteRect.current = hit.rect ?? null;
        noteFresh.current = false;
        if (hit.rect) void tools.noteOpen(hit.rect).catch((e) => setError(String(e)));
        sendNote();
        return;
      }
      if (hit.path.startsWith("edit:")) {
        const id = hit.path.slice(5);
        if (!ref.current.editing) await ref.current.openEdit();
        // The edit window needs a moment to show the scene before it can pick the item out.
        for (const ms of [250, 700]) setTimeout(() => void import("@tauri-apps/api/event").then((ev) => ev.emit("edit-focus", { id })).catch(() => {}), ms);
        return;
      }
      void tools.open(hit.path).catch((e) => setError(String(e)));
    }).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); };
  }, [isLive]);
  // The note box (double-click on a note): it asks for the note when it is ready, and sends changes and deletes back.
  const noteOpen = useRef<string | null>(null);
  const noteRect = useRef<{ x: number; y: number; w: number; h: number } | null>(null); // where the note is (physical px): the box grows out of it
  const noteFresh = useRef(false); // made by the shortcut: closed empty, it goes away again
  const sendNote = (made?: Widget) => {
    const w = made ?? ref.current.workspace?.widgets?.find((x) => x.id === noteOpen.current);
    if (w) void import("@tauri-apps/api/event").then((ev) => ev.emitTo("note", "note-load", {
      id: w.id, title: w.title ?? "", note: w.note ?? "", list: !!w.list, items: w.items ?? [], lang: w.lang, color: w.color, size: w.size,
      from: noteRect.current, fresh: noteFresh.current,
    })).catch(() => {});
  };
  /** Ctrl+Alt+N: the box is already open in the middle of the screen (Rust); make the note and fill it. */
  const quickNote = () => {
    const id = ref.current.addWidget("note");
    const w = id ? lastAdded.current : null;
    if (!w) { void tools.noteHide().catch(() => {}); return; }
    noteOpen.current = w.id; noteRect.current = null; noteFresh.current = true;
    sendNote(w);
  };
  useEffect(() => {
    if (!tools.available()) return;
    const offs = import("@tauri-apps/api/event").then((ev) => Promise.all([
      ev.listen("note-ready", () => sendNote()),
      ev.listen("note-quick", () => quickNote()),
      ev.listen<{ id: string; title: string; note: string; list?: boolean; items?: NoteItem[] }>("note-save", ({ payload: p }) => ref.current.setWidget(p.id, clampNote(p))),
      ev.listen<{ id: string }>("note-delete", ({ payload: p }) => ref.current.removeWidget(p.id)),
      ev.listen<{ id: string; dx: number; dy: number; size?: WidgetSize }>("note-place", ({ payload: p }) => ref.current.moveNote(p)),
      ev.listen<{ id: string; dx: number; dy: number; size?: WidgetSize }>("note-drag", ({ payload: p }) => ref.current.noteDrag(p)),
    ]));
    return () => void offs.then((l) => l.forEach((u) => u()));
  }, []);
  const searchSet = useRef(false); // not registered until the saved choice is known
  useEffect(() => {
    if (searchKeys === null || searchSet.current === searchKeys || !tools.available() || !isLive) return;
    searchSet.current = searchKeys;
    void tools.searchShortcut(searchKeys).catch((e) => setError(t("Ctrl+Alt+F could not be changed: {e}", { e: String(e) })));
  }, [searchKeys, isLive]);
  const noteSet = useRef<boolean | null>(null);
  useEffect(() => {
    if (noteKeys === null || noteSet.current === noteKeys || !tools.available() || !isLive) return;
    noteSet.current = noteKeys;
    void tools.noteShortcut(noteKeys).catch((e) => setError(t("Ctrl+Alt+N could not be changed: {e}", { e: String(e) })));
  }, [noteKeys, isLive]);
  useEffect(() => {
    if (!desktopLayer.available()) return;
    let off: (() => void) | undefined, gone = false;
    void desktopLayer.onClean(setCleanOn).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); };
  }, []);
  const toggleClean = () => void desktopLayer.cleanToggle().catch((e) => setError(String(e)));

  // ---------------- start with Windows ----------------
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  useEffect(() => { if (autostartApi.available()) void autostartApi.get().then(setAutostartState).catch(() => setAutostartState(null)); }, []);
  const setAutostart = async (on: boolean) => {
    try { setAutostartState(await autostartApi.set(on)); } catch (e) { setError(t("Could not change “Start with Windows”: {e}", { e: String(e) })); }
  };

  // ---------------- one status for the header ----------------
  /** Why nothing can be arranged right now, in words the user can act on. */
  const blocker = isLive && state?.view.autoArrange && outOfPlace > 0
    ? t("Windows is arranging the icons itself. Right-click the desktop, open View and turn off “Auto arrange icons”. Desktop Studio continues by itself.")
    : null;
  const status: Status = !state ? (readError ? "error" : "loading")
    : !isLive ? "preview"
    : busy ? "applying"
    : paused ? "paused"
    : outOfPlace > tolerance || (outOfPlace > 0 && !!error) ? "needs-arrange"
    : "live";

  // Look files: save how it looks, load it back (never which icon is in which group).
  /** What a friend sends when arranging goes wrong: screens, scale, grid, where icons are and where they should go,
   *  and the last arranging attempts. No file names (icons are listed by kind and extension only). */
  const reportText = () => {
    if (!state) return null;
    const idx = new Map(state.items.map((it, i) => [it.id, i]));
    return JSON.stringify({
      made: new Date().toISOString(), lang: getLang(), live: isLive, paused, consent, layer: widgetsOn, wallpaperEngine: weActive,
      screen: { innerWidth: window.innerWidth, devicePixelRatio: window.devicePixelRatio },
      monitors: state.monitors, view: state.view, warnings: state.warnings,
      grid: grid && { origin: grid.origin, spacing: grid.spacing, colStart: grid.colStart, rowStart: grid.rowStart, cols: grid.cols, rows: grid.rows, monitor: grid.monitor.id },
      opts, avoid, island: islandMode,
      items: state.items.map((it, i) => ({ n: i, kind: it.kind, ext: it.ext, source: it.source, hidden: it.hidden, at: it.position })),
      groups: workspace?.groups.map((g) => ({ id: g.id, order: g.order, pin: g.pin, width: g.width, size: Object.values(workspace.assignments).filter((x) => x === g.id).length })),
      layout: layout && { frames: layout.frames.map((fr) => ({ groupId: fr.groupId, cells: fr.cells })), overflow: layout.overflow.length, warnings: layout.warnings,
        placements: Object.fromEntries(Object.entries(layout.placements).map(([id, c]) => [String(idx.get(id) ?? "?"), c])) },
      plan: plan && { moves: plan.moves.length, blockers: plan.blockers.map((b) => b.code), warnings: plan.warnings.length, outOfPlace, tolerance },
      widgets: widgetScene.widgets.map((w) => ({ kind: w.widget.kind, rect: w.rect })), widgetFrames: widgetScene.frames,
      panels: appliedScene?.panels.map((p) => ({ groupId: p.groupId, rect: p.rect })) ?? null,
      applies: applyLog.current,
    }, null, 2);
  };
  const lookText = () => (workspace ? JSON.stringify(makeLook(workspace, { theme, island: islandMode, islandLook, wallpaper }), null, 2) : null);
  const loadLook = (look: LookFile) => {
    setWorkspace((ws) => (ws ? applyLook(ws, look) : ws));
    if (isTheme(look.theme)) setTheme(look.theme);
    if (look.island && isLive) setIslandMode(look.island);
    if (look.islandLook) setIslandLook((old) => ({ ...old, ...look.islandLook }));
    if (look.wallpaper) setWallpaper(look.wallpaper);
  };

  return {
    lookText, loadLook,
    isLive, state, workspace, opts, monitor, grid, layout, plan, targetPositions, outOfPlace, status, busy, blocker, error: error ?? readError,
    setError: (m: string | null) => { setError(m); if (m === null) setReadError(null); },
    consent, askConsent, allow, notNow, paused, setPaused, arrange, undo, canUndo: undoCount > 0, restoreOriginal,
    renameGroup, recolorGroup, setGroupIcon, setGroupRules, sortByRules, addGroup, removeGroup, moveGroup, assignItem, resetGroups, resetSettings,
    setArrange, setIconsPerRow, pinGroup, resizeGroup, tidyUp,
    style, styleFor, setStyle, setGroupStyle, resetGroupStyle, applyPreset,
    reportText, widgets, weather, addWidget, removeWidget, setWidget, placeWidget,
    profiles, addProfile, renameProfile, removeProfile, switchProfile, setProfileTime,
    islandMode, setIslandMode, islandLook, setIslandLook, islandTop, setIslandTop, wallpaper, setWallpaper,
    panelsOn, iconsShown, screens: state?.monitors ?? [], mainScreen: mainId, sideScenes, islandScreen: islandScreen?.id ?? "",
    setIslandScreen: (id: string) => { const m = state?.monitors.find((x) => x.id === id); setIslandLook((l) => ({ ...l, screen: !m || m.primary ? undefined : displayRef(m) })); }, screenOfWidget: whereOf,
    setWidgetScreen: (id: string, monitorId: string) => { const m = state?.monitors.find((x) => x.id === monitorId); setWidget(id, { display: !m || m.id === mainId ? undefined : displayRef(m) }); },
    features, setFeature: (patch: Partial<Features>) => setFeatures((f) => ({ ...f, ...patch })), shortcut, setShortcut, cleanKeys, setCleanKeys, searchKeys: searchKeys ?? true, setSearchKeys, noteKeys: noteKeys ?? true, setNoteKeys, searchApps, setSearchApps, openSearch: () => void tools.searchToggle(), cleanOn, toggleClean, langPref, setLangPref, theme, setTheme,
    widgetsOn, setWidgetsOn, widgetError, weActive, editing, openEdit, closeEdit, autostart, setAutostart,
  };
}

export type Studio = ReturnType<typeof useStudio>;
