// App state for Desktop Studio. One idea: the desktop is the canvas. After a one-time permission, every change
// the user makes (groups, arrangement, spacing, moving/resizing a group) is applied to the real desktop
// automatically through the apply engine (fresh read, stale check, restore point, verify, rollback).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { log } from "../platform/log";
import { layerError, type LayerError } from "../features/layer/layerError";
import { getLang, isLang, setLang, storedLangPref, t, type LangPref } from "../core/i18n";
import { carryRenames, relabelDefaultGroups, suggestWorkspace } from "../core/categorize";
import { classifyNew, releaseParked, settleIncoming, waitingIds } from "../core/smart";
import { History } from "../core/engine";
import { cellAtScreen, glassScene, screenEdges, widgetRect } from "../core/glass";
import { monitorGrid } from "../core/grid";
import { desktopDrops } from "../core/desktopDrop";
import { normalizeWallpaper, normalizeWallScreens, WALL_SCREENS, wallFor, wallMoves, type Wallpaper, type WallScreens } from "../core/wallpapers";
import { ALL_ON, normalizeFeatures, type Features, dueProfile, mapWaiting, NO_PROFILES, normalizeProfiles } from "../core/profiles";
import { computeLayout, DEFAULT_LAYOUT, isBuiltInGroup, islandArea, ISLAND_SIZE, PANEL_SPACING } from "../core/layout";
import { arrangeDesktop, moveWidgetsAside } from "../core/arrangeDesktop";
import { planFromLayout, planFromSnapshot } from "../core/plan";
import { snapshotFromState } from "../core/snapshots";
import { WIDGET_GAP, groupStyle, normalizeStyle } from "../core/style";
import type { DesktopState, LayoutOptions, Plan, Point, Workspace } from "../core/types";
import { clampCell, folderLook, sizesOf, spanOf, widgetFrames, WIDGET_SIZES, weatherKey, type Widget } from "../core/widgets";
import { DESK_HIDE, ISLAND_LOOK, type IslandLook, type IslandMode, type IslandTop } from "../platform/island";
import { autostartApi, installerLanguage, platform, wallpaperApi, type WallInfo, settingsSaver, onSettingsSaveError, quitWhenSaved, onQuitRequest } from "../platform/api";
import { desktopLayer, screenKey, widgetKey, type LayerScene } from "../platform/desktopLayer";
import { displayRef, screenOf, sideGrid } from "../core/displays";
import { originalWallpaper, renderForMonitor, wallMonitorFor } from "./glassService";
import { tools } from "../platform/tools";
import { applyLook, makeLook, type LookFile } from "../core/look";
import { applyTheme, isTheme, storedTheme, type ThemeId } from "./theme";
import { noteAppeared, recentIds, useDesktopWatch } from "./studio/useDesktopWatch";
import { useArrangeActions } from "./studio/useArrangeActions";
import { useDupes } from "./studio/useDupes";
import { useWidgetActions } from "./studio/useWidgetActions";
import { useProfiles } from "./studio/useProfiles";
import { useGroupActions } from "./studio/useGroupActions";
import { useLookActions } from "./studio/useLookActions";
import { useIslandSync } from "./studio/useIslandSync";
import { useWallColors } from "./studio/useWallColors";
import { useWallRotate } from "./studio/useWallRotate";
import { darkTint } from "../core/palette";
import { useWeatherPlaces } from "./studio/useWeatherPlaces";
import { useNoteBox } from "./studio/useNoteBox";
import { useLayoutMemory } from "./studio/useLayoutMemory";

export { SWATCHES } from "./studio/useGroupActions";

const pref = {
  get: (k: string) => { try { return localStorage.getItem("desktop-studio." + k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem("desktop-studio." + k, v); } catch { /* ignore */ } },
};

import type { Config } from "./studio/useProfiles";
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
  // Every message the studio shows also goes to the log (the user may dismiss it before reporting).
  useEffect(() => { if (error) log.warn("studio", error); }, [error]);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** Icons that appeared while the app ran, and when (a renamed new shortcut is sorted again, see carryRenames). */
  const appeared = useRef(new Map<string, number>());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false); // the edit overlay is open on the desktop
  const [consent, setConsentState] = useState(() => pref.get("consent") === "yes");
  const [paused, setPausedState] = useState(() => pref.get("paused") === "yes");
  const [islandMode, setIslandMode] = useState<IslandMode>("off");
  const [islandLook, setIslandLook] = useState<IslandLook>(ISLAND_LOOK);
  const [islandTop, setIslandTop] = useState<IslandTop>({ on: false, skip: [] }); // the notch above open apps
  const [wallpaper, setWallpaper] = useState<Wallpaper | null>(null);
  /** With more than one screen: the same wallpaper everywhere, or each screen its own (see wallFor). */
  const [wallScreens, setWallScreens] = useState<WallScreens>(WALL_SCREENS);
  const { wallEvery, setWallEvery } = useWallRotate(wallpaper, setWallpaper);
  // "Pause while apps are open" (on unless switched off): a moving wallpaper rests while any app window is open on its
  // screen, not only a maximised one. Kept on this PC like the other wallpaper choices.
  const [wallPauseAny, setWallPauseAnyState] = useState(() => { try { return localStorage.getItem("desktop-studio.wallPauseAny") !== "0"; } catch { return true; } });
  const setWallPauseAny = (on: boolean) => { try { localStorage.setItem("desktop-studio.wallPauseAny", on ? "1" : "0"); } catch { /* ignore */ } setWallPauseAnyState(on); };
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
    const id = setInterval(check, 5000); // every 5 s: the switch is rare, and each check is a call to Windows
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
  }, []);
  const [profiles, setProfiles] = useState(NO_PROFILES);
  const loaded = useRef(false);

  // ---------------- scan ----------------
  const scan = useCallback(async () => {
    try {
      const fresh = await platform.adapterFor(sourceId).read();
      const persisted = loaded.current ? null : await platform.load();
      const seen = stateRef.current?.items ?? [];
      const unsure = recentIds(appeared.current);
      if (stateRef.current) noteAppeared(appeared.current, stateRef.current, fresh);
      setWorkspace((ws) => {
        // Widget kinds that no longer exist (the old group widget: groups have a folder look now) are dropped.
        const saved = persisted?.workspace && { ...persisted.workspace, widgets: persisted.workspace.widgets?.filter((w) => w.kind in WIDGET_SIZES).map(folderLook) };
        const base = ws ?? saved ?? null;
        // Icons made while the app was closed are new to the saved inventory: they are sorted now, the others never again.
        return base ? classifyNew(carryRenames(base, seen, fresh.items, unsure), fresh.items).workspace : suggestWorkspace(fresh.items);
      });
      const first = !loaded.current;
      if (!first) setProfiles((p) => mapWaiting(p, (ws) => carryRenames(ws, seen, fresh.items)));
      if (first && persisted?.prefs) {
        pref.set("consent", persisted.prefs.consent ? "yes" : "no"); setConsentState(persisted.prefs.consent);
        pref.set("paused", persisted.prefs.paused ? "yes" : "no"); setPausedState(persisted.prefs.paused);
        setIslandMode(persisted.prefs.island ?? "off");
        setIslandLook({ ...ISLAND_LOOK, ...persisted.prefs.islandLook });
        const top = persisted.prefs.islandTop;
        setIslandTop({ on: top?.on === true, hide: top?.hide === true, skip: Array.isArray(top?.skip) ? top.skip.filter((x): x is string => typeof x === "string") : [], ...((DESK_HIDE as readonly number[]).includes(top?.deskHide ?? 0) ? { deskHide: top!.deskHide } : {}) });
        setWallpaper(normalizeWallpaper(persisted.prefs.wallpaper));
        setWallScreens(normalizeWallScreens(persisted.prefs.wallScreens));
        setFeatures(normalizeFeatures(persisted.prefs.features));
        setCleanKeys(persisted.prefs.cleanShortcut !== false);
        if (isTheme(persisted.prefs.theme)) setTheme(persisted.prefs.theme);
        if (!installerPicked.current && (persisted.prefs.lang === "auto" || isLang(persisted.prefs.lang))) setLangPref(persisted.prefs.lang);
        setProfiles(normalizeProfiles(persisted.prefs.profiles));
      }
      // Ctrl+Alt+E (edit on desktop) was saved but never read back, so it was always off after a restart.
      if (first) setShortcut(persisted?.prefs?.shortcut === true);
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

  // Never lose settings silently: if the file can't be written, say so (the change is still on screen, and the
  // saver keeps it and tries again).
  useEffect(() => onSettingsSaveError((e) => setError(t("Your changes could not be saved: {e}", { e: String(e) }))), []);
  // Quit from the tray waits for this window to write what is still waiting (see quitWhenSaved).
  useEffect(() => {
    if (!isLive) return;
    const flush = () => void settingsSaver.flush();
    window.addEventListener("beforeunload", flush);
    const off = onQuitRequest(() => void quitWhenSaved());
    return () => { window.removeEventListener("beforeunload", flush); void off.then((u) => u()); };
  }, [isLive]);
  const savedPrefs = useRef<string | null>(null);
  useEffect(() => {
    if (!workspace || !loaded.current) return;
    const { monitorId: _m, ...keep } = opts;
    const prefs = { consent, paused, island: islandMode, islandLook, islandTop, wallpaper, wallScreens, profiles, features, shortcut, lang: langPref, theme, cleanShortcut: cleanKeys, searchShortcut: searchKeys ?? true, searchApps, noteShortcut: noteKeys ?? true };
    // Switches and choices (prefs) are written at once; layout changes (dragging, resizing, sliders) are coalesced.
    const key = JSON.stringify(prefs);
    const critical = savedPrefs.current !== null && savedPrefs.current !== key;
    savedPrefs.current = key;
    settingsSaver.schedule({ workspace, baseline: null, opts: keep, prefs }, critical);
  }, [workspace, opts, consent, paused, islandMode, islandLook, islandTop, wallpaper, wallScreens, profiles, features, shortcut, langPref, theme, cleanKeys, searchKeys, searchApps, noteKeys]);

  const [wallInfo, setWallInfo] = useState<WallInfo | null>(null);
  const [widgetsOn, setWidgetsOnState] = useState(() => isLive && pref.get("widgets") !== "off");

  // ---------------- derived layout ----------------
  const monitor = state?.monitors.find((m) => m.id === opts.monitorId) ?? state?.monitors.find((m) => m.primary) ?? state?.monitors[0]; // not the first listed: Windows may list another screen first
  const grid = useMemo(() => (state && monitor ? monitorGrid(state, monitor) : null), [state, monitor]);
  // The notch / island sits on the screen picked for it while that is connected, otherwise on Windows' main screen.
  const primaryScreen = state?.monitors.find((m) => m.primary) ?? state?.monitors[0];
  const islandScreen = state?.monitors.find((m) => m.id === screenOf(islandLook.screen, state.monitors, primaryScreen?.id ?? "")) ?? primaryScreen;
  // Colours from the wallpaper (notch and widgets): our own wallpaper when it shows, else Windows' (not under Wallpaper Engine).
  const winPath = grid && !wallInfo?.wallpaperEngine ? originalWallpaper(wallInfo, grid).path : null;
  const wallNeeded = !!workspace?.widgets?.some((w) => w.fromWall) || (islandMode !== "off" && !!islandLook.fromWall);
  const wallPalette = useWallColors(widgetsOn ? wallpaper : null, winPath, wallNeeded);
  const paint = useCallback((ws: Widget[]) => (wallPalette ? ws.map((w, i) => (w.fromWall ? { ...w, color: wallPalette[i % wallPalette.length] } : w)) : ws), [wallPalette]);
  // Groups keep clear of the notch / island when it is on.
  const avoid = useMemo(() => { const a = islandMode !== "off" && state && grid ? islandArea(state, grid, ISLAND_SIZE[islandMode], islandScreen?.id) : null; return a ? [a] : []; }, [islandMode, state, grid, islandScreen?.id]);
  // Widgets put on another screen are laid out there (see sideScenes); the rest, and those whose screen is away, here.
  const mainId = grid?.monitor.id ?? "";
  const screenKeyOf = JSON.stringify(state?.monitors.map((m) => [m.id, m.bounds.w, m.bounds.h]) ?? []);
  const whereOf = (w: Widget) => screenOf(w.display, state?.monitors ?? [], mainId);
  const mainWorkspace = useMemo(() => {
    if (!workspace) return workspace;
    const mine = workspace.widgets?.some((w) => w.display) ? workspace.widgets.filter((w) => whereOf(w) === mainId) : workspace.widgets;
    return mine ? { ...workspace, widgets: paint(mine) } : workspace;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, screenKeyOf, mainId, paint]);
  const { dupes, cleanDupes, dupesPending } = useDupes(state, () => scan(), (m) => setError(m));
  const layout = useMemo(() => {
    if (!state || !mainWorkspace || !grid) return null;
    const l = computeLayout(state.items, mainWorkspace, grid, opts, avoid, dupes, waitingIds(mainWorkspace));
    return { ...l, frames: l.frames.map((f) => (isBuiltInGroup(f.groupId) ? { ...f, name: t(f.name) } : f)) };
  }, [state, mainWorkspace, grid, opts, avoid, dupes]);
  // Display changes: true while Explorer is still re-laying icons (useDesktopWatch); nothing is arranged meanwhile.
  const settling = useRef(false);
  // Groups and widgets the layout could not place on this screen.
  const unplaced = (layout?.overflow.length ?? 0) + Math.max(0, (mainWorkspace?.widgets?.length ?? 0) - (layout?.widgets?.length ?? 0));
  // The arrangement per display configuration (and profile): remembered, restored, or adapted; holds a layout that
  // no longer fits instead of moving icons.
  const memory = useLayoutMemory({ enabled: isLive, state, workspace, setWorkspace, profile: profiles.active, grid, panelWidth: opts.panelWidth, overflow: unplaced, settling });
  useEffect(() => {
    if (memory.hold) setError(t("This display has less room than before, so nothing was moved. Press Arrange to place what fits, or go back to the previous display settings."));
  }, [memory.hold]);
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
  /** Steps undone, newest last; a new change clears them. */
  const redoStack = useRef<Config[]>([]);
  const [redoCount, setRedoCount] = useState(0);
  const [tick, setTick] = useState(0); // re-runs the apply effect after a desktop re-read
  const skipUndoPush = useRef(false);
  const history = useRef<History | null>(null);
  const immediate = useRef(false); // next apply without the debounce (drops from the desktop overlay)
  /** The next apply happens even while arranging is switched off (Arrange Desktop, Undo). */
  const forceOnce = useRef(false);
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
    if (redoStack.current.length) { redoStack.current = []; setRedoCount(0); }
  };
  /** `key`: see `mark`; false = not an Undo step (undo itself, or the step was already taken). */
  const changed = (key: string | false = "") => {
    if (key !== false) mark(key);
    setWorkspace((ws) => (ws ? releaseParked(ws) : ws)); // new icons waiting in the corner join their groups now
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
  const refreshWall = useCallback(async () => {
    if (!wallpaperApi.available()) return;
    // The same answer keeps the same object: otherwise every check would send the whole layer again.
    try { const next = await wallpaperApi.info(); setWallInfo((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next)); } catch { setWallInfo(null); }
  }, []);
  useEffect(() => {
    void refreshWall();
    const t = setInterval(() => void refreshWall(), 10000); // notices Wallpaper Engine starting or stopping
    return () => clearInterval(t);
  }, [refreshWall]);
  /** Wallpaper Engine is drawing the desktop: the widgets become a transparent layer above it. */
  const weActive = !!wallInfo?.wallpaperEngine;

  // Kept as one object while the saved style is unchanged, so effects and memos that use it run only when it changes.
  const style = useMemo(() => normalizeStyle(workspace?.style), [workspace?.style]);
  /** Look of a group, or of a widget ("w:<id>"), which always keeps its own colour. */
  const styleFor = useCallback((groupId: string) => {
    if (!groupId.startsWith("w:")) return groupStyle(style, workspace?.groups.find((g) => g.id === groupId)?.style);
    return { ...groupStyle(style, workspace?.widgets?.find((w) => widgetKey(w.id) === groupId)?.style), perGroupColor: true };
  }, [style, workspace]);

  // ---------------- widgets (live panels behind the icons) ----------------
  const [widgetError, setWidgetError] = useState<LayerError | null>(null);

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
  // New icons sorted a moment ago: placed in their groups without arranging the rest of the desktop (smart.ts). Their
  // copies are known first, so a copy goes to Duplicates and never takes a place in a group.
  const incomingKey = workspace?.incoming?.join("|") ?? "";
  useEffect(() => {
    // Not while the display is changing: the new icons wait until the desktop has settled.
    if (!incomingKey || !workspace || !state || !mainWorkspace || !grid || dupesPending || settling.current || !memory.ready) return;
    const r = settleIncoming({ items: state.items, ws: mainWorkspace, grid, opts, avoid, dupes });
    const { incoming: _i, parked: _p, ...rest } = workspace;
    const next: Workspace = { ...rest, groups: r.workspace.groups, ...(r.workspace.parked ? { parked: r.workspace.parked } : {}) };
    if (r.parked.length) log.info("studio", `${r.parked.length} new icon(s) wait in the corner: their group has no free place`);
    setWorkspace((ws) => (ws === workspace ? next : ws));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingKey, state, mainWorkspace, grid, opts, avoid, dupes, dupesPending, memory.ready]);

  useEffect(() => {
    if (!dirty.current || !plan || busy || !isLive || syncing.current || dupesPending || incomingKey) return;
    // The display is changing, or the layout memory has not been matched to this display yet: arrange nothing now
    // (the watcher re-runs this once the desktop has settled).
    if (settling.current || !memory.ready) return;
    // A display with less room than the last one: keep the icons where they are until the user presses Arrange.
    if (memory.hold && !forceOnce.current) return;
    if (plan.moves.length === 0) {
      // The icons are already in place (e.g. they moved live while dragging on the desktop): just record it.
      dirty.current = false;
      immediate.current = false;
      forceOnce.current = false;
      if (workspace) {
        const now: Config = { workspace, opts, profile: profiles.active };
        rememberForUndo(applied.current, now);
        applied.current = now;
      }
      return;
    }
    if (paused && !forceOnce.current) return; // arranging is switched off: nothing to ask for either (Arrange Desktop and Undo still move icons once)
    if (!consent) { setAskConsent(true); return; }
    if (plan.blockers.length) return;
    // Edits made on the desktop are applied at once; edits in the app wait a moment so a slider drag is one change.
    const delay = immediate.current ? 0 : 600;
    const t = setTimeout(() => { dirty.current = false; immediate.current = false; forceOnce.current = false; void applyNow(plan); }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, busy, consent, paused, tick, dupesPending, incomingKey, memory.ready, memory.hold]);
  // The copies were found (their keys come a moment after the desktop is read): put them in Duplicates now, not only
  // at the next change.
  const dupesKey = useMemo(() => JSON.stringify(dupes), [dupes]);
  const lastDupes = useRef(dupesKey);
  useEffect(() => {
    if (dupesKey === lastDupes.current) return;
    lastDupes.current = dupesKey;
    dirty.current = true;
    setTick((n) => n + 1);
  }, [dupesKey]);

  /** "Arrange Desktop": groups, icons and widgets put in order together (locked ones stay), one Undo step. It moves the
   *  icons once even while the "Arrange icons" switch is off; the switch itself is not changed. */
  /** Returns the names of the groups / widgets that don't fit at their size (then nothing moved), or [] when done. */
  const arrangeDesktopAll = (): string[] => {
    if (!workspace || !grid || !layout || busy || !state) return [];
    const r = arrangeDesktop(workspace, { items: state.items, dupes, current: layout, grid, opts, avoid });
    if (r.missing.length) {
      return r.missing.map((id) => workspace.groups.find((g) => g.id === id)?.name ?? workspace.widgets?.find((w) => w.id === id)?.kind ?? id);
    }
    setWorkspace(r.workspace);
    forceOnce.current = true;
    immediate.current = true;
    changed(); // one Undo step
    return [];
  };
  /** Lock or unlock a group or widget in place for Arrange Desktop. */
  const setLocked = (kind: "group" | "widget", id: string, locked: boolean) => {
    mark("lock:" + id);
    setWorkspace((ws) => !ws ? ws : kind === "group"
      ? { ...ws, groups: ws.groups.map((g) => (g.id === id ? { ...g, locked } : g)) }
      : { ...ws, widgets: ws.widgets?.map((w) => (w.id === id ? { ...w, locked } : w)) });
  };

  /** "Arrange" button: bring the desktop in line with the layout (e.g. after new files appeared). */
  const arrange = () => { memory.release(); changed(false); if (consent && plan && !paused) { dirty.current = false; void applyNow(plan); } else if (!consent) setAskConsent(true); };

  /** Puts a remembered configuration back (undo and redo). */
  const restoreConfig = (prev: Config) => {
    // Files that appeared since that step keep a group instead of dropping into "Unsorted".
    setWorkspace(state ? classifyNew(prev.workspace, state.items, { settle: false }).workspace : prev.workspace);
    setOpts({ ...prev.opts, monitorId: opts.monitorId });
    lastMark.current = { key: "", at: 0 };
    changed(false);
    forceOnce.current = true; // Undo puts the icons back even while the "Arrange icons" switch is off
    skipUndoPush.current = true; // after changed(): undoing is not itself an Undo step
  };
  const undo = () => {
    const prev = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!prev) return;
    // The step before was a profile switch: go back to that profile as it was left (not redoable: the switch moves icons).
    if (prev.profile !== profiles.active) { redoStack.current = []; setRedoCount(0); switchProfile(prev.profile, false); skipUndoPush.current = true; return; }
    if (latest.current) { redoStack.current.push(latest.current); setRedoCount(redoStack.current.length); }
    restoreConfig(prev);
  };
  const redo = () => {
    const next = redoStack.current.pop();
    setRedoCount(redoStack.current.length);
    if (!next || next.profile !== profiles.active) return;
    if (latest.current) { undoStack.current.push(latest.current); setUndoCount(undoStack.current.length); }
    restoreConfig(next);
  };

  // ---------------- profiles ----------------
  const { addProfile, setProfileTime, renameProfile, removeProfile, switchProfile, setTrayTick } = useProfiles({
    opts, islandMode, islandLook, wallpaper, features, workspace, state, busy, editing, profiles, setProfiles, langPref,
    applied, undoStack, setUndoCount, immediate, mark, changed, setWorkspace, setOpts, setIslandMode, setIslandLook, setWallpaper, setFeatures,
  });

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
  const { updatePlaces, setGroupIcon, setGroupIconColor, setGroupRules, setGroupSmart, sortByRules, renameGroup, recolorGroup, addGroup, removeGroup, moveGroup, assignItem, sortLooseIcons, resetGroups } =
    useGroupActions({ state, workspace, setWorkspace, mark, changed });

  // ---------------- clock, calendar, weather ----------------
  const widgets = workspace?.widgets ?? [];
  const { weather, sky, notchPlace } = useWeatherPlaces(widgets, islandMode, setWorkspace, islandLook.weatherFrom);
  const islandInfo = useIslandSync({
    mode: islandMode, look: wallPalette && islandLook.fromWall ? { ...islandLook, color: darkTint(wallPalette[0]) } : islandLook, top: islandTop, setTop: setIslandTop, state, screen: islandScreen, layerScreenId: monitor?.id,
    widgetsOn, wallpaper, weActive, wallInfo, ...(() => { const cs = widgets.filter((w) => w.kind === "clock"); const c = islandLook.clockFrom === "home" ? undefined : cs.find((w) => w.id === islandLook.clockFrom) ?? cs[0]; return { hour12: !!(c ?? cs[0])?.hour12, tz: c?.zone?.tz }; })(),
    place: notchPlace, weather, fahrenheit: sky?.fahrenheit, onError: (m) => setError(m),
  });
  const { lastAdded, addWidget, removeWidget, setWidget, placeWidget, moveWidget, moveNote, noteDrag } = useWidgetActions({
    layout, grid, state, opts, avoid, panelsOn, consent, mark, changed, setWorkspace, setFeatures, onError: (m) => setError(m),
  });

  // ---------------- arrangement ----------------
  const { setArrange: setGroupArrange, setIconsPerRow, pinGroup, resizeGroup, tidyUp } = useArrangeActions({ layout, updateGroups: updatePlaces, setOpts, immediate, changed });
  /** A new arrangement (Left, Right, Spread...): the groups follow it, and the widgets on this screen move out of their way
   *  (to the edge with fewer groups), at their own size. Without this, widgets on the side the groups go to keep them out. */
  const setArrange = (patch: Partial<LayoutOptions>) => {
    if (state && workspace && grid && layout?.widgets?.length) {
      const next: LayoutOptions = { ...opts, ...patch, kind: "panels" };
      const { builtIns: _b, ...wsBase } = workspace;
      const groupsOnly = { ...wsBase, groups: workspace.groups.map(({ pin: _p, ...g }) => (g.locked && _p ? { ...g, pin: _p } : g)), widgets: layout.widgets.filter((f) => f.widget.locked).map((f) => f.widget) };
      const planned = computeLayout(state.items, groupsOnly, grid, next, avoid, dupes);
      const moved = moveWidgetsAside(workspace, { groupFrames: planned.frames, widgets: layout.widgets, grid, opts: next, avoid });
      if (moved.widgets !== workspace.widgets) setWorkspace((w) => (w ? { ...w, widgets: w.widgets?.map((x) => moved.widgets?.find((m) => m.id === x.id) ?? x) } : w));
    }
    setGroupArrange(patch);
  };

  // ---------------- look (never moves icons) ----------------
  const { setStyle, setGroupStyle, applyPreset, resetGroupStyle } = useLookActions({ setWorkspace, mark });

  /** Layout, look, island and wallpaper as on the first day. Groups, their icons and the widgets stay. */
  const resetSettings = () => {
    mark();
    setWorkspace((ws) => (ws ? {
      ...ws, style: undefined, builtIns: undefined,
      groups: ws.groups.map(({ pin: _p, width: _w, style: _s, ...g }) => g),
      ...(ws.widgets ? { widgets: ws.widgets.map(({ style: _s, text: _t, plain: _p, ...w }) => w) } : {}),
    } : ws));
    setOpts((o) => ({ ...DEFAULT_LAYOUT, monitorId: o.monitorId }));
    setIslandMode("off"); setIslandLook(ISLAND_LOOK); setWallpaper(null); setWallScreens(WALL_SCREENS); setFeatures(ALL_ON);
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
  }, [isLive, state, grid, layout, plan, wallInfo, tolerance, opts.edgeMargin, opts.panelSpacing, avoid, style.boxSpace, styleFor]);

  /** Widgets are drawn even while icons are out of place. */
  const widgetScene = useMemo(() => {
    if (!isLive || !state || !grid || !layout?.widgets) return { widgets: [], frames: [] };
    return {
      edges: screenEdges(state, grid),
      widgets: layout.widgets.map((f) => ({ widget: f.widget, rect: widgetRect(state, grid, f.cells, Math.min(style.boxSpace, WIDGET_GAP)), style: styleFor(widgetKey(f.widget.id)), weather: f.widget.place && weather[weatherKey(f.widget.place)] })),
      frames: layout.widgets.map((f) => ({ groupId: widgetKey(f.widget.id), name: f.widget.kind, ...f.cells, sizes: sizesOf(f.widget) })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, state, grid, layout, weather, workspace]);
  /** The other screens: one scene per screen that has widgets or plays a wallpaper of ours (no groups there). */
  const sideScenes = useMemo(() => {
    if (!state || !grid || !workspace) return [];
    const out: { key: string; bounds: Point & { w: number; h: number }; scene: Omit<LayerScene, "style"> }[] = [];
    for (const m of state.monitors) {
      if (m.id === mainId) continue;
      const mine = paint(widgets.filter((w) => whereOf(w) === m.id));
      const custom = wallFor(screenKey(m.id), false, wallpaper, wallScreens);
      if (!mine.length && !custom) continue;
      const side = sideGrid(state, m, grid.monitor.dpi);
      const frames = widgetFrames({ ...workspace, widgets: mine }, side.grid, opts);
      out.push({ key: screenKey(m.id), bounds: m.bounds, scene: {
        monitor: m.bounds, panels: [], frames: frames.map((f) => ({ groupId: widgetKey(f.widget.id), name: f.widget.kind, ...f.cells, sizes: sizesOf(f.widget) })), spacing: side.grid.spacing, scale: m.dpi / 96, edges: screenEdges(side.state, side.grid),
        wallpaper: originalWallpaper(wallInfo, side.grid), custom,
        widgets: frames.map((f) => ({ widget: f.widget, rect: widgetRect(side.state, side.grid, f.cells, Math.min(style.boxSpace, WIDGET_GAP)), style: styleFor(widgetKey(f.widget.id)), weather: f.widget.place && weather[weatherKey(f.widget.place)] })),
      } });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, state, grid, workspace, weather, wallInfo, style.boxSpace, paint, wallpaper, wallScreens]);
  const [sideGen, setSideGen] = useState(0); // Explorer restarted: the other screens' layers are made again
  const screenCount = state?.monitors.length;
  useEffect(() => {
    if (!desktopLayer.available() || !isLive) return;
    // Wallpapers need the live layer; widgets also their own switch. A screen with neither gets no layer.
    const list = !widgetsOn ? [] : sideScenes
      .map((x) => (features.widgets ? x : { ...x, scene: { ...x.scene, widgets: [], frames: [] } }))
      .filter((x) => x.scene.custom || x.scene.widgets?.length);
    void desktopLayer.sideKeep(list.map((x) => x.key)).catch(() => {});
    const playing = (wallMoves(wallpaper) ? 1 : 0) + list.filter((x) => wallMoves(x.scene.custom)).length;
    for (const x of list) {
      const custom = x.scene.custom ?? null;
      const scene: LayerScene = { ...x.scene, style, transparent: weActive && !custom, custom, playing, side: true, pauseAny: wallPauseAny, lang: getLang(), screens: screenCount };
      void desktopLayer.sideShow(x.key, x.bounds, weActive && !custom).then(() => desktopLayer.sideUpdate(x.key, scene)).catch(() => {});
    }
  }, [sideScenes, widgetsOn, features.widgets, weActive, style, sideGen, isLive, wallpaper, screenCount, wallPauseAny]);

  /** Moving wallpapers playing now, one per screen (they share the graphics card; see sharedRange). */
  const wallsPlaying = (wallMoves(wallpaper) ? 1 : 0) + (widgetsOn ? sideScenes.filter((x) => wallMoves(x.scene.custom)).length : 0);
  /** The complete scene: every panel with its own style, plus the wallpaper. */
  const dressed = (b: Omit<LayerScene, "style">): LayerScene => ({
    ...b, transparent: weActive && !wallpaper, custom: wallpaper, playing: wallsPlaying, pauseAny: wallPauseAny, style, lang: getLang(), screens: state?.monitors.length,
    // Group panels only while icons are arranged, the panels are on, and Windows shows the desktop icons.
    panels: panelsOn ? b.panels.map((p) => ({ ...p, style: styleFor(p.groupId) })) : [],
    widgets: features.widgets ? b.widgets : [],
    // What can be dragged on the desktop. Dragging a group moves its icons, so not while arranging is off.
    frames: b.frames.filter((f) => (f.sizes ? features.widgets : panelsOn)),
  });
  // How much of each folder / mixer its content fills (their windows measure it); not saved, measured again each start.
  const [fits, setFits] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!isLive || !desktopLayer.available()) return;
    let off: (() => void) | undefined, gone = false;
    void import("@tauri-apps/api/event").then((ev) => ev.listen<{ id: string; fit: number }>("widget-fit", ({ payload: p }) => {
      if (typeof p?.id !== "string" || typeof p.fit !== "number") return;
      setFits((f) => (f[p.id] === p.fit ? f : { ...f, [p.id]: p.fit }));
    })).then((u) => { if (gone) u(); else off = u; }).catch(() => {}); // no event bridge (tests): the windows keep their size
    return () => { gone = true; off?.(); };
  }, [isLive]);
  const withWidgets = <T extends Omit<LayerScene, "style">>(b: T): T => ({ ...b, widgets: widgetScene.widgets?.map((x) => (fits[x.widget.id] && fits[x.widget.id] < 1 ? { ...x, fit: fits[x.widget.id] } : x)), edges: widgetScene.edges, frames: [...b.frames, ...widgetScene.frames] });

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
  }, [appliedScene, widgetScene, style, grid, wallInfo, state, workspace, weActive, wallpaper, wallsPlaying, features, paused, panelsOn, fits, wallPauseAny]);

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
      setWidgetError(layerError("unsupported", e));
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
  // Edit mode on the other screens with widgets too, kept in step while it is open.
  useEffect(() => {
    if (!editing || !desktopLayer.available()) return;
    const list = widgetsOn && features.widgets ? sideScenes : [];
    void desktopLayer.editSides(list.map((x) => ({ key: x.key, bounds: x.bounds }))).catch(() => {});
  }, [editing, sideScenes, widgetsOn, features.widgets]);
  /** Edit mode: a widget let go over another screen lands there, on the cell under its box (or the nearest free one). */
  const dropWidget = (id: string, at: Point, pointer: Point) => {
    const w = workspace?.widgets?.find((x) => x.id === id), m = state?.monitors.find((x) => pointer.x >= x.bounds.x && pointer.x < x.bounds.x + x.bounds.w && pointer.y >= x.bounds.y && pointer.y < x.bounds.y + x.bounds.h);
    if (!w || !m || !state || !grid) return;
    const main = m.id === mainId, on = main ? { state, grid } : sideGrid(state, m, grid.monitor.dpi);
    const span = spanOf(w, w.size);
    if (span.w > on.grid.cols || span.h > on.grid.rows) { setError(t("There is no free space for that size.")); return; }
    const cell = clampCell(cellAtScreen(on.state, on.grid, at, { w: span.w, h: span.h }, Math.min(style.boxSpace, WIDGET_GAP)), span, on.grid);
    if (main) { moveWidget(w, { display: undefined, cell }, true, drawnCells(whereOf(w))); return; }
    sideMove(w, m.id, cell);
  };
  /** Where the widgets of another screen are drawn now (their saved cells may overlap; the drawn ones never do). */
  function drawnCells(monitorId: string) {
    const keep = new Map<string, { col: number; row: number }>(), m = state?.monitors.find((x) => x.id === monitorId);
    if (!m || !state || !grid || !workspace || monitorId === mainId) return keep;
    const side = sideGrid(state, m, grid.monitor.dpi);
    for (const f of widgetFrames({ ...workspace, widgets: widgets.filter((w) => whereOf(w) === monitorId) }, side.grid, opts)) keep.set(f.widget.id, { col: f.cells.x, row: f.cells.y });
    return keep;
  }
  /** A widget moved to (or on) another screen: on the free spot nearest the cell asked for; the widgets there keep
   *  their places. */
  function sideMove(w: Widget, monitorId: string, want: { col: number; row: number }, size = w.size) {
    const m = state?.monitors.find((x) => x.id === monitorId);
    if (!m || !state || !grid) return;
    const g = sideGrid(state, m, grid.monitor.dpi).grid, span = spanOf(w, size);
    const here = drawnCells(monitorId), from = whereOf(w) === monitorId ? new Map() : drawnCells(whereOf(w));
    const taken = [...here].filter(([id]) => id !== w.id).map(([id, c]) => { const o = widgets.find((x) => x.id === id)!; return { x: c.col, y: c.row, ...spanOf(o, o.size) }; });
    const free = (c: { col: number; row: number }) => !taken.some((r) => c.col < r.x + r.w && r.x < c.col + span.w && c.row < r.y + r.h && r.y < c.row + span.h);
    let cell: { col: number; row: number } | null = clampCell(want, span, g);
    if (!free(cell)) {
      let far = Infinity; cell = null;
      for (let col = 0; col + span.w <= g.cols; col++) for (let row = 0; row + span.h <= g.rows; row++) {
        const d = (col - want.col) ** 2 + (row - want.row) ** 2;
        if (d < far && free({ col, row })) { far = d; cell = { col, row }; }
      }
    }
    if (!cell) { setError(t("There is no free space for that size.")); return; }
    moveWidget(w, { display: displayRef(m), cell, size }, false, new Map([...from, ...here]));
  }
  const ref = useRef({ layout, grid, assignItem, openEdit, closeEdit, editing, pinGroup, resizeGroup, scan, placeWidget, withWidgets, dressed, switchProfile, workspace, setWidget, removeWidget, moveNote, noteDrag, addWidget, dropWidget, moveWidget, sideMove, whereOf, mainId });
  ref.current = { layout, grid, assignItem, openEdit, closeEdit, editing, pinGroup, resizeGroup, scan, placeWidget, withWidgets, dressed, switchProfile, workspace, setWidget, removeWidget, moveNote, noteDrag, addWidget, dropWidget, moveWidget, sideMove, whereOf, mainId };
  const { openNote } = useNoteBox(ref, lastAdded);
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
        if (c.groupId.startsWith("w:")) {
          const id = c.groupId.slice(2), w = ref.current.workspace?.widgets?.find((x) => x.id === id);
          if (c.at && c.point) { ref.current.dropWidget(id, c.at, c.point); return; }
          // A widget on another screen: its own overlay checked the spot, and that screen has no groups.
          if (w && ref.current.whereOf(w) !== ref.current.mainId && c.pin) { ref.current.sideMove(w, ref.current.whereOf(w), c.pin, c.size); return; }
          ref.current.placeWidget(id, { cell: c.pin, size: c.size });
          return;
        }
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
        setWidgetError(layerError("lost", reason));
      }),
    ];
    return () => { offs.forEach((p) => void p.then((off) => off())); };
  }, [setTrayTick]);

  // ---------------- keep the desktop in shape ----------------
  useDesktopWatch({ isLive, sourceId, busy, editing, consent, paused, stateRef, syncing, settling, immediate, dirty, setTick, setState, setWorkspace, setProfiles, appeared });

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
  // Icons dragged on the desktop itself (in Explorer) onto a group's panel join that group where they were dropped;
  // the arrange that follows tidies them in. Dropped anywhere else they are left alone. Only while arranging is on.
  const dropsOn = isLive && panelsOn && consent && !paused && !editing;
  useEffect(() => {
    if (!dropsOn || !tools.available()) return;
    void tools.desktopDrops(true).catch(() => {});
    let off: (() => void) | undefined, gone = false;
    let busy = false;
    void tools.onDesktopDrop(() => {
      const r = ref.current, before = stateRef.current;
      if (busy || !before || !r.layout || !r.grid || r.editing) return;
      busy = true;
      void (async () => {
        const fresh = await platform.adapterFor(sourceId).read();
        const at = (items: typeof fresh.items) => Object.fromEntries(items.map((i) => [i.id, i.position]));
        const drops = desktopDrops(at(before.items), at(fresh.items), r.layout!, r.grid!);
        if (!drops.length) return;
        for (const d of drops) r.assignItem(d.id, d.groupId, d.beforeId);
        syncing.current = true;
        immediate.current = true;
        await r.scan().finally(() => { syncing.current = false; dirty.current = true; setTick((n) => n + 1); });
      })().catch(() => {}).finally(() => { busy = false; });
    }).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); void tools.desktopDrops(false).catch(() => {}); };
  }, [dropsOn, sourceId]);
  useEffect(() => {
    if (!isLive || !tools.available()) return;
    let off: (() => void) | undefined, offPin: (() => void) | undefined, gone = false;
    // Edit mode with one group or widget picked out.
    const editOn = async (id: string) => {
      if (!ref.current.editing) await ref.current.openEdit();
      // The edit window needs a moment to show the scene before it can pick the item out.
      for (const ms of [250, 700]) setTimeout(() => void import("@tauri-apps/api/event").then((ev) => ev.emit("edit-focus", { id })).catch(() => {}), ms);
    };
    // Widgets used with the mouse sit in their own windows (PinView), which send their double-clicks here.
    void import("@tauri-apps/api/event").then((ev) => ev.listen<{ id: string }>("pin-edit", (e) => void editOn(widgetKey(e.payload.id)))).then((u) => { if (gone) u(); else offPin = u; });
    void tools.onDesktopDblClick(async ({ x, y }) => {
      const hit = await tools.probePortal(x, y).catch(() => null);
      if (!hit) return;
      if (hit.path.startsWith("copy:")) {
        // PC parts widget: the part (or the whole list) goes on the clipboard, and the widget ticks it.
        const text = hit.path.slice(5);
        void tools.copyText(text).then(() => import("@tauri-apps/api/event")).then((ev) => ev.emit("specs-copied", { text })).catch((e) => setError(String(e)));
        return;
      }
      if (hit.path.startsWith("note:")) {
        if (hit.rect) void tools.noteOpen(hit.rect).catch((e) => setError(String(e)));
        openNote(hit.path.slice(5), hit.rect ?? null);
        return;
      }
      if (hit.path.startsWith("edit:")) return editOn(hit.path.slice(5));
      void tools.open(hit.path).catch((e) => setError(String(e)));
    }).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); offPin?.(); };
  }, [isLive, openNote]);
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
    lookText, loadLook, dupes, cleanDupes,
    isLive, state, workspace, opts, monitor, grid, layout, plan, targetPositions, outOfPlace, status, busy, blocker, error: error ?? readError,
    setError: (m: string | null) => { setError(m); if (m === null) setReadError(null); },
    consent, askConsent, allow, notNow, paused, setPaused, arrange, arrangeDesktop: arrangeDesktopAll, setLocked, undo, canUndo: undoCount > 0, redo, canRedo: redoCount > 0, restoreOriginal,
    renameGroup, recolorGroup, setGroupIcon, setGroupIconColor, setGroupRules, setGroupSmart, sortByRules, addGroup, removeGroup, moveGroup, assignItem, resetGroups, sortLooseIcons, resetSettings,
    setArrange, setIconsPerRow, pinGroup, resizeGroup, tidyUp,
    style, styleFor, setStyle, setGroupStyle, resetGroupStyle, applyPreset,
    reportText, widgets, weather, addWidget, removeWidget, setWidget, placeWidget,
    profiles, addProfile, renameProfile, removeProfile, switchProfile, setProfileTime,
    islandMode, setIslandMode, islandLook, setIslandLook, islandInfo, islandTop, setIslandTop, wallpaper, setWallpaper, wallScreens, setWallScreens, wallEvery, setWallEvery, wallPauseAny, setWallPauseAny, wallPalette,
    panelsOn, iconsShown, screens: state?.monitors ?? [], mainScreen: mainId, sideScenes, islandScreen: islandScreen?.id ?? "",
    setIslandScreen: (id: string) => { const m = state?.monitors.find((x) => x.id === id); setIslandLook((l) => ({ ...l, screen: !m || m.primary ? undefined : displayRef(m) })); }, screenOfWidget: whereOf, dropWidget,
    setWidgetScreen: (id: string, monitorId: string) => { const m = state?.monitors.find((x) => x.id === monitorId); setWidget(id, { display: !m || m.id === mainId ? undefined : displayRef(m) }); },
    features, setFeature: (patch: Partial<Features>) => setFeatures((f) => ({ ...f, ...patch })), shortcut, setShortcut, cleanKeys, setCleanKeys, searchKeys: searchKeys ?? true, setSearchKeys, noteKeys: noteKeys ?? true, setNoteKeys, searchApps, setSearchApps, openSearch: () => void tools.searchToggle(), cleanOn, toggleClean, langPref, setLangPref, theme, setTheme,
    widgetsOn, setWidgetsOn, widgetError, weActive, editing, openEdit, closeEdit, autostart, setAutostart,
  };
}

export type Studio = ReturnType<typeof useStudio>;
