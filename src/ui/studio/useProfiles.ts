// Profiles: whole desktop setups (groups, layout, look, notch, wallpaper, features) to switch between, by hand, from
// the tray, or at a daily time. Switching is one Undo step and moves icons through the same checked apply as every
// other change. The tray menu lists the profiles too, so switching does not need the window.
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { t } from "../../core/i18n";
import { DEFAULT_LAYOUT } from "../../core/layout";
import { classifyNew } from "../../core/smart";
import { addProfile as withProfile, cleanName, isTime, normalizeFeatures, switchTo, type Features, type ProfileData } from "../../core/profiles";
import { newId } from "../../core/snapshots";
import type { DesktopState, LayoutOptions, Workspace } from "../../core/types";
import type { Wallpaper } from "../../core/wallpapers";
import type { LangPref } from "../../core/i18n";
import { desktopLayer } from "../../platform/desktopLayer";
import { ISLAND_LOOK, type IslandLook, type IslandMode } from "../../platform/island";
import type { NO_PROFILES } from "../../core/profiles";

/** One setup on the desktop: what Undo goes back to. */
export type Config = { workspace: Workspace; opts: LayoutOptions; profile: string };
type Profiles = typeof NO_PROFILES;
type Setter<T> = Dispatch<SetStateAction<T>>;

export interface ProfileDeps {
  opts: LayoutOptions; islandMode: IslandMode; islandLook: IslandLook; wallpaper: Wallpaper | null; features: Features;
  workspace: Workspace | null; state: DesktopState | null; busy: boolean; editing: boolean; langPref: LangPref;
  profiles: Profiles; setProfiles: Setter<Profiles>;
  applied: MutableRefObject<Config | null>; undoStack: MutableRefObject<Config[]>; setUndoCount: (n: number) => void;
  /** Next apply without the debounce. */
  immediate: MutableRefObject<boolean>;
  mark: (key?: string) => void; changed: (key?: string | false) => void;
  setWorkspace: Setter<Workspace | null>; setOpts: Setter<LayoutOptions>; setIslandMode: (m: IslandMode) => void;
  setIslandLook: Setter<IslandLook>; setWallpaper: (w: Wallpaper | null) => void; setFeatures: Setter<Features>;
}

export function useProfiles(d: ProfileDeps) {
  const { opts, islandMode, islandLook, wallpaper, features, workspace, state, busy, editing, profiles, setProfiles, langPref,
    applied, undoStack, setUndoCount, immediate, mark, changed, setWorkspace, setOpts, setIslandMode, setIslandLook, setWallpaper, setFeatures } = d;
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
    setWorkspace(state ? classifyNew(r.data.workspace, state.items, { settle: false }).workspace : r.data.workspace); // the switch arranges anyway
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
  return { addProfile, setProfileTime, renameProfile, removeProfile, switchProfile, setTrayTick };
}
