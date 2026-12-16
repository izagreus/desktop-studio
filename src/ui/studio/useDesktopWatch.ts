// The app used to work from the last scan only, so anything that changed the desktop behind its back (a refresh
// that re-laid icons, a new file, a manual drag) went unnoticed: it showed "Live" with icons out of place, and a
// click on the current layout did nothing because the stale plan had no moves. Now the desktop is re-read every
// couple of seconds; when it differs, the state is refreshed and, if arranging is allowed, the layout is put
// back (new files land in their group). Never while editing on the desktop, and at most 4 repairs a minute so it
// can't fight something that keeps moving icons.
//
// New icons are sorted here in one batch per read (smart.ts classifyNew): several at once, the same change seen twice and
// an Explorer restart (same ids, nothing new) are all handled by the inventory in the workspace.
//
// Display changes (scale, resolution, monitors, taskbar, Explorer restart, resume from sleep) are handled apart:
// Windows tells the app at once (display_watch.rs), and a reading whose screens or grid differ from the last good one
// starts a settle phase (core/displaySettle.ts). Until Explorer has finished re-laying the icons the last good state
// stays on screen, no repair runs and nothing is saved; then the settled reading is used once (onDisplayChange, then
// at most one repair). A reading that never settles is shown but never arranged from automatically.
import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { carryRenames } from "../../core/categorize";
import { classifyNew } from "../../core/smart";
import { DisplaySettler, isDisplayChange } from "../../core/displaySettle";
import { positionsKey } from "../../core/displayConfig";
import { mapWaiting, type NO_PROFILES } from "../../core/profiles";
import type { DesktopState, Workspace } from "../../core/types";
import { platform } from "../../platform/api";
import { displayApi } from "../../platform/display";

/** Normal check, ms. Display events and the settle phase read sooner. */
export const WATCH_MS = 2500;

export interface WatchDeps {
  isLive: boolean; sourceId: string; busy: boolean; editing: boolean; consent: boolean; paused: boolean;
  stateRef: MutableRefObject<DesktopState | null>;
  /** Re-reading the desktop after live icon moves: don't look now. */
  syncing: MutableRefObject<boolean>;
  /** True while the display is changing: the app makes no arrange of its own (see useStudio's apply effect). */
  settling: MutableRefObject<boolean>;
  immediate: MutableRefObject<boolean>; dirty: MutableRefObject<boolean>;
  /** Re-runs the apply effect. */
  setTick: Dispatch<SetStateAction<number>>;
  setState: Dispatch<SetStateAction<DesktopState | null>>;
  setWorkspace: Dispatch<SetStateAction<Workspace | null>>;
  setProfiles: Dispatch<SetStateAction<typeof NO_PROFILES>>;
  /** Icons that appeared while the app watched, and when (see recentIds). */
  appeared: MutableRefObject<Map<string, number>>;
  /** A display change was read: `settled` false when Explorer never settled (shown, never arranged from). */
  onDisplayChange?: (prev: DesktopState, next: DesktopState, settled: boolean) => void;
}

/** Icons that appeared in the last few minutes: one of them renamed (Windows' "New shortcut" getting its real name) is
 *  sorted again instead of keeping the guess made from its first name. */
export function recentIds(appeared: Map<string, number>, now = Date.now()): Set<string> {
  const out = new Set<string>();
  for (const [id, at] of appeared) { if (now - at > 5 * 60000) appeared.delete(id); else out.add(id); }
  return out;
}

/** Remembers the icons in `fresh` that `prev` did not have. */
export function noteAppeared(appeared: Map<string, number>, prev: DesktopState, fresh: DesktopState, now = Date.now()) {
  const old = new Set(prev.items.map((i) => i.id));
  for (const i of fresh.items) if (!old.has(i.id) && !appeared.has(i.id)) appeared.set(i.id, now);
}

export function useDesktopWatch({ isLive, sourceId, busy, editing, consent, paused, stateRef, syncing, settling, immediate, dirty, setTick, setState, setWorkspace, setProfiles, appeared, onDisplayChange }: WatchDeps) {
  const watch = useRef({ busy, editing, consent, paused, onDisplayChange });
  watch.current = { busy, editing, consent, paused, onDisplayChange };
  useEffect(() => {
    if (!isLive) return;
    const key = (d: DesktopState) => positionsKey(d) + `#${d.view.autoArrange},${d.view.snapToGrid}`;
    let stopped = false, running = false, timer: ReturnType<typeof setTimeout> | undefined;
    let owed = false; // a repair that had to wait for the per-minute limit: done later, never forgotten
    let settler: DisplaySettler | null = null;
    let pendingEvent = false; // Windows said the display changed: the next reading starts a settle phase
    let lostDesktop = false; // reads failed (Explorer restarting): the next good one settles first
    const repairs: number[] = [];
    const repair = () => {
      const now = Date.now();
      while (repairs.length && now - repairs[0] > 60000) repairs.shift();
      if (repairs.length >= 4) { owed = true; return; }
      owed = false;
      repairs.push(now); immediate.current = true; dirty.current = true; setTick((n) => n + 1);
    };
    const later = (ms: number) => { clearTimeout(timer); if (!stopped) timer = setTimeout(check, ms); };
    const commit = (prev: DesktopState, fresh: DesktopState) => {
      const unsure = recentIds(appeared.current);
      noteAppeared(appeared.current, prev, fresh);
      setWorkspace((ws) => (ws ? classifyNew(carryRenames(ws, prev.items, fresh.items, unsure), fresh.items).workspace : ws));
      setProfiles((p) => mapWaiting(p, (ws) => carryRenames(ws, prev.items, fresh.items)));
      setState(fresh);
    };
    const endSettle = () => { settler = null; settling.current = false; };
    function check() {
      const w = watch.current;
      if (running || w.busy || w.editing || syncing.current || !stateRef.current) { later(settler ? 400 : WATCH_MS); return; }
      running = true;
      void platform.adapterFor(sourceId).read().then((fresh) => {
        const prev = stateRef.current;
        if (stopped || !prev || watch.current.busy || watch.current.editing) return later(settler ? 400 : WATCH_MS);
        if (!settler && (pendingEvent || lostDesktop || isDisplayChange(prev, fresh))) {
          settler = new DisplaySettler();
          settling.current = true;
          pendingEvent = false; lostDesktop = false;
        }
        if (settler) {
          const r = settler.feed(fresh);
          if (r.kind === "wait") return later(r.delay); // the last good state stays on screen meanwhile
          endSettle();
          const settled = r.kind === "settled", display = isDisplayChange(prev, r.state);
          if (display) watch.current.onDisplayChange?.(prev, r.state, settled);
          if (display || key(prev) !== key(r.state)) commit(prev, r.state);
          // One repair from the settled reading; none from one that never settled.
          if (settled && w.consent && !w.paused && (display || key(prev) !== key(r.state) || owed)) repair();
          return later(WATCH_MS);
        }
        const same = key(prev) === key(fresh);
        if (!same) commit(prev, fresh);
        if (w.consent && !w.paused && (!same || owed)) repair();
        later(WATCH_MS);
      }).catch(() => {
        // Explorer restarting: try again; once it is back, its first readings settle before anything is arranged.
        lostDesktop = true;
        if (settler) {
          const r = settler.failed();
          if (!r) { endSettle(); return later(WATCH_MS); }
          return later(r.delay);
        }
        later(WATCH_MS);
      }).finally(() => { running = false; });
    }
    later(WATCH_MS);
    // Windows' own display events: look now instead of at the next check.
    const off = displayApi.onChange(() => { pendingEvent = true; later(300); });
    return () => { stopped = true; clearTimeout(timer); endSettle(); void off.then((u) => u()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, sourceId]);
}
