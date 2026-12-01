import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MockDesktopAdapter } from "../core/adapter";
import { CATEGORIES, mergeNewItems, suggestWorkspace } from "../core/categorize";
import { detectChanges, type ChangeReport } from "../core/diff";
import { History, type ApplyResult } from "../core/engine";
import { monitorGrid } from "../core/grid";
import { computeLayout, DEFAULT_LAYOUT, UNSORTED } from "../core/layout";
import { planFromLayout, planFromSnapshot } from "../core/plan";
import { MemorySnapshotStore, newId, snapshotFromState } from "../core/snapshots";
import type { DesktopState, Group, LayoutOptions, Plan, Point, Snapshot, Workspace } from "../core/types";
import { groupStyle, normalizeStyle, type GroupStyle, type PanelStyle } from "../core/style";
import { autostartApi, platform, wallpaperApi, type WallInfo } from "../platform/api";
import { originalWallpaper, renderForMonitor, wallMonitorFor } from "./glassService";
import { desktopLayer, type LayerScene } from "../platform/desktopLayer";
import { glassScene } from "../core/glass";

export interface Simulation {
  mock: MockDesktopAdapter;
  history: History;
  last: ApplyResult | null;
  action: "Apply" | "Undo" | "Redo";
}

export const SWATCHES = ["#3d8bff", "#2bb673", "#e5534b", "#c678dd", "#d19a66", "#e2b93d", "#56b6c2", "#8a8f98"];

export function useStudio() {
  const [sourceId, setSourceId] = useState(platform.sources[0].id);
  const [state, setState] = useState<DesktopState | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [baseline, setBaseline] = useState<Snapshot | null>(null);
  const [changes, setChanges] = useState<ChangeReport | null>(null);
  // Layout choice is remembered (except the monitor, which is re-detected on each scan).
  const [opts, setOpts] = useState<LayoutOptions>(() => {
    try { return { ...DEFAULT_LAYOUT, ...JSON.parse(localStorage.getItem("desktop-studio.layout") ?? "{}"), monitorId: "" }; } catch { return DEFAULT_LAYOUT; }
  });
  useEffect(() => {
    try { const { monitorId: _m, ...rest } = opts; localStorage.setItem("desktop-studio.layout", JSON.stringify(rest)); } catch { /* ignore */ }
  }, [opts]);
  const [restoreFrom, setRestoreFrom] = useState<Snapshot | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [sim, setSim] = useState<Simulation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loaded = useRef(false);

  const refreshSnapshots = useCallback(async () => setSnapshots(await platform.snapshots.list()), []);

  /** Scan the source. Never writes anything except our own baseline/workspace records. */
  const scan = useCallback(async (id = sourceId) => {
    setBusy(true);
    setError(null);
    try {
      const fresh = await platform.adapterFor(id).read();
      const persisted = loaded.current ? { workspace, baseline } : await platform.load();
      loaded.current = true;
      const base = persisted.baseline && persisted.baseline.monitorSignature ? persisted.baseline : null;
      setChanges(base ? detectChanges(base, fresh) : null);
      // New items get a *suggested* group in the preview only; Changes panel lists them for review.
      const ws = persisted.workspace ? mergeNewItems(persisted.workspace, fresh.items).workspace : suggestWorkspace(fresh.items);
      setWorkspace(ws);
      setState(fresh);
      setSim(null);
      setRestoreFrom(null);
      setOpts((o) => ({ ...o, monitorId: fresh.monitors.some((m) => m.id === o.monitorId) ? o.monitorId : (fresh.monitors.find((m) => m.primary) ?? fresh.monitors[0])?.id ?? "" }));
      await refreshSnapshots();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [sourceId, workspace, baseline, refreshSnapshots]);

  // First scan. Right after Windows sign-in (autostart) Explorer may not be ready yet, so keep trying for ~1 min.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (let i = 0; i < 20 && !cancelled; i++) {
        if (await scan(sourceId)) { setError(null); return; }
        await new Promise((r) => setTimeout(r, 3000));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId]);

  // ---------------- start with Windows ----------------
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  useEffect(() => { if (autostartApi.available()) void autostartApi.get().then(setAutostartState).catch(() => setAutostartState(null)); }, []);
  const setAutostart = async (on: boolean) => {
    try { setAutostartState(await autostartApi.set(on)); } catch (e) { setError(`Could not change “Start with Windows”: ${String(e)}`); }
  };

  useEffect(() => {
    if (workspace && loaded.current) void platform.save({ workspace, baseline });
  }, [workspace, baseline]);

  /** Mark the current scan as "seen": future scans report changes relative to it. */
  const acknowledgeChanges = useCallback(() => {
    if (!state) return;
    setBaseline(snapshotFromState(state, "Baseline", "scan"));
    setChanges(null);
  }, [state]);

  // The desktop being previewed/simulated: the mock after a simulated apply, else the scan.
  const current = sim ? sim.mock.peek() : state;
  const monitor = current?.monitors.find((m) => m.id === opts.monitorId) ?? current?.monitors[0];
  const grid = useMemo(() => (current && monitor ? monitorGrid(current, monitor) : null), [current, monitor]);
  const layout = useMemo(() => (current && workspace && grid ? computeLayout(current.items, workspace, grid, opts) : null), [current, workspace, grid, opts]);
  const caps = sim ? sim.mock.capabilities() : platform.adapterFor(sourceId).capabilities();
  const plan: Plan | null = useMemo(() => {
    if (!current || !grid || !layout) return null;
    return restoreFrom ? planFromSnapshot(current, restoreFrom, caps) : planFromLayout(current, grid, layout, caps);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, grid, layout, restoreFrom, caps.canWrite]);

  const targetPositions = useMemo(() => {
    const out: Record<string, Point> = {};
    if (current) for (const it of current.items) out[it.id] = it.position;
    if (plan) for (const m of plan.moves) out[m.id] = m.to;
    return out;
  }, [current, plan]);

  // ---------------- workspace editing ----------------
  const updateGroups = (fn: (g: Group[]) => Group[]) => setWorkspace((ws) => (ws ? { ...ws, groups: fn(ws.groups.map((g) => ({ ...g }))) } : ws));
  const renameGroup = (id: string, name: string) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name: name.trim() || g.name } : g)));
  const recolorGroup = (id: string, color: string) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, color } : g)));
  const addGroup = () => {
    const id = newId("group");
    updateGroups((gs) => [...gs, { id, name: "New group", color: SWATCHES[gs.length % SWATCHES.length], order: gs.length, itemOrder: [] }]);
    return id;
  };
  const removeGroup = (id: string) =>
    setWorkspace((ws) => {
      if (!ws) return ws;
      const assignments = { ...ws.assignments };
      for (const k of Object.keys(assignments)) if (assignments[k] === id) assignments[k] = UNSORTED.id;
      return { ...ws, groups: ws.groups.filter((g) => g.id !== id).map((g, i) => ({ ...g, order: i })), assignments };
    });
  const moveGroup = (id: string, beforeId: string | null) =>
    updateGroups((gs) => {
      const sorted = [...gs].sort((a, b) => a.order - b.order);
      const g = sorted.find((x) => x.id === id)!;
      const rest = sorted.filter((x) => x.id !== id);
      const at = beforeId ? rest.findIndex((x) => x.id === beforeId) : rest.length;
      rest.splice(at < 0 ? rest.length : at, 0, g);
      return rest.map((x, i) => ({ ...x, order: i }));
    });
  /** Assign an item to a group, optionally before another item (manual order). */
  const assignItem = (itemId: string, groupId: string, beforeItemId: string | null = null) =>
    setWorkspace((ws) => {
      if (!ws) return ws;
      const groups = ws.groups.map((g) => {
        const order = g.itemOrder.filter((x) => x !== itemId);
        if (g.id !== groupId) return { ...g, itemOrder: order };
        const members = current!.items.filter((i) => (i.id === itemId ? false : ws.assignments[i.id] === g.id)).map((i) => i.id);
        const base = [...order, ...members.filter((m) => !order.includes(m))];
        const at = beforeItemId ? base.indexOf(beforeItemId) : base.length;
        base.splice(at < 0 ? base.length : at, 0, itemId);
        return { ...g, itemOrder: base };
      });
      return { ...ws, groups, assignments: { ...ws.assignments, [itemId]: groupId } };
    });
  const resetSuggestions = () => current && setWorkspace((ws) => ({ ...suggestWorkspace(current.items), style: ws?.style }));
  const style = normalizeStyle(workspace?.style);
  const setStyle = (patch: Partial<PanelStyle>) => setWorkspace((ws) => (ws ? { ...ws, style: normalizeStyle({ ...normalizeStyle(ws.style), ...patch }) } : ws));
  /** Effective look of one group: shared style + that group's overrides. */
  const styleFor = (groupId: string) => groupStyle(style, workspace?.groups.find((g) => g.id === groupId)?.style);
  /** Change only this group's look; untouched fields keep following the shared style. */
  const setGroupStyle = (groupId: string, patch: GroupStyle) =>
    setWorkspace((ws) => ws ? { ...ws, groups: ws.groups.map((g) => (g.id === groupId ? { ...g, style: { ...(g.style ?? {}), ...patch } } : g)) } : ws);
  /** Back to the shared style (all fields, or just the given ones). */
  const resetGroupStyle = (groupId: string, keys?: (keyof PanelStyle)[]) =>
    setWorkspace((ws) => ws ? { ...ws, groups: ws.groups.map((g) => {
      if (g.id !== groupId) return g;
      if (!keys) { const { style: _s, ...rest } = g; return rest; }
      const next = { ...(g.style ?? {}) } as Record<string, unknown>;
      for (const k of keys) delete next[k];
      return { ...g, style: next as GroupStyle };
    }) } : ws);
  const addSuggestedGroup = (categoryId: string) => {
    const c = CATEGORIES.find((x) => x.id === categoryId);
    if (!c || workspace?.groups.some((g) => g.id === c.id)) return;
    updateGroups((gs) => [...gs, { id: c.id, name: c.name, color: c.color, order: gs.length, itemOrder: [] }]);
  };

  // ---------------- snapshots / simulation ----------------
  const saveSnapshot = async (name: string) => {
    if (!current) return;
    await platform.snapshots.save(snapshotFromState(current, name || `Snapshot ${new Date().toLocaleString()}`, "manual", workspace ?? undefined));
    await refreshSnapshots();
  };
  const deleteSnapshot = async (id: string) => {
    await platform.snapshots.remove(id);
    if (restoreFrom?.id === id) setRestoreFrom(null);
    await refreshSnapshots();
  };

  /** Run the plan against an in-memory copy of the desktop (mock adapter). The real desktop is untouched. */
  const simulate = async () => {
    if (!state || !plan) return;
    setBusy(true);
    try {
      const s = sim ?? (() => {
        const mock = new MockDesktopAdapter(state);
        // Simulation snapshots stay in memory so they never mix with real restore points.
        return { mock, history: new History(mock, new MemorySnapshotStore()), last: null, action: "Apply" as const };
      })();
      const p = restoreFrom ? planFromSnapshot(s.mock.peek(), restoreFrom, s.mock.capabilities()) : planFromLayout(s.mock.peek(), grid!, layout!, s.mock.capabilities());
      const last = await s.history.apply(p);
      setSim({ ...s, last, action: "Apply" });
      setRestoreFrom(null);
      await refreshSnapshots();
    } finally {
      setBusy(false);
    }
  };
  // History keeps the entry when a restore throws, so the user can simply retry.
  const simStep = async (action: "Undo" | "Redo") => {
    if (!sim) return;
    try {
      const last = await (action === "Undo" ? sim.history.undo() : sim.history.redo());
      setSim({ ...sim, last, action });
    } catch (e) {
      setError(`${action} failed: ${(e as Error).message} Nothing was lost; you can try again.`);
    }
  };
  const simUndo = () => simStep("Undo");
  const simRedo = () => simStep("Redo");
  const endSimulation = () => setSim(null);

  // ---------------- live desktop (Stage 3) ----------------
  // One History per live source for the whole session; its "before" snapshots are persisted restore points.
  const liveHistories = useRef(new Map<string, History>());
  const [live, setLive] = useState<{ last: ApplyResult; action: "Apply" | "Undo" | "Redo" } | null>(null);
  const isLiveSource = platform.sources.find((x) => x.id === sourceId)?.live ?? false;
  const liveHistory = () => {
    let h = liveHistories.current.get(sourceId);
    if (!h) liveHistories.current.set(sourceId, (h = new History(platform.adapterFor(sourceId), platform.snapshots)));
    return h;
  };
  /**
   * Move real icons. Callers must only invoke this after the user confirmed this exact plan in the dialog.
   * The engine re-reads the desktop, refuses stale plans, snapshots, writes, verifies and rolls back on failure.
   */
  const liveRun = async (action: "Apply" | "Undo" | "Redo", withGlass = false) => {
    if (!isLiveSource || sim) return;
    setBusy(true);
    setError(null);
    // Capture what is being applied, so the glass panels match exactly this layout.
    const appliedState = state, appliedGrid = grid, appliedLayout = layout;
    try {
      const h = liveHistory();
      const last = action === "Apply" ? (plan ? await h.apply(plan) : null) : action === "Undo" ? await h.undo() : await h.redo();
      if (last) {
        const log = [...last.log];
        if (last.status === "applied" && wallpaperApi.available()) {
          try {
            if (action === "Undo" && wallInfo?.glassActive) {
              await wallpaperApi.restore(); // panels no longer match the restored icons
              log.push("Restored your original wallpaper.");
            } else if (action !== "Undo" && withGlass && appliedState && appliedGrid && appliedLayout && !restoreFrom) {
              const info = await wallpaperApi.info();
              const target = wallMonitorFor(info, appliedGrid);
              if (!target) throw new Error("could not match this monitor to a wallpaper slot");
              await wallpaperApi.set(target.devicePath, await renderForMonitor(appliedState, appliedGrid, appliedLayout, info, style, styleFor));
              log.push("Set the glass panels wallpaper (your original is backed up).");
            }
          } catch (e) {
            log.push(`Icons are in place, but the wallpaper step failed: ${(e as Error).message}`);
          }
          await refreshWall();
        }
        setLive({ last: { ...last, log }, action });
      }
    } catch (e) {
      setError(`${action} on the desktop failed: ${(e as Error).message} Your restore points are kept.`);
    } finally {
      setBusy(false);
      await scan(); // always show the real state afterwards
    }
  };
  const liveCanUndo = isLiveSource && (liveHistories.current.get(sourceId)?.canUndo ?? false);
  const liveCanRedo = isLiveSource && (liveHistories.current.get(sourceId)?.canRedo ?? false);

  // ---------------- glass panels wallpaper ----------------
  const [wallInfo, setWallInfo] = useState<WallInfo | null>(null);
  const refreshWall = useCallback(async () => {
    if (!wallpaperApi.available()) return;
    try { setWallInfo(await wallpaperApi.info()); } catch { setWallInfo(null); }
  }, []);
  useEffect(() => { void refreshWall(); }, [refreshWall]);
  const [glassOn, setGlassOnState] = useState(() => {
    try { return localStorage.getItem("desktop-studio.glass") !== "off"; } catch { return true; }
  });
  const setGlassOn = (on: boolean) => {
    setGlassOnState(on);
    try { localStorage.setItem("desktop-studio.glass", on ? "on" : "off"); } catch { /* ignore */ }
  };
  /** Renders the wallpaper image for the current preview (nothing is applied). */
  const renderWallpaperPreview = async () => {
    if (!current || !grid || !layout) return null;
    return renderForMonitor(current, grid, layout, wallpaperApi.available() ? await wallpaperApi.info() : null, style, styleFor);
  };
  const restoreWallpaper = async () => {
    setBusy(true);
    try { await wallpaperApi.restore(); } catch (e) { setError(`Could not restore the wallpaper: ${(e as Error).message}`); }
    await refreshWall();
    setBusy(false);
  };

  // ---------------- dragging whole groups (panels layout) ----------------
  /**
   * Moving or resizing one group must not reshuffle the others: the first time the user touches a group,
   * every other group is pinned where it currently is (panels layout).
   */
  const freezeOthers = (gs: Group[], id: string) =>
    gs.map((g) => {
      if (g.id === id || g.pin) return g;
      const f = layout?.frames.find((x) => x.groupId === g.id);
      return f && opts.kind === "panels" ? { ...g, pin: { col: f.cells.x, row: f.cells.y - 1 } } : g;
    });
  const pinGroup = (id: string, pin: { col: number; row: number }) => updateGroups((gs) => freezeOthers(gs, id).map((g) => (g.id === id ? { ...g, pin } : g)));
  const clearPins = () => updateGroups((gs) => gs.map(({ pin: _pin, width: _w, ...g }) => g));
  /** Let groups follow the arrangement again (keeps each group's own width). */
  const releasePins = () => updateGroups((gs) => gs.map(({ pin: _pin, ...g }) => g));
  // Resizing lets the arrangement make room (neighbours shift); only groups the user moved stay pinned.
  const resizeGroup = (id: string, width: number) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, width } : g)));

  // ---------------- desktop widget layer (experimental) + editing on the desktop ----------------
  const [widgetsOn, setWidgetsOnState] = useState(() => {
    try { return localStorage.getItem("desktop-studio.widgets") === "on"; } catch { return false; }
  });
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const pendingEdit = useRef(false);
  const lastScene = useRef<Omit<LayerScene, "style"> | null>(null);

  // What is REALLY on the desktop: only when the live desktop already matches the Panels layout.
  const appliedScene = useMemo(() => {
    // Draw the panels when the desktop matches the layout, allowing a few strays (a new file, one icon nudged):
    // otherwise one new desktop item would make every panel disappear.
    if (!isLiveSource || sim || restoreFrom || !current || !grid || !layout || !plan) return null;
    if (plan.moves.length > Math.max(2, Math.floor(current.items.length * 0.1))) return null;
    const sc = glassScene(current, grid, layout);
    const positions: Record<string, { x: number; y: number }> = {};
    for (const id of Object.keys(layout.placements)) { const it = current.items.find((i) => i.id === id); if (it) positions[id] = it.position; }
    return {
      monitor: grid.monitor.bounds,
      panels: sc.panels,
      frames: layout.frames.map((f) => ({ groupId: f.groupId, name: f.name, x: f.cells.x, y: f.cells.y, w: f.cells.w, h: f.cells.h })),
      spacing: grid.spacing,
      scale: sc.scale,
      positions,
      wallpaper: originalWallpaper(wallInfo, grid),
    };
  }, [isLiveSource, sim, restoreFrom, current, grid, layout, plan, wallInfo]);

  // Push the scene (positions + style) to the layer and edit windows whenever it changes.
  useEffect(() => {
    if (!desktopLayer.available()) return;
    if (appliedScene) lastScene.current = appliedScene;
    // Icons were moved outside the applied layout (e.g. a different layout was applied, or by hand): the old
    // panels no longer match, so show only the wallpaper until a layout is applied again.
    else if (lastScene.current?.positions && state && !sim) {
      const at = new Map(state.items.map((i) => [i.id, i.position]));
      const off = Object.entries(lastScene.current.positions).filter(([id, p]) => { const q = at.get(id); return !q || q.x !== p.x || q.y !== p.y; }).length;
      const drifted = off > Math.max(2, Math.floor(Object.keys(lastScene.current.positions).length * 0.1));
      if (drifted) lastScene.current = { ...lastScene.current, panels: [], frames: [], positions: {} };
    }
    // Never leave the layer empty: until a Panels layout is on the desktop, show just the wallpaper.
    const base = lastScene.current ?? (grid ? { monitor: grid.monitor.bounds, panels: [], frames: [], spacing: grid.spacing, wallpaper: originalWallpaper(wallInfo, grid) } : null);
    if (base) void desktopLayer.update({ ...base, style, panels: base.panels.map((p) => ({ ...p, style: styleFor(p.groupId) })) }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedScene, style, grid, wallInfo, state, sim, workspace]);

  const setWidgetsOn = async (on: boolean) => {
    setWidgetError(null);
    try { localStorage.setItem("desktop-studio.widgets", on ? "on" : "off"); } catch { /* ignore */ }
    if (!on) { setWidgetsOnState(false); await desktopLayer.hide().catch(() => {}); return; }
    if (!grid) return;
    try {
      await desktopLayer.show(grid.monitor.bounds);
      setWidgetsOnState(true);
    } catch (e) {
      setWidgetsOnState(false);
      try { localStorage.setItem("desktop-studio.widgets", "off"); } catch { /* ignore */ }
      setWidgetError(`Widgets could not be placed behind the icons on this Windows build (${String(e)}). Use the glass wallpaper instead.`);
    }
  };
  // Restore the layer on start if it was on.
  const layerBooted = useRef(false);
  useEffect(() => {
    if (layerBooted.current || !widgetsOn || !grid || !isLiveSource) return;
    layerBooted.current = true;
    void setWidgetsOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetsOn, grid, isLiveSource]);

  const openEdit = async () => {
    if (!isLiveSource || !grid) { setError("Choose “This PC · Explorer desktop” to edit groups on the desktop."); return; }
    if (sim) setSim(null);
    if (opts.kind !== "panels") setOpts((o) => ({ ...o, kind: "panels" }));
    pendingEdit.current = true; // bring the desktop in line with the layout first
    await desktopLayer.openEdit(grid.monitor.bounds).catch((e) => setError(String(e)));
  };
  const closeEdit = () => desktopLayer.closeEdit().catch(() => {});

  // Events from the desktop (edit overlay, global shortcut). Latest callbacks via refs.
  const styleRef = useRef(style);
  styleRef.current = style;
  const editRef = useRef({ openEdit, closeEdit, editing, pinGroup, resizeGroup });
  editRef.current = { openEdit, closeEdit, editing, pinGroup, resizeGroup };
  useEffect(() => {
    if (!desktopLayer.available()) return;
    const offs: Promise<() => void>[] = [
      desktopLayer.onEdit((c) => {
        if (c.pin) editRef.current.pinGroup(c.groupId, c.pin);
        if (c.width) editRef.current.resizeGroup(c.groupId, c.width);
        pendingEdit.current = true;
      }),
      desktopLayer.onEditToggle(() => void (editRef.current.editing ? editRef.current.closeEdit() : editRef.current.openEdit())),
      desktopLayer.onEditState(setEditing),
      desktopLayer.onRestored(() => {
        setWidgetError(null);
        if (lastScene.current) void desktopLayer.update({ ...lastScene.current, style: styleRef.current }).catch(() => {});
      }),
      desktopLayer.onFailed((reason) => {
        setWidgetsOnState(false);
        try { localStorage.setItem("desktop-studio.widgets", "off"); } catch { /* ignore */ }
        setWidgetError(`Explorer restarted and the widgets could not be placed back (${reason}). Turn them on again, or use the glass wallpaper.`);
      }),
    ];
    return () => { offs.forEach((p) => void p.then((off) => off())); };
  }, []);

  // While editing, every drop is applied to the real desktop right away (engine: snapshot, verify, rollback).
  useEffect(() => {
    if (!editing || !pendingEdit.current || busy || !plan || sim) return;
    pendingEdit.current = false;
    if (plan.moves.length && !plan.blockers.length) void liveRun("Apply", !widgetsOn && glassOn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, plan, busy, sim]);

  return {
    isLiveSource, live, liveRun, liveCanUndo, liveCanRedo, autostart, setAutostart,
    wallInfo, glassOn, setGlassOn, renderWallpaperPreview, restoreWallpaper, glassAvailable: wallpaperApi.available(),
    pinGroup, clearPins, releasePins, resizeGroup, style, setStyle, styleFor, setGroupStyle, resetGroupStyle,
    widgetsOn, setWidgetsOn, widgetError, widgetsAvailable: desktopLayer.available(), editing, openEdit, closeEdit,
    sourceId, setSourceId, sources: platform.sources, platformKind: platform.kind,
    state, current, workspace, opts, setOpts, monitor, grid, layout, plan, caps, targetPositions,
    changes, acknowledgeChanges, baseline,
    snapshots, saveSnapshot, deleteSnapshot, restoreFrom, setRestoreFrom,
    sim, simulate, simUndo, simRedo, endSimulation,
    renameGroup, recolorGroup, addGroup, removeGroup, moveGroup, assignItem, resetSuggestions, addSuggestedGroup,
    scan, busy, error,
  };
}

export type Studio = ReturnType<typeof useStudio>;
