// Layout memory in the running app (see core/layoutMemory.ts for the rules).
//
// - The arrangement of the configuration in use is kept up to date in layout-memory.json (debounced), but only from
//   settled readings and never while a layout that does not fit is on hold: a broken mix is never remembered.
// - When the configuration (or the profile) changes, the arrangement remembered for it comes back, or the last one is
//   adapted with as little movement as possible.
// - If the new configuration has less room than the last one (groups or widgets that no longer fit), nothing is moved
//   automatically: the icons stay where they are and `hold` says so until the user presses Arrange or the display
//   changes again.
// - Until the memory has been read and matched to the current configuration, `ready` is false and the app arranges
//   nothing, so a restart on another screen setup never moves icons twice.
import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { displaySignature } from "../../core/displayConfig";
import type { MonitorGrid } from "../../core/grid";
import { captureArrangement, footprints, remember, transition, type LayoutMemory } from "../../core/layoutMemory";
import type { DesktopState, Workspace } from "../../core/types";
import { displayApi } from "../../platform/display";

export interface MemoryDeps {
  enabled: boolean;
  state: DesktopState | null;
  workspace: Workspace | null;
  setWorkspace: Dispatch<SetStateAction<Workspace | null>>;
  profile: string;
  grid: MonitorGrid | null;
  panelWidth: number;
  /** Groups and widgets the current layout could not place. */
  overflow: number;
  settling: MutableRefObject<boolean>;
}

const SAVE_MS = 1500;

export function useLayoutMemory({ enabled, state, workspace, setWorkspace, profile, grid, panelWidth, overflow, settling }: MemoryDeps) {
  const store = useRef<{ memory: LayoutMemory; writable: boolean } | null>(null);
  const [loaded, setLoaded] = useState(!enabled);
  const [ready, setReady] = useState(!enabled);
  const [hold, setHold] = useState(false);
  /** Waiting for the layout of the settings a transition produced: the overflow before it. */
  const check = useRef<{ before: number; ws: Workspace } | null>(null);
  const lastOverflow = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (!enabled) return;
    let off = false;
    void displayApi.load().then((r) => { if (!off) { store.current = r; setLoaded(true); } });
    return () => { off = true; };
  }, [enabled]);

  const save = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const s = store.current;
      if (s?.writable) void displayApi.save(s.memory).catch(() => { /* tried again at the next change */ });
    }, SAVE_MS);
  }, []);
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  useEffect(() => {
    const s = store.current;
    if (!enabled || !loaded || !s || !state || !workspace || !grid || settling.current) return;
    const sig = displaySignature(state), size = { cols: grid.cols, rows: grid.rows };
    const counts: Record<string, number> = {};
    for (const g of Object.values(workspace.assignments)) counts[g] = (counts[g] ?? 0) + 1;
    const tr = transition(s.memory, profile, workspace, state, sig, size, footprints(workspace, panelWidth, counts));
    if (tr.kind === "restored" || tr.kind === "adapted") {
      setHold(false);
      check.current = { before: lastOverflow.current, ws: tr.workspace };
      if (tr.workspace !== workspace) setWorkspace(tr.workspace);
    } else if (tr.kind === "same" && !hold && !check.current) {
      // Keep this configuration's arrangement up to date (only from a settled, fitting layout).
      tr.memory = remember(tr.memory, profile, sig, state, captureArrangement(workspace, size));
    }
    if (tr.memory !== s.memory) { s.memory = tr.memory; save(); }
    if (!ready) setReady(true);
  }, [enabled, loaded, state, workspace, profile, grid, panelWidth, hold, ready, save, setWorkspace, settling]);

  // After a transition: hold if the new layout leaves out more than the old one did.
  useEffect(() => {
    if (!enabled || !workspace) return;
    const c = check.current;
    if (c) {
      if (workspace !== c.ws) return; // the transition's settings are not in the layout yet
      check.current = null;
      if (overflow > c.before) { setHold(true); return; }
    }
    if (!hold) lastOverflow.current = overflow;
  }, [enabled, workspace, overflow, hold]);

  /** The user chose to arrange anyway (or undo): stop holding. */
  const release = useCallback(() => setHold(false), []);
  return { ready, hold, release };
}
