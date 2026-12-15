// The app used to work from the last scan only, so anything that changed the desktop behind its back (a refresh
// that re-laid icons, a new file, a manual drag) went unnoticed: it showed "Live" with icons out of place, and a
// click on the current layout did nothing because the stale plan had no moves. Now the desktop is re-read every
// couple of seconds; when it differs, the state is refreshed and, if arranging is allowed, the layout is put
// back (new files land in their group). Never while editing on the desktop, and at most 4 repairs a minute so it
// can't fight something that keeps moving icons.
// New icons are sorted here in one batch per read (smart.ts classifyNew): several at once, the same change seen twice and
// an Explorer restart (same ids, nothing new) are all handled by the inventory in the workspace.
import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { carryRenames } from "../../core/categorize";
import { classifyNew } from "../../core/smart";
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
  /** Icons that appeared while the app watched, and when (see recentIds). */
  appeared: MutableRefObject<Map<string, number>>;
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

export function useDesktopWatch({ isLive, sourceId, busy, editing, consent, paused, stateRef, syncing, immediate, dirty, setTick, setState, setWorkspace, setProfiles, appeared }: WatchDeps) {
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
          const unsure = recentIds(appeared.current);
          noteAppeared(appeared.current, prev, fresh);
          setWorkspace((ws) => (ws ? classifyNew(carryRenames(ws, prev.items, fresh.items, unsure), fresh.items).workspace : ws));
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
