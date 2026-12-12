// The app used to work from the last scan only, so anything that changed the desktop behind its back (a refresh
// that re-laid icons, a new file, a manual drag) went unnoticed: it showed "Live" with icons out of place, and a
// click on the current layout did nothing because the stale plan had no moves. Now the desktop is re-read every
// couple of seconds; when it differs, the state is refreshed and, if arranging is allowed, the layout is put
// back (new files land in their group). Never while editing on the desktop, and at most 4 repairs a minute so it
// can't fight something that keeps moving icons.
import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { carryRenames, mergeNewItems } from "../../core/categorize";
import { mapWaiting, type NO_PROFILES } from "../../core/profiles";
import type { DesktopState, Workspace } from "../../core/types";
import { platform } from "../../platform/api";

export interface WatchDeps {
  isLive: boolean; sourceId: string; busy: boolean; editing: boolean; consent: boolean; paused: boolean;
  stateRef: MutableRefObject<DesktopState | null>;
  /** Re-reading the desktop after live icon moves: don't look now. */
  syncing: MutableRefObject<boolean>;
  immediate: MutableRefObject<boolean>; dirty: MutableRefObject<boolean>;
  /** Re-runs the apply effect. */
  setTick: Dispatch<SetStateAction<number>>;
  setState: Dispatch<SetStateAction<DesktopState | null>>;
  setWorkspace: Dispatch<SetStateAction<Workspace | null>>;
  setProfiles: Dispatch<SetStateAction<typeof NO_PROFILES>>;
}

export function useDesktopWatch({ isLive, sourceId, busy, editing, consent, paused, stateRef, syncing, immediate, dirty, setTick, setState, setWorkspace, setProfiles }: WatchDeps) {
  const watch = useRef({ busy, editing, consent, paused });
  watch.current = { busy, editing, consent, paused };
  useEffect(() => {
    if (!isLive) return;
    const key = (d: DesktopState) =>
      d.items.map((i) => `${i.id}@${i.position.x},${i.position.y}`).sort().join("|") +
      `#${d.view.spacing.x},${d.view.spacing.y},${d.view.autoArrange},${d.view.snapToGrid}#` + d.monitors.map((m) => `${m.bounds.x},${m.bounds.y},${m.bounds.w},${m.bounds.h}@${m.dpi}`).join(";"); // dpi: another display scale at the same resolution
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, sourceId]);
}
