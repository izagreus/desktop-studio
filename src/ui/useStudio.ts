// App state for Desktop Studio. One idea: the desktop is the canvas. After a one-time permission, every change
// the user makes (groups, arrangement, spacing, moving/resizing a group) is applied to the real desktop
// automatically through the apply engine (fresh read, stale check, restore point, verify, rollback).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { carryRenames, mergeNewItems, suggestWorkspace } from "../core/categorize";
import { History } from "../core/engine";
import { glassScene } from "../core/glass";
import { monitorGrid } from "../core/grid";
import { computeLayout, DEFAULT_LAYOUT, PANEL_SPACING, UNSORTED } from "../core/layout";
import { planFromLayout, planFromSnapshot } from "../core/plan";
import { newId } from "../core/snapshots";
import { groupStyle, normalizeStyle, type GroupStyle, type PanelStyle } from "../core/style";
import type { DesktopState, Group, LayoutOptions, Plan, Point, Workspace } from "../core/types";
import { autostartApi, platform, wallpaperApi, type WallInfo } from "../platform/api";
import { desktopLayer, type LayerScene } from "../platform/desktopLayer";
import { originalWallpaper, renderForMonitor, wallMonitorFor } from "./glassService";

export const SWATCHES = ["#3d8bff", "#2bb673", "#e5534b", "#c678dd", "#d19a66", "#e2b93d", "#56b6c2", "#8a8f98"];

const pref = {
  get: (k: string) => { try { return localStorage.getItem("desktop-studio." + k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem("desktop-studio." + k, v); } catch { /* ignore */ } },
};

type Config = { workspace: Workspace; opts: LayoutOptions };
/** Waits before trying a failed arrange again (ms); after the last one the user gets an Arrange button. */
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
  const [consent, setConsentState] = useState(() => pref.get("consent") === "yes");
  const [paused, setPausedState] = useState(() => pref.get("paused") === "yes");
  const loaded = useRef(false);

  // ---------------- scan ----------------
  const scan = useCallback(async () => {
    try {
      const fresh = await platform.adapterFor(sourceId).read();
      const persisted = loaded.current ? null : await platform.load();
      const seen = stateRef.current?.items ?? [];
      setWorkspace((ws) => {
        const base = ws ?? persisted?.workspace ?? null;
        return base ? mergeNewItems(carryRenames(base, seen, fresh.items), fresh.items).workspace : suggestWorkspace(fresh.items);
      });
      const first = !loaded.current;
      if (first && persisted?.prefs) {
        pref.set("consent", persisted.prefs.consent ? "yes" : "no"); setConsentState(persisted.prefs.consent);
        pref.set("paused", persisted.prefs.paused ? "yes" : "no"); setPausedState(persisted.prefs.paused);
      }
      if (first && persisted?.recovered) {
        setError(persisted.recovered === "backup" ? "Your settings file was damaged, so the last good copy was used." : "Your settings file was damaged, so the groups were started over. The damaged file was kept.");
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
    void platform.save({ workspace, baseline: null, opts: keep, prefs: { consent, paused } }).catch((e) => setError(`Your changes could not be saved: ${String(e)}`));
  }, [workspace, opts, consent, paused]);

  // ---------------- derived layout ----------------
  const monitor = state?.monitors.find((m) => m.id === opts.monitorId) ?? state?.monitors[0];
  const grid = useMemo(() => (state && monitor ? monitorGrid(state, monitor) : null), [state, monitor]);
  const layout = useMemo(() => (state && workspace && grid ? computeLayout(state.items, workspace, grid, opts) : null), [state, workspace, grid, opts]);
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
    if (wait === undefined) { r.n = 0; setError(`${msg} Press Arrange to try again.`); return; }
    r.n++;
    if (r.n > 2) setError(`${msg} Trying again…`); // the first quick retries stay silent
    r.timer = setTimeout(() => { dirty.current = true; immediate.current = true; setTick((n) => n + 1); }, wait);
  };
  /** Add an Undo step if the user changed something since the last arrange. */
  const rememberForUndo = (prev: Config | null, now: Config) => {
    if (prev && userEdit.current && !skipUndoPush.current && JSON.stringify(prev) !== JSON.stringify(now)) {
      undoStack.current.push(prev);
      setUndoCount(undoStack.current.length);
    }
    userEdit.current = false;
    skipUndoPush.current = false;
  };
  /**
   * Call after every user edit that can move icons. Also bumps `tick`: `dirty` is a ref, so on its own it never
   * re-runs the apply effect when the plan did not change (e.g. picking the layout that is already selected on a
   * desktop that was never arranged). Without this the first clicks did nothing until a different layout was chosen.
   */
  const changed = () => {
    dirty.current = true;
    userEdit.current = true;
    skipUndoPush.current = false;
    retry.current.n = 0;
    clearTimeout(retry.current.timer);
    setTick((n) => n + 1);
  };

  // The desktop already matches: remember this configuration as "applied" (start point for Undo).
  useEffect(() => {
    if (workspace && plan && plan.moves.length === 0 && !applied.current) applied.current = { workspace, opts };
  }, [workspace, opts, plan]);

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
  const styleFor = (groupId: string) => groupStyle(style, workspace?.groups.find((g) => g.id === groupId)?.style);

  // ---------------- widgets (live panels behind the icons) ----------------
  const [widgetsOn, setWidgetsOnState] = useState(() => isLive && pref.get("widgets") !== "off");
  const [widgetError, setWidgetError] = useState<string | null>(null);

  /** Apply the current layout to the real desktop. */
  const applyNow = async (p: Plan) => {
    if (!isLive || !workspace) return;
    setBusy(true);
    const before = applied.current;
    const cfg: Config = { workspace, opts };
    const appliedState = state, appliedGrid = grid, appliedLayout = layout;
    try {
      history.current ??= new History(platform.adapterFor(sourceId), platform.snapshots);
      const r = await history.current.apply(p);
      if (r.status === "applied") {
        rememberForUndo(before, cfg);
        applied.current = cfg;
        retry.current.n = 0;
        setError(null);
        // No live widgets (failed or off): draw the panels into the wallpaper instead.
        if (!widgetsOn && !weActive && wallpaperApi.available() && appliedState && appliedGrid && appliedLayout) {
          const info = await wallpaperApi.info();
          const slot = wallMonitorFor(info, appliedGrid);
          if (slot) await wallpaperApi.set(slot.devicePath, await renderForMonitor(appliedState, appliedGrid, appliedLayout, info, style, styleFor)).catch(() => {});
          await refreshWall();
        }
      } else if (r.status === "blocked") {
        dirty.current = true; // Auto arrange was switched on meanwhile: waits until it is off (see `blocker`)
      } else {
        tryLater(r.status === "stale" ? "Your desktop changed while arranging."
          : r.status === "rolled-back" ? "Some icons could not be placed, so the desktop was put back as it was."
          : "Some icons could not be placed.");
      }
    } catch (e) {
      tryLater(`Could not arrange the desktop: ${(e as Error).message}.`);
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
        const now: Config = { workspace, opts };
        rememberForUndo(applied.current, now);
        applied.current = now;
      }
      return;
    }
    if (!consent) { setAskConsent(true); return; }
    if (paused || plan.blockers.length) return;
    // Edits made on the desktop are applied at once; edits in the app wait a moment so a slider drag is one change.
    const delay = immediate.current ? 0 : 600;
    const t = setTimeout(() => { dirty.current = false; immediate.current = false; void applyNow(plan); }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, busy, consent, paused, tick]);

  /** "Arrange" button: bring the desktop in line with the layout (e.g. after new files appeared). */
  const arrange = () => { changed(); if (consent && plan && !paused) { dirty.current = false; void applyNow(plan); } else if (!consent) setAskConsent(true); };

  const undo = () => {
    const prev = undoStack.current.pop();
    setUndoCount(undoStack.current.length);
    if (!prev) return;
    // Files that appeared since that step keep a group instead of dropping into "Unsorted".
    setWorkspace(state ? mergeNewItems(prev.workspace, state.items).workspace : prev.workspace);
    setOpts({ ...prev.opts, monitorId: opts.monitorId });
    changed();
    skipUndoPush.current = true; // after changed(): undoing is not itself an Undo step
  };

  /** Put every icon back where it was before Desktop Studio first arranged the desktop. */
  const restoreOriginal = async () => {
    if (!state) return;
    const all = await platform.snapshots.list();
    const first = [...all].reverse().find((s) => s.kind === "before-apply");
    if (!first) { setError("There is no earlier arrangement to go back to."); return; }
    setBusy(true);
    try {
      history.current ??= new History(platform.adapterFor(sourceId), platform.snapshots);
      setPaused(true); // don't immediately re-arrange
      const r = await history.current.apply(planFromSnapshot(state, first, caps), { ignore: ["no-moves"] });
      if (r.status !== "applied") setError(`Your original desktop could not be restored: ${r.log[r.log.length - 1] ?? r.status}`);
      if (wallInfo?.glassActive) await wallpaperApi.restore().catch(() => {});
    } catch (e) {
      setError(`Your original desktop could not be restored: ${(e as Error).message}`);
    } finally {
      await scan();
      setBusy(false);
    }
  };

  // ---------------- groups ----------------
  const updateGroups = (fn: (g: Group[]) => Group[]) => setWorkspace((ws) => (ws ? { ...ws, groups: fn(ws.groups.map((g) => ({ ...g }))) } : ws));
  const renameGroup = (id: string, name: string) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name: name.trim() || g.name } : g)));
  const recolorGroup = (id: string, color: string) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, color } : g)));
  const addGroup = () => {
    const id = newId("group");
    updateGroups((gs) => [...gs, { id, name: "New group", color: SWATCHES[gs.length % SWATCHES.length], order: gs.length, itemOrder: [] }]);
    return id;
  };
  const removeGroup = (id: string) => {
    setWorkspace((ws) => {
      if (!ws) return ws;
      const assignments = { ...ws.assignments };
      for (const k of Object.keys(assignments)) if (assignments[k] === id) assignments[k] = UNSORTED.id;
      return { ...ws, groups: ws.groups.filter((g) => g.id !== id).map((g, i) => ({ ...g, order: i })), assignments };
    });
    changed();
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
    changed();
  };
  const assignItem = (itemId: string, groupId: string, beforeItemId: string | null = null) => {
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
    changed();
  };
  const resetGroups = () => {
    if (!state) return;
    setWorkspace((ws) => ({ ...suggestWorkspace(state.items), style: ws?.style }));
    changed();
  };

  // ---------------- arrangement ----------------
  const setArrange = (patch: Partial<LayoutOptions>) => {
    updateGroups((gs) => gs.map(({ pin: _p, ...g }) => g)); // let groups follow the new arrangement
    setOpts((o) => ({ ...o, ...patch, kind: "panels" }));
    immediate.current = true; // a button click, not a slider drag: no debounce
    changed();
  };
  /** Moving one group keeps the others where they are. */
  const freezeOthers = (gs: Group[], id: string) =>
    gs.map((g) => {
      if (g.id === id || g.pin) return g;
      const f = layout?.frames.find((x) => x.groupId === g.id);
      return f ? { ...g, pin: { col: f.cells.x, row: f.cells.y - 1 } } : g;
    });
  const pinGroup = (id: string, pin: { col: number; row: number }) => { updateGroups((gs) => freezeOthers(gs, id).map((g) => (g.id === id ? { ...g, pin } : g))); changed(); };
  const resizeGroup = (id: string, width: number) => { updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, width } : g))); changed(); };
  const tidyUp = () => { updateGroups((gs) => gs.map(({ pin: _p, width: _w, ...g }) => g)); changed(); };

  // ---------------- look (never moves icons) ----------------
  const setStyle = (patch: Partial<PanelStyle>) => setWorkspace((ws) => (ws ? { ...ws, style: normalizeStyle({ ...normalizeStyle(ws.style), ...patch }) } : ws));
  const setGroupStyle = (groupId: string, patch: GroupStyle) =>
    setWorkspace((ws) => (ws ? { ...ws, groups: ws.groups.map((g) => (g.id === groupId ? { ...g, style: { ...(g.style ?? {}), ...patch } } : g)) } : ws));
  const resetGroupStyle = (groupId: string, keys?: (keyof PanelStyle)[]) =>
    setWorkspace((ws) => ws ? { ...ws, groups: ws.groups.map((g) => {
      if (g.id !== groupId) return g;
      if (!keys) { const { style: _s, ...rest } = g; return rest; }
      const next = { ...(g.style ?? {}) } as Record<string, unknown>;
      for (const k of keys) delete next[k];
      return { ...g, style: next as GroupStyle };
    }) } : ws);

  // ---------------- widgets: scene + lifecycle ----------------
  const lastScene = useRef<Omit<LayerScene, "style"> | null>(null);
  const appliedScene = useMemo(() => {
    if (!isLive || !state || !grid || !layout || !plan || plan.moves.length > tolerance) return null;
    const sc = glassScene(state, grid, layout);
    const positions: Record<string, Point> = {};
    for (const id of Object.keys(layout.placements)) { const it = state.items.find((i) => i.id === id); if (it) positions[id] = it.position; }
    return {
      monitor: grid.monitor.bounds, panels: sc.panels,
      frames: layout.frames.map((f) => ({ groupId: f.groupId, name: f.name, x: f.cells.x, y: f.cells.y, w: f.cells.w, h: f.cells.h })),
      spacing: grid.spacing, scale: sc.scale, positions, wallpaper: originalWallpaper(wallInfo, grid),
      grid: {
        ox: grid.origin.x, oy: grid.origin.y, colStart: grid.colStart, rowStart: grid.rowStart, cols: grid.cols, rows: grid.rows,
        margin: grid.cols >= 8 ? (opts.edgeMargin ?? 1) : 0, gap: PANEL_SPACING[opts.panelSpacing ?? "comfortable"].h,
      },
      members: Object.fromEntries(layout.frames.map((f) => [f.groupId, Object.entries(layout.placements)
        .filter(([, c]) => c.col >= f.cells.x && c.col < f.cells.x + f.cells.w && c.row >= f.cells.y && c.row < f.cells.y + f.cells.h)
        .sort(([, a], [, b]) => a.row - b.row || a.col - b.col).map(([id]) => id)])),
    };
  }, [isLive, state, grid, layout, plan, wallInfo, tolerance, opts.edgeMargin, opts.panelSpacing]);

  useEffect(() => {
    if (!desktopLayer.available()) return;
    if (appliedScene) lastScene.current = appliedScene;
    else if (lastScene.current?.positions && state) {
      const at = new Map(state.items.map((i) => [i.id, i.position]));
      const off = Object.entries(lastScene.current.positions).filter(([id, p]) => { const q = at.get(id); return !q || q.x !== p.x || q.y !== p.y; }).length;
      if (off > tolerance) lastScene.current = { ...lastScene.current, panels: [], frames: [], positions: {} };
    }
    const base = lastScene.current ?? (grid ? { monitor: grid.monitor.bounds, panels: [], frames: [], spacing: grid.spacing, wallpaper: originalWallpaper(wallInfo, grid) } : null);
    if (base) void desktopLayer.update({ ...base, transparent: weActive, style, panels: base.panels.map((p) => ({ ...p, style: styleFor(p.groupId) })) }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedScene, style, grid, wallInfo, state, workspace, weActive]);

  const setWidgetsOn = async (on: boolean) => {
    setWidgetError(null);
    pref.set("widgets", on ? "on" : "off");
    if (!on) { setWidgetsOnState(false); await desktopLayer.hide().catch(() => {}); return; }
    if (!grid) return;
    try {
      await desktopLayer.show(grid.monitor.bounds, weActive);
      shownTransparent.current = weActive;
      setWidgetsOnState(true);
    } catch (e) {
      setWidgetsOnState(false);
      setWidgetError(`Live panels are not supported on this Windows build, so they are drawn into the wallpaper instead. (${String(e)})`);
    }
  };
  const layerBooted = useRef(false);
  const shownTransparent = useRef<boolean | null>(null);
  // Wallpaper Engine started or stopped: re-create the layer in the matching mode.
  useEffect(() => {
    if (!widgetsOn || !layerBooted.current || shownTransparent.current === null || shownTransparent.current === weActive) return;
    void setWidgetsOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weActive, widgetsOn]);
  useEffect(() => {
    if (layerBooted.current || !widgetsOn || !grid || !isLive) return;
    layerBooted.current = true;
    void setWidgetsOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetsOn, grid, isLive]);

  // ---------------- edit on the desktop ----------------
  const [editing, setEditing] = useState(false);
  const openEdit = async () => {
    if (!isLive || !grid) return;
    if (!consent) { setAskConsent(true); return; }
    changed(); // bring the desktop in line with the layout first
    await desktopLayer.openEdit(grid.monitor.bounds).catch((e) => setError(String(e)));
  };
  const closeEdit = () => desktopLayer.closeEdit().catch(() => {});
  const styleRef = useRef(style);
  styleRef.current = style;
  const ref = useRef({ openEdit, closeEdit, editing, pinGroup, resizeGroup, scan });
  ref.current = { openEdit, closeEdit, editing, pinGroup, resizeGroup, scan };
  useEffect(() => {
    if (!desktopLayer.available()) return;
    const offs = [
      desktopLayer.onEdit((c) => {
        // The overlay already moved the icons live: update the layout, re-read the desktop, then save at once.
        syncing.current = true;
        immediate.current = true;
        if (c.pin) ref.current.pinGroup(c.groupId, c.pin);
        if (c.width) ref.current.resizeGroup(c.groupId, c.width);
        void ref.current.scan().finally(() => { syncing.current = false; dirty.current = true; setTick((n) => n + 1); });
      }),
      desktopLayer.onEditToggle(() => void (ref.current.editing ? ref.current.closeEdit() : ref.current.openEdit())),
      desktopLayer.onEditState(setEditing),
      desktopLayer.onRestored(() => {
        setWidgetError(null);
        if (lastScene.current) void desktopLayer.update({ ...lastScene.current, style: styleRef.current }).catch(() => {});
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
          setState(fresh);
        }
        if (w.consent && !w.paused && (!same || owed)) repair();
      }).catch(() => { /* Explorer restarting: try again next tick */ }).finally(() => { running = false; });
    }, 2500);
    return () => { stopped = true; clearInterval(t); };
  }, [isLive, sourceId]);

  // ---------------- start with Windows ----------------
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  useEffect(() => { if (autostartApi.available()) void autostartApi.get().then(setAutostartState).catch(() => setAutostartState(null)); }, []);
  const setAutostart = async (on: boolean) => {
    try { setAutostartState(await autostartApi.set(on)); } catch (e) { setError(`Could not change “Start with Windows”: ${String(e)}`); }
  };

  // ---------------- one status for the header ----------------
  /** Why nothing can be arranged right now, in words the user can act on. */
  const blocker = isLive && state?.view.autoArrange && outOfPlace > 0
    ? "Windows is arranging the icons itself. Right-click the desktop, open View and turn off “Auto arrange icons”. Desktop Studio continues by itself."
    : null;
  const status: Status = !state ? (readError ? "error" : "loading")
    : !isLive ? "preview"
    : busy ? "applying"
    : paused ? "paused"
    : outOfPlace > tolerance || (outOfPlace > 0 && !!error) ? "needs-arrange"
    : "live";

  return {
    isLive, state, workspace, opts, monitor, grid, layout, plan, targetPositions, outOfPlace, status, busy, blocker, error: error ?? readError,
    setError: (m: string | null) => { setError(m); if (m === null) setReadError(null); },
    consent, askConsent, allow, notNow, paused, setPaused, arrange, undo, canUndo: undoCount > 0, restoreOriginal,
    renameGroup, recolorGroup, addGroup, removeGroup, moveGroup, assignItem, resetGroups,
    setArrange, pinGroup, resizeGroup, tidyUp,
    style, styleFor, setStyle, setGroupStyle, resetGroupStyle,
    widgetsOn, setWidgetsOn, widgetError, weActive, editing, openEdit, closeEdit, autostart, setAutostart,
  };
}

export type Studio = ReturnType<typeof useStudio>;
